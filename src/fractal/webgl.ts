export interface RenderTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  width: number;
  height: number;
}

export function detectSoftwareGl(gl: WebGL2RenderingContext): boolean {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param) ?? '');
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export interface ParallelShaderCompileExt {
  COMPLETION_STATUS_KHR: number;
}

export function getParallelShaderCompileExtension(
  gl: WebGL2RenderingContext,
): ParallelShaderCompileExt | null {
  try {
    const ext = gl.getExtension('KHR_parallel_shader_compile') as ParallelShaderCompileExt | null;
    if (ext && typeof ext.COMPLETION_STATUS_KHR === 'number') {
      return ext;
    }
  } catch {
    // Ignore unsupported extension
  }
  return null;
}

export interface AsyncProgramHandle {
  readonly program: WebGLProgram;
  readonly status: 'compiling' | 'ready' | 'error';
  poll: () => 'compiling' | 'ready' | 'error';
  dispose: () => void;
}

/**
 * Starts non-blocking shader compile + program link using KHR_parallel_shader_compile when supported.
 * Never calls gl.getShaderParameter/gl.getProgramParameter(LINK_STATUS) until COMPLETION_STATUS_KHR is true,
 * preventing synchronous ANGLE/D3D11 main-thread stalls.
 */
export function startAsyncProgramCompile(
  gl: WebGL2RenderingContext,
  vertexShader: WebGLShader,
  fragmentSource: string,
  label: string,
  parallelExt: ParallelShaderCompileExt | null,
  syncFallbackTimeoutMs = 2500,
): AsyncProgramHandle | null {
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!fs || !program) {
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    return null;
  }

  gl.shaderSource(fs, fragmentSource);
  gl.compileShader(fs);
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  // Flush immediately so Chromium's GPU process begins background compilation
  // even while the canvas is idle and waiting on COMPLETION_STATUS_KHR.
  gl.flush();

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let state: 'compiling' | 'ready' | 'error' = 'compiling';
  let fsDeleted = false;
  let disposed = false;
  let pollCount = 0;

  const cleanupFragment = () => {
    if (!fsDeleted) {
      fsDeleted = true;
      gl.deleteShader(fs);
    }
  };

  const poll = (): 'compiling' | 'ready' | 'error' => {
    if (disposed) return 'error';
    if (state !== 'compiling') return state;
    if (typeof gl.isContextLost === 'function' && gl.isContextLost()) {
      return 'compiling';
    }

    pollCount += 1;

    if (parallelExt) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const timedOut = now - startedAt >= syncFallbackTimeoutMs;
      if (!timedOut) {
        const done = gl.getProgramParameter(program, parallelExt.COMPLETION_STATUS_KHR);
        if (!done) {
          // Periodically flush while waiting so Chromium's GPU->renderer
          // CHROMIUM_completion_query IPC never stalls on an idle canvas.
          if (pollCount % 4 === 0) {
            gl.flush();
          }
          return 'compiling';
        }
      }
    }

    const fsOk = Boolean(gl.getShaderParameter(fs, gl.COMPILE_STATUS));
    if (!fsOk) {
      console.error(`${label} shader compile error:`, gl.getShaderInfoLog(fs));
      cleanupFragment();
      gl.deleteProgram(program);
      state = 'error';
      return 'error';
    }

    const linkOk = Boolean(gl.getProgramParameter(program, gl.LINK_STATUS));
    cleanupFragment();
    if (!linkOk) {
      console.error(`${label} program link error:`, gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      state = 'error';
      return 'error';
    }

    state = 'ready';
    return 'ready';
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cleanupFragment();
    if (state !== 'error') {
      gl.deleteProgram(program);
    }
    state = 'error';
  };

  return {
    program,
    get status() {
      return state;
    },
    poll,
    dispose,
  };
}

export function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
  label = 'Fractal',
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error(`${label} shader compile error:`, gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function linkProgram(
  gl: WebGL2RenderingContext,
  vertexShader: WebGLShader,
  fragmentSource: string,
  label = 'Fractal',
): WebGLProgram | null {
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource, label);
  if (!fs) return null;
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error(`${label} program link error:`, gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

export function createRenderTarget(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  internalFormat: number,
  type: number,
  filter: number,
): RenderTarget | null {
  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) {
    if (tex) gl.deleteTexture(tex);
    if (fbo) gl.deleteFramebuffer(fbo);
    return null;
  }
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);

  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteTexture(tex);
    gl.deleteFramebuffer(fbo);
    return null;
  }

  return {fbo, tex, width, height};
}

export function destroyRenderTarget(
  gl: WebGL2RenderingContext,
  target: RenderTarget | null,
): void {
  if (!target) return;
  gl.deleteTexture(target.tex);
  gl.deleteFramebuffer(target.fbo);
}

export function createWebGL2Context(
  canvas: HTMLCanvasElement,
): WebGL2RenderingContext | null {
  return canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
}

export function computeScaledCanvasDimensions(
  canvas: HTMLCanvasElement,
  dprCeiling: number,
  dynamicScale = 1.0,
  minW = 1,
  minH = 1,
): {width: number; height: number; cssWidth: number; cssHeight: number} {
  const rect = canvas.getBoundingClientRect();
  const cssWidth = Math.max(1, Math.floor(rect.width));
  const cssHeight = Math.max(1, Math.floor(rect.height));
  const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const effectiveDpr = Math.min(deviceDpr, dprCeiling) * dynamicScale;
  return {
    width: Math.max(minW, Math.floor(cssWidth * effectiveDpr)),
    height: Math.max(minH, Math.floor(cssHeight * effectiveDpr)),
    cssWidth,
    cssHeight,
  };
}

export function observeCanvasResize(
  canvas: HTMLCanvasElement,
  onResize: () => void,
): () => void {
  const ro = new ResizeObserver(() => {
    onResize();
  });
  ro.observe(canvas);
  return () => {
    ro.disconnect();
  };
}
