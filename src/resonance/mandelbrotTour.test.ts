import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeMandelbrotDiveRate,
  createMandelbrotTourState,
  MANDELBROT_HANDOFF_START,
  MANDELBROT_LANDMARKS,
  MANDELBROT_MAX_SAFE_ZOOM,
  MANDELBROT_MIN_HALF_WIDTH,
  writeMandelbrotTourState,
} from './mandelbrotTour';

interface SampleDeResult {
  escaped: boolean;
  iters: number;
  de: number;
}

/** Evaluates Mandelbrot + analytic DE using strict IEEE-754 float32 arithmetic (matching GPU highp float). */
function sampleAnalyticDeFloat32(
  centerX: number,
  centerY: number,
  offsetX: number,
  offsetY: number,
  maxIters = 152,
): SampleDeResult {
  const cx = Math.fround(Math.fround(centerX) + Math.fround(offsetX));
  const cy = Math.fround(Math.fround(centerY) + Math.fround(offsetY));
  let zx = 0;
  let zy = 0;
  let dzx = 0;
  let dzy = 0;

  for (let i = 0; i < maxIters; i++) {
    const nextDzx = Math.fround(
      Math.fround(2 * Math.fround(Math.fround(zx * dzx) - Math.fround(zy * dzy))) + 1,
    );
    const nextDzy = Math.fround(
      2 * Math.fround(Math.fround(zx * dzy) + Math.fround(zy * dzx)),
    );
    dzx = nextDzx;
    dzy = nextDzy;

    const x2 = Math.fround(zx * zx);
    const y2 = Math.fround(zy * zy);
    const nextZy = Math.fround(Math.fround(2 * Math.fround(zx * zy)) + cy);
    const nextZx = Math.fround(Math.fround(x2 - y2) + cx);
    zx = nextZx;
    zy = nextZy;

    const r2 = Math.fround(Math.fround(zx * zx) + Math.fround(zy * zy));
    if (r2 > 256) {
      const rLen = Math.sqrt(r2);
      const dzLen = Math.max(Math.hypot(dzx, dzy), 1e-12);
      return {
        escaped: true,
        iters: i,
        de: (0.5 * rLen * Math.log(rLen)) / dzLen,
      };
    }
  }

  return {escaped: false, iters: maxIters, de: 0};
}

test('all four landmarks stay strictly inside the highp float32 envelope (half-width >= 5e-5) across the entire tour', () => {
  assert.ok(MANDELBROT_MIN_HALF_WIDTH >= 5e-5);
  assert.ok(MANDELBROT_HANDOFF_START >= 0.6 && MANDELBROT_HANDOFF_START <= 0.7);

  const state = createMandelbrotTourState();
  for (let step = 0; step <= 400; step++) {
    const progress = (step / 400) * MANDELBROT_LANDMARKS.length;
    writeMandelbrotTourState(state, progress, 1.0, 1.0);

    assert.ok(
      state.zoomA <= MANDELBROT_MAX_SAFE_ZOOM,
      `zoomA exceeded safe float32 ceiling at progress=${progress}: ${state.zoomA}`,
    );
    assert.ok(
      0.5 / state.zoomA >= 5e-5,
      `viewport half-width A dipped below 5e-5 at progress=${progress}: ${0.5 / state.zoomA}`,
    );
    assert.ok(
      0.5 / state.zoomB >= 5e-5,
      `viewport half-width B dipped below 5e-5 at progress=${progress}: ${0.5 / state.zoomB}`,
    );
  }
});

test('all four boundary-hugging landmarks stay rich in analytic DE filaments in strict float32 from entry to peak zoom', () => {
  assert.equal(MANDELBROT_LANDMARKS.length, 4);
  assert.deepEqual(
    MANDELBROT_LANDMARKS.map((lm) => lm.id),
    ['seahorse-junction', 'misiurewicz-star', 'elephant-cusp', 'triple-spiral-arm'],
  );

  for (const lm of MANDELBROT_LANDMARKS) {
    assert.equal(lm.cx, Math.fround(lm.cx));
    assert.equal(lm.cy, Math.fround(lm.cy));
    assert.ok(0.5 / Math.exp(lm.maxLogZoom) >= 5e-5, `${lm.id} maxLogZoom too deep for float32`);

    for (const zoom of [12, 400, 7500]) {
      let minIters = 999;
      let maxIters = 0;
      let interior = 0;
      let nearFilament = 0;

      for (let iy = -3; iy <= 3; iy++) {
        for (let ix = -3; ix <= 3; ix++) {
          const sample = sampleAnalyticDeFloat32(
            lm.cx,
            lm.cy,
            ix / (6 * zoom),
            iy / (6 * zoom),
            152,
          );
          if (!sample.escaped) {
            interior++;
          } else {
            const dePx = sample.de * zoom * 720;
            if (dePx < 24) nearFilament++;
          }
          if (sample.iters < minIters) minIters = sample.iters;
          if (sample.iters > maxIters) maxIters = sample.iters;
        }
      }

      assert.ok(
        maxIters - minIters >= 25,
        `${lm.id} lacks boundary contrast in float32 at ${zoom}x (range ${minIters}..${maxIters})`,
      );
      assert.ok(
        interior <= 32,
        `${lm.id} fills too much blank interior at ${zoom}x (interior ${interior}/49)`,
      );
      assert.ok(
        nearFilament >= 4,
        `${lm.id} lacks crisp analytic DE filaments in float32 at ${zoom}x (nearFilament ${nearFilament}/49)`,
      );
    }
  }
});

test('writeMandelbrotTourState blends smoothly over the final 38% with C1-continuous zoom and roll across leg seams', () => {
  const state = createMandelbrotTourState();

  // Pure dive portion has blend = 0 and monotonically growing exponential zoom
  writeMandelbrotTourState(state, 0.2, 0.3, 0.2);
  assert.equal(state.landmarkAIndex, 0);
  assert.equal(state.blend, 0);
  const zoomEarly = state.zoomA;

  writeMandelbrotTourState(state, 0.58, 0.3, 0.2);
  assert.equal(state.blend, 0);
  assert.ok(state.zoomA > zoomEarly * 4);

  // Midpoint of the 38% handoff window sits squarely at 0.5 raised-cosine blend
  const midHandoff = (MANDELBROT_HANDOFF_START + 1.0) * 0.5;
  writeMandelbrotTourState(state, midHandoff, 0.0, 0.0);
  assert.ok(Math.abs(state.blend - 0.5) < 1e-6);

  // Verify C0 and C1 continuity across leg boundary 0.999999 -> 1.000001
  const eps = 1e-4;
  const b1 = createMandelbrotTourState();
  const b2 = createMandelbrotTourState();
  const a1 = createMandelbrotTourState();
  const a2 = createMandelbrotTourState();
  writeMandelbrotTourState(b1, 1.0 - 2 * eps, 0.0, 0.0);
  writeMandelbrotTourState(b2, 1.0 - eps, 0.0, 0.0);
  writeMandelbrotTourState(a1, 1.0 + eps, 0.0, 0.0);
  writeMandelbrotTourState(a2, 1.0 + 2 * eps, 0.0, 0.0);

  assert.ok(b2.blend > 0.999);
  assert.equal(a1.blend, 0);
  assert.equal(b2.landmarkBIndex, a1.landmarkAIndex);

  // Value continuity
  assert.ok(Math.abs(Math.log(b2.zoomB) - Math.log(a1.zoomA)) < 0.005);
  assert.ok(Math.abs(b2.angleB - a1.angleA) < 0.005);

  // Velocity (C1) continuity for both log-zoom rate and camera roll rate
  const dLogZoomBefore = (Math.log(b2.zoomB) - Math.log(b1.zoomB)) / eps;
  const dLogZoomAfter = (Math.log(a2.zoomA) - Math.log(a1.zoomA)) / eps;
  assert.ok(Math.abs(dLogZoomBefore - dLogZoomAfter) < 0.05);

  const dAngleBefore = (b2.angleB - b1.angleB) / eps;
  const dAngleAfter = (a2.angleA - a1.angleA) / eps;
  assert.ok(Math.abs(dAngleBefore - dAngleAfter) < 0.05);
});

test('computeMandelbrotDiveRate stays hypnotic at idle and scales gently with bass and reducedMotion', () => {
  const idle = computeMandelbrotDiveRate(0, 0, false);
  const musical = computeMandelbrotDiveRate(0.8, 0.6, false);
  const reduced = computeMandelbrotDiveRate(0.8, 0.6, true);

  assert.ok(idle > 0.03 && idle < 0.06);
  assert.ok(musical > idle && musical < idle * 2.0);
  assert.ok(reduced < musical);
});
