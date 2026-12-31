import {MANDELBROT_MAX_SAFE_ZOOM} from './mandelbrotTour';
import type {
  AudioBands,
  LayerVisibility,
  MotionMode,
  ResonanceShaderId,
  VisualizerMotionProfile,
} from './types';

export const DEFAULT_LAYER_VISIBILITY: Readonly<LayerVisibility> = {
  field: true,
  ribbons: true,
  dust: true,
  lighting: true,
};

export interface MotionState {
  mode: MotionMode;
  /** Numeric GLSL mode selector: 0=tunnel, 1=dive, 2=spiral, 3=orbit, 4=plate */
  modeId: number;
  /** Continuous monotonic harmonic phase (radians) */
  phase: number;
  /** Continuous forward / dive / orbital travel progress */
  travel: number;
  /** Gentle lateral & vertical bend for tunnels and banking turns */
  curveOffsetX: number;
  curveOffsetY: number;
  /** Elastic trailing curve offset for Layer 3 ribbons (lags behind curveOffset) */
  ribbonLagX: number;
  ribbonLagY: number;
  /** Slow hypnotic rotation + banking lean (radians) */
  roll: number;
  /** Instantaneous angular roll & banking velocity (rad/sec) */
  rollVel: number;
  /** Elastic trailing roll angle for Layer 3 ribbons (radians) */
  ribbonRoll: number;
  /** Bounded magnification (clamped cleanly inside highp float32 limits for 2D dives) */
  zoom: number;
  /** Reciprocal scale (1 / zoom; >= 1 / MANDELBROT_MAX_SAFE_ZOOM) */
  scale: number;
  /** Scalar forward/drift velocity driving parallax, dust stretch, and ribbon lag */
  velocity: number;
  /** Exponentially smoothed audio envelopes shared across all 5 layers */
  bass: number;
  mid: number;
  treble: number;
  energy: number;
  beat: number;
  /** Sweeping Layer 5 directional key light vector (unit-length) */
  lightDirX: number;
  lightDirY: number;
  lightDirZ: number;
  /** Resolved per-frame layer weights (preset curated profile × user toggles) */
  wField: number;
  wFractals: number;
  wRibbons: number;
  wDust: number;
  wLighting: number;
  /** Resolved parallax multipliers (Field 0.2–0.3x, Ribbons 1.1–1.2x, Dust 1.35–1.6x) */
  parallaxField: number;
  parallaxRibbons: number;
  parallaxDust: number;
}

export function getMotionModeId(mode: MotionMode): number {
  switch (mode) {
    case 'tunnel':
      return 0;
    case 'dive':
      return 1;
    case 'spiral':
      return 2;
    case 'orbit':
      return 3;
    case 'plate':
      return 4;
  }
}

/**
 * Curated 5-layer motion & weight profiles for every Resonance Chamber preset.
 * Future visualizers plug directly into the 5-layer system by supplying a Fractal
 * fragment shader plus an entry here.
 */
export const VISUALIZER_MOTION_PROFILES: Record<ResonanceShaderId, VisualizerMotionProfile> = {
  chladni: {
    mode: 'plate',
    baseSpeed: 0.28,
    curveAmp: [0.04, 0.03],
    curveFreq: [0.18, 0.14],
    rollSpeed: 0.04,
    bankStrength: 0.08,
    ribbonLag: 3.4,
    // Crisp, stage-clean plate defaults with subtle atmospheric grounding
    layers: {field: 0.22, fractals: 1.0, ribbons: 0.14, dust: 0.16, lighting: 0.52},
    parallax: {field: 0.20, ribbons: 1.10, dust: 1.35},
  },
  apollonian: {
    mode: 'spiral',
    baseSpeed: 0.48,
    curveAmp: [0.10, 0.08],
    curveFreq: [0.22, 0.18],
    rollSpeed: 0.09,
    bankStrength: 0.18,
    ribbonLag: 2.9,
    layers: {field: 0.34, fractals: 1.0, ribbons: 0.52, dust: 0.44, lighting: 0.62},
    parallax: {field: 0.24, ribbons: 1.14, dust: 1.44},
  },
  nova: {
    mode: 'spiral',
    baseSpeed: 0.52,
    curveAmp: [0.12, 0.09],
    curveFreq: [0.24, 0.19],
    rollSpeed: -0.095,
    bankStrength: 0.20,
    ribbonLag: 2.8,
    layers: {field: 0.38, fractals: 1.0, ribbons: 0.56, dust: 0.50, lighting: 0.66},
    parallax: {field: 0.25, ribbons: 1.16, dust: 1.48},
  },
  mandelbulb: {
    mode: 'orbit',
    baseSpeed: 0.44,
    curveAmp: [0.14, 0.10],
    curveFreq: [0.20, 0.16],
    rollSpeed: 0.055,
    bankStrength: 0.16,
    ribbonLag: 3.0,
    layers: {field: 0.46, fractals: 1.0, ribbons: 0.36, dust: 0.50, lighting: 0.72},
    parallax: {field: 0.28, ribbons: 1.12, dust: 1.42},
  },
  menger: {
    mode: 'tunnel',
    baseSpeed: 0.72,
    curveAmp: [0.22, 0.14],
    curveFreq: [0.22, 0.18],
    rollSpeed: 0.04,
    bankStrength: 0.26,
    ribbonLag: 2.7,
    layers: {field: 0.40, fractals: 1.0, ribbons: 0.34, dust: 0.48, lighting: 0.68},
    parallax: {field: 0.24, ribbons: 1.12, dust: 1.44},
  },
  kaliset: {
    mode: 'spiral',
    baseSpeed: 0.56,
    curveAmp: [0.14, 0.11],
    curveFreq: [0.23, 0.19],
    rollSpeed: 0.085,
    bankStrength: 0.22,
    ribbonLag: 2.8,
    layers: {field: 0.42, fractals: 1.0, ribbons: 0.46, dust: 0.54, lighting: 0.70},
    parallax: {field: 0.26, ribbons: 1.15, dust: 1.46},
  },
  mandelbox: {
    mode: 'orbit',
    baseSpeed: 0.46,
    curveAmp: [0.16, 0.10],
    curveFreq: [0.19, 0.15],
    rollSpeed: 0.045,
    bankStrength: 0.18,
    ribbonLag: 3.0,
    layers: {field: 0.44, fractals: 1.0, ribbons: 0.36, dust: 0.50, lighting: 0.74},
    parallax: {field: 0.26, ribbons: 1.12, dust: 1.42},
  },
  'kifs-cathedral': {
    mode: 'orbit',
    baseSpeed: 0.48,
    curveAmp: [0.15, 0.12],
    curveFreq: [0.21, 0.17],
    rollSpeed: -0.05,
    bankStrength: 0.18,
    ribbonLag: 2.9,
    layers: {field: 0.46, fractals: 1.0, ribbons: 0.44, dust: 0.54, lighting: 0.76},
    parallax: {field: 0.26, ribbons: 1.14, dust: 1.45},
  },
  'apollonian-spheres': {
    mode: 'orbit',
    baseSpeed: 0.50,
    curveAmp: [0.18, 0.12],
    curveFreq: [0.20, 0.16],
    rollSpeed: 0.06,
    bankStrength: 0.18,
    ribbonLag: 2.9,
    layers: {field: 0.54, fractals: 1.0, ribbons: 0.42, dust: 0.56, lighting: 0.74},
    parallax: {field: 0.28, ribbons: 1.14, dust: 1.46},
  },
  'gyroid-tunnel': {
    mode: 'tunnel',
    baseSpeed: 0.92,
    curveAmp: [0.42, 0.28],
    curveFreq: [0.24, 0.20],
    rollSpeed: 0.05,
    bankStrength: 0.38,
    ribbonLag: 2.5,
    layers: {field: 0.42, fractals: 1.0, ribbons: 0.48, dust: 0.62, lighting: 0.74},
    parallax: {field: 0.24, ribbons: 1.15, dust: 1.50},
  },
  'schwarz-p-tunnel': {
    mode: 'tunnel',
    baseSpeed: 0.86,
    curveAmp: [0.38, 0.26],
    curveFreq: [0.22, 0.19],
    rollSpeed: -0.045,
    bankStrength: 0.34,
    ribbonLag: 2.6,
    layers: {field: 0.45, fractals: 1.0, ribbons: 0.42, dust: 0.58, lighting: 0.78},
    parallax: {field: 0.25, ribbons: 1.14, dust: 1.48},
  },
  'brass-astrolabe': {
    mode: 'orbit',
    baseSpeed: 0.64,
    curveAmp: [0.16, 0.12],
    curveFreq: [0.18, 0.15],
    rollSpeed: 0.065,
    bankStrength: 0.20,
    ribbonLag: 2.9,
    layers: {field: 0.60, fractals: 1.0, ribbons: 0.48, dust: 0.54, lighting: 0.72},
    parallax: {field: 0.30, ribbons: 1.15, dust: 1.44},
  },
  'kaleido-torus': {
    mode: 'tunnel',
    baseSpeed: 1.18,
    curveAmp: [0.46, 0.32],
    curveFreq: [0.26, 0.21],
    rollSpeed: 0.075,
    bankStrength: 0.44,
    ribbonLag: 2.35,
    layers: {field: 0.38, fractals: 1.0, ribbons: 0.56, dust: 0.68, lighting: 0.76},
    parallax: {field: 0.22, ribbons: 1.18, dust: 1.56},
  },
  'mandelbrot-dive': {
    mode: 'dive',
    baseSpeed: 0.68,
    curveAmp: [0.14, 0.10],
    curveFreq: [0.21, 0.17],
    rollSpeed: 0.08,
    bankStrength: 0.22,
    ribbonLag: 2.6,
    layers: {field: 0.38, fractals: 1.0, ribbons: 0.76, dust: 0.78, lighting: 0.76},
    parallax: {field: 0.24, ribbons: 1.16, dust: 1.52},
  },
};

export function getVisualizerMotionProfile(shaderId: ResonanceShaderId): VisualizerMotionProfile {
  return VISUALIZER_MOTION_PROFILES[shaderId];
}

export function createMotionState(shaderId: ResonanceShaderId): MotionState {
  const profile = getVisualizerMotionProfile(shaderId);
  return {
    mode: profile.mode,
    modeId: getMotionModeId(profile.mode),
    phase: 0,
    travel: 0,
    curveOffsetX: 0,
    curveOffsetY: 0,
    ribbonLagX: 0,
    ribbonLagY: 0,
    roll: 0,
    rollVel: 0,
    ribbonRoll: 0,
    zoom: 1.0,
    scale: 1.0,
    velocity: profile.baseSpeed,
    bass: 0.2,
    mid: 0.18,
    treble: 0.14,
    energy: 0.18,
    beat: 0,
    lightDirX: 0.62,
    lightDirY: 0.48,
    lightDirZ: 0.62,
    wField: profile.layers.field,
    wFractals: profile.layers.fractals,
    wRibbons: profile.layers.ribbons,
    wDust: profile.layers.dust,
    wLighting: profile.layers.lighting,
    parallaxField: profile.parallax.field,
    parallaxRibbons: profile.parallax.ribbons,
    parallaxDust: profile.parallax.dust,
  };
}

function expAlpha(dt: number, rate: number): number {
  return 1.0 - Math.exp(-Math.max(0.0001, dt) * rate);
}

/**
 * Steps the Shared Motion Conductor in-place (zero allocations, zero React re-renders).
 * Drives all 5 visualizer layers from a single continuous physics state synchronized with
 * exponentially smoothed audio envelopes and graceful idle motion.
 */
export function stepMotionConductor(
  state: MotionState,
  dt: number,
  bands: AudioBands,
  shaderId: ResonanceShaderId,
  visibility: LayerVisibility,
  reducedMotion: boolean,
  diveZoomOverride?: number,
): MotionState {
  const clampedDt = Math.min(0.08, Math.max(0.001, dt));
  const profile = getVisualizerMotionProfile(shaderId);
  const motionScale = reducedMotion ? 0.45 : 1.0;

  state.mode = profile.mode;
  state.modeId = getMotionModeId(profile.mode);

  // Exponentially smoothed audio envelopes (snappier attack, fluid musical release)
  const attackRate = reducedMotion ? 5.0 : 9.5;
  const releaseRate = reducedMotion ? 2.4 : 4.2;

  const targetBass = Math.max(0, Math.min(1, bands.bass));
  const targetMid = Math.max(0, Math.min(1, bands.mid));
  const targetTreble = Math.max(0, Math.min(1, bands.high));
  const targetEnergy = Math.max(0, Math.min(1, bands.energy));
  const targetBeat = Math.max(0, Math.min(1, bands.beat));

  state.bass += (targetBass - state.bass) * expAlpha(clampedDt, targetBass > state.bass ? attackRate : releaseRate);
  state.mid += (targetMid - state.mid) * expAlpha(clampedDt, targetMid > state.mid ? attackRate * 0.9 : releaseRate);
  state.treble += (targetTreble - state.treble) * expAlpha(clampedDt, targetTreble > state.treble ? attackRate * 1.15 : releaseRate * 1.1);
  state.energy += (targetEnergy - state.energy) * expAlpha(clampedDt, 3.8);
  state.beat += (targetBeat - state.beat) * expAlpha(clampedDt, targetBeat > state.beat ? 16.0 : 5.5);

  // Unified forward/dive velocity (smoothly paced at idle, lifts naturally with bass & beat)
  const targetVel =
    profile.baseSpeed *
    motionScale *
    (1.0 + state.bass * 0.36 + state.energy * 0.20 + state.beat * 0.24);
  state.velocity += (targetVel - state.velocity) * expAlpha(clampedDt, 4.5);

  state.travel += state.velocity * clampedDt;
  state.phase += (0.42 + state.velocity * 0.48) * clampedDt;

  // Cohesive lateral/vertical curve offset and analytical curve slope for banking lean
  const [ampX, ampY] = profile.curveAmp;
  const [freqX, freqY] = profile.curveFreq;
  const targetCurveX = ampX * Math.sin(state.travel * freqX);
  const targetCurveY = ampY * Math.cos(state.travel * freqY);
  const curveLerp = expAlpha(clampedDt, 5.2);
  state.curveOffsetX += (targetCurveX - state.curveOffsetX) * curveLerp;
  state.curveOffsetY += (targetCurveY - state.curveOffsetY) * curveLerp;

  // Banking derivative: leaning naturally into tunnel & spiral turns
  const curveSlopeX = ampX * freqX * Math.cos(state.travel * freqX);
  const bankTarget = -curveSlopeX * profile.bankStrength * 2.2;
  const baseRollRate =
    (profile.rollSpeed + (state.mid - 0.2) * 0.09 * Math.sign(profile.rollSpeed || 1)) *
    motionScale;
  const prevRoll = state.roll;
  const nextRoll = prevRoll + baseRollRate * clampedDt;
  const bankedRoll = nextRoll + (bankTarget - Math.sin(prevRoll) * 0.08) * expAlpha(clampedDt, 2.2);
  const rawRollVel = (bankedRoll - prevRoll) / clampedDt;
  state.roll = bankedRoll;
  state.rollVel += (rawRollVel - state.rollVel) * expAlpha(clampedDt, 6.0);

  // Layer 3 Ribbons elastic trailing lag (soft spring following curveOffset & roll)
  const lagAlpha = expAlpha(clampedDt, profile.ribbonLag);
  state.ribbonLagX += (state.curveOffsetX - state.ribbonLagX) * lagAlpha;
  state.ribbonLagY += (state.curveOffsetY - state.ribbonLagY) * lagAlpha;
  state.ribbonRoll += (state.roll - state.ribbonRoll) * expAlpha(clampedDt, profile.ribbonLag * 0.85);

  // Bounded zoom / scale (strictly inside highp float32 envelope for 2D dives)
  if (profile.mode === 'dive' && typeof diveZoomOverride === 'number' && isFinite(diveZoomOverride)) {
    const safeZoom = Math.max(0.25, Math.min(MANDELBROT_MAX_SAFE_ZOOM, diveZoomOverride));
    state.zoom = safeZoom;
    state.scale = 1.0 / safeZoom;
  } else {
    const targetZoom = 1.0 + state.bass * 0.09 + state.beat * 0.04;
    state.zoom += (targetZoom - state.zoom) * expAlpha(clampedDt, 5.0);
    state.scale = 1.0 / Math.max(0.25, state.zoom);
  }

  // Layer 5 Sweeping directional key light synchronized with curveOffset, roll, bass, and treble
  const lightAngle = state.phase * 0.28 + state.roll * 0.55 + state.curveOffsetX * 1.15;
  const lx = 0.68 * Math.cos(lightAngle) + state.curveOffsetX * 0.45;
  const ly = 0.42 + 0.28 * Math.sin(lightAngle) + state.curveOffsetY * 0.45 + state.treble * 0.14;
  const lz = 0.52 + state.bass * 0.14;
  const lLen = Math.hypot(lx, ly, lz) || 1.0;
  state.lightDirX = lx / lLen;
  state.lightDirY = ly / lLen;
  state.lightDirZ = lz / lLen;

  // Smoothly blend layer weights on preset switch or layer toggle so transitions never pop
  const wAlpha = expAlpha(clampedDt, 7.5);
  const tgtField = visibility.field ? profile.layers.field : 0.0;
  const tgtRibbons = visibility.ribbons ? profile.layers.ribbons : 0.0;
  const tgtDust = visibility.dust ? profile.layers.dust : 0.0;
  const tgtLighting = visibility.lighting ? profile.layers.lighting : 0.0;

  state.wField += (tgtField - state.wField) * wAlpha;
  state.wFractals = profile.layers.fractals;
  state.wRibbons += (tgtRibbons - state.wRibbons) * wAlpha;
  state.wDust += (tgtDust - state.wDust) * wAlpha;
  state.wLighting += (tgtLighting - state.wLighting) * wAlpha;

  state.parallaxField += (profile.parallax.field - state.parallaxField) * wAlpha;
  state.parallaxRibbons += (profile.parallax.ribbons - state.parallaxRibbons) * wAlpha;
  state.parallaxDust += (profile.parallax.dust - state.parallaxDust) * wAlpha;

  return state;
}
