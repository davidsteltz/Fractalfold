import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAutoDof,
  computeProgressiveQualityBoost,
  getApertureOffset,
  getSubpixelJitter,
  halton,
  resolveMaxProgressiveSamples,
  stepProgressiveSample,
} from './progressive';

test('halton produces well-distributed deterministic values in [0, 1)', () => {
  assert.equal(halton(1, 2), 0.5);
  assert.equal(halton(2, 2), 0.25);
  assert.equal(halton(3, 2), 0.75);
  for (let i = 1; i <= 16; i++) {
    const v2 = halton(i, 2);
    const v3 = halton(i, 3);
    assert.ok(v2 >= 0 && v2 < 1);
    assert.ok(v3 >= 0 && v3 < 1);
  }
});

test('getSubpixelJitter and getApertureOffset stay centered at sample 0 and bounded afterwards', () => {
  assert.deepEqual(getSubpixelJitter(0), [0, 0]);
  assert.deepEqual(getApertureOffset(0), [0, 0]);

  for (let i = 1; i <= 12; i++) {
    const [jx, jy] = getSubpixelJitter(i);
    assert.ok(jx >= -0.5 && jx <= 0.5);
    assert.ok(jy >= -0.5 && jy <= 0.5);

    const [ax, ay] = getApertureOffset(i);
    assert.ok(Math.hypot(ax, ay) <= 1.0001);
  }
});

test('computeAutoDof stays sharp while moving or far away and enables subtle macro bokeh up close', () => {
  assert.equal(computeAutoDof(0.3, true, 2).aperture, 0);
  assert.equal(computeAutoDof(0.3, false, 0).aperture, 0);
  assert.equal(computeAutoDof(2.4, false, 3).aperture, 0);

  const macro = computeAutoDof(0.4, false, 2);
  assert.ok(macro.aperture > 0.002 && macro.aperture <= 0.0045);
  assert.ok(macro.focusDist >= 0.18);
});

test('stepProgressiveSample resets on scene change, accumulates when still, and halts at maxSamples', () => {
  const fresh = stepProgressiveSample(8, 8, true, false);
  assert.equal(fresh.sampleIndex, 0);
  assert.equal(fresh.blendWeight, 1);
  assert.equal(fresh.shouldRender, true);

  const s1 = stepProgressiveSample(1, 8, false, false);
  assert.equal(s1.sampleIndex, 1);
  assert.equal(s1.blendWeight, 0.5);
  assert.equal(s1.shouldRender, true);
  assert.equal(s1.converged, false);

  const last = stepProgressiveSample(7, 8, false, false);
  assert.equal(last.sampleIndex, 7);
  assert.equal(last.blendWeight, 0.125);
  assert.equal(last.shouldRender, true);
  assert.equal(last.converged, true);

  const idle = stepProgressiveSample(8, 8, false, false);
  assert.equal(idle.shouldRender, false);
  assert.equal(idle.converged, true);
});

test('stepProgressiveSample honors ~150 ms settle delay before multi-sample accumulation', () => {
  // During settle delay (< 0.15s), after sample 0 has completed, wait without accumulating
  const waiting = stepProgressiveSample(1, 16, false, false, 0.08);
  assert.equal(waiting.shouldRender, false);
  assert.equal(waiting.converged, false);

  // Once settled (>= 0.15s), resume accumulation on sample 1
  const settled = stepProgressiveSample(1, 16, false, false, 0.16);
  assert.equal(settled.shouldRender, true);
  assert.equal(settled.sampleIndex, 1);
  assert.equal(settled.blendWeight, 0.5);
});

test('resolveMaxProgressiveSamples caps safely by GPU capability tier', () => {
  assert.equal(resolveMaxProgressiveSamples(true, false, false), 16, 'Software WebGL caps at 16');
  assert.equal(resolveMaxProgressiveSamples(false, true, false), 32, 'HDR fallback caps at 32');
  assert.equal(resolveMaxProgressiveSamples(false, false, true), 32, 'Touch/mobile caps at 32');
  assert.equal(resolveMaxProgressiveSamples(false, false, false, false), 48, 'Hardware standard caps at 48');
  assert.equal(resolveMaxProgressiveSamples(false, false, false, true), 64, 'Cinema focus locked caps at 64');
  assert.equal(resolveMaxProgressiveSamples(false, false, false, false, true), 12, 'Embedded standard caps gently at 12');
  assert.equal(resolveMaxProgressiveSamples(false, false, false, true, true), 16, 'Embedded locked focus caps gently at 16');

  const q0 = computeProgressiveQualityBoost(0, false);
  assert.equal(q0.stepBoost, 0);
  assert.equal(q0.aoTaps, 4);
  assert.equal(q0.shadowSteps, 16);

  const q10 = computeProgressiveQualityBoost(10, false);
  assert.ok(q10.stepBoost >= 15);
  assert.equal(q10.aoTaps, 6);
  assert.equal(q10.shadowSteps, 24);
});

