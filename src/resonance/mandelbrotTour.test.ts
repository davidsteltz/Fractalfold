import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeMandelbrotDiveRate,
  createMandelbrotTourState,
  MANDELBROT_HANDOFF_START,
  MANDELBROT_LANDMARKS,
  splitDoubleSingle,
  writeMandelbrotTourState,
} from './mandelbrotTour';

interface SampleDeResult {
  escaped: boolean;
  iters: number;
  de: number;
}

function sampleAnalyticDe(cx: number, cy: number, maxIters = 152): SampleDeResult {
  let zx = 0;
  let zy = 0;
  let dzx = 0;
  let dzy = 0;

  for (let i = 0; i < maxIters; i++) {
    const nextDzx = 2 * (zx * dzx - zy * dzy) + 1;
    const nextDzy = 2 * (zx * dzy + zy * dzx);
    dzx = nextDzx;
    dzy = nextDzy;

    const x2 = zx * zx;
    const y2 = zy * zy;
    zy = 2 * zx * zy + cy;
    zx = x2 - y2 + cx;

    const r2 = zx * zx + zy * zy;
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

test('splitDoubleSingle preserves deep coordinates far beyond float32 precision', () => {
  for (const lm of MANDELBROT_LANDMARKS) {
    const [hiX, loX] = splitDoubleSingle(lm.cx);
    const [hiY, loY] = splitDoubleSingle(lm.cy);
    assert.equal(hiX, Math.fround(hiX));
    assert.equal(loX, Math.fround(loX));
    assert.ok(Math.abs(hiX + loX - lm.cx) < 1e-13, `${lm.id} X double-single error too large`);
    assert.ok(Math.abs(hiY + loY - lm.cy) < 1e-13, `${lm.id} Y double-single error too large`);
  }
});

test('all four boundary-hugging Mandelbrot landmarks stay rich in analytic DE filaments from entry through 200,000x zoom', () => {
  assert.equal(MANDELBROT_LANDMARKS.length, 4);
  assert.deepEqual(
    MANDELBROT_LANDMARKS.map((lm) => lm.id),
    ['seahorse-junction', 'misiurewicz-star', 'elephant-cusp', 'triple-spiral-arm'],
  );

  for (const lm of MANDELBROT_LANDMARKS) {
    assert.ok(
      lm.minLogZoom >= 2.4 && lm.maxLogZoom <= 12.4,
      `${lm.id} log-zoom window should open inside crisp spirals and stay inside double-single headroom`,
    );

    for (const zoom of [100, 10_000, 200_000]) {
      let minIters = 999;
      let maxIters = 0;
      let interior = 0;
      let nearFilament = 0;

      for (let iy = -3; iy <= 3; iy++) {
        for (let ix = -3; ix <= 3; ix++) {
          const sample = sampleAnalyticDe(
            lm.cx + ix / (3 * zoom),
            lm.cy + iy / (3 * zoom),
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
        maxIters - minIters >= 35,
        `${lm.id} lacks boundary contrast at ${zoom}x (range ${minIters}..${maxIters})`,
      );
      assert.ok(
        interior <= 32,
        `${lm.id} fills too much blank interior at ${zoom}x (interior ${interior}/49)`,
      );
      assert.ok(
        nearFilament >= 4,
        `${lm.id} lacks crisp analytic DE filaments at ${zoom}x (nearFilament ${nearFilament}/49)`,
      );
    }
  }
});

test('writeMandelbrotTourState is seamless across landmark handoff and leg boundaries', () => {
  const state = createMandelbrotTourState();

  // Mid-leg dive has blend = 0 and monotonically growing exponential zoom
  writeMandelbrotTourState(state, 0.25, 0.3, 0.2);
  assert.equal(state.landmarkAIndex, 0);
  assert.equal(state.blend, 0);
  const zoomEarly = state.zoomA;

  writeMandelbrotTourState(state, 0.65, 0.3, 0.2);
  assert.equal(state.blend, 0);
  assert.ok(state.zoomA > zoomEarly * 5);

  // During handoff window blend ramps smoothly in (0, 1)
  writeMandelbrotTourState(state, (MANDELBROT_HANDOFF_START + 1.0) * 0.5, 0.0, 0.0);
  assert.ok(state.blend > 0.2 && state.blend < 0.8);

  // Verify C0/C1 continuity across leg boundary 0.999999 -> 1.000001
  const before = createMandelbrotTourState();
  const after = createMandelbrotTourState();
  writeMandelbrotTourState(before, 0.999999, 0.4, 0.3);
  writeMandelbrotTourState(after, 1.000001, 0.4, 0.3);

  assert.ok(before.blend > 0.999);
  assert.equal(after.blend, 0);
  assert.equal(before.landmarkBIndex, after.landmarkAIndex);
  assert.ok(Math.abs(before.zoomB - after.zoomA) / after.zoomA < 0.002);
  assert.ok(Math.abs(before.angleB - after.angleA) < 0.002);
});

test('computeMandelbrotDiveRate stays graceful at idle and scales gently with bass and reducedMotion', () => {
  const idle = computeMandelbrotDiveRate(0, 0, false);
  const musical = computeMandelbrotDiveRate(0.8, 0.6, false);
  const reduced = computeMandelbrotDiveRate(0.8, 0.6, true);

  assert.ok(idle > 0.02 && idle < 0.05);
  assert.ok(musical > idle && musical < idle * 2.0);
  assert.ok(reduced < musical);
});
