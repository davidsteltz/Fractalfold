export interface MandelbrotLandmark {
  id: 'seahorse-valley' | 'elephant-valley' | 'triple-spiral' | 'minibrot-satellite';
  name: string;
  cx: number;
  cy: number;
  /** Natural log of starting magnification (zoom = exp(logZoom)). */
  minLogZoom: number;
  /** Natural log of peak magnification before seamless handoff (well within double-single precision). */
  maxLogZoom: number;
  /** Slow graceful orbital rotation speed (rad per leg). */
  spinRadians: number;
  /** Initial framing orientation (radians). */
  initialAngle: number;
}

export interface MandelbrotTourState {
  landmarkAIndex: number;
  landmarkBIndex: number;
  centerAHiX: number;
  centerAHiY: number;
  centerALoX: number;
  centerALoY: number;
  zoomA: number;
  angleA: number;
  centerBHiX: number;
  centerBHiY: number;
  centerBLoX: number;
  centerBLoY: number;
  zoomB: number;
  angleB: number;
  /** 0.0 during pure dive, smoothly ramps 0 -> 1 during the transition window into landmark B. */
  blend: number;
  /** Normalized progress within current leg [0..1). */
  legProgress: number;
}

/**
 * Splits a JavaScript float64 coordinate into an emulated double-single pair [hi, lo]
 * (each representable in IEEE-754 float32) giving ~48 bits of mantissa precision in GLSL.
 */
export function splitDoubleSingle(value: number): [number, number] {
  const hi = Math.fround(value);
  const lo = Math.fround(value - hi);
  return [hi, lo];
}

/**
 * Curated Mandelbrot deep-zoom landmarks positioned directly on intricate boundary spirals
 * so continuous dives stay rich in structure from wide framing down to ~10^6 magnification.
 */
export const MANDELBROT_LANDMARKS: readonly MandelbrotLandmark[] = [
  {
    id: 'seahorse-valley',
    name: 'Seahorse Valley',
    cx: -0.746024025053405,
    cy: 0.136374516420206,
    minLogZoom: 0.45,
    maxLogZoom: 12.4,
    spinRadians: 1.45,
    initialAngle: 0.18,
  },
  {
    id: 'elephant-valley',
    name: 'Elephant Valley',
    cx: 0.285260300324384,
    cy: -0.012049310637445,
    minLogZoom: 0.45,
    maxLogZoom: 12.3,
    spinRadians: -1.3,
    initialAngle: -0.24,
  },
  {
    id: 'triple-spiral',
    name: 'Triple Spiral',
    cx: -0.06146259121892,
    cy: 0.666998701580232,
    minLogZoom: 0.45,
    maxLogZoom: 12.35,
    spinRadians: 1.55,
    initialAngle: 0.42,
  },
  {
    id: 'minibrot-satellite',
    name: 'Mini-Brot Satellite',
    cx: -1.748566438993486,
    cy: -0.000715286599553,
    minLogZoom: 0.45,
    maxLogZoom: 12.45,
    spinRadians: -1.2,
    initialAngle: 0.05,
  },
];

// Pre-split double-single landmark coordinates (zero allocations during RAF)
const LANDMARK_SPLIT = MANDELBROT_LANDMARKS.map((lm) => {
  const [hiX, loX] = splitDoubleSingle(lm.cx);
  const [hiY, loY] = splitDoubleSingle(lm.cy);
  return {hiX, loX, hiY, loY};
});

/** Fraction of each dive leg where the seamless cross-fade into the next landmark begins. */
export const MANDELBROT_HANDOFF_START = 0.80;

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export function createMandelbrotTourState(): MandelbrotTourState {
  const first = MANDELBROT_LANDMARKS[0];
  const second = MANDELBROT_LANDMARKS[1];
  const sA = LANDMARK_SPLIT[0];
  const sB = LANDMARK_SPLIT[1];
  return {
    landmarkAIndex: 0,
    landmarkBIndex: 1,
    centerAHiX: sA.hiX,
    centerAHiY: sA.hiY,
    centerALoX: sA.loX,
    centerALoY: sA.loY,
    zoomA: Math.exp(first.minLogZoom),
    angleA: first.initialAngle,
    centerBHiX: sB.hiX,
    centerBHiY: sB.hiY,
    centerBLoX: sB.loX,
    centerBLoY: sB.loY,
    zoomB: Math.exp(second.minLogZoom),
    angleB: second.initialAngle,
    blend: 0,
    legProgress: 0,
  };
}

/**
 * Computes incremental dive leg progression (in legs/sec) driven gently by bass and overall energy.
 * Idle / Silent Drift stays meditative (~28 seconds per landmark dive); musical bass breathes cadence.
 */
export function computeMandelbrotDiveRate(
  bass: number,
  energy: number,
  reducedMotion: boolean,
): number {
  const baseLegsPerSec = reducedMotion ? 0.018 : 0.036;
  const audioLift = reducedMotion ? 0.28 : 0.65;
  return baseLegsPerSec * (1.0 + (bass * 0.68 + energy * 0.32) * audioLift);
}

/**
 * Writes continuous, C1-seamless tour framing for landmark A and incoming landmark B in-place.
 * At legProgress -> 1.0, blend reaches 1.0 and landmark B sits precisely at its minLogZoom
 * & initialAngle, matching legProgress = 0.0 of the subsequent leg with zero pop or jump.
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
  const splitA = LANDMARK_SPLIT[idxA];
  const splitB = LANDMARK_SPLIT[idxB];

  // Primary landmark dives exponentially across the full leg, easing softly at handoff
  const easedDiveA =
    localT < MANDELBROT_HANDOFF_START
      ? localT / MANDELBROT_HANDOFF_START
      : 1.0 + 0.06 * smoothstep01((localT - MANDELBROT_HANDOFF_START) / (1 - MANDELBROT_HANDOFF_START));
  const clampedDiveA = Math.min(1.06, easedDiveA);

  // Subtle musical breathing on zoom scale (tapered out cleanly at leg boundaries for continuity)
  const edgeFade = Math.sin(Math.PI * localT);
  const logPulse = bassPulse * 0.14 * edgeFade;

  const logZoomA =
    lmA.minLogZoom + (lmA.maxLogZoom - lmA.minLogZoom) * Math.min(1.0, clampedDiveA) + logPulse;
  const angleA = lmA.initialAngle + lmA.spinRadians * localT + midDrift * 0.16 * edgeFade;

  let blend = 0;
  let logZoomB = lmB.minLogZoom;
  let angleB = lmB.initialAngle;

  if (localT > MANDELBROT_HANDOFF_START) {
    const u = (localT - MANDELBROT_HANDOFF_START) / (1 - MANDELBROT_HANDOFF_START);
    blend = smoothstep01(u);
    // Incoming landmark glides in from wide orbital perspective right into its exact minLogZoom at u = 1
    logZoomB = lmB.minLogZoom - 0.85 * (1.0 - blend);
    angleB = lmB.initialAngle - lmB.spinRadians * 0.12 * (1.0 - blend);
  }

  out.landmarkAIndex = idxA;
  out.landmarkBIndex = idxB;
  out.centerAHiX = splitA.hiX;
  out.centerAHiY = splitA.hiY;
  out.centerALoX = splitA.loX;
  out.centerALoY = splitA.loY;
  out.zoomA = Math.exp(logZoomA);
  out.angleA = angleA;

  out.centerBHiX = splitB.hiX;
  out.centerBHiY = splitB.hiY;
  out.centerBLoX = splitB.loX;
  out.centerBLoY = splitB.loY;
  out.zoomB = Math.exp(logZoomB);
  out.angleB = angleB;

  out.blend = blend;
  out.legProgress = localT;
  return out;
}
