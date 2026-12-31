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

function escapeCount(cx: number, cy: number, maxIters = 140): number {
  let zx = 0;
  let zy = 0;
  for (let i = 0; i < maxIters; i++) {
    const x2 = zx * zx;
    const y2 = zy * zy;
    if (x2 + y2 > 256) return i;
    zy = 2 * zx * zy + cy;
    zx = x2 - y2 + cx;
  }
  return maxIters;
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

test('all four Mandelbrot landmarks stay rich on the fractal boundary through 250,000x zoom', () => {
  assert.equal(MANDELBROT_LANDMARKS.length, 4);
  for (const lm of MANDELBROT_LANDMARKS) {
    for (const zoom of [100, 10_000, 250_000]) {
      let minE = 999;
      let maxE = 0;
      let interior = 0;
      for (let iy = -3; iy <= 3; iy++) {
        for (let ix = -3; ix <= 3; ix++) {
          const e = escapeCount(lm.cx + ix / (3 * zoom), lm.cy + iy / (3 * zoom), 140);
          if (e === 140) interior++;
          if (e < minE) minE = e;
          if (e > maxE) maxE = e;
        }
      }
      assert.ok(
        maxE - minE >= 40,
        `${lm.id} lacks boundary contrast at ${zoom}x (range ${minE}..${maxE})`,
      );
      assert.ok(
        interior >= 1 && interior <= 36,
        `${lm.id} is overly interior or flat exterior at ${zoom}x (interior ${interior}/49)`,
      );
    }
  }
});

test('writeMandelbrotTourState is seamless across landmark handoff and leg boundaries', () => {
  const state = createMandelbrotTourState();

  // Mid-leg dive has blend = 0 and monotonically growing zoom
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
