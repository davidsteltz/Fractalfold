export interface ProgressiveStepResult {
  sampleIndex: number;
  blendWeight: number;
  shouldRender: boolean;
  converged: boolean;
}

export interface AutoDofParams {
  focusDist: number;
  aperture: number;
}

export type FocusMode = 'auto' | 'manual';

export interface CinemaFocusState {
  mode?: FocusMode;
  locked: boolean;
  focusDist: number;
  /** Photographic f-stop (1.4 = dreamy shallow cinema bokeh .. 16 = deep sharp focus) */
  fStop: number;
}

export const DEFAULT_CINEMA_FOCUS: CinemaFocusState = {
  mode: 'auto',
  locked: false,
  focusDist: 2.2,
  fStop: 2.2,
};

export interface AutofocusRuntimeState {
  currentDist: number;
  targetDist: number;
  velocity: number;
  lowVelElapsed: number;
  probeCompleted: boolean;
  rackActive: boolean;
  rackSampleCounter: number;
}

export const AF_SETTLE_DELAY_SECONDS = 0.21; // ~180-250 ms after camera velocity drops
export const AF_VELOCITY_THRESHOLD = 0.014;

export function createAutofocusRuntimeState(initialDist = 2.2): AutofocusRuntimeState {
  const safe = Math.max(0.18, Math.min(9.5, initialDist));
  return {
    currentDist: safe,
    targetDist: safe,
    velocity: 0,
    lowVelElapsed: 0,
    probeCompleted: false,
    rackActive: false,
    rackSampleCounter: 0,
  };
}

/**
 * Resets autofocus timing cleanly (e.g. on realm switch or manual override release)
 * without allocating a new state object.
 */
export function resetAutofocusRuntime(af: AutofocusRuntimeState, focusDist?: number): void {
  if (focusDist !== undefined && Number.isFinite(focusDist)) {
    const safe = Math.max(0.18, Math.min(9.5, focusDist));
    af.currentDist = safe;
    af.targetDist = safe;
  }
  af.velocity = 0;
  af.lowVelElapsed = 0;
  af.probeCompleted = false;
  af.rackActive = false;
  af.rackSampleCounter = 0;
}

/**
 * Sets a new target focus distance and initiates a subtle damped overshoot/settle rack-focus breathe
 * over ~380-430 ms when the focal shift is perceptually meaningful.
 */
export function setAutofocusTarget(af: AutofocusRuntimeState, targetDist: number): boolean {
  const clamped = Math.max(0.18, Math.min(9.5, targetDist));
  const delta = Math.abs(clamped - af.currentDist);
  af.targetDist = clamped;
  if (delta > 0.035) {
    af.rackActive = true;
    af.rackSampleCounter = 0;
    return true;
  }
  af.currentDist = clamped;
  af.velocity = 0;
  af.rackActive = false;
  return false;
}

/**
 * Advances the autofocus state machine in place (zero per-frame allocations).
 * Returns `needsProbe = true` on the exact frame camera velocity has stayed below
 * threshold for ~210 ms, and drives a slightly underdamped second-order spring
 * (zeta = 0.76, omega = 12.5 rad/s -> ~2.5% gentle optical overshoot, ~400 ms settle).
 */
export function stepAutofocusRuntime(
  af: AutofocusRuntimeState,
  linearSpeed: number,
  angularSpeed: number,
  isMoving: boolean,
  dtSeconds: number,
): {needsProbe: boolean; justSettled: boolean} {
  const dt = Math.min(Math.max(dtSeconds, 0), 0.033);
  const lowVelocity =
    !isMoving && linearSpeed < AF_VELOCITY_THRESHOLD && angularSpeed < AF_VELOCITY_THRESHOLD;

  let needsProbe = false;
  if (!lowVelocity) {
    af.lowVelElapsed = 0;
    af.probeCompleted = false;
    af.rackActive = false;
    af.velocity = 0;
    af.rackSampleCounter = 0;
    return {needsProbe: false, justSettled: false};
  }

  af.lowVelElapsed += dt;
  if (!af.probeCompleted && af.lowVelElapsed >= AF_SETTLE_DELAY_SECONDS) {
    af.probeCompleted = true;
    needsProbe = true;
  }

  let justSettled = false;
  if (af.rackActive && dt > 0) {
    // Slightly underdamped optical lens servo: subtle ~2.5% natural breathe overshoot, settles in ~400 ms
    const omega = 12.5;
    const zeta = 0.76;
    const disp = af.currentDist - af.targetDist;
    const accel = -omega * omega * disp - 2.0 * zeta * omega * af.velocity;
    af.velocity += accel * dt;
    af.currentDist = Math.max(0.18, Math.min(9.5, af.currentDist + af.velocity * dt));
    af.rackSampleCounter += 1;

    if (
      Math.abs(af.currentDist - af.targetDist) < 0.004 &&
      Math.abs(af.velocity) < 0.012
    ) {
      af.currentDist = af.targetDist;
      af.velocity = 0;
      af.rackActive = false;
      af.rackSampleCounter = 0;
      justSettled = true;
    }
  }

  return {needsProbe, justSettled};
}

/**
 * Computes the deterministic radical-inverse Halton sequence value in [0, 1)
 * for low-discrepancy sub-pixel anti-aliasing and aperture sampling.
 */
export function halton(index: number, base: number): number {
  if (index <= 0 || base < 2) return 0;
  let result = 0;
  let f = 1 / base;
  let i = Math.floor(index);
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

/**
 * Returns sub-pixel jitter in [-0.5, 0.5] pixel units.
 * Sample 0 is always centered at (0, 0) for crisp single-frame flight.
 */
export function getSubpixelJitter(sampleIndex: number): [number, number] {
  if (sampleIndex <= 0) return [0, 0];
  return [halton(sampleIndex, 2) - 0.5, halton(sampleIndex, 3) - 0.5];
}

/**
 * Maps a Halton(5, 7) pair uniformly onto the unit lens aperture disc for smooth cinema bokeh.
 * Uses concentric disc mapping for crisp circular optical bokeh with minimal clumping.
 */
export function getApertureOffset(sampleIndex: number): [number, number] {
  if (sampleIndex <= 0) return [0, 0];
  const u1 = halton(sampleIndex, 5);
  const u2 = halton(sampleIndex, 7);
  const r = Math.sqrt(u1);
  const theta = 2 * Math.PI * u2;
  return [r * Math.cos(theta), r * Math.sin(theta)];
}

/**
 * Writes a deterministic low-discrepancy (Halton 11, 13) sample seed in [0, 1)
 * for progressive soft-penumbra light jitter & hemispherical AO direction variation.
 */
export function writeStillnessSampleSeed(sampleIndex: number, out: [number, number]): void {
  if (sampleIndex <= 0) {
    out[0] = 0;
    out[1] = 0;
    return;
  }
  out[0] = halton(sampleIndex, 11);
  out[1] = halton(sampleIndex, 13);
}

/**
 * Computes progressive stillness refinement factor in [0, 1]:
 * - Sample 0: 0 (clean single-frame responsiveness)
 * - Early samples (first ~0.5-1.5 s): prioritizes sub-pixel AA convergence
 * - Extended stillness (~1.5-6+ s): smoothly ramps soft penumbra light jitter,
 *   hemispherical AO sampling variation, and finer fractal surface detail.
 */
export function computeStillnessRefinement(
  sampleIndex: number,
  maxSamples: number,
  stillElapsedSeconds: number,
): number {
  if (sampleIndex <= 0) return 0;
  const safeMax = Math.max(2, maxSamples);
  const sampleT = Math.max(0, Math.min(1, (sampleIndex - 2) / Math.max(1, safeMax * 0.65)));
  const timeT = Math.max(0, Math.min(1, (stillElapsedSeconds - 0.45) / 3.8));
  const combined = Math.max(sampleT * 0.85, timeT);
  return combined * combined * (3 - 2 * combined);
}

/**
 * Converts a photographic f-stop (1.4 .. 16) and focal distance into a physically calibrated
 * world-space thin-lens aperture radius so shallow DoF reads naturally at both macro and vista scales.
 */
export function fStopToWorldAperture(fStop: number, focusDist: number): number {
  const safeF = Math.max(1.2, Math.min(16, fStop));
  if (safeF >= 15.5) return 0;
  // Scale aperture gently with focal distance for radius-1 fractal architecture so bokeh stays lush and clean
  const distScale = Math.max(0.5, Math.min(1.65, focusDist * 0.52));
  const raw = (0.017 / safeF) * distScale;
  return Math.max(0, Math.min(0.022, raw));
}

/**
 * Computes Depth-of-Field parameters for Autofocus (AF), automatic exploration, and locked Tap-to-Focus:
 * - While moving: zero blur for razor-sharp responsive flight
 * - When Cinema Focus is locked (temporary tap-to-focus override or manual lock): photographic thin-lens bokeh
 * - When Autofocus (AF) is active with a probed `afFocusDist`: subtle optical depth of field tuned to the
 *   measured center-cross subject plane (restrained so vistas stay clear and forms breathe organically)
 * - Fallback macro auto mode (no `afFocusDist`): gentle macro bokeh only when hovering close to detail
 */
export function computeAutoDof(
  surfaceDistance: number,
  isMoving: boolean,
  sampleIndex: number,
  manualFocus?: CinemaFocusState,
  afFocusDist?: number,
): AutoDofParams {
  if (manualFocus?.locked) {
    const focusDist = Math.max(0.16, Math.min(manualFocus.focusDist, 10.5));
    if (isMoving || sampleIndex <= 0) {
      return {focusDist, aperture: 0};
    }
    return {
      focusDist,
      aperture: fStopToWorldAperture(manualFocus.fStop, focusDist),
    };
  }

  // Autofocus (AF) mode by default when a live center-cross focus plane is provided
  if (afFocusDist !== undefined && (manualFocus?.mode ?? 'auto') === 'auto') {
    const focusDist = Math.max(0.18, Math.min(afFocusDist, 9.5));
    if (isMoving || sampleIndex <= 0) {
      return {focusDist, aperture: 0};
    }
    // Restrained natural AF aperture: softer than full manual portrait lock, strongest at close/mid subject distances
    const proximityWeight = 1.0 - Math.max(0, Math.min(1, (focusDist - 0.6) / 6.2)) * 0.62;
    const baseAperture = fStopToWorldAperture(manualFocus?.fStop ?? 2.2, focusDist);
    return {
      focusDist,
      aperture: Math.min(0.0115, baseAperture * 0.56 * proximityWeight),
    };
  }

  // Manual mode without a locked focus point stays sharp
  if (manualFocus?.mode === 'manual') {
    return {
      focusDist: Math.max(0.18, Math.min(manualFocus.focusDist, 10.5)),
      aperture: 0,
    };
  }

  const focusDist = Math.max(0.18, Math.min(surfaceDistance * 1.05, 6.0));
  if (isMoving || sampleIndex <= 0) {
    return {focusDist, aperture: 0};
  }
  // Smoothly ramp automatic macro bokeh only when hovering within ~1.2 units of surface detail
  const closeness = Math.max(0, Math.min(1, (1.2 - surfaceDistance) / 0.95));
  const smooth = closeness * closeness * (3 - 2 * closeness);
  const aperture = smooth * 0.0045;
  return {focusDist, aperture};
}

export const SETTLE_DELAY_SECONDS = 0.15;

/**
 * Resolves safe progressive sample caps depending on GPU tier and embedded preview mode:
 * - Embedded preview iframe: 12-16 samples (avoids watchdog GPU hang timeouts while sharing memory)
 * - Software WebGL (SwiftShader / CPU): 16 samples
 * - Mobile / WebGL1 fallback / non-float HDR target: 32 samples
 * - Desktop hardware WebGL2 (half-float linear HDR in standalone tab): 48-64 samples
 */
export function resolveMaxProgressiveSamples(
  isSoftwareGl: boolean,
  useHdrFallback: boolean,
  isCoarseTouch: boolean,
  hasLockedFocus = false,
  isEmbedded = false,
): number {
  if (isSoftwareGl) return isEmbedded ? 8 : 16;
  if (isEmbedded) return hasLockedFocus ? 16 : 12;
  if (useHdrFallback || isCoarseTouch) return 32;
  return hasLockedFocus ? 64 : 48;
}

/**
 * Gradually steps up raymarch step count, ambient occlusion taps, and shadow refinement
 * over successive frames during stillness.
 */
export function computeProgressiveQualityBoost(
  sampleIndex: number,
  isSoftwareGl: boolean,
): {
  stepBoost: number;
  aoTaps: number;
  shadowSteps: number;
} {
  if (sampleIndex <= 0) {
    return {
      stepBoost: 0,
      aoTaps: 4,
      shadowSteps: 16,
    };
  }
  const maxBoost = isSoftwareGl ? 16 : 48;
  const stepBoost = Math.min(maxBoost, Math.floor(sampleIndex * 1.5));
  return {
    stepBoost,
    aoTaps: 6,
    shadowSteps: 24,
  };
}

/**
 * Advances progressive still-frame accumulation:
 * - Resets to sample 0 whenever camera, parameters, or viewport change
 * - Waits for ~150 ms settle delay before accumulating samples 1..(maxSamples-1)
 * - Gradually steps up raymarch precision and ambient occlusion
 * - Halts cleanly at maxSamples, idling GPU at 0% power
 */
export function stepProgressiveSample(
  completedSamples: number,
  maxSamples: number,
  sceneChanged: boolean,
  isMoving: boolean,
  settleElapsed = 0.2, // Default past settle delay for backwards compatibility with tests
): ProgressiveStepResult {
  const safeMax = Math.max(1, Math.floor(maxSamples));

  if (sceneChanged) {
    return {
      sampleIndex: 0,
      blendWeight: 1.0,
      shouldRender: true,
      converged: safeMax === 1,
    };
  }

  if (isMoving) {
    return {
      sampleIndex: 0,
      blendWeight: 1.0,
      shouldRender: false,
      converged: false,
    };
  }

  // During settle delay (~150 ms): wait before starting multi-sample temporal accumulation
  if (completedSamples > 0 && settleElapsed < SETTLE_DELAY_SECONDS) {
    return {
      sampleIndex: completedSamples - 1,
      blendWeight: 0,
      shouldRender: false,
      converged: false,
    };
  }

  if (completedSamples >= safeMax) {
    return {
      sampleIndex: completedSamples - 1,
      blendWeight: 0,
      shouldRender: false,
      converged: true,
    };
  }

  const nextIndex = Math.max(0, completedSamples);
  return {
    sampleIndex: nextIndex,
    blendWeight: 1 / (nextIndex + 1),
    shouldRender: true,
    converged: nextIndex + 1 >= safeMax,
  };
}

