import test from 'node:test';
import assert from 'node:assert/strict';
import {createCameraState, probeCenterCrossFocusDistance} from './math';
import {getRealmById} from './realms';
import {
  AF_SETTLE_DELAY_SECONDS,
  computeAutoDof,
  computeProgressiveQualityBoost,
  computeStillnessRefinement,
  createAutofocusRuntimeState,
  DEFAULT_CINEMA_FOCUS,
  getApertureOffset,
  getSubpixelJitter,
  halton,
  resetAutofocusRuntime,
  resolveMaxProgressiveSamples,
  setAutofocusTarget,
  stepAutofocusRuntime,
  stepProgressiveSample,
  writeStillnessSampleSeed,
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

test('computeAutoDof supports AF by default, temporary manual lock override, and sharp unlocked Manual mode', () => {
  assert.equal(DEFAULT_CINEMA_FOCUS.mode, 'auto');

  const afStill = computeAutoDof(2.0, false, 3, DEFAULT_CINEMA_FOCUS, 1.85);
  assert.equal(afStill.focusDist, 1.85);
  assert.ok(afStill.aperture > 0 && afStill.aperture <= 0.0115);

  const afMoving = computeAutoDof(2.0, true, 3, DEFAULT_CINEMA_FOCUS, 1.85);
  assert.equal(afMoving.aperture, 0);

  const manualUnlocked = computeAutoDof(
    0.4,
    false,
    4,
    {mode: 'manual', locked: false, focusDist: 2.0, fStop: 2.0},
    1.5,
  );
  assert.equal(manualUnlocked.aperture, 0);

  const manualLocked = computeAutoDof(
    2.0,
    false,
    4,
    {mode: 'manual', locked: true, focusDist: 1.4, fStop: 1.8},
    3.0,
  );
  assert.equal(manualLocked.focusDist, 1.4);
  assert.ok(manualLocked.aperture > afStill.aperture);
});

test('stepAutofocusRuntime triggers probe after ~210 ms low velocity and breathes smoothly with damped overshoot', () => {
  const af = createAutofocusRuntimeState(1.2);
  assert.ok(AF_SETTLE_DELAY_SECONDS >= 0.18 && AF_SETTLE_DELAY_SECONDS <= 0.25);

  // While moving, never triggers probe
  for (let i = 0; i < 20; i++) {
    const res = stepAutofocusRuntime(af, 0.2, 0.05, true, 0.016);
    assert.equal(res.needsProbe, false);
    assert.equal(res.justSettled, false);
  }

  // Once still, triggers probe once around ~210 ms
  let probeCount = 0;
  for (let i = 0; i < 25; i++) {
    const res = stepAutofocusRuntime(af, 0, 0, false, 0.016);
    if (res.needsProbe) probeCount += 1;
  }
  assert.equal(probeCount, 1, 'should fire exactly one probe after settling');

  // Set new AF target and step spring: verify subtle damped overshoot (~1-6%) and clean settle within ~1s
  const started = setAutofocusTarget(af, 3.0);
  assert.equal(started, true);
  let maxDist = af.currentDist;
  let settledFrame = -1;
  for (let f = 0; f < 90; f++) {
    const res = stepAutofocusRuntime(af, 0, 0, false, 0.016);
    if (af.currentDist > maxDist) maxDist = af.currentDist;
    if (res.justSettled) {
      settledFrame = f;
      break;
    }
  }
  assert.ok(maxDist > 3.01 && maxDist < 3.16, `expected gentle optical overshoot, got peak ${maxDist}`);
  assert.ok(settledFrame >= 18 && settledFrame <= 65, `expected settle in ~350-650ms, got frame ${settledFrame}`);
  assert.equal(af.currentDist, 3.0);
  assert.equal(af.rackActive, false);

  // Tiny jitter below deadband does not re-trigger hunting
  assert.equal(setAutofocusTarget(af, 3.015), false);
  assert.equal(af.rackActive, false);

  resetAutofocusRuntime(af, 2.5);
  assert.equal(af.currentDist, 2.5);
  assert.equal(af.probeCompleted, false);
});

test('probeCenterCrossFocusDistance estimates stable subject distance on Mandelbulb spawn and handles open sky', () => {
  const realm = getRealmById('mandelbulb');
  const cam = createCameraState(realm.spawnPos, realm.spawnYaw, realm.spawnPitch);
  const probe = probeCenterCrossFocusDistance(cam, 1280, 720, 'mandelbulb', realm.defaults, 1.25);
  assert.equal(probe.hit, true);
  assert.ok(probe.focusDist > 0.5 && probe.focusDist < 4.5, `unexpected focus distance ${probe.focusDist}`);

  // Looking directly away from the Mandelbulb (+Z) into open sky should report miss gracefully
  const skyCam = createCameraState({x: 0, y: 0, z: 4.5}, Math.PI, 0);
  const miss = probeCenterCrossFocusDistance(skyCam, 1280, 720, 'mandelbulb', realm.defaults, 1.25);
  assert.equal(miss.hit, false);
});

test('computeStillnessRefinement and writeStillnessSampleSeed ramp cleanly during extended stillness', () => {
  const seed: [number, number] = [1, 1];
  writeStillnessSampleSeed(0, seed);
  assert.deepEqual(seed, [0, 0]);
  writeStillnessSampleSeed(5, seed);
  assert.ok(seed[0] > 0 && seed[0] < 1);
  assert.ok(seed[1] > 0 && seed[1] < 1);

  assert.equal(computeStillnessRefinement(0, 48, 0), 0);
  const early = computeStillnessRefinement(2, 48, 0.3);
  const mid = computeStillnessRefinement(12, 48, 2.0);
  const deep = computeStillnessRefinement(40, 48, 5.5);
  assert.equal(early, 0);
  assert.ok(mid > 0.1 && mid < 0.9, `expected mid stillness ramp, got ${mid}`);
  assert.ok(deep >= 0.95 && deep <= 1.0, `expected converged deep stillness refinement, got ${deep}`);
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


