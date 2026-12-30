import {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {
  compileShader,
  computeScaledCanvasDimensions,
  createRenderTarget,
  createWebGL2Context,
  destroyRenderTarget,
  detectSoftwareGl,
  linkProgram,
  observeCanvasResize,
  type RenderTarget,
} from '../fractal/webgl';
import {isEmbeddedPreviewContext} from '../fractal/previewSafety';
import {getResonancePalette} from './palettes';
import {
  getResonanceFragmentSource,
  RESONANCE_VERTEX_SHADER,
} from './shaders';
import type {
  AudioBands,
  QualityTier,
  ResonancePaletteId,
  ResonanceShaderId,
} from './types';

export interface ResonanceCanvasHandle {
  captureFrame: () => HTMLCanvasElement | null;
}

interface ResonanceCanvasProps {
  shaderId: ResonanceShaderId;
  paletteId: ResonancePaletteId;
  qualityTier: QualityTier;
  bands: AudioBands;
  sensitivity: number;
  reducedMotion: boolean;
  onFpsUpdate?: (fps: number) => void;
}

interface CompiledProgram {
  program: WebGLProgram;
  locResolution: WebGLUniformLocation | null;
  locTime: WebGLUniformLocation | null;
  locBass: WebGLUniformLocation | null;
  locMid: WebGLUniformLocation | null;
  locHigh: WebGLUniformLocation | null;
  locEnergy: WebGLUniformLocation | null;
  locBeat: WebGLUniformLocation | null;
  locColorGround: WebGLUniformLocation | null;
  locColorMid: WebGLUniformLocation | null;
  locColorHighlight: WebGLUniformLocation | null;
  locColorAccent: WebGLUniformLocation | null;
  locSensitivity: WebGLUniformLocation | null;
  locReducedMotion: WebGLUniformLocation | null;
}

interface BlendProgram {
  program: WebGLProgram;
  locTexA: WebGLUniformLocation | null;
  locTexB: WebGLUniformLocation | null;
  locMix: WebGLUniformLocation | null;
}

const BLEND_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTexA;
uniform sampler2D uTexB;
uniform float uMix;

void main() {
  vec4 a = texture(uTexA, vUv);
  vec4 b = texture(uTexB, vUv);
  fragColor = mix(a, b, uMix);
}
`;

function buildCompiledProgram(
  gl: WebGL2RenderingContext,
  vertexShader: WebGLShader,
  shaderId: ResonanceShaderId,
  tier: QualityTier,
): CompiledProgram | null {
  const source = getResonanceFragmentSource(shaderId, tier);
  const program = linkProgram(gl, vertexShader, source, 'Resonance');
  if (!program) return null;

  return {
    program,
    locResolution: gl.getUniformLocation(program, 'uResolution'),
    locTime: gl.getUniformLocation(program, 'uTime'),
    locBass: gl.getUniformLocation(program, 'uBass'),
    locMid: gl.getUniformLocation(program, 'uMid'),
    locHigh: gl.getUniformLocation(program, 'uHigh'),
    locEnergy: gl.getUniformLocation(program, 'uEnergy'),
    locBeat: gl.getUniformLocation(program, 'uBeat'),
    locColorGround: gl.getUniformLocation(program, 'uColorGround'),
    locColorMid: gl.getUniformLocation(program, 'uColorMid'),
    locColorHighlight: gl.getUniformLocation(program, 'uColorHighlight'),
    locColorAccent: gl.getUniformLocation(program, 'uColorAccent'),
    locSensitivity: gl.getUniformLocation(program, 'uSensitivity'),
    locReducedMotion: gl.getUniformLocation(program, 'uReducedMotion'),
  };
}

export const ResonanceCanvas = forwardRef<ResonanceCanvasHandle, ResonanceCanvasProps>(
  function ResonanceCanvas(
    {
      shaderId,
      paletteId,
      qualityTier,
      bands,
      sensitivity,
      reducedMotion,
      onFpsUpdate,
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [webglUnavailable, setWebglUnavailable] = useState(false);
    const [contextLostNotice, setContextLostNotice] = useState(false);
    const [contextRevision, setContextRevision] = useState(0);

    const propsRef = useRef({
      shaderId,
      paletteId,
      qualityTier,
      bands,
      sensitivity,
      reducedMotion,
    });
    propsRef.current = {
      shaderId,
      paletteId,
      qualityTier,
      bands,
      sensitivity,
      reducedMotion,
    };

    const onFpsUpdateRef = useRef(onFpsUpdate);
    onFpsUpdateRef.current = onFpsUpdate;

    const captureFnRef = useRef<(() => HTMLCanvasElement | null) | null>(null);

    useImperativeHandle(ref, () => ({
      captureFrame: () => captureFnRef.current?.() ?? null,
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const gl = createWebGL2Context(canvas);
      if (!gl) {
        setWebglUnavailable(true);
        return;
      }

      const isSoftwareGl = detectSoftwareGl(gl);
      const sharedVs = compileShader(gl, gl.VERTEX_SHADER, RESONANCE_VERTEX_SHADER, 'Resonance');
      if (!sharedVs) {
        setWebglUnavailable(true);
        return;
      }

      // Full-screen quad VAO
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      const quadVertices = new Float32Array([
        -1.0, -1.0,
         1.0, -1.0,
        -1.0,  1.0,
        -1.0,  1.0,
         1.0, -1.0,
         1.0,  1.0,
      ]);
      gl.bufferData(gl.ARRAY_BUFFER, quadVertices, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      // Crossfade blend program
      const blendProgramRaw = linkProgram(gl, sharedVs, BLEND_FRAGMENT_SHADER, 'ResonanceBlend');
      const blendProgram: BlendProgram | null = blendProgramRaw
        ? {
            program: blendProgramRaw,
            locTexA: gl.getUniformLocation(blendProgramRaw, 'uTexA'),
            locTexB: gl.getUniformLocation(blendProgramRaw, 'uTexB'),
            locMix: gl.getUniformLocation(blendProgramRaw, 'uMix'),
          }
        : null;

      // Lazy cache for compiled shader + quality tier programs
      const programCache = new Map<string, CompiledProgram>();
      const getProgram = (id: ResonanceShaderId, tier: QualityTier): CompiledProgram | null => {
        const key = `${id}_${tier}`;
        const cached = programCache.get(key);
        if (cached) return cached;
        const compiled = buildCompiledProgram(gl, sharedVs, id, tier);
        if (compiled) programCache.set(key, compiled);
        return compiled;
      };

      let targetA: RenderTarget | null = null;
      let targetB: RenderTarget | null = null;
      let bufferWidth = 0;
      let bufferHeight = 0;

      const resizeFbos = (w: number, h: number) => {
        if (bufferWidth === w && bufferHeight === h && targetA && targetB) return;
        destroyRenderTarget(gl, targetA);
        destroyRenderTarget(gl, targetB);
        targetA = createRenderTarget(gl, w, h, gl.RGBA8, gl.UNSIGNED_BYTE, gl.LINEAR);
        targetB = createRenderTarget(gl, w, h, gl.RGBA8, gl.UNSIGNED_BYTE, gl.LINEAR);
        bufferWidth = w;
        bufferHeight = h;
      };

      const isEmbedded = isEmbeddedPreviewContext();
      const isMobileDevice =
        typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      const isHighDpr = typeof window !== 'undefined' && (window.devicePixelRatio || 1) >= 2.0;
      let dynamicDprScale = isSoftwareGl ? 0.65 : 1.0;

      const syncCanvasResolution = () => {
        const tier = propsRef.current.qualityTier;
        let dprCeiling = 1.6;
        if (isEmbedded) {
          dprCeiling = 1.0;
        } else if (tier === 'crisp') {
          dprCeiling = 2.0;
        } else if (tier === 'light') {
          dprCeiling = 1.15;
        } else if (isMobileDevice || isHighDpr) {
          dprCeiling = 1.35;
        }

        const dims = computeScaledCanvasDimensions(canvas, dprCeiling, dynamicDprScale, 160, 120);
        if (canvas.width !== dims.width || canvas.height !== dims.height) {
          canvas.width = dims.width;
          canvas.height = dims.height;
        }
        resizeFbos(canvas.width, canvas.height);
      };

      syncCanvasResolution();
      const stopObservingResize = observeCanvasResize(canvas, syncCanvasResolution);

      let currentShaderId = propsRef.current.shaderId;
      let prevShaderId: ResonanceShaderId | null = null;
      let crossfadeStart = 0;
      const CROSSFADE_DURATION_MS = 450;

      let lastFrameNow = performance.now();
      let effectiveTime = 0;
      let frameCount = 0;
      let fpsTimer = performance.now();
      let contextLost = gl.isContextLost();

      const onContextLost = (e: Event) => {
        e.preventDefault();
        contextLost = true;
        setContextLostNotice(true);
      };

      const onContextRestored = () => {
        contextLost = false;
        setContextLostNotice(false);
        // Trigger clean WebGL resource rebuild
        setContextRevision((r) => r + 1);
      };

      canvas.addEventListener('webglcontextlost', onContextLost, false);
      canvas.addEventListener('webglcontextrestored', onContextRestored, false);

      captureFnRef.current = () => {
        if (contextLost || !canvas) return null;
        const snapCanvas = document.createElement('canvas');
        snapCanvas.width = canvas.width;
        snapCanvas.height = canvas.height;
        const ctx2d = snapCanvas.getContext('2d');
        if (!ctx2d) return null;
        ctx2d.drawImage(canvas, 0, 0);
        return snapCanvas;
      };

      const renderPass = (
        prog: CompiledProgram,
        targetFbo: WebGLFramebuffer | null,
        timeSec: number,
        w: number,
        h: number,
      ) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
        gl.viewport(0, 0, w, h);
        gl.useProgram(prog.program);
        gl.bindVertexArray(vao);

        const currentProps = propsRef.current;
        const pal = getResonancePalette(currentProps.paletteId);
        const b = currentProps.bands;

        if (prog.locResolution) gl.uniform2f(prog.locResolution, w, h);
        if (prog.locTime) gl.uniform1f(prog.locTime, timeSec);
        if (prog.locBass) gl.uniform1f(prog.locBass, b.bass);
        if (prog.locMid) gl.uniform1f(prog.locMid, b.mid);
        if (prog.locHigh) gl.uniform1f(prog.locHigh, b.high);
        if (prog.locEnergy) gl.uniform1f(prog.locEnergy, b.energy);
        if (prog.locBeat) gl.uniform1f(prog.locBeat, b.beat);

        if (prog.locColorGround) gl.uniform3fv(prog.locColorGround, pal.groundRgb);
        if (prog.locColorMid) gl.uniform3fv(prog.locColorMid, pal.midRgb);
        if (prog.locColorHighlight) gl.uniform3fv(prog.locColorHighlight, pal.highlightRgb);
        if (prog.locColorAccent) gl.uniform3fv(prog.locColorAccent, pal.accentRgb);

        if (prog.locSensitivity) gl.uniform1f(prog.locSensitivity, currentProps.sensitivity);
        if (prog.locReducedMotion) {
          gl.uniform1f(prog.locReducedMotion, currentProps.reducedMotion ? 1.0 : 0.0);
        }

        gl.drawArrays(gl.TRIANGLES, 0, 6);
      };

      let animId = 0;
      const loop = (now: number) => {
        if (contextLost) {
          animId = requestAnimationFrame(loop);
          return;
        }

        const dt = Math.min(0.08, Math.max(0.001, (now - lastFrameNow) / 1000));
        lastFrameNow = now;
        effectiveTime += dt * (propsRef.current.reducedMotion ? 0.4 : 1.0);

        frameCount++;
        if (now - fpsTimer >= 1000) {
          const fps = Math.round((frameCount * 1000) / (now - fpsTimer));
          onFpsUpdateRef.current?.(fps);
          frameCount = 0;
          fpsTimer = now;

          // Adaptive step-down when Auto quality encounters sustained low FPS
          if (propsRef.current.qualityTier === 'auto' && !isSoftwareGl) {
            if (fps < 42 && dynamicDprScale > 0.65) {
              dynamicDprScale = Math.max(0.65, dynamicDprScale - 0.1);
            } else if (fps >= 56 && dynamicDprScale < 1.0) {
              dynamicDprScale = Math.min(1.0, dynamicDprScale + 0.05);
            }
          }
        }

        syncCanvasResolution();
        const targetW = canvas.width;
        const targetH = canvas.height;
        const tier =
          isEmbedded && propsRef.current.qualityTier === 'auto'
            ? 'light'
            : propsRef.current.qualityTier;

        const activeShader = propsRef.current.shaderId;
        if (activeShader !== currentShaderId) {
          prevShaderId = currentShaderId;
          currentShaderId = activeShader;
          crossfadeStart = now;
        }

        const isCrossfading =
          prevShaderId !== null && now - crossfadeStart < CROSSFADE_DURATION_MS;

        if (isCrossfading && prevShaderId && targetA && targetB && blendProgram) {
          const progress = Math.min(1.0, (now - crossfadeStart) / CROSSFADE_DURATION_MS);
          const mixFactor = progress * progress * (3.0 - 2.0 * progress);

          const progPrev = getProgram(prevShaderId, tier);
          const progCurrent = getProgram(currentShaderId, tier);

          if (progPrev && progCurrent) {
            renderPass(progPrev, targetA.fbo, effectiveTime, targetW, targetH);
            renderPass(progCurrent, targetB.fbo, effectiveTime, targetW, targetH);

            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, targetW, targetH);
            gl.useProgram(blendProgram.program);
            gl.bindVertexArray(vao);

            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, targetA.tex);
            if (blendProgram.locTexA) gl.uniform1i(blendProgram.locTexA, 0);

            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, targetB.tex);
            if (blendProgram.locTexB) gl.uniform1i(blendProgram.locTexB, 1);

            if (blendProgram.locMix) gl.uniform1f(blendProgram.locMix, mixFactor);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
          } else {
            const prog = getProgram(currentShaderId, tier);
            if (prog) renderPass(prog, null, effectiveTime, targetW, targetH);
          }

          if (progress >= 1.0) {
            prevShaderId = null;
          }
        } else {
          prevShaderId = null;
          const prog = getProgram(currentShaderId, tier);
          if (prog) {
            renderPass(prog, null, effectiveTime, targetW, targetH);
          }
        }

        animId = requestAnimationFrame(loop);
      };

      animId = requestAnimationFrame(loop);

      return () => {
        cancelAnimationFrame(animId);
        stopObservingResize();
        captureFnRef.current = null;
        canvas.removeEventListener('webglcontextlost', onContextLost);
        canvas.removeEventListener('webglcontextrestored', onContextRestored);
        destroyRenderTarget(gl, targetA);
        destroyRenderTarget(gl, targetB);
        if (blendProgram) gl.deleteProgram(blendProgram.program);
        for (const p of programCache.values()) {
          gl.deleteProgram(p.program);
        }
        gl.deleteShader(sharedVs);
        gl.deleteBuffer(vbo);
        gl.deleteVertexArray(vao);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      };
    }, [contextRevision]);

    if (webglUnavailable) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#080a0f] p-6 text-center text-[#9aa6bc]">
          <div className="max-w-md rounded-md border border-white/10 bg-black/40 p-6 backdrop-blur-sm">
            <h3 className="font-editorial text-xl italic text-white">WebGL2 Required</h3>
            <p className="mt-2 text-xs leading-relaxed text-[#8a96aa]">
              Your browser or hardware graphics acceleration does not currently support WebGL2,
              which is required to calculate 2D/3D audio-reactive mathematical fields.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="relative h-full w-full">
        <canvas
          ref={canvasRef}
          className="block h-full w-full touch-none select-none"
          style={{width: '100%', height: '100%'}}
          data-testid="resonance-canvas"
        />
        {contextLostNotice && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#080a0f]/80 text-xs font-mono-tabular text-[#cfd7e6] backdrop-blur-sm">
            Restoring WebGL context…
          </div>
        )}
      </div>
    );
  },
);
