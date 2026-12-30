import {clamp} from './math';

export interface LivingDriftResult {
  sunAzimuth: number;
  sunElevation: number;
  power: number;
  yawOffset: number;
  pitchOffset: number;
  rollOffset: number;
  exposureOffset: number;
}

/**
 * Computes contemplative "Living Sculpture" time-lapse drift:
 * - Camera yaw/pitch and slight roll wander imperceptibly like a slow crane shot
 * - Sun sweeps across the sky with a multi-frequency golden-hour elevation arc
 * - Exposure mood breathes gently for organic atmospheric light shift
 * - Fractal exponent breathes subtly with incommensurate frequencies
 * - Reduced motion preference scales all motion down for tranquil stillness
 */
export function computeLivingDrift(
  driftSeconds: number,
  baseSunAzimuth: number,
  baseSunElevation: number,
  basePower: number,
  powerMin: number,
  powerMax: number,
  reducedMotion = false,
): LivingDriftResult {
  const t = Math.max(0, driftSeconds);
  const rmScale = reducedMotion ? 0.25 : 1.0;

  // Asymmetric multi-frequency sun azimuth sweep
  const rawAz =
    baseSunAzimuth +
    t * 3.4 +
    (7.5 * Math.sin(t * 0.038) - 3.8 * Math.cos(t * 0.021)) * rmScale;
  const wrappedAz = ((((rawAz + 180) % 360) + 360) % 360) - 180;

  // Golden-hour elevation tide blending two non-harmonic cycles (~48s and ~77s)
  const elevMod =
    (7.8 * Math.sin(t * ((2 * Math.PI) / 48)) + 3.2 * Math.cos(t * ((2 * Math.PI) / 77))) *
    rmScale;
  const sunElevation = clamp(baseSunElevation + elevMod, 12, 78);

  // Subtle breathing morph of fractal exponent with incommensurate frequencies (~28s and ~43s)
  const span = Math.max(0.2, powerMax - powerMin);
  const morphAmp = Math.min(span * 0.042, 0.26);
  const powerMod =
    (0.75 * Math.sin(t * ((2 * Math.PI) / 28)) + 0.25 * Math.cos(t * ((2 * Math.PI) / 43))) *
    morphAmp *
    rmScale;
  const power = clamp(basePower + powerMod, powerMin, powerMax);

  // Imperceptible camera wander like a slow, weighted museum crane shot
  const yawOffset = (0.028 * Math.sin(t * 0.044) - 0.015 * Math.cos(t * 0.027)) * rmScale;
  const pitchOffset =
    (0.018 * Math.sin(t * 0.035 + 0.5) + 0.009 * Math.cos(t * 0.058)) * rmScale;
  const rollOffset = 0.008 * Math.sin(t * 0.039) * rmScale;

  // Subtle atmospheric lighting mood breathing (+/- 0.06 EV)
  const exposureOffset =
    (0.048 * Math.sin(t * 0.052) + 0.022 * Math.cos(t * 0.031)) * rmScale;

  return {
    sunAzimuth: wrappedAz,
    sunElevation,
    power,
    yawOffset,
    pitchOffset,
    rollOffset,
    exposureOffset,
  };
}
