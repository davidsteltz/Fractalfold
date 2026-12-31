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
  landmarkAIndex: number;
  landmarkBIndex: number;
  centerAX: number;
  centerAY: number;
  zoomA: number;
  angleA: number;
  centerBX: number;
  centerBY: number;
  zoomB: number;
  angleB: number;
  /** 0.0 during pure dive, smoothly ramps 0 -> 1 over the final 38% overlapping optical dissolve. */
  blend: number;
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

/**
 * Fraction of each dive leg where the overlapping cross-fade into the next landmark begins.
 * Blending over the final 38% ensures the outgoing layer fades completely away well before
 * approaching float32 precision limits.
 */
export const MANDELBROT_HANDOFF_START = 0.62;

function cosineBlend01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 0.5 - 0.5 * Math.cos(Math.PI * c);
}

export function createMandelbrotTourState(): MandelbrotTourState {
  const first = MANDELBROT_LANDMARKS[0];
  const second = MANDELBROT_LANDMARKS[1];
  return {
    landmarkAIndex: 0,
    landmarkBIndex: 1,
    centerAX: first.cx,
    centerAY: first.cy,
    zoomA: Math.exp(first.minLogZoom),
    angleA: first.initialAngle,
    centerBX: second.cx,
    centerBY: second.cy,
    zoomB: Math.exp(second.minLogZoom),
    angleB: second.initialAngle,
    blend: 0,
    legProgress: 0,
  };
}

/**
 * Computes incremental exponential dive progression (in legs/sec) driven smoothly by bass and energy.
 * Idle / Silent Drift stays meditative (~23 seconds per landmark with ~8.6s silky optical dissolve).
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
 * Writes constant-velocity exponential log-zoom (`zoom = exp(logZoom)`) and continuous camera roll
 * for landmark A and incoming landmark B in-place.
 *
 * Both layers glide at matched exponential zoom velocity and angular roll rate across the final 38%
 * raised-cosine dissolve, staying strictly inside the razor-sharp highp float32 envelope
 * (viewport half-width >= 5e-5, zoom <= 9,800) with exact C1 continuity across leg seams.
 */
export function writeMandelbrotTourState(
  out: MandelbrotTourState,
  totalProgress: number,
  bassPulse: number,
  midDrift: number,
): MandelbrotTourState {
  const count = MANDELBROT_LANDMARKS.length;
  const wrapped = ((totalProgress % count) + count) % count;
  const idxA = Math.floor(wrapped) % count;
  const idxB = (idxA + 1) % count;
  const localT = wrapped - Math.floor(wrapped);

  const lmA = MANDELBROT_LANDMARKS[idxA];
  const lmB = MANDELBROT_LANDMARKS[idxB];

  // Constant-velocity exponential dive across the entire leg (zero slowdown or hitch at handoff)
  const spanA = lmA.maxLogZoom - lmA.minLogZoom;
  const logZoomBaseA = lmA.minLogZoom + spanA * localT;

  // Subtle bass breathing on dive magnification (tapered smoothly at leg seams for C1 continuity)
  const edgeFade = Math.sin(Math.PI * localT);
  const logZoomA = logZoomBaseA + bassPulse * 0.075 * edgeFade;
  const angleA = lmA.initialAngle + lmA.spinRadians * localT + midDrift * 0.10 * edgeFade;

  let blend = 0;
  let logZoomB = lmB.minLogZoom;
  let angleB = lmB.initialAngle;

  if (localT > MANDELBROT_HANDOFF_START) {
    const u = (localT - MANDELBROT_HANDOFF_START) / (1 - MANDELBROT_HANDOFF_START);
    blend = cosineBlend01(u);

    // Incoming landmark glides forward at its exact native exponential dive & roll velocity
    // so both magnification rate and camera spin are C1-continuous across the leg boundary
    const spanB = lmB.maxLogZoom - lmB.minLogZoom;
    const remaining = 1.0 - localT;
    logZoomB = lmB.minLogZoom - spanB * remaining;
    angleB = lmB.initialAngle - lmB.spinRadians * remaining;
  }

  out.landmarkAIndex = idxA;
  out.landmarkBIndex = idxB;
  out.centerAX = lmA.cx;
  out.centerAY = lmA.cy;
  out.zoomA = Math.min(MANDELBROT_MAX_SAFE_ZOOM, Math.exp(logZoomA));
  out.angleA = angleA;

  out.centerBX = lmB.cx;
  out.centerBY = lmB.cy;
  out.zoomB = Math.min(MANDELBROT_MAX_SAFE_ZOOM, Math.exp(logZoomB));
  out.angleB = angleB;

  out.blend = blend;
  out.legProgress = localT;
  return out;
}
