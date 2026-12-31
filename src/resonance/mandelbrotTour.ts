export interface MandelbrotLandmark {
  id: 'seahorse-junction' | 'elephant-cusp' | 'triple-spiral-arm' | 'misiurewicz-star';
  name: string;
  cx: number;
  cy: number;
  /** Natural log of starting magnification at legProgress = 0 (zoom = exp(logZoom)). */
  minLogZoom: number;
  /**
   * Natural log of peak magnification at legProgress = 1 (when outgoing layer is 100% faded out).
   * Kept strictly inside the razor-sharp native highp float32 envelope (half-width >= 5e-5).
   */
  maxLogZoom: number;
  /** Gentle continuous camera roll drift (radians per leg). */
  spinRadians: number;
  /** Initial framing orientation (radians). */
  initialAngle: number;
}

export interface MandelbrotTourState {
  landmarkIndex: number;
  centerX: number;
  centerY: number;
  zoom: number;
  angle: number;
  /**
   * 0.0 during pure dive; smoothly rises 0 -> 1 -> 0 across the brief atmospheric mist breath
   * straddling each landmark seam (~0.6–0.9s total transition, zero double-exposure blending).
   */
  mist: number;
  /** Normalized progress within current leg [0..1). */
  legProgress: number;
}

/**
 * Hard magnification ceiling guaranteeing viewport half-width (0.5 / zoom) stays >= 5e-5
 * (native highp float32 remains completely free of quantization blocks on ANGLE/D3D11 and mobile).
 */
export const MANDELBROT_MAX_SAFE_ZOOM = 9800;

/**
 * Minimum guaranteed viewport half-width in complex-plane units (0.5 / MANDELBROT_MAX_SAFE_ZOOM).
 */
export const MANDELBROT_MIN_HALF_WIDTH = 0.5 / MANDELBROT_MAX_SAFE_ZOOM;

/**
 * Half-width (in normalized leg fraction) of the symmetric mist breath centered on each leg seam.
 * Total transition span is 2 * 0.021 = 4.2% of a leg (~0.64–0.95s across active music and idle drift).
 */
export const MANDELBROT_MIST_HALF_SPAN = 0.021;

/**
 * Curated boundary-hugging Mandelbrot landmarks aimed directly at high-detail spiral junctions,
 * cusps, filament arms, and a true Misiurewicz star point. Coordinates are pre-quantized to
 * exact IEEE-754 float32 centers so CPU pacing and GPU highp float32 evaluation agree identically.
 */
export const MANDELBROT_LANDMARKS: readonly MandelbrotLandmark[] = [
  {
    id: 'seahorse-junction',
    name: 'Seahorse Valley Junction',
    cx: Math.fround(-0.7462998),
    cy: Math.fround(0.1358549),
    minLogZoom: 3.65,
    maxLogZoom: 8.92,
    spinRadians: 1.05,
    initialAngle: 0.22,
  },
  {
    id: 'misiurewicz-star',
    name: 'Misiurewicz Star',
    cx: Math.fround(-0.10109636),
    cy: Math.fround(0.9562865),
    minLogZoom: 3.55,
    maxLogZoom: 8.88,
    spinRadians: -1.0,
    initialAngle: 0.12,
  },
  {
    id: 'elephant-cusp',
    name: 'Elephant Valley Cusp',
    cx: Math.fround(0.3038593),
    cy: Math.fround(0.0220865),
    minLogZoom: 3.6,
    maxLogZoom: 8.9,
    spinRadians: 0.98,
    initialAngle: -0.28,
  },
  {
    id: 'triple-spiral-arm',
    name: 'Triple Spiral Arm',
    cx: Math.fround(-0.16756014),
    cy: Math.fround(1.0413245),
    minLogZoom: 3.6,
    maxLogZoom: 8.86,
    spinRadians: -1.08,
    initialAngle: 0.38,
  },
];

function cosineBlend01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 0.5 - 0.5 * Math.cos(Math.PI * c);
}

export function createMandelbrotTourState(): MandelbrotTourState {
  const first = MANDELBROT_LANDMARKS[0];
  return {
    landmarkIndex: 0,
    centerX: first.cx,
    centerY: first.cy,
    zoom: Math.exp(first.minLogZoom),
    angle: first.initialAngle,
    mist: 0,
    legProgress: 0,
  };
}

/**
 * Computes incremental exponential dive progression (in legs/sec) driven smoothly by bass and energy.
 * Idle / Silent Drift stays meditative (~22.7s per landmark); music lifts gently (~15–19s per leg).
 */
export function computeMandelbrotDiveRate(
  bass: number,
  energy: number,
  reducedMotion: boolean,
): number {
  const baseLegsPerSec = reducedMotion ? 0.022 : 0.044;
  const audioLift = reducedMotion ? 0.22 : 0.50;
  return baseLegsPerSec * (1.0 + (bass * 0.65 + energy * 0.35) * audioLift);
}

/**
 * Writes constant-velocity exponential log-zoom (`zoom = exp(logZoom)`), continuous camera roll,
 * and a symmetric raised-cosine mist breath envelope for the single active landmark in-place.
 *
 * Strictly bounded inside the razor-sharp highp float32 envelope (viewport half-width >= 5e-5,
 * zoom <= 9,800) with zero dual-landmark alpha ghosting across leg transitions.
 */
export function writeMandelbrotTourState(
  out: MandelbrotTourState,
  totalProgress: number,
  bassPulse: number,
  midDrift: number,
): MandelbrotTourState {
  const count = MANDELBROT_LANDMARKS.length;
  const wrapped = ((totalProgress % count) + count) % count;
  const idx = Math.floor(wrapped) % count;
  const localT = wrapped - Math.floor(wrapped);

  const lm = MANDELBROT_LANDMARKS[idx];

  // Constant-velocity exponential dive across the entire leg
  const span = lm.maxLogZoom - lm.minLogZoom;
  const logZoomBase = lm.minLogZoom + span * localT;

  // Subtle bass breathing on dive magnification (tapered smoothly at leg seams)
  const edgeFade = Math.sin(Math.PI * localT);
  const logZoom = logZoomBase + bassPulse * 0.075 * edgeFade;
  const angle = lm.initialAngle + lm.spinRadians * localT + midDrift * 0.10 * edgeFade;

  // Brief optical mist breath peaking cleanly at 1.0 across the exact landmark seam
  let mist = 0;
  if (localT >= 1.0 - MANDELBROT_MIST_HALF_SPAN) {
    const u = (localT - (1.0 - MANDELBROT_MIST_HALF_SPAN)) / MANDELBROT_MIST_HALF_SPAN;
    mist = cosineBlend01(u);
  } else if (localT <= MANDELBROT_MIST_HALF_SPAN) {
    const u = localT / MANDELBROT_MIST_HALF_SPAN;
    mist = 1.0 - cosineBlend01(u);
  }

  out.landmarkIndex = idx;
  out.centerX = lm.cx;
  out.centerY = lm.cy;
  out.zoom = Math.min(MANDELBROT_MAX_SAFE_ZOOM, Math.exp(logZoom));
  out.angle = angle;
  out.mist = mist;
  out.legProgress = localT;
  return out;
}
