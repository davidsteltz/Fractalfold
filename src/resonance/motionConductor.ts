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

/**
 * Tunable drop detector & physics constants for the Shared Motion Conductor.
 * Configured for commanding swell on attack and sovereign silky decay on release.
 */
export interface ConductorDropConfig {
  /** Master multiplier for drop headroom expansion (default: 1.0) */
  dropIntensity: number;
  /** Attack rate for drop envelope rise (1/s, commanding swell ~55-85 ms) */
  attackRate: number;
  /** Release decay rate for drop envelope silk settle (1/s, ~700-1100 ms) */
  releaseDecay: number;
  /** Soft baseline-contrast ratio required to initiate drop expansion (0.0 to 1.0) */
  dropThreshold: number;
  /** Refractory cooldown period (seconds) preventing rapid hi-hat/snare re-triggers */
  refractoryCooldown: number;
  /** Rolling baseline adaptation speed (1/s, slow 2-3s musical average) */
  baselineAdaptRate: number;
  /** Maximum velocity cap on second-order spring acceleration */
  maxSpringVelocity: number;
}

export const DEFAULT_DROP_CONFIG: Readonly<ConductorDropConfig> = {
  dropIntensity: 1.0,
  attackRate: 28.0,
  releaseDecay: 2.1,
  dropThreshold: 0.38,
  refractoryCooldown: 0.48,
  baselineAdaptRate: 0.55,
  maxSpringVelocity: 4.8,
};

/**
 * Non-linear dynamic expansion with soft-knee headroom:
 * Keeps quiet ambient passages (input <= 0.36) calm, restrained, and architectural,
 * while expanding genuine musical crests and drops with wider dynamic headroom (up to 1.45–1.65x).
 */
export function expandDynamicHeadroom(
  normalizedVal: number,
  dropSurge: number,
  knee = 0.36,
): number {
  const v = Math.max(0, normalizedVal);
  if (v <= knee) {
    // Quiet ambient floor: linear-to-sublinear, calm and poised
    return v * 0.94;
  }
  const over = v - knee;
  const normalizedOver = over / Math.max(0.001, 1.0 - knee);
  // Parabolic soft-knee widening with headroom unlocked by genuine drops
  const headroomMultiplier = 1.0 + normalizedOver * (0.34 + 0.46 * dropSurge);
  return knee * 0.94 + over * headroomMultiplier;
}

export interface MotionState {
  mode: MotionMode;
  /** Numeric GLSL mode selector: 0=tunnel, 1=dive, 2=spiral, 3=orbit, 4=plate, 5=canopy, 6=honmoon, 7=hearth, 8=vesperine, 9=mizan */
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
  /** Second-order spring/inertia state for velocity, curveOffset, and roll banking (zero allocations) */
  velocityVel: number;
  curveVelX: number;
  curveVelY: number;
  rollAccum: number;
  rollBank: number;
  rollBankVel: number;
  /** Second-order viscously damped camera/motion physics envelopes */
  bass: number;
  lowMid: number;
  highMid: number;
  mid: number;
  treble: number;
  energy: number;
  beat: number;
  /** Responsive musical envelopes sent to shader uniforms (zero 1-frame snap, high beat/transient fidelity) */
  visBass: number;
  visLowMid: number;
  visHighMid: number;
  visMid: number;
  visTreble: number;
  visEnergy: number;
  visBeat: number;
  /** Stage-2 viscous envelopes before soft-knee dynamic expansion */
  rawVisBass: number;
  rawVisLowMid: number;
  rawVisHighMid: number;
  rawVisMid: number;
  rawVisTreble: number;
  rawVisEnergy: number;
  rawVisBeat: number;
  /** Internal stage-1 pre-filter buffers for second-order damping (zero allocations) */
  bassPre: number;
  lowMidPre: number;
  highMidPre: number;
  midPre: number;
  treblePre: number;
  energyPre: number;
  beatPre: number;
  visBassPre: number;
  visLowMidPre: number;
  visHighMidPre: number;
  visMidPre: number;
  visTreblePre: number;
  visEnergyPre: number;
  visBeatPre: number;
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
  /** Rolling-baseline drop detector state (anti-spazz gate) */
  dropShortEnergy: number;
  dropShortEnergyPre: number;
  dropLongBaseline: number;
  dropCooldownTimer: number;
  dropTarget: number;
  /** Second-order ink-in-water drop surge envelope [0, 1+] */
  dropSurge: number;
  dropSurgePre: number;
  dropSurgeVel: number;
  /** Resolved dynamic headroom factor (1.0 to 1.65+) */
  dropHeadroom: number;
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
    case 'canopy':
      return 5;
    case 'honmoon':
      return 6;
    case 'hearth':
      return 7;
    case 'vesperine':
      return 8;
    case 'mizan':
      return 9;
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
    baseSpeed: 0.62,
    curveAmp: [0.26, 0.18],
    curveFreq: [0.16, 0.13],
    rollSpeed: 0.028,
    bankStrength: 0.20,
    ribbonLag: 2.8,
    layers: {field: 0.38, fractals: 1.0, ribbons: 0.48, dust: 0.56, lighting: 0.72},
    parallax: {field: 0.22, ribbons: 1.16, dust: 1.50},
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
  'mycelial-canopy': {
    mode: 'canopy',
    baseSpeed: 0.46,
    curveAmp: [0.22, 0.12],
    curveFreq: [0.15, 0.12],
    rollSpeed: 0.018,
    bankStrength: 0.14,
    ribbonLag: 3.1,
    layers: {field: 0.50, fractals: 1.0, ribbons: 0.56, dust: 0.72, lighting: 0.78},
    parallax: {field: 0.25, ribbons: 1.15, dust: 1.45},
  },
  'honmoon-arena': {
    mode: 'honmoon',
    baseSpeed: 0.44,
    curveAmp: [0.09, 0.07],
    curveFreq: [0.18, 0.14],
    rollSpeed: 0.025,
    bankStrength: 0.16,
    ribbonLag: 2.7,
    layers: {field: 0.62, fractals: 1.0, ribbons: 0.84, dust: 0.78, lighting: 0.74},
    parallax: {field: 0.25, ribbons: 1.15, dust: 1.45},
  },
  'luthiers-grain': {
    mode: 'hearth',
    baseSpeed: 0.34,
    curveAmp: [0.07, 0.05],
    curveFreq: [0.14, 0.11],
    rollSpeed: 0.012,
    bankStrength: 0.10,
    ribbonLag: 2.9,
    layers: {field: 0.56, fractals: 1.0, ribbons: 0.80, dust: 0.68, lighting: 0.76},
    parallax: {field: 0.25, ribbons: 1.15, dust: 1.45},
  },
  'quiet-hours': {
    mode: 'vesperine',
    baseSpeed: 0.26,
    curveAmp: [0.11, 0.06],
    curveFreq: [0.13, 0.10],
    rollSpeed: 0.010,
    bankStrength: 0.08,
    ribbonLag: 3.4,
    layers: {field: 0.58, fractals: 1.0, ribbons: 0.64, dust: 0.68, lighting: 0.78},
    parallax: {field: 0.25, ribbons: 1.15, dust: 1.45},
  },
  mizan: {
    mode: 'mizan',
    baseSpeed: 0.30,
    curveAmp: [0.09, 0.05],
    curveFreq: [0.14, 0.11],
    rollSpeed: 0.009,
    bankStrength: 0.08,
    ribbonLag: 3.3,
    layers: {field: 0.56, fractals: 1.0, ribbons: 0.66, dust: 0.68, lighting: 0.80},
    parallax: {field: 0.25, ribbons: 1.15, dust: 1.45},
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
    velocityVel: 0,
    curveVelX: 0,
    curveVelY: 0,
    rollAccum: 0,
    rollBank: 0,
    rollBankVel: 0,
    bass: 0.2,
    lowMid: 0.18,
    highMid: 0.15,
    mid: 0.18,
    treble: 0.14,
    energy: 0.18,
    beat: 0,
    visBass: 0.2,
    visLowMid: 0.18,
    visHighMid: 0.15,
    visMid: 0.18,
    visTreble: 0.14,
    visEnergy: 0.18,
    visBeat: 0,
    rawVisBass: 0.2,
    rawVisLowMid: 0.18,
    rawVisHighMid: 0.15,
    rawVisMid: 0.18,
    rawVisTreble: 0.14,
    rawVisEnergy: 0.18,
    rawVisBeat: 0,
    bassPre: 0.2,
    lowMidPre: 0.18,
    highMidPre: 0.15,
    midPre: 0.18,
    treblePre: 0.14,
    energyPre: 0.18,
    beatPre: 0,
    visBassPre: 0.2,
    visLowMidPre: 0.18,
    visHighMidPre: 0.15,
    visMidPre: 0.18,
    visTreblePre: 0.14,
    visEnergyPre: 0.18,
    visBeatPre: 0,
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
    dropShortEnergy: 0.18,
    dropShortEnergyPre: 0.18,
    dropLongBaseline: 0.20,
    dropCooldownTimer: 0,
    dropTarget: 0,
    dropSurge: 0,
    dropSurgePre: 0,
    dropSurgeVel: 0,
    dropHeadroom: 1.0,
  };
}

function expAlpha(dt: number, rate: number): number {
  return 1.0 - Math.exp(-Math.max(0.0001, dt) * rate);
}

/**
 * Second-order critically/overdamped viscous filter ("ink drops in water"):
 * eliminates first-derivative slope snaps on transient impacts so peaks bloom, drift, and settle fluidly.
 */
function dampViscous2ndOrder(
  current: number,
  pre: number,
  target: number,
  dt: number,
  riseRate: number,
  settleRate: number,
): [nextVal: number, nextPre: number] {
  const r1 = target > pre ? riseRate : settleRate * 1.15;
  const nextPre = pre + (target - pre) * expAlpha(dt, r1);
  const r2 = nextPre > current ? riseRate * 0.72 : settleRate;
  const nextVal = current + (nextPre - current) * expAlpha(dt, r2);
  return [nextVal, nextPre];
}

/**
 * Sub-stepped damped second-order spring/inertia integrator so turns, banking lean,
 * and forward velocity carry physical weight without frame-rate dependence or snapping.
 */
function stepSpring2ndOrder(
  pos: number,
  vel: number,
  target: number,
  dt: number,
  omega: number,
  zeta: number,
  maxVel = 6.0,
): [nextPos: number, nextVel: number] {
  const steps = dt > 0.025 ? 2 : 1;
  const h = dt / steps;
  const omegaSq = omega * omega;
  const damp = 2.0 * zeta * omega;
  let p = pos;
  let v = Math.max(-maxVel, Math.min(maxVel, vel));
  for (let i = 0; i < steps; i++) {
    const accel = (target - p) * omegaSq - damp * v;
    v += accel * h;
    v = Math.max(-maxVel, Math.min(maxVel, v));
    p += v * h;
  }
  return [p, v];
}

/**
 * Steps the Shared Motion Conductor in-place (zero allocations, zero React re-renders).
 * Drives all 5 visualizer layers from a single continuous physics state synchronized with
 * asymmetric "ink in water" audio envelopes, 2nd-order spring/inertia motion, rolling-baseline
 * drop detection, and graceful idle drift.
 */
export function stepMotionConductor(
  state: MotionState,
  dt: number,
  bands: AudioBands,
  shaderId: ResonanceShaderId,
  visibility: LayerVisibility,
  reducedMotion: boolean,
  diveZoomOverride?: number,
  config?: Partial<ConductorDropConfig>,
): MotionState {
  const dropCfg: ConductorDropConfig = config
    ? {...DEFAULT_DROP_CONFIG, ...config}
    : DEFAULT_DROP_CONFIG;

  // Clamp dt tightly so tab switches / backgrounded frames never jump physics or springs
  const clampedDt = Math.min(0.05, Math.max(0.001, dt));
  const profile = getVisualizerMotionProfile(shaderId);
  const motionScale = reducedMotion ? 0.45 : 1.0;

  state.mode = profile.mode;
  state.modeId = getMotionModeId(profile.mode);

  const targetBass = Math.max(0, Math.min(1, bands.bass));
  const targetLowMid = Math.max(0, Math.min(1, bands.lowMid));
  const targetHighMid = Math.max(0, Math.min(1, bands.highMid));
  const targetMid = Math.max(0, Math.min(1, bands.mid));
  const targetTreble = Math.max(0, Math.min(1, bands.high));
  const targetEnergy = Math.max(0, Math.min(1, bands.energy));
  const targetBeat = Math.max(0, Math.min(1, bands.beat));

  // 1. ROLLING-BASELINE DROP DETECTOR (ANTI-SPAZZ GATE)
  // Compute short-term energy weighted heavily toward sub-bass & low-mid (20–160 Hz)
  // to distinguish genuine drops from busy snare/hi-hat chatter
  const instantBassEnergy = 0.75 * targetBass + 0.25 * targetLowMid;
  const instantBroadEnergy = 0.58 * instantBassEnergy + 0.32 * targetEnergy + 0.10 * targetBeat;

  const shortRise = 26.0 * (reducedMotion ? 0.6 : 1.0);
  const shortDecay = 5.5 * (reducedMotion ? 0.7 : 1.0);
  [state.dropShortEnergy, state.dropShortEnergyPre] = dampViscous2ndOrder(
    state.dropShortEnergy,
    state.dropShortEnergyPre,
    instantBassEnergy,
    clampedDt,
    shortRise,
    shortDecay,
  );

  // Slow rolling adaptation tracking ambient musical level over ~2.5–3.5s
  const baseAdaptSpeed = dropCfg.baselineAdaptRate * (instantBroadEnergy < state.dropLongBaseline ? 0.45 : 1.15);
  state.dropLongBaseline += (instantBroadEnergy - state.dropLongBaseline) * expAlpha(clampedDt, baseAdaptSpeed);
  state.dropLongBaseline = Math.max(0.06, Math.min(0.85, state.dropLongBaseline));

  // Refractory cooldown timer
  state.dropCooldownTimer = Math.max(0, state.dropCooldownTimer - clampedDt);

  // Contrast ratio: how much higher is short-term bass than rolling ambient baseline?
  const baselineRef = Math.max(0.10, state.dropLongBaseline);
  const energyContrast = Math.max(0, state.dropShortEnergy - baselineRef * 0.85) / baselineRef;

  // Gate full drop expansion behind soft threshold + refractory cooldown so rapid hits never strobe
  const isRisingOnset = instantBassEnergy > state.dropShortEnergy * 0.88;
  if (energyContrast > dropCfg.dropThreshold && isRisingOnset) {
    const excess = energyContrast - dropCfg.dropThreshold;
    const normalizedExcess = Math.min(1.0, excess / (dropCfg.dropThreshold * 1.5 + 0.25));
    // Soft-knee curve for smooth onset
    const softSurge = normalizedExcess * normalizedExcess * (3.0 - 2.0 * normalizedExcess) * dropCfg.dropIntensity;
    if (state.dropCooldownTimer <= 0 && softSurge > 0.05) {
      if (softSurge > state.dropTarget) {
        state.dropTarget = softSurge;
        state.dropCooldownTimer = dropCfg.refractoryCooldown;
      }
    }
  }

  // Sovereign silk decay of drop target
  state.dropTarget = Math.max(0, state.dropTarget - clampedDt * dropCfg.releaseDecay * 0.75);

  // 3. ASYMMETRIC "INK IN WATER" DROP ENVELOPE (SECOND-ORDER INERTIA)
  // Fast commanding swell on attack (~55-80ms) followed by long sovereign silk decay (~700-1100ms)
  const dropAttack = dropCfg.attackRate * (reducedMotion ? 0.55 : 1.0);
  const dropDecay = dropCfg.releaseDecay * (reducedMotion ? 0.70 : 1.0);
  [state.dropSurge, state.dropSurgePre] = dampViscous2ndOrder(
    state.dropSurge,
    state.dropSurgePre,
    state.dropTarget,
    clampedDt,
    dropAttack,
    dropDecay,
  );
  state.dropHeadroom = 1.0 + state.dropSurge * 0.65;

  // Second-order viscous damping ("ink drops in water") across every band for camera/motion physics
  const riseRate = reducedMotion ? 2.6 : 4.4;
  const settleRate = reducedMotion ? 1.1 : 1.75;

  [state.bass, state.bassPre] = dampViscous2ndOrder(
    state.bass,
    state.bassPre,
    targetBass,
    clampedDt,
    riseRate,
    settleRate,
  );
  [state.lowMid, state.lowMidPre] = dampViscous2ndOrder(
    state.lowMid,
    state.lowMidPre,
    targetLowMid,
    clampedDt,
    riseRate * 0.92,
    settleRate,
  );
  [state.highMid, state.highMidPre] = dampViscous2ndOrder(
    state.highMid,
    state.highMidPre,
    targetHighMid,
    clampedDt,
    riseRate * 0.96,
    settleRate * 1.05,
  );
  [state.mid, state.midPre] = dampViscous2ndOrder(
    state.mid,
    state.midPre,
    targetMid,
    clampedDt,
    riseRate * 0.92,
    settleRate,
  );
  [state.treble, state.treblePre] = dampViscous2ndOrder(
    state.treble,
    state.treblePre,
    targetTreble,
    clampedDt,
    riseRate * 1.12,
    settleRate * 1.15,
  );
  [state.energy, state.energyPre] = dampViscous2ndOrder(
    state.energy,
    state.energyPre,
    targetEnergy,
    clampedDt,
    riseRate * 0.78,
    settleRate * 0.9,
  );
  [state.beat, state.beatPre] = dampViscous2ndOrder(
    state.beat,
    state.beatPre,
    targetBeat,
    clampedDt,
    riseRate * 1.35,
    settleRate * 1.25,
  );

  // Band-specific Asymmetric "Ink in Water" visual envelopes with dynamic headroom expansion:
  // Bass: ~65-90 ms warm bloom / ~450-650 ms silk fade
  // Mid:  ~55-80 ms warm bloom / ~350-520 ms silk fade
  // Treble: ~40-65 ms crisp bloom / ~220-360 ms silk fade
  const attackScale = reducedMotion ? 0.56 : 1.0;
  const releaseScale = reducedMotion ? 0.68 : 1.0;

  const bassRise = 36.0 * attackScale;
  const bassSettle = 3.8 * releaseScale;
  const midRise = 42.0 * attackScale;
  const midSettle = 4.8 * releaseScale;
  const trebleRise = 52.0 * attackScale;
  const trebleSettle = 7.2 * releaseScale;
  const energyRise = 30.0 * attackScale;
  const energySettle = 3.5 * releaseScale;
  const beatRise = 54.0 * attackScale;
  const beatSettle = 5.2 * releaseScale;

  [state.rawVisBass, state.visBassPre] = dampViscous2ndOrder(
    state.rawVisBass,
    state.visBassPre,
    targetBass,
    clampedDt,
    bassRise,
    bassSettle,
  );
  [state.rawVisLowMid, state.visLowMidPre] = dampViscous2ndOrder(
    state.rawVisLowMid,
    state.visLowMidPre,
    targetLowMid,
    clampedDt,
    midRise,
    midSettle,
  );
  [state.rawVisHighMid, state.visHighMidPre] = dampViscous2ndOrder(
    state.rawVisHighMid,
    state.visHighMidPre,
    targetHighMid,
    clampedDt,
    midRise * 1.05,
    midSettle * 1.08,
  );
  [state.rawVisMid, state.visMidPre] = dampViscous2ndOrder(
    state.rawVisMid,
    state.visMidPre,
    targetMid,
    clampedDt,
    midRise,
    midSettle,
  );
  [state.rawVisTreble, state.visTreblePre] = dampViscous2ndOrder(
    state.rawVisTreble,
    state.visTreblePre,
    targetTreble,
    clampedDt,
    trebleRise,
    trebleSettle,
  );
  [state.rawVisEnergy, state.visEnergyPre] = dampViscous2ndOrder(
    state.rawVisEnergy,
    state.visEnergyPre,
    targetEnergy,
    clampedDt,
    energyRise,
    energySettle,
  );
  [state.rawVisBeat, state.visBeatPre] = dampViscous2ndOrder(
    state.rawVisBeat,
    state.visBeatPre,
    targetBeat,
    clampedDt,
    beatRise,
    beatSettle,
  );

  // 2. NONLINEAR DYNAMIC EXPANSION ON VISUAL ENVELOPES
  state.visBass = expandDynamicHeadroom(state.rawVisBass, state.dropSurge);
  state.visLowMid = expandDynamicHeadroom(state.rawVisLowMid, state.dropSurge * 0.8);
  state.visHighMid = expandDynamicHeadroom(state.rawVisHighMid, state.dropSurge * 0.5);
  state.visMid = expandDynamicHeadroom(state.rawVisMid, state.dropSurge * 0.7);
  state.visTreble = expandDynamicHeadroom(state.rawVisTreble, state.dropSurge * 0.4);
  state.visEnergy = expandDynamicHeadroom(state.rawVisEnergy, state.dropSurge * 0.85);
  state.visBeat = expandDynamicHeadroom(state.rawVisBeat, state.dropSurge * 0.9);

  // 4. LAYER-BY-LAYER DROP CHOREOGRAPHY (PRESERVING 5-LAYER STACK)
  // Forward velocity: surges with physical weight on drops and coasts smoothly
  const dropVelSurge = 1.0 + state.dropSurge * 0.45;
  const targetVel =
    profile.baseSpeed *
    motionScale *
    (1.0 + (state.visBass * 0.28 + state.visEnergy * 0.16 + state.visBeat * 0.12) * dropVelSurge);
  [state.velocity, state.velocityVel] = stepSpring2ndOrder(
    state.velocity,
    state.velocityVel,
    targetVel,
    clampedDt,
    reducedMotion ? 2.6 : 3.8,
    0.94,
    dropCfg.maxSpringVelocity,
  );

  state.travel += state.velocity * clampedDt;
  state.phase += (0.40 + state.velocity * 0.44) * clampedDt;

  // Cohesive lateral/vertical curve offset guided by 2nd-order damped spring with drop tidal swell
  const [ampX, ampY] = profile.curveAmp;
  const [freqX, freqY] = profile.curveFreq;
  const dropCurveSwell = 1.0 + state.dropSurge * 0.32;
  const targetCurveX = ampX * Math.sin(state.travel * freqX) * dropCurveSwell;
  const targetCurveY = ampY * Math.cos(state.travel * freqY) * dropCurveSwell;
  const curveOmega = reducedMotion ? 2.2 : 3.1;
  [state.curveOffsetX, state.curveVelX] = stepSpring2ndOrder(
    state.curveOffsetX,
    state.curveVelX,
    targetCurveX,
    clampedDt,
    curveOmega,
    0.92,
    dropCfg.maxSpringVelocity,
  );
  [state.curveOffsetY, state.curveVelY] = stepSpring2ndOrder(
    state.curveOffsetY,
    state.curveVelY,
    targetCurveY,
    clampedDt,
    curveOmega,
    0.92,
    dropCfg.maxSpringVelocity,
  );

  // Second-order spring banking on roll: graceful torsion leaning into turns & mid harmonic lifts with drop boost
  const dropBankBoost = 1.0 + state.dropSurge * 0.30;
  const curveSlopeX = ampX * freqX * Math.cos(state.travel * freqX) * dropCurveSwell;
  const midBankBias = (state.visMid - 0.18) * 0.14 * profile.bankStrength * Math.sign(profile.rollSpeed || 1);
  const bankTarget = (-curveSlopeX * profile.bankStrength * 2.0 + midBankBias) * dropBankBoost;
  const baseRollRate =
    (profile.rollSpeed + (state.visMid - 0.2) * 0.045 * Math.sign(profile.rollSpeed || 1)) *
    motionScale;
  state.rollAccum += baseRollRate * clampedDt;
  [state.rollBank, state.rollBankVel] = stepSpring2ndOrder(
    state.rollBank,
    state.rollBankVel,
    bankTarget,
    clampedDt,
    reducedMotion ? 2.3 : 3.2,
    0.90,
    dropCfg.maxSpringVelocity,
  );
  state.roll = state.rollAccum + state.rollBank;
  state.rollVel = baseRollRate + state.rollBankVel;

  // Layer 3 Ribbons elastic trailing lag (soft viscous spring following curveOffset & roll)
  const lagAlpha = expAlpha(clampedDt, profile.ribbonLag * 0.85);
  state.ribbonLagX += (state.curveOffsetX - state.ribbonLagX) * lagAlpha;
  state.ribbonLagY += (state.curveOffsetY - state.ribbonLagY) * lagAlpha;
  state.ribbonRoll += (state.roll - state.ribbonRoll) * expAlpha(clampedDt, profile.ribbonLag * 0.72);

  // Bounded zoom / scale with subtle monumental scale pulse on drops
  if (profile.mode === 'dive' && typeof diveZoomOverride === 'number' && isFinite(diveZoomOverride)) {
    const safeZoom = Math.max(0.25, Math.min(MANDELBROT_MAX_SAFE_ZOOM, diveZoomOverride));
    state.zoom = safeZoom;
    state.scale = 1.0 / safeZoom;
  } else {
    const targetZoom = 1.0 + state.visBass * 0.10 + state.visBeat * 0.04 + state.dropSurge * 0.06;
    state.zoom += (targetZoom - state.zoom) * expAlpha(clampedDt, 3.4);
    state.scale = 1.0 / Math.max(0.25, state.zoom);
  }

  // Layer 5 Sweeping directional key light synchronized with curveOffset, roll, bass warmth, and treble elevation
  const lightAngle = state.phase * 0.28 + state.roll * 0.55 + state.curveOffsetX * 1.15;
  const lx = 0.68 * Math.cos(lightAngle) + state.curveOffsetX * 0.45 + state.visBass * 0.08;
  const ly = 0.42 + 0.28 * Math.sin(lightAngle) + state.curveOffsetY * 0.45 + state.visTreble * 0.16;
  const lz = 0.52 + state.visBass * 0.16;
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
