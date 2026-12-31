import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeMandelbrotDiveRate,
  createMandelbrotTourState,
  MANDELBROT_LANDMARKS,
  MANDELBROT_MAX_SAFE_ZOOM,
  MANDELBROT_MIN_HALF_WIDTH,
  MANDELBROT_MIST_HALF_SPAN,
  writeMandelbrotTourState,
} from './mandelbrotTour';
import {computeReferenceOrbit, ORBIT_MAX_ITERS} from './perturbationOrbit';

interface SampleDeResult {
  escaped: boolean;
  iters: number;
  dePx: number;
  glitched: boolean;
}

/**
 * Simulates the exact GPU Perturbation Theory recurrence in strict IEEE-754 float32
 * around a precomputed 224-bit BigInt reference orbit from `perturbationOrbit.ts`.
 */
function samplePerturbationDeFloat32(
  orbitData: Float32Array,
  escapedAt: number,
  uvX: number,
  uvY: number,
  scale: number,
  maxIters = 720,
): SampleDeResult {
  const safeScale = Math.fround(scale);
  const dcx = Math.fround(Math.fround(uvX) * safeScale);
  const dcy = Math.fround(Math.fround(uvY) * safeScale);

  let dx = 0;
  let dy = 0;
  let dzx = 0;
  let dzy = 0;

  const limit = Math.min(maxIters, Math.max(escapedAt - 1, 1));
  for (let i = 0; i < limit; i++) {
    const base = i * 4;
    if (orbitData[base + 3] < 0.5) {
      return {escaped: false, iters: i, dePx: 0, glitched: true};
    }
    const refX = orbitData[base];
    const refY = orbitData[base + 1];
    const zx = Math.fround(refX + dx);
    const zy = Math.fround(refY + dy);

    const ndzx = Math.fround(
      Math.fround(2 * Math.fround(Math.fround(zx * dzx) - Math.fround(zy * dzy))) + safeScale,
    );
    const ndzy = Math.fround(2 * Math.fround(Math.fround(zx * dzy) + Math.fround(zy * dzx)));
    dzx = ndzx;
    dzy = ndzy;

    const dx2 = Math.fround(dx * dx);
    const dy2 = Math.fround(dy * dy);
    const dxy = Math.fround(dx * dy);
    const twoZdx = Math.fround(2 * Math.fround(Math.fround(refX * dx) - Math.fround(refY * dy)));
    const twoZdy = Math.fround(2 * Math.fround(Math.fround(refX * dy) + Math.fround(refY * dx)));

    dx = Math.fround(Math.fround(twoZdx + Math.fround(dx2 - dy2)) + dcx);
    dy = Math.fround(Math.fround(twoZdy + Math.fround(2 * dxy)) + dcy);

    const nextBase = (i + 1) * 4;
    const zNextX = Math.fround(orbitData[nextBase] + dx);
    const zNextY = Math.fround(orbitData[nextBase + 1] + dy);
    const r2 = Math.fround(Math.fround(zNextX * zNextX) + Math.fround(zNextY * zNextY));
    if (r2 > 256) {
      const rLen = Math.sqrt(r2);
      const dzLen = Math.max(Math.hypot(dzx, dzy), 1e-24);
      const dePx = ((0.5 * rLen * Math.log(rLen)) / dzLen) * 720;
      return {escaped: true, iters: i, dePx, glitched: false};
    }
  }

  return {escaped: false, iters: limit, dePx: 0, glitched: false};
}

test('all four landmarks reach 10^16x+ inside bounded perturbation scale across the entire tour', () => {
  assert.ok(MANDELBROT_MAX_SAFE_ZOOM >= 1e16);
  assert.ok(MANDELBROT_MIN_HALF_WIDTH >= 5e-18);
  assert.ok(MANDELBROT_MIST_HALF_SPAN > 0.002 && MANDELBROT_MIST_HALF_SPAN <= 0.02);

  const state = createMandelbrotTourState();
  let peakZoomSeen = 0;
  for (let step = 0; step <= 400; step++) {
    const progress = (step / 400) * MANDELBROT_LANDMARKS.length;
    writeMandelbrotTourState(state, progress, 1.0, 1.0);
    peakZoomSeen = Math.max(peakZoomSeen, state.zoom);

    assert.ok(
      state.zoom <= MANDELBROT_MAX_SAFE_ZOOM,
      `zoom exceeded perturbation ceiling at progress=${progress}: ${state.zoom}`,
    );
    assert.ok(
      state.scale >= 1 / MANDELBROT_MAX_SAFE_ZOOM,
      `scale dipped below normal float32 delta range at progress=${progress}: ${state.scale}`,
    );
  }
  assert.ok(peakZoomSeen > 5e16, `expected ultra-deep magnification > 5e16x, got ${peakZoomSeen}`);
});

test('all four landmarks sustain rich perturbation DE filaments and zero glitches from 25x to 10^17x', () => {
  assert.equal(MANDELBROT_LANDMARKS.length, 4);
  assert.deepEqual(
    MANDELBROT_LANDMARKS.map((lm) => lm.id),
    ['seahorse-junction', 'misiurewicz-star', 'elephant-cusp', 'triple-spiral-arm'],
  );

  for (const lm of MANDELBROT_LANDMARKS) {
    assert.ok(lm.maxLogZoom >= 38.0, `${lm.id} should dive past 10^16.5x`);
    const orbit = computeReferenceOrbit(lm.cxDecimal, lm.cyDecimal, ORBIT_MAX_ITERS);
    assert.ok(
      orbit.escapedAt >= 1350,
      `${lm.id} reference orbit escaped too early at ${orbit.escapedAt}`,
    );

    for (const zoom of [25, 1e4, 1e8, 1e12, 1e16, 1e17]) {
      const scale = 1 / zoom;
      let minIters = 9999;
      let maxIters = 0;
      let nearFilament = 0;
      let glitches = 0;

      for (let iy = -3; iy <= 3; iy++) {
        for (let ix = -3; ix <= 3; ix++) {
          const sample = samplePerturbationDeFloat32(
            orbit.data,
            orbit.escapedAt,
            ix / 6,
            iy / 6,
            scale,
            720,
          );
          if (sample.glitched) glitches++;
          if (sample.escaped && sample.dePx < 24) nearFilament++;
          if (sample.iters < minIters) minIters = sample.iters;
          if (sample.iters > maxIters) maxIters = sample.iters;
        }
      }

      assert.equal(glitches, 0, `${lm.id} suffered perturbation glitches at ${zoom}x`);
      assert.ok(
        maxIters - minIters >= 35,
        `${lm.id} lacks boundary contrast in perturbation float32 at ${zoom}x (${minIters}..${maxIters})`,
      );
      assert.ok(
        nearFilament >= 6,
        `${lm.id} lacks crisp analytic DE filaments at ${zoom}x (nearFilament ${nearFilament}/49)`,
      );
    }
  }
});

test('writeMandelbrotTourState performs a brief single-layer mist breath peaking at 1.0 across each landmark seam', () => {
  const state = createMandelbrotTourState();

  writeMandelbrotTourState(state, 0.2, 0.3, 0.2);
  assert.equal(state.landmarkIndex, 0);
  assert.equal(state.mist, 0);
  const zoomEarly = state.zoom;

  writeMandelbrotTourState(state, 0.90, 0.3, 0.2);
  assert.equal(state.mist, 0);
  assert.ok(state.zoom > zoomEarly * 1e9);

  writeMandelbrotTourState(state, 1.0 - MANDELBROT_MIST_HALF_SPAN * 0.5, 0.0, 0.0);
  assert.ok(Math.abs(state.mist - 0.5) < 1e-6);

  const eps = 1e-5;
  const before = createMandelbrotTourState();
  const after = createMandelbrotTourState();
  writeMandelbrotTourState(before, 1.0 - eps, 0.0, 0.0);
  writeMandelbrotTourState(after, 1.0 + eps, 0.0, 0.0);

  assert.equal(before.landmarkIndex, 0);
  assert.equal(after.landmarkIndex, 1);
  assert.ok(before.mist > 0.9999);
  assert.ok(after.mist > 0.9999);
  assert.ok(Math.abs(before.mist - after.mist) < 1e-6);

  writeMandelbrotTourState(state, 1.0 + MANDELBROT_MIST_HALF_SPAN * 0.5, 0.0, 0.0);
  assert.ok(Math.abs(state.mist - 0.5) < 1e-6);

  writeMandelbrotTourState(state, 1.0 + MANDELBROT_MIST_HALF_SPAN + 0.01, 0.0, 0.0);
  assert.equal(state.mist, 0);

  const musicRate = computeMandelbrotDiveRate(0.6, 0.5, false);
  const breathDurationSec = (2 * MANDELBROT_MIST_HALF_SPAN) / musicRate;
  assert.ok(
    breathDurationSec >= 0.6 && breathDurationSec <= 0.95,
    `expected ~0.6-0.95s mist breath, got ${breathDurationSec.toFixed(3)}s`,
  );
});

test('computeMandelbrotDiveRate scales smoothly across deep ~10^17x dive legs and reducedMotion', () => {
  const idle = computeMandelbrotDiveRate(0, 0, false);
  const musical = computeMandelbrotDiveRate(0.8, 0.6, false);
  const reduced = computeMandelbrotDiveRate(0.8, 0.6, true);

  assert.ok(idle > 0.008 && idle < 0.015);
  assert.ok(musical > idle && musical < idle * 2.0);
  assert.ok(reduced < musical);
});
