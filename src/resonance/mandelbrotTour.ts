export interface MandelbrotLandmark {
  id: 'seahorse-junction' | 'elephant-cusp' | 'triple-spiral-arm' | 'misiurewicz-star';
  name: string;
  cx: number;
  cy: number;
  /** Natural log of starting magnification (zoom = exp(logZoom)). */
  minLogZoom: number;
  /** Natural log of peak magnification before seamless handoff (well within double-single precision). */
  maxLogZoom: number;
  /** Gentle continuous camera roll drift (radians per leg). */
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
  /** 0.0 during pure dive, smoothly ramps 0 -> 1 during the overlapping cross-fade window into landmark B. */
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
 * Curated boundary-hugging Mandelbrot landmarks aimed directly at high-detail spiral junctions,
 * cusps, filament arms, and a true Misiurewicz star point so the viewport stays sculpted and
 * filament-rich across the entire exponential dive without blank interior or flat exterior wash.
 */
export const MANDELBROT_LANDMARKS: readonly MandelbrotLandmark[] = [
  {
    id: 'seahorse-junction',
    name: 'Seahorse Valley Junction',
    cx: -0.74629979948514,
    cy: 0.13585489731942,
    minLogZoom: 2.65,
    maxLogZoom: 12.2,
    spinRadians: 1.15,
    initialAngle: 0.22,
  },
  {
    id: 'misiurewicz-star',
    name: 'Misiurewicz Star',
    cx: -0.101096363845622,
    cy: 0.956286510809141,
    minLogZoom: 2.45,
    maxLogZoom: 12.15,
    spinRadians: -1.1,
    initialAngle: 0.12,
  },
  {
    id: 'elephant-cusp',
    name: 'Elephant Valley Cusp',
    cx: 0.303859296221454,
    cy: 0.022086498509371,
    minLogZoom: 2.6,
    maxLogZoom: 12.1,
    spinRadians: 1.05,
    initialAngle: -0.28,
  },
  {
    id: 'triple-spiral-arm',
    name: 'Triple Spiral Arm',
    cx: -0.167560138436644,
    cy: 1.041324457373382,
    minLogZoom: 2.55,
    maxLogZoom: 12.15,
    spinRadians: -1.2,
    initialAngle: 0.38,
  },
];

// Pre-split double-single landmark coordinates (zero allocations during RAF)
const LANDMARK_SPLIT = MANDELBROT_LANDMARKS.map((lm) => {
  const [hiX, loX] = splitDoubleSingle(lm.cx);
  const [hiY, loY] = splitDoubleSingle(lm.cy);
  return {hiX, loX, hiY, loY};
});

/** Fraction of each dive leg where the overlapping cross-fade into the next landmark begins. */
export const MANDELBROT_HANDOFF_START = 0.78;

function smootherstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * c * (c * (c * 6 - 15) + 10);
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
 * Computes incremental exponential dive progression (in legs/sec) driven smoothly by bass and energy.
 * Idle / Silent Drift stays meditative (~30 seconds per landmark dive) with gentle bass-driven breathing.
 */
export function computeMandelbrotDiveRate(
  bass: number,
  energy: number,
  reducedMotion: boolean,
): number {
  const baseLegsPerSec = reducedMotion ? 0.017 : 0.033;
  const audioLift = reducedMotion ? 0.24 : 0.55;
  return baseLegsPerSec * (1.0 + (bass * 0.65 + energy * 0.35) * audioLift);
}

/**
 * Writes smooth exponential log-zoom (`zoom = exp(logZoom)`, equivalent to `scale = exp(-t * rate)`)
 * and continuous camera roll drift for landmark A and incoming landmark B in-place.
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

  // Constant-velocity exponential dive across the primary segment, gliding smoothly through handoff
  const spanA = lmA.maxLogZoom - lmA.minLogZoom;
  const diveRatioA = localT / MANDELBROT_HANDOFF_START;
  const logZoomBaseA =
    localT < MANDELBROT_HANDOFF_START
      ? lmA.minLogZoom + spanA * diveRatioA
      : lmA.maxLogZoom + 0.55 * smootherstep01((localT - MANDELBROT_HANDOFF_START) / (1 - MANDELBROT_HANDOFF_START));

  // Subtle bass breathing on dive magnification (tapered smoothly at leg edges to preserve continuity)
  const edgeFade = Math.sin(Math.PI * localT);
  const logZoomA = logZoomBaseA + bassPulse * 0.09 * edgeFade;
  const angleA = lmA.initialAngle + lmA.spinRadians * localT + midDrift * 0.12 * edgeFade;

  let blend = 0;
  let logZoomB = lmB.minLogZoom;
  let angleB = lmB.initialAngle;

  if (localT > MANDELBROT_HANDOFF_START) {
    const u = (localT - MANDELBROT_HANDOFF_START) / (1 - MANDELBROT_HANDOFF_START);
    blend = smootherstep01(u);
    // Incoming landmark glides forward exponentially from a slightly wider orbital entry right into minLogZoom
    logZoomB = lmB.minLogZoom - 0.72 * (1.0 - blend);
    angleB = lmB.initialAngle - lmB.spinRadians * 0.10 * (1.0 - blend);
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
