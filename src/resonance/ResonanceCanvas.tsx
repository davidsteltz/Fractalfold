import {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {
  EXPORT_MEMORY_LIMITS,
  releaseCanvasMemory,
  resolveLoopCapturePolicy,
  type LoopCapturePolicy,
} from '../fractal/export';
import {isEmbeddedPreviewContext} from '../fractal/previewSafety';
import {
  compileShader,
  createRenderTarget,
  createWebGL2Context,
  destroyRenderTarget,
  detectSoftwareGl,
  getParallelShaderCompileExtension,
  observeCanvasResize,
  startAsyncProgramCompile,
  type AsyncProgramHandle,
  type ParallelShaderCompileExt,
  type RenderTarget,
} from '../fractal/webgl';
import {
  computeMandelbrotDiveRate,
  createMandelbrotTourState,
  MANDELBROT_LANDMARKS,
  writeMandelbrotTourState,
} from './mandelbrotTour';
import {
  createMotionState,
  DEFAULT_LAYER_VISIBILITY,
  stepMotionConductor,
} from './motionConductor';
import {getResonancePalette} from './palettes';
import {getCachedReferenceOrbit} from './perturbationOrbit';
import {
  getComposite5LayerFragmentSource,
  getResonanceFragmentSource,
  RESONANCE_VERTEX_SHADER,
} from './shaders';
import type {
  AudioBands,
  LayerVisibility,
  QualityTier,
  ResonancePaletteId,
  ResonanceShaderId,
} from './types';

export interface ResonanceCanvasHandle {
  /** Captures a fresh, resolution-capped 2D canvas snapshot inside the active GL draw turn. */
  captureFrame: () => HTMLCanvasElement | null;
  getCanvas: () => HTMLCanvasElement | null;
  getLoopCapturePolicy: () => LoopCapturePolicy;
  setLoopCaptureCallback: (cb: ((sourceCanvas: HTMLCanvasElement) => void) | null) => void;
}

interface ResonanceCanvasProps {
  shaderId: ResonanceShaderId;
  paletteId: ResonancePaletteId;
  qualityTier: QualityTier;
  sampleBands: (timeSec: number) => AudioBands;
  onBandsFrame?: (bands: AudioBands) => void;
  sensitivity: number;
  reducedMotion: boolean;
  starfieldOverlay: boolean;
  layerVisibility?: LayerVisibility;
}

interface CompiledProgram {
  program: WebGLProgram;
  locResolution: WebGLUniformLocation | null;
  locTime: WebGLUniformLocation | null;
  locBass: WebGLUniformLocation | null;
  locLowMid: WebGLUniformLocation | null;
  locHighMid: WebGLUniformLocation | null;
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
  // Shared Motion Conductor uniforms
  locMotionPhase: WebGLUniformLocation | null;
  locMotionTravel: WebGLUniformLocation | null;
  locMotionCurve: WebGLUniformLocation | null;
  locMotionRoll: WebGLUniformLocation | null;
  locMotionRollVel: WebGLUniformLocation | null;
  locMotionVelocity: WebGLUniformLocation | null;
  locMotionLightDir: WebGLUniformLocation | null;
  locMotionFov: WebGLUniformLocation | null;
  locMotionGeoBloom: WebGLUniformLocation | null;
  locMotionTension: WebGLUniformLocation | null;
  // Mandelbrot Infinite Dive perturbation uniforms (null for non-dive shaders)
  locOrbitTex: WebGLUniformLocation | null;
  locOrbitLen: WebGLUniformLocation | null;
  locDiveScale: WebGLUniformLocation | null;
  locDiveAngle: WebGLUniformLocation | null;
  locDiveMist: WebGLUniformLocation | null;
}

interface CompositeProgram {
  program: WebGLProgram;
  locResolution: WebGLUniformLocation | null;
  locTime: WebGLUniformLocation | null;
  locBass: WebGLUniformLocation | null;
  locLowMid: WebGLUniformLocation | null;
  locHighMid: WebGLUniformLocation | null;
  locMid: WebGLUniformLocation | null;
  locHigh: WebGLUniformLocation | null;
  locEnergy: WebGLUniformLocation | null;
  locBeat: WebGLUniformLocation | null;
  locColorGround: WebGLUniformLocation | null;
  locColorMid: WebGLUniformLocation | null;
  locColorHighlight: WebGLUniformLocation | null;
  locColorAccent: WebGLUniformLocation | null;
  locReducedMotion: WebGLUniformLocation | null;
  // Shared Motion Conductor + 5-Layer Compositor uniforms
  locTexA: WebGLUniformLocation | null;
  locTexB: WebGLUniformLocation | null;
  locCrossfadeMix: WebGLUniformLocation | null;
  locMotionMode: WebGLUniformLocation | null;
  locMotionPhase: WebGLUniformLocation | null;
  locMotionTravel: WebGLUniformLocation | null;
  locMotionCurve: WebGLUniformLocation | null;
  locMotionRibbonLag: WebGLUniformLocation | null;
  locMotionRoll: WebGLUniformLocation | null;
  locMotionRollVel: WebGLUniformLocation | null;
  locMotionRibbonRoll: WebGLUniformLocation | null;
  locMotionZoom: WebGLUniformLocation | null;
  locMotionVelocity: WebGLUniformLocation | null;
  locMotionLightDir: WebGLUniformLocation | null;
  locMotionFov: WebGLUniformLocation | null;
  locMotionGeoBloom: WebGLUniformLocation | null;
  locMotionLightBurst: WebGLUniformLocation | null;
  locMotionSparkle: WebGLUniformLocation | null;
  locMotionTension: WebGLUniformLocation | null;
  locMotionExposure: WebGLUniformLocation | null;
  locMotionVignettePull: WebGLUniformLocation | null;
  locLayerWeights: WebGLUniformLocation | null;
  locLightingWeight: WebGLUniformLocation | null;
  locParallax: WebGLUniformLocation | null;
  locStarfieldOn: WebGLUniformLocation | null;
}



export const ResonanceCanvas = forwardRef<ResonanceCanvasHandle, ResonanceCanvasProps>(
  function ResonanceCanvas(
    {
      shaderId,
      paletteId,
      qualityTier,
      sampleBands,
      onBandsFrame,
      sensitivity,
      reducedMotion,
      starfieldOverlay,
      layerVisibility = DEFAULT_LAYER_VISIBILITY,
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
      sensitivity,
      reducedMotion,
      starfieldOverlay,
      layerVisibility,
    });
    propsRef.current = {
      shaderId,
      paletteId,
      qualityTier,
      sensitivity,
      reducedMotion,
      starfieldOverlay,
      layerVisibility,
    };

    const sampleBandsRef = useRef(sampleBands);
    sampleBandsRef.current = sampleBands;
    const onBandsFrameRef = useRef(onBandsFrame);
    onBandsFrameRef.current = onBandsFrame;

    const captureFnRef = useRef<(() => HTMLCanvasElement | null) | null>(null);
    const loopCaptureCallbackRef = useRef<((sourceCanvas: HTMLCanvasElement) => void) | null>(null);
    const loopPolicyFnRef = useRef<(() => LoopCapturePolicy) | null>(null);

    useImperativeHandle(ref, () => ({
      captureFrame: () => captureFnRef.current?.() ?? null,
      getCanvas: () => canvasRef.current,
      getLoopCapturePolicy: () =>
        loopPolicyFnRef.current?.() ??
        resolveLoopCapturePolicy({
          sourceWidth: 1280,
          sourceHeight: 720,
          isEmbedded: isEmbeddedPreviewContext(),
          isMobile: false,
          isSoftwareGl: false,
        }),
      setLoopCaptureCallback: (cb) => {
        loopCaptureCallbackRef.current = cb;
      },
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      // Uses preserveDrawingBuffer: false, powerPreference: 'high-performance', antialias: false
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

      // Non-blocking KHR_parallel_shader_compile caches and polling
      const parallelExt = getParallelShaderCompileExtension(gl);

      interface ProgramEntry {
        handle: AsyncProgramHandle;
        compiled: CompiledProgram | null;
        failed: boolean;
      }

      interface CompositeEntry {
        handle: AsyncProgramHandle;
        compiled: CompositeProgram | null;
        failed: boolean;
      }

      const programCache = new Map<string, ProgramEntry>();
      const compositeCache = new Map<QualityTier, CompositeEntry>();

      let lastReadyProgram: CompiledProgram | null = null;
      let lastReadyComposite: CompositeProgram | null = null;

      const pollProgram = (id: ResonanceShaderId, tier: QualityTier): CompiledProgram | null => {
        const key = `${id}_${tier}`;
        let entry = programCache.get(key);
        if (!entry) {
          const source = getResonanceFragmentSource(id, tier);
          const handle = startAsyncProgramCompile(gl, sharedVs, source, `Resonance_${id}_${tier}`, parallelExt);
          if (!handle) {
            programCache.set(key, { handle: {} as any, compiled: null, failed: true });
            return null;
          }
          entry = { handle, compiled: null, failed: false };
          programCache.set(key, entry);
        }
        if (entry.failed) return lastReadyProgram;
        const status = entry.handle.poll();
        if (status === 'ready') {
          if (!entry.compiled) {
            const program = entry.handle.program;
            entry.compiled = {
              program,
              locResolution: gl.getUniformLocation(program, 'uResolution'),
              locTime: gl.getUniformLocation(program, 'uTime'),
              locBass: gl.getUniformLocation(program, 'uBass'),
              locLowMid: gl.getUniformLocation(program, 'uLowMid'),
              locHighMid: gl.getUniformLocation(program, 'uHighMid'),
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
              locMotionPhase: gl.getUniformLocation(program, 'uMotionPhase'),
              locMotionTravel: gl.getUniformLocation(program, 'uMotionTravel'),
              locMotionCurve: gl.getUniformLocation(program, 'uMotionCurve'),
              locMotionRoll: gl.getUniformLocation(program, 'uMotionRoll'),
              locMotionRollVel: gl.getUniformLocation(program, 'uMotionRollVel'),
              locMotionVelocity: gl.getUniformLocation(program, 'uMotionVelocity'),
              locMotionLightDir: gl.getUniformLocation(program, 'uMotionLightDir'),
              locMotionFov: gl.getUniformLocation(program, 'uMotionFov'),
              locMotionGeoBloom: gl.getUniformLocation(program, 'uMotionGeoBloom'),
              locMotionTension: gl.getUniformLocation(program, 'uMotionTension'),
              locOrbitTex: gl.getUniformLocation(program, 'uOrbitTex'),
              locOrbitLen: gl.getUniformLocation(program, 'uOrbitLen'),
              locDiveScale: gl.getUniformLocation(program, 'uDiveScale'),
              locDiveAngle: gl.getUniformLocation(program, 'uDiveAngle'),
              locDiveMist: gl.getUniformLocation(program, 'uDiveMist'),
            };
          }
          lastReadyProgram = entry.compiled;
          return entry.compiled;
        }
        if (status === 'error') {
          entry.failed = true;
          return lastReadyProgram;
        }
        return lastReadyProgram;
      };

      const pollCompositeProgram = (tier: QualityTier): CompositeProgram | null => {
        let entry = compositeCache.get(tier);
        if (!entry) {
          const source = getComposite5LayerFragmentSource(tier);
          const handle = startAsyncProgramCompile(gl, sharedVs, source, `Resonance5Layer_${tier}`, parallelExt);
          if (!handle) {
            compositeCache.set(tier, { handle: {} as any, compiled: null, failed: true });
            return null;
          }
          entry = { handle, compiled: null, failed: false };
          compositeCache.set(tier, entry);
        }
        if (entry.failed) return lastReadyComposite;
        const status = entry.handle.poll();
        if (status === 'ready') {
          if (!entry.compiled) {
            const program = entry.handle.program;
            entry.compiled = {
              program,
              locResolution: gl.getUniformLocation(program, 'uResolution'),
              locTime: gl.getUniformLocation(program, 'uTime'),
              locBass: gl.getUniformLocation(program, 'uBass'),
              locLowMid: gl.getUniformLocation(program, 'uLowMid'),
              locHighMid: gl.getUniformLocation(program, 'uHighMid'),
              locMid: gl.getUniformLocation(program, 'uMid'),
              locHigh: gl.getUniformLocation(program, 'uHigh'),
              locEnergy: gl.getUniformLocation(program, 'uEnergy'),
              locBeat: gl.getUniformLocation(program, 'uBeat'),
              locColorGround: gl.getUniformLocation(program, 'uColorGround'),
              locColorMid: gl.getUniformLocation(program, 'uColorMid'),
              locColorHighlight: gl.getUniformLocation(program, 'uColorHighlight'),
              locColorAccent: gl.getUniformLocation(program, 'uColorAccent'),
              locReducedMotion: gl.getUniformLocation(program, 'uReducedMotion'),
              locTexA: gl.getUniformLocation(program, 'uTexA'),
              locTexB: gl.getUniformLocation(program, 'uTexB'),
              locCrossfadeMix: gl.getUniformLocation(program, 'uCrossfadeMix'),
              locMotionMode: gl.getUniformLocation(program, 'uMotionMode'),
              locMotionPhase: gl.getUniformLocation(program, 'uMotionPhase'),
              locMotionTravel: gl.getUniformLocation(program, 'uMotionTravel'),
              locMotionCurve: gl.getUniformLocation(program, 'uMotionCurve'),
              locMotionRibbonLag: gl.getUniformLocation(program, 'uMotionRibbonLag'),
              locMotionRoll: gl.getUniformLocation(program, 'uMotionRoll'),
              locMotionRollVel: gl.getUniformLocation(program, 'uMotionRollVel'),
              locMotionRibbonRoll: gl.getUniformLocation(program, 'uMotionRibbonRoll'),
              locMotionZoom: gl.getUniformLocation(program, 'uMotionZoom'),
              locMotionVelocity: gl.getUniformLocation(program, 'uMotionVelocity'),
              locMotionLightDir: gl.getUniformLocation(program, 'uMotionLightDir'),
              locMotionFov: gl.getUniformLocation(program, 'uMotionFov'),
              locMotionGeoBloom: gl.getUniformLocation(program, 'uMotionGeoBloom'),
              locMotionLightBurst: gl.getUniformLocation(program, 'uMotionLightBurst'),
              locMotionSparkle: gl.getUniformLocation(program, 'uMotionSparkle'),
              locMotionTension: gl.getUniformLocation(program, 'uMotionTension'),
              locMotionExposure: gl.getUniformLocation(program, 'uMotionExposure'),
              locMotionVignettePull: gl.getUniformLocation(program, 'uMotionVignettePull'),
              locLayerWeights: gl.getUniformLocation(program, 'uLayerWeights'),
              locLightingWeight: gl.getUniformLocation(program, 'uLightingWeight'),
              locParallax: gl.getUniformLocation(program, 'uParallax'),
              locStarfieldOn: gl.getUniformLocation(program, 'uStarfieldOn'),
            };
          }
          lastReadyComposite = entry.compiled;
          return entry.compiled;
        }
        if (status === 'error') {
          entry.failed = true;
          return lastReadyComposite;
        }
        return lastReadyComposite;
      };

      // Lazy RGBA32F reference orbit texture cache (computed once per landmark switch; zero per-frame BigInt)
      const orbitTextureCache = new Map<number, {tex: WebGLTexture; escapedAt: number}>();
      const getOrbitTexture = (
        landmarkIdx: number,
      ): {tex: WebGLTexture; escapedAt: number} | null => {
        const cached = orbitTextureCache.get(landmarkIdx);
        if (cached) return cached;
        const lm = MANDELBROT_LANDMARKS[landmarkIdx] ?? MANDELBROT_LANDMARKS[0];
        const orbit = getCachedReferenceOrbit(lm.id, lm.cxDecimal, lm.cyDecimal);
        const tex = gl.createTexture();
        if (!tex) return null;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA32F,
          orbit.width,
          orbit.height,
          0,
          gl.RGBA,
          gl.FLOAT,
          orbit.data,
        );
        gl.bindTexture(gl.TEXTURE_2D, null);
        const entry = {tex, escapedAt: orbit.escapedAt};
        orbitTextureCache.set(landmarkIdx, entry);
        return entry;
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

      // Cache CSS dimensions from ResizeObserver to avoid per-frame getBoundingClientRect layout reads
      let cachedCssW = Math.max(320, Math.round(canvas.clientWidth || window.innerWidth || 1280));
      let cachedCssH = Math.max(180, Math.round(canvas.clientHeight || window.innerHeight || 720));
      let appliedTier: QualityTier | null = null;
      let appliedScale = -1;
      let needsResolutionSync = true;

      const syncCanvasResolutionIfNeeded = (force = false) => {
        const tier = propsRef.current.qualityTier;
        if (!force && !needsResolutionSync && appliedTier === tier && appliedScale === dynamicDprScale) {
          return;
        }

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

        const rawDpr = Math.min(window.devicePixelRatio || 1, dprCeiling);
        const effDpr = Math.max(0.5, rawDpr * dynamicDprScale);
        const width = Math.max(160, Math.round(cachedCssW * effDpr));
        const height = Math.max(120, Math.round(cachedCssH * effDpr));

        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        resizeFbos(canvas.width, canvas.height);
        appliedTier = tier;
        appliedScale = dynamicDprScale;
        needsResolutionSync = false;
      };

      syncCanvasResolutionIfNeeded(true);
      const stopObservingResize = observeCanvasResize(canvas, () => {
        const rect = canvas.getBoundingClientRect();
        const nextW = Math.max(160, Math.round(rect.width || window.innerWidth || 1280));
        const nextH = Math.max(120, Math.round(rect.height || window.innerHeight || 720));
        if (nextW !== cachedCssW || nextH !== cachedCssH) {
          cachedCssW = nextW;
          cachedCssH = nextH;
          needsResolutionSync = true;
        }
      });

      // Pre-allocated Shared Motion Conductor & Mandelbrot Tour states (zero per-frame heap allocations)
      const motionState = createMotionState(propsRef.current.shaderId);
      const mandelbrotTour = createMandelbrotTourState();
      let mandelbrotProgress = 0;

      let currentShaderId = propsRef.current.shaderId;
      let prevShaderId: ResonanceShaderId | null = null;
      let pendingShaderId: ResonanceShaderId | null = null;
      let crossfadeStart = 0;
      const CROSSFADE_DURATION_MS = 450;

      let lastFrameNow = performance.now();
      let effectiveTime = 0;
      let frameCount = 0;
      let fpsTimer = performance.now();
      let contextLost = gl.isContextLost();
      let latestBands: AudioBands = sampleBandsRef.current(lastFrameNow / 1000);

      const onContextLost = (e: Event) => {
        e.preventDefault();
        contextLost = true;
        setContextLostNotice(true);
      };

      const onContextRestored = () => {
        contextLost = false;
        setContextLostNotice(false);
        setContextRevision((r) => r + 1);
      };

      canvas.addEventListener('webglcontextlost', onContextLost, false);
      canvas.addEventListener('webglcontextrestored', onContextRestored, false);

      // Layer 2 — Fractals pass (1.0x locked master path)
      const renderFractalPass = (
        prog: CompiledProgram,
        targetFbo: WebGLFramebuffer | null,
        timeSec: number,
        w: number,
        h: number,
        bands: AudioBands,
      ) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
        gl.viewport(0, 0, w, h);
        gl.useProgram(prog.program);
        gl.bindVertexArray(vao);

        const currentProps = propsRef.current;
        const pal = getResonancePalette(currentProps.paletteId);

        if (prog.locResolution) gl.uniform2f(prog.locResolution, w, h);
        if (prog.locTime) gl.uniform1f(prog.locTime, timeSec);
        if (prog.locBass) gl.uniform1f(prog.locBass, motionState.visBass);
        if (prog.locLowMid) gl.uniform1f(prog.locLowMid, motionState.visLowMid);
        if (prog.locHighMid) gl.uniform1f(prog.locHighMid, motionState.visHighMid);
        if (prog.locMid) gl.uniform1f(prog.locMid, motionState.visMid);
        if (prog.locHigh) gl.uniform1f(prog.locHigh, motionState.visTreble);
        if (prog.locEnergy) gl.uniform1f(prog.locEnergy, motionState.visEnergy);
        if (prog.locBeat) gl.uniform1f(prog.locBeat, motionState.visBeat);

        if (prog.locColorGround) gl.uniform3fv(prog.locColorGround, pal.groundRgb);
        if (prog.locColorMid) gl.uniform3fv(prog.locColorMid, pal.midRgb);
        if (prog.locColorHighlight) gl.uniform3fv(prog.locColorHighlight, pal.highlightRgb);
        if (prog.locColorAccent) gl.uniform3fv(prog.locColorAccent, pal.accentRgb);

        if (prog.locSensitivity) gl.uniform1f(prog.locSensitivity, currentProps.sensitivity);
        if (prog.locReducedMotion) {
          gl.uniform1f(prog.locReducedMotion, currentProps.reducedMotion ? 1.0 : 0.0);
        }

        // Shared Motion Conductor state
        if (prog.locMotionPhase) gl.uniform1f(prog.locMotionPhase, motionState.phase);
        if (prog.locMotionTravel) gl.uniform1f(prog.locMotionTravel, motionState.travel);
        if (prog.locMotionCurve) {
          gl.uniform2f(prog.locMotionCurve, motionState.curveOffsetX, motionState.curveOffsetY);
        }
        if (prog.locMotionRoll) gl.uniform1f(prog.locMotionRoll, motionState.roll);
        if (prog.locMotionRollVel) gl.uniform1f(prog.locMotionRollVel, motionState.rollVel);
        if (prog.locMotionVelocity) gl.uniform1f(prog.locMotionVelocity, motionState.velocity);
        if (prog.locMotionLightDir) {
          gl.uniform3f(
            prog.locMotionLightDir,
            motionState.lightDirX,
            motionState.lightDirY,
            motionState.lightDirZ,
          );
        }
        if (prog.locMotionFov) gl.uniform1f(prog.locMotionFov, motionState.fovScale);
        if (prog.locMotionGeoBloom) gl.uniform1f(prog.locMotionGeoBloom, motionState.dropGeoBloom);
        if (prog.locMotionTension) gl.uniform1f(prog.locMotionTension, motionState.preDropTension);

        // Mandelbrot Infinite Dive Perturbation Theory uniforms + RGBA32F orbit lookup (no-op for other shaders)
        if (prog.locOrbitTex) {
          const orbitEntry = getOrbitTexture(mandelbrotTour.landmarkIndex);
          if (orbitEntry) {
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, orbitEntry.tex);
            gl.uniform1i(prog.locOrbitTex, 0);
            if (prog.locOrbitLen) gl.uniform1i(prog.locOrbitLen, orbitEntry.escapedAt);
          }
        }
        if (prog.locDiveScale) gl.uniform1f(prog.locDiveScale, mandelbrotTour.scale);
        if (prog.locDiveAngle) gl.uniform1f(prog.locDiveAngle, mandelbrotTour.angle);
        if (prog.locDiveMist) gl.uniform1f(prog.locDiveMist, mandelbrotTour.mist);

        gl.drawArrays(gl.TRIANGLES, 0, 6);
      };

      // Unified 5-Layer Stage Compositor pass (Layers 1 Field, 2 Fractals, 3 Ribbons, 4 Dust, 5 Lighting)
      const renderCompositePass = (
        comp: CompositeProgram,
        texA: WebGLTexture,
        texB: WebGLTexture,
        crossfadeMix: number,
        timeSec: number,
        w: number,
        h: number,
        bands: AudioBands,
      ) => {
        const currentProps = propsRef.current;
        const pal = getResonancePalette(currentProps.paletteId);

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, w, h);
        gl.useProgram(comp.program);
        gl.bindVertexArray(vao);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texA);
        if (comp.locTexA) gl.uniform1i(comp.locTexA, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, texB);
        if (comp.locTexB) gl.uniform1i(comp.locTexB, 1);

        if (comp.locCrossfadeMix) gl.uniform1f(comp.locCrossfadeMix, crossfadeMix);
        if (comp.locResolution) gl.uniform2f(comp.locResolution, w, h);
        if (comp.locTime) gl.uniform1f(comp.locTime, timeSec);
        if (comp.locBass) gl.uniform1f(comp.locBass, motionState.visBass);
        if (comp.locLowMid) gl.uniform1f(comp.locLowMid, motionState.visLowMid);
        if (comp.locHighMid) gl.uniform1f(comp.locHighMid, motionState.visHighMid);
        if (comp.locMid) gl.uniform1f(comp.locMid, motionState.visMid);
        if (comp.locHigh) gl.uniform1f(comp.locHigh, motionState.visTreble);
        if (comp.locEnergy) gl.uniform1f(comp.locEnergy, motionState.visEnergy);
        if (comp.locBeat) gl.uniform1f(comp.locBeat, motionState.visBeat);

        if (comp.locColorGround) gl.uniform3fv(comp.locColorGround, pal.groundRgb);
        if (comp.locColorMid) gl.uniform3fv(comp.locColorMid, pal.midRgb);
        if (comp.locColorHighlight) gl.uniform3fv(comp.locColorHighlight, pal.highlightRgb);
        if (comp.locColorAccent) gl.uniform3fv(comp.locColorAccent, pal.accentRgb);
        if (comp.locReducedMotion) {
          gl.uniform1f(comp.locReducedMotion, currentProps.reducedMotion ? 1.0 : 0.0);
        }

        if (comp.locMotionMode) gl.uniform1i(comp.locMotionMode, motionState.modeId);
        if (comp.locMotionPhase) gl.uniform1f(comp.locMotionPhase, motionState.phase);
        if (comp.locMotionTravel) gl.uniform1f(comp.locMotionTravel, motionState.travel);
        if (comp.locMotionCurve) {
          gl.uniform2f(comp.locMotionCurve, motionState.curveOffsetX, motionState.curveOffsetY);
        }
        if (comp.locMotionRibbonLag) {
          gl.uniform2f(comp.locMotionRibbonLag, motionState.ribbonLagX, motionState.ribbonLagY);
        }
        if (comp.locMotionRoll) gl.uniform1f(comp.locMotionRoll, motionState.roll);
        if (comp.locMotionRollVel) gl.uniform1f(comp.locMotionRollVel, motionState.rollVel);
        if (comp.locMotionRibbonRoll) {
          gl.uniform1f(comp.locMotionRibbonRoll, motionState.ribbonRoll);
        }
        if (comp.locMotionZoom) gl.uniform1f(comp.locMotionZoom, motionState.zoom);
        if (comp.locMotionVelocity) gl.uniform1f(comp.locMotionVelocity, motionState.velocity);
        if (comp.locMotionLightDir) {
          gl.uniform3f(
            comp.locMotionLightDir,
            motionState.lightDirX,
            motionState.lightDirY,
            motionState.lightDirZ,
          );
        }
        if (comp.locMotionFov) gl.uniform1f(comp.locMotionFov, motionState.fovScale);
        if (comp.locMotionGeoBloom) gl.uniform1f(comp.locMotionGeoBloom, motionState.dropGeoBloom);
        if (comp.locMotionLightBurst) gl.uniform1f(comp.locMotionLightBurst, motionState.dropLightBurst);
        if (comp.locMotionSparkle) gl.uniform1f(comp.locMotionSparkle, motionState.dropSparkle);
        if (comp.locMotionTension) gl.uniform1f(comp.locMotionTension, motionState.preDropTension);
        if (comp.locMotionExposure) gl.uniform1f(comp.locMotionExposure, motionState.exposureScale);
        if (comp.locMotionVignettePull) gl.uniform1f(comp.locMotionVignettePull, motionState.vignettePull);

        if (comp.locLayerWeights) {
          gl.uniform4f(
            comp.locLayerWeights,
            motionState.wField,
            motionState.wFractals,
            motionState.wRibbons,
            motionState.wDust,
          );
        }
        if (comp.locLightingWeight) gl.uniform1f(comp.locLightingWeight, motionState.wLighting);
        if (comp.locParallax) {
          gl.uniform3f(
            comp.locParallax,
            motionState.parallaxField,
            motionState.parallaxRibbons,
            motionState.parallaxDust,
          );
        }
        if (comp.locStarfieldOn) {
          gl.uniform1f(comp.locStarfieldOn, currentProps.starfieldOverlay ? 1.0 : 0.0);
        }

        gl.drawArrays(gl.TRIANGLES, 0, 6);
      };

      loopPolicyFnRef.current = () =>
        resolveLoopCapturePolicy({
          sourceWidth: canvas.width || 1280,
          sourceHeight: canvas.height || 720,
          isEmbedded,
          isMobile: isMobileDevice,
          isSoftwareGl,
        });

      // Safe on-demand PNG snapshot: draws complete 5-layer frame inside active turn so preserveDrawingBuffer stays false
      captureFnRef.current = () => {
        if (contextLost || gl.isContextLost() || !canvas) return null;
        const tier =
          isEmbedded && propsRef.current.qualityTier === 'auto'
            ? 'light'
            : propsRef.current.qualityTier;
        const prog = pollProgram(propsRef.current.shaderId, tier);
        if (!prog) return null;

        const maxLong = isSoftwareGl
          ? EXPORT_MEMORY_LIMITS.softwareMaxLongEdge
          : isMobileDevice
            ? EXPORT_MEMORY_LIMITS.mobileMaxLongEdge
            : isEmbedded
              ? EXPORT_MEMORY_LIMITS.embeddedMaxLongEdge
              : EXPORT_MEMORY_LIMITS.desktopMaxLongEdge;
        const maxPx = isSoftwareGl
          ? EXPORT_MEMORY_LIMITS.softwareMaxPixels
          : isMobileDevice
            ? EXPORT_MEMORY_LIMITS.mobileMaxPixels
            : isEmbedded
              ? EXPORT_MEMORY_LIMITS.embeddedMaxPixels
              : EXPORT_MEMORY_LIMITS.desktopMaxPixels;

        const srcW = Math.max(160, canvas.width);
        const srcH = Math.max(120, canvas.height);
        let scale = 1.0;
        if (Math.max(srcW, srcH) > maxLong) {
          scale = Math.min(scale, maxLong / Math.max(srcW, srcH));
        }
        if (srcW * srcH * scale * scale > maxPx) {
          scale = Math.min(scale, Math.sqrt(maxPx / (srcW * srcH)));
        }
        const outW = Math.max(160, Math.round(srcW * scale));
        const outH = Math.max(120, Math.round(srcH * scale));

        const snapCanvas = document.createElement('canvas');
        try {
          const comp = pollCompositeProgram(tier);
          if (targetA && comp) {
            renderFractalPass(prog, targetA.fbo, effectiveTime, srcW, srcH, latestBands);
            renderCompositePass(
              comp,
              targetA.tex,
              targetA.tex,
              0.0,
              effectiveTime,
              srcW,
              srcH,
              latestBands,
            );
          } else {
            renderFractalPass(prog, null, effectiveTime, srcW, srcH, latestBands);
          }

          if (gl.getError() === gl.OUT_OF_MEMORY) {
            releaseCanvasMemory(snapCanvas);
            return null;
          }

          snapCanvas.width = outW;
          snapCanvas.height = outH;
          const ctx2d = snapCanvas.getContext('2d', {alpha: false});
          if (!ctx2d) {
            releaseCanvasMemory(snapCanvas);
            return null;
          }
          ctx2d.imageSmoothingEnabled = true;
          ctx2d.imageSmoothingQuality = 'high';
          ctx2d.drawImage(canvas, 0, 0, outW, outH);
          return snapCanvas;
        } catch {
          releaseCanvasMemory(snapCanvas);
          return null;
        }
      };

      let animId = 0;

      const loop = (now: number) => {
        if (contextLost) {
          animId = requestAnimationFrame(loop);
          return;
        }

        const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameNow) / 1000));
        lastFrameNow = now;
        const reduced = propsRef.current.reducedMotion;
        effectiveTime += dt * (reduced ? 0.45 : 1.0);

        // Update audio envelopes in-place (zero React state updates, zero allocations)
        latestBands = sampleBandsRef.current(now / 1000);
        onBandsFrameRef.current?.(latestBands);

        frameCount++;
        if (now - fpsTimer >= 1000) {
          const fps = Math.round((frameCount * 1000) / (now - fpsTimer));
          frameCount = 0;
          fpsTimer = now;

          // Adaptive step-down when Auto quality encounters sustained low FPS
          if (propsRef.current.qualityTier === 'auto' && !isSoftwareGl) {
            if (fps < 42 && dynamicDprScale > 0.65) {
              dynamicDprScale = Math.max(0.65, Number((dynamicDprScale - 0.1).toFixed(2)));
              needsResolutionSync = true;
            } else if (fps >= 56 && dynamicDprScale < 1.0) {
              dynamicDprScale = Math.min(1.0, Number((dynamicDprScale + 0.05).toFixed(2)));
              needsResolutionSync = true;
            }
          }
        }

        syncCanvasResolutionIfNeeded(false);
        const targetW = canvas.width;
        const targetH = canvas.height;
        const tier =
          isEmbedded && propsRef.current.qualityTier === 'auto'
            ? 'light'
            : propsRef.current.qualityTier;

        const activeShader = propsRef.current.shaderId;
        if (activeShader !== currentShaderId && pendingShaderId === null && prevShaderId === null) {
          pendingShaderId = activeShader;
        }

        if (pendingShaderId !== null) {
          const pendingProg = pollProgram(pendingShaderId, tier);
          const currentProg = pollProgram(currentShaderId, tier);
          if (pendingProg && currentProg) {
            prevShaderId = currentShaderId;
            currentShaderId = pendingShaderId;
            pendingShaderId = null;
            crossfadeStart = now;
          } else if (pendingProg && !currentProg) {
            currentShaderId = pendingShaderId;
            pendingShaderId = null;
          }
        }

        const isCrossfading =
          prevShaderId !== null && now - crossfadeStart < CROSSFADE_DURATION_MS;

        // Advance continuous Mandelbrot Infinite Dive tour when active or crossfading
        if (currentShaderId === 'mandelbrot-dive' || prevShaderId === 'mandelbrot-dive') {
          mandelbrotProgress +=
            dt *
            computeMandelbrotDiveRate(
              motionState.visBass,
              motionState.visEnergy,
              reduced,
              motionState.visBeat,
            );
          writeMandelbrotTourState(
            mandelbrotTour,
            mandelbrotProgress,
            motionState.visBass,
            motionState.visMid,
          );
        }

        // Step the single Shared Motion Conductor in-place for all 5 layers
        stepMotionConductor(
          motionState,
          dt,
          latestBands,
          currentShaderId,
          propsRef.current.layerVisibility,
          reduced,
          currentShaderId === 'mandelbrot-dive' ? mandelbrotTour.zoom : undefined,
        );

        const comp = pollCompositeProgram(tier);

        if (isCrossfading && prevShaderId && targetA && targetB && comp) {
          const progress = Math.min(1.0, (now - crossfadeStart) / CROSSFADE_DURATION_MS);
          const mixFactor = progress * progress * (3.0 - 2.0 * progress);

          const progPrev = pollProgram(prevShaderId, tier);
          const progCurrent = pollProgram(currentShaderId, tier);

          if (progPrev && progCurrent) {
            renderFractalPass(progPrev, targetA.fbo, effectiveTime, targetW, targetH, latestBands);
            renderFractalPass(
              progCurrent,
              targetB.fbo,
              effectiveTime,
              targetW,
              targetH,
              latestBands,
            );
            renderCompositePass(
              comp,
              targetA.tex,
              targetB.tex,
              mixFactor,
              effectiveTime,
              targetW,
              targetH,
              latestBands,
            );
          } else if (progCurrent) {
            renderFractalPass(
              progCurrent,
              targetA.fbo,
              effectiveTime,
              targetW,
              targetH,
              latestBands,
            );
            renderCompositePass(
              comp,
              targetA.tex,
              targetA.tex,
              0.0,
              effectiveTime,
              targetW,
              targetH,
              latestBands,
            );
          }

          if (progress >= 1.0) {
            prevShaderId = null;
          }
        } else {
          prevShaderId = null;
          const prog = pollProgram(currentShaderId, tier);
          if (prog && targetA && comp) {
            renderFractalPass(prog, targetA.fbo, effectiveTime, targetW, targetH, latestBands);
            renderCompositePass(
              comp,
              targetA.tex,
              targetA.tex,
              0.0,
              effectiveTime,
              targetW,
              targetH,
              latestBands,
            );
          } else if (prog) {
            renderFractalPass(prog, null, effectiveTime, targetW, targetH, latestBands);
          }
        }

        // Hot-frame tap for active WebM loop recording (no-op when idle)
        const loopTap = loopCaptureCallbackRef.current;
        if (loopTap) {
          loopTap(canvas);
        }

        animId = requestAnimationFrame(loop);
      };

      animId = requestAnimationFrame(loop);

      return () => {
        cancelAnimationFrame(animId);
        stopObservingResize();
        captureFnRef.current = null;
        loopCaptureCallbackRef.current = null;
        loopPolicyFnRef.current = null;
        canvas.removeEventListener('webglcontextlost', onContextLost);
        canvas.removeEventListener('webglcontextrestored', onContextRestored);
        destroyRenderTarget(gl, targetA);
        destroyRenderTarget(gl, targetB);
        for (const entry of orbitTextureCache.values()) {
          gl.deleteTexture(entry.tex);
        }
        orbitTextureCache.clear();
        for (const entry of compositeCache.values()) {
          entry.handle?.dispose?.();
        }
        compositeCache.clear();
        for (const entry of programCache.values()) {
          entry.handle?.dispose?.();
        }
        programCache.clear();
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
