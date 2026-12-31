export interface MandelbrotLandmark {
  id: 'seahorse-junction' | 'misiurewicz-star' | 'elephant-cusp' | 'triple-spiral-arm';
  name: string;
  /** High-precision decimal coordinate strings (resolved with 224-bit BigInt fixed-point arithmetic). */
  cxDecimal: string;
  cyDecimal: string;
  /** Pre-rounded float64 summary for diagnostics/inspector only (perturbation uses cxDecimal/cyDecimal). */
  cx: number;
  cy: number;
  /** Natural log of starting magnification at legProgress = 0 (zoom = exp(logZoom)). */
  minLogZoom: number;
  /**
   * Natural log of peak magnification at legProgress = 1 (deep perturbation zoom up to ~10^16x-10^17x).
   */
  maxLogZoom: number;
  /** Gentle continuous camera roll drift (radians per leg). */
  spinRadians: number;
  /** Initial framing orientation (radians). */
  initialAngle: number;
}

export interface MandelbrotTourState {
  landmarkIndex: number;
  landmarkId: MandelbrotLandmark['id'];
  centerX: number;
  centerY: number;
  zoom: number;
  /** Exact reciprocal magnification passed to the perturbation delta recurrence (1 / zoom). */
  scale: number;
  angle: number;
  /**
   * 0.0 during pure dive; smoothly rises 0 -> 1 -> 0 across the brief atmospheric mist breath
   * straddling each landmark seam (~0.65-0.9s total transition, zero double-exposure blending).
   */
  mist: number;
  /** Normalized progress within current leg [0..1). */
  legProgress: number;
}

/**
 * Deep perturbation zoom ceiling (~10^17x magnification, viewport half-width >= 5e-18),
 * keeping GPU delta perturbations comfortably inside normal IEEE-754 binary32 precision.
 */
export const MANDELBROT_MAX_SAFE_ZOOM = 1e17;

/** Minimum guaranteed viewport half-width in complex-plane units (0.5 / MANDELBROT_MAX_SAFE_ZOOM). */
export const MANDELBROT_MIN_HALF_WIDTH = 0.5 / MANDELBROT_MAX_SAFE_ZOOM;

/** Minimum GPU perturbation scale uniform (1 / MANDELBROT_MAX_SAFE_ZOOM). */
export const MANDELBROT_MIN_SCALE = 1 / MANDELBROT_MAX_SAFE_ZOOM;

/**
 * Half-width (in normalized leg fraction) of the symmetric mist breath centered on each leg seam.
 * Paired with deep-leg pacing, total seam breath spans ~0.7-0.9s across idle and musical motion.
 */
export const MANDELBROT_MIST_HALF_SPAN = 0.0052;

/**
 * Curated ultra-deep Mandelbrot landmarks verified with 224-bit BigInt reference orbits
 * (zero premature reference escape through >= 1,385+ steps, rich analytic DE filaments from 25x to 10^17x).
 */
export const MANDELBROT_LANDMARKS: readonly MandelbrotLandmark[] = [
  {
    id: 'seahorse-junction',
    name: 'Seahorse Valley Junction',
    cxDecimal: '-0.74409638157644497002094214444060644558017699574781620296649003412',
    cyDecimal: '0.108641388396312619860566200499553112693969835267409614295271648367',
    cx: -0.744096381576445,
    cy: 0.10864138839631262,
    minLogZoom: 3.35,
    maxLogZoom: 38.68, // ~6.3e16x
    spinRadians: 3.6,
    initialAngle: 0.22,
  },
  {
    id: 'misiurewicz-star',
    name: 'Misiurewicz Star',
    cxDecimal: '-1.77319911829247418675958491252711702541661907677119423058510722017',
    cyDecimal: '0.004934552785252116512003307045901951266168609963377930262572914335',
    cx: -1.7731991182924742,
    cy: 0.0049345527852521165,
    minLogZoom: 3.25,
    maxLogZoom: 38.45, // ~5.0e16x
    spinRadians: -3.4,
    initialAngle: 0.14,
  },
  {
    id: 'elephant-cusp',
    name: 'Elephant Valley Cusp',
    cxDecimal: '0.283390409371692230239966629377803871009609566079158271087604',
    cyDecimal: '0.012852598280597537634386037469341288779391974557869031702170',
    cx: 0.28339040937169223,
    cy: 0.012852598280597538,
    minLogZoom: 3.3,
    maxLogZoom: 38.6, // ~5.8e16x
    spinRadians: 3.5,
    initialAngle: -0.28,
  },
  {
    id: 'triple-spiral-arm',
    name: 'Triple Spiral Arm',
    cxDecimal: '-0.15450750640449980493728396986349038283984408527233423415987',
    cyDecimal: '1.029393987613221998327343035051294436442879869663738890595936',
    cx: -0.1545075064044998,
    cy: 1.029393987613222,
    minLogZoom: 3.3,
    maxLogZoom: 38.85, // ~7.4e16x
    spinRadians: -3.7,
    initialAngle: 0.38,
  },
];

function cosineBlend01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 0.5 - 0.5 * Math.cos(Math.PI * c);
}

export function createMandelbrotTourState(): MandelbrotTourState {
  const first = MANDELBROT_LANDMARKS[0];
  const initialZoom = Math.exp(first.minLogZoom);
  return {
    landmarkIndex: 0,
    landmarkId: first.id,
    centerX: first.cx,
    centerY: first.cy,
    zoom: initialZoom,
    scale: 1.0 / initialZoom,
    angle: first.initialAngle,
    mist: 0,
    legProgress: 0,
  };
}

/**
 * Computes incremental exponential dive progression (in legs/sec) driven smoothly by bass and energy.
 * Over the ~35.3 log-unit span (~10^16.8x zoom), silent drift advances ~0.36 log-units/s
 * (~98s per deep dive leg) and musical energy lifts smoothly into ~65-80s per leg.
 */
export function computeMandelbrotDiveRate(
  bass: number,
  energy: number,
  reducedMotion: boolean,
  beat = 0,
): number {
  const baseLegsPerSec = reducedMotion ? 0.0052 : 0.0102;
  const audioLift = reducedMotion ? 0.28 : 0.72;
  return baseLegsPerSec * (1.0 + (bass * 0.55 + energy * 0.30 + beat * 0.45) * audioLift);
}

/**
 * Writes constant-velocity exponential log-zoom (`scale = exp(-logZoom)`), continuous camera roll,
 * and a symmetric raised-cosine mist breath envelope for the single active landmark in-place.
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

  const span = lm.maxLogZoom - lm.minLogZoom;
  const logZoomBase = lm.minLogZoom + span * localT;

  const edgeFade = Math.sin(Math.PI * localT);
  const logZoom = logZoomBase + bassPulse * 0.16 * edgeFade;
  const angle = lm.initialAngle + lm.spinRadians * localT + midDrift * 0.22 * edgeFade;

  let mist = 0;
  if (localT >= 1.0 - MANDELBROT_MIST_HALF_SPAN) {
    const u = (localT - (1.0 - MANDELBROT_MIST_HALF_SPAN)) / MANDELBROT_MIST_HALF_SPAN;
    mist = cosineBlend01(u);
  } else if (localT <= MANDELBROT_MIST_HALF_SPAN) {
    const u = localT / MANDELBROT_MIST_HALF_SPAN;
    mist = 1.0 - cosineBlend01(u);
  }

  const clampedZoom = Math.min(MANDELBROT_MAX_SAFE_ZOOM, Math.exp(logZoom));
  out.landmarkIndex = idx;
  out.landmarkId = lm.id;
  out.centerX = lm.cx;
  out.centerY = lm.cy;
  out.zoom = clampedZoom;
  out.scale = Math.exp(-Math.min(Math.log(MANDELBROT_MAX_SAFE_ZOOM), logZoom));
  out.angle = angle;
  out.mist = mist;
  out.legProgress = localT;
  return out;
}
