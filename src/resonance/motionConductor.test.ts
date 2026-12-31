import assert from 'node:assert/strict';
import test from 'node:test';
import {MANDELBROT_MAX_SAFE_ZOOM} from './mandelbrotTour';
import {
  createMotionState,
  DEFAULT_DROP_CONFIG,
  DEFAULT_LAYER_VISIBILITY,
  expandDynamicHeadroom,
  getMotionModeId,
  getVisualizerMotionProfile,
  stepMotionConductor,
  VISUALIZER_MOTION_PROFILES,
} from './motionConductor';
import {RESONANCE_SHADERS, type AudioBands} from './types';

const IDLE_BANDS: AudioBands = {
  bass: 0.18,
  lowMid: 0.16,
  highMid: 0.14,
  mid: 0.15,
  high: 0.12,
  energy: 0.16,
  beat: 0.0,
  rawRms: 0.16,
};

const ENERGETIC_BANDS: AudioBands = {
  bass: 0.85,
  lowMid: 0.72,
  highMid: 0.68,
  mid: 0.70,
  high: 0.82,
  energy: 0.78,
  beat: 0.90,
  rawRms: 0.80,
};

test('every Resonance Chamber preset declares a valid 5-layer profile and bounded parallax multipliers', () => {
  for (const shader of RESONANCE_SHADERS) {
    const profile = VISUALIZER_MOTION_PROFILES[shader.id];
    assert.ok(profile, `missing motion profile for ${shader.id}`);

    // Parallax hierarchy: Field (0.2–0.3x) < Fractals (1.0x) < Ribbons (1.1–1.2x) < Dust (1.35–1.6x)
    assert.ok(profile.parallax.field >= 0.20 && profile.parallax.field <= 0.30);
    assert.ok(profile.parallax.ribbons >= 1.10 && profile.parallax.ribbons <= 1.20);
    assert.ok(profile.parallax.dust >= 1.35 && profile.parallax.dust <= 1.60);

    // Layer weights in [0, 1] with locked 1.0 hero Fractals layer
    assert.equal(profile.layers.fractals, 1.0);
    assert.ok(profile.layers.field >= 0 && profile.layers.field <= 1);
    assert.ok(profile.layers.ribbons >= 0 && profile.layers.ribbons <= 1);
    assert.ok(profile.layers.dust >= 0 && profile.layers.dust <= 1);
    assert.ok(profile.layers.lighting >= 0 && profile.layers.lighting <= 1);
  }

  // Chladni Plate stays crisp and stage-clean with restrained dust & ribbons
  const chladni = getVisualizerMotionProfile('chladni');
  assert.equal(chladni.mode, 'plate');
  assert.ok(chladni.layers.ribbons <= 0.2);
  assert.ok(chladni.layers.dust <= 0.2);
});

test('stepMotionConductor mutates state in-place with smooth travel, elastic ribbon lag, and sweeping key light', () => {
  const state = createMotionState('gyroid-tunnel');
  const originalRef = state;

  for (let i = 0; i < 60; i++) {
    const ret = stepMotionConductor(
      state,
      1 / 60,
      i < 30 ? IDLE_BANDS : ENERGETIC_BANDS,
      'gyroid-tunnel',
      DEFAULT_LAYER_VISIBILITY,
      false,
    );
    assert.equal(ret, originalRef, 'Motion Conductor must update in-place with zero allocations');
  }

  assert.equal(state.mode, 'tunnel');
  assert.equal(state.modeId, getMotionModeId('tunnel'));
  assert.ok(state.travel > 0.7, 'tunnel travel should advance smoothly');
  assert.ok(state.phase > 0.7, 'phase should advance smoothly');
  assert.ok(state.velocity > 0.8, 'velocity should lift with bass & beat');
  assert.ok(Math.abs(state.curveOffsetX - state.ribbonLagX) > 1e-4, 'Layer 3 ribbons should trail curveOffset');

  // Sweeping Layer 5 key light stays unit-normalized
  const lightLen = Math.hypot(state.lightDirX, state.lightDirY, state.lightDirZ);
  assert.ok(Math.abs(lightLen - 1.0) < 1e-5);
});

test('stepMotionConductor strictly clamps dive zoom within perturbation bounds and respects layer toggles', () => {
  const state = createMotionState('mandelbrot-dive');

  // Even if an oversized zoom is passed, conductor enforces MANDELBROT_MAX_SAFE_ZOOM
  stepMotionConductor(
    state,
    1 / 60,
    ENERGETIC_BANDS,
    'mandelbrot-dive',
    {field: false, ribbons: false, dust: false, lighting: false},
    false,
    1e20,
  );
  assert.equal(state.mode, 'dive');
  assert.equal(state.zoom, MANDELBROT_MAX_SAFE_ZOOM);
  assert.ok(0.5 * state.scale >= 5e-18, 'scale must stay inside perturbation normal delta bounds');

  // After ~1s with toggles off, weights decay smoothly near 0 while Layer 2 Fractals stays 1.0
  for (let i = 0; i < 90; i++) {
    stepMotionConductor(
      state,
      1 / 60,
      IDLE_BANDS,
      'mandelbrot-dive',
      {field: false, ribbons: false, dust: false, lighting: false},
      false,
      2500,
    );
  }
  assert.equal(state.wFractals, 1.0);
  assert.ok(state.wField < 0.01);
  assert.ok(state.wRibbons < 0.01);
  assert.ok(state.wDust < 0.01);
  assert.ok(state.wLighting < 0.01);
});

test('stepMotionConductor applies 2nd-order viscous inertia without snapping and tames Kaleido-Torus motion', () => {
  const kaleido = getVisualizerMotionProfile('kaleido-torus');
  assert.ok(kaleido.baseSpeed <= 0.7, `expected calm kaleido speed, got ${kaleido.baseSpeed}`);
  assert.ok(kaleido.rollSpeed <= 0.04, `expected calm kaleido rollSpeed, got ${kaleido.rollSpeed}`);
  assert.ok(kaleido.bankStrength <= 0.25, `expected calm kaleido bankStrength, got ${kaleido.bankStrength}`);

  const state = createMotionState('kaleido-torus');
  // Settle cleanly at zero first
  for (let i = 0; i < 180; i++) {
    stepMotionConductor(
      state,
      1 / 60,
      {bass: 0, lowMid: 0, highMid: 0, mid: 0, high: 0, energy: 0, beat: 0, rawRms: 0},
      'kaleido-torus',
      DEFAULT_LAYER_VISIBILITY,
      false,
    );
  }
  const zeroBass = state.bass;

  // Apply a sudden step impulse to 1.0: 2nd-order filter should bloom gradually (tiny delta on frame 1, never snapping or overshooting)
  stepMotionConductor(
    state,
    1 / 60,
    {bass: 1, lowMid: 1, highMid: 1, mid: 1, high: 1, energy: 1, beat: 1, rawRms: 1},
    'kaleido-torus',
    DEFAULT_LAYER_VISIBILITY,
    false,
  );
  const frame1Delta = state.bass - zeroBass;
  assert.ok(frame1Delta < 0.01, `2nd-order filter should have gentle onset, got ${frame1Delta}`);

  let prevBass = state.bass;
  let peakLowMid = state.lowMid;
  for (let i = 0; i < 60; i++) {
    stepMotionConductor(
      state,
      1 / 60,
      {bass: 1, lowMid: 1, highMid: 1, mid: 1, high: 1, energy: 1, beat: 1, rawRms: 1},
      'kaleido-torus',
      DEFAULT_LAYER_VISIBILITY,
      false,
    );
    assert.ok(state.bass >= prevBass, 'monotonically blooms toward sustained peak without ringing');
    assert.ok(state.bass <= 1.0 && state.lowMid <= 1.0 && state.highMid <= 1.0);
    prevBass = state.bass;
    peakLowMid = Math.max(peakLowMid, state.lowMid);
  }
  assert.ok(peakLowMid > 0.7 && peakLowMid < 0.99);
});

test('stepMotionConductor vis* shader envelopes track 120 BPM musical transients without over-damping', () => {
  const state = createMotionState('mandelbrot-dive');
  for (let i = 0; i < 60; i++) {
    stepMotionConductor(
      state,
      1 / 60,
      {bass: 0.1, lowMid: 0.1, highMid: 0.1, mid: 0.1, high: 0.1, energy: 0.1, beat: 0, rawRms: 0.1},
      'mandelbrot-dive',
      DEFAULT_LAYER_VISIBILITY,
      false,
    );
  }

  // Apply a 100ms (6-frame) kick/beat impact
  for (let i = 0; i < 6; i++) {
    stepMotionConductor(
      state,
      1 / 60,
      {bass: 0.9, lowMid: 0.7, highMid: 0.75, mid: 0.72, high: 0.85, energy: 0.8, beat: 0.95, rawRms: 0.8},
      'mandelbrot-dive',
      DEFAULT_LAYER_VISIBILITY,
      false,
    );
  }

  assert.ok(
    state.visBeat > 0.65,
    `expected responsive shader beat envelope > 0.65 after 100ms kick, got ${state.visBeat}`,
  );
  assert.ok(
    state.visBass > 0.55,
    `expected responsive shader bass envelope > 0.55 after 100ms kick, got ${state.visBass}`,
  );
  assert.ok(
    state.visBeat > state.beat * 1.5,
    'visual beat envelope should respond substantially faster than heavy camera inertia',
  );
});

test('stepMotionConductor applies asymmetric ink-in-water envelopes, 2nd-order spring weight, and dt clamping', () => {
  const state = createMotionState('gyroid-tunnel');
  const zeroBands: AudioBands = {
    bass: 0,
    lowMid: 0,
    highMid: 0,
    mid: 0,
    high: 0,
    energy: 0,
    beat: 0,
    rawRms: 0,
  };
  const impulseBands: AudioBands = {
    bass: 1,
    lowMid: 1,
    highMid: 1,
    mid: 1,
    high: 1,
    energy: 1,
    beat: 1,
    rawRms: 1,
  };

  for (let i = 0; i < 60; i++) {
    stepMotionConductor(state, 1 / 60, zeroBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }

  // Attack: measure ~66ms (4 frames @ 60Hz) and ~83ms (5 frames @ 60Hz) warm bloom
  for (let i = 0; i < 4; i++) {
    stepMotionConductor(state, 1 / 60, impulseBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }
  const trebleAt66ms = state.visTreble;
  const midAt66ms = state.visMid;
  stepMotionConductor(state, 1 / 60, impulseBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  const bassAt83ms = state.visBass;

  assert.ok(trebleAt66ms > midAt66ms, 'treble bloom should lead mid bloom');
  assert.ok(trebleAt66ms > 0.65 && bassAt83ms > 0.58, 'all bands should register cleanly within 40-90ms');

  // Saturate at 1.0 then measure long silk release decay (~300ms treble vs ~550ms bass)
  for (let i = 0; i < 90; i++) {
    stepMotionConductor(state, 1 / 60, impulseBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }
  const peakVel = state.velocity;
  for (let i = 0; i < 18; i++) {
    stepMotionConductor(state, 1 / 60, zeroBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }
  const trebleAt300ms = state.visTreble;
  const midAt300ms = state.visMid;
  const bassAt300ms = state.visBass;
  assert.ok(
    bassAt300ms > midAt300ms && midAt300ms > trebleAt300ms,
    `expected staggered silk decay bass(${bassAt300ms}) > mid(${midAt300ms}) > treble(${trebleAt300ms})`,
  );
  assert.ok(bassAt300ms > 0.30 && trebleAt300ms > 0.12 && trebleAt300ms < 0.38);

  // Spring velocity coasts smoothly rather than dropping off a cliff
  assert.ok(state.velocity < peakVel && state.velocity > 0.72);

  // Tab-switch huge dt spike (2.5s) clamps cleanly without exploding travel, curveOffset, or roll
  const beforeSpikeTravel = state.travel;
  stepMotionConductor(state, 2.5, impulseBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  assert.ok(state.travel - beforeSpikeTravel < 0.15, 'dt clamping should prevent tab-switch travel jump');
  assert.ok(Number.isFinite(state.curveOffsetX) && Math.abs(state.curveOffsetX) < 1.0);
  assert.ok(Number.isFinite(state.roll) && Math.abs(state.rollVel) < 2.0);
});

test('Mycelial Canopy binds to canopy motion mode 5 with upward drift and full 5-layer reactivity', () => {
  const profile = getVisualizerMotionProfile('mycelial-canopy');
  assert.equal(profile.mode, 'canopy');
  assert.equal(getMotionModeId('canopy'), 5);

  const state = createMotionState('mycelial-canopy');
  for (let i = 0; i < 30; i++) {
    stepMotionConductor(state, 1 / 60, ENERGETIC_BANDS, 'mycelial-canopy', DEFAULT_LAYER_VISIBILITY, false);
  }
  assert.equal(state.mode, 'canopy');
  assert.equal(state.modeId, 5);
  assert.ok(state.travel > 0.25, 'canopy travel should advance smoothly');
});

test('Honmoon Arena binds to honmoon motion mode 6 with concert 5-layer parallax and smooth stepping', () => {
  const profile = getVisualizerMotionProfile('honmoon-arena');
  assert.equal(profile.mode, 'honmoon');
  assert.equal(getMotionModeId('honmoon'), 6);
  assert.equal(profile.parallax.field, 0.25);
  assert.equal(profile.parallax.ribbons, 1.15);
  assert.equal(profile.parallax.dust, 1.45);

  const state = createMotionState('honmoon-arena');
  for (let i = 0; i < 30; i++) {
    stepMotionConductor(state, 1 / 60, ENERGETIC_BANDS, 'honmoon-arena', DEFAULT_LAYER_VISIBILITY, false);
  }
  assert.equal(state.mode, 'honmoon');
  assert.equal(state.modeId, 6);
  assert.ok(state.travel > 0.2, 'honmoon travel should advance smoothly');
});

test("Luthier's Grain binds to hearth motion mode 7 with acoustic 5-layer parallax and warm gentle drift", () => {
  const profile = getVisualizerMotionProfile('luthiers-grain');
  assert.equal(profile.mode, 'hearth');
  assert.equal(getMotionModeId('hearth'), 7);
  assert.equal(profile.parallax.field, 0.25);
  assert.equal(profile.parallax.ribbons, 1.15);
  assert.equal(profile.parallax.dust, 1.45);

  const state = createMotionState('luthiers-grain');
  for (let i = 0; i < 30; i++) {
    stepMotionConductor(state, 1 / 60, ENERGETIC_BANDS, 'luthiers-grain', DEFAULT_LAYER_VISIBILITY, false);
  }
  assert.equal(state.mode, 'hearth');
  assert.equal(state.modeId, 7);
  assert.ok(state.travel > 0.15, 'hearth travel should advance gently');
});

test('Quiet Hours binds to vesperine motion mode 8 with extra-gentle nocturnal 5-layer coupling', () => {
  const profile = getVisualizerMotionProfile('quiet-hours');
  assert.equal(profile.mode, 'vesperine');
  assert.equal(getMotionModeId('vesperine'), 8);
  assert.ok(profile.baseSpeed <= 0.30, `expected extra-gentle nocturnal drift, got ${profile.baseSpeed}`);
  assert.equal(profile.parallax.field, 0.25);
  assert.equal(profile.parallax.ribbons, 1.15);
  assert.equal(profile.parallax.dust, 1.45);

  const state = createMotionState('quiet-hours');
  for (let i = 0; i < 30; i++) {
    stepMotionConductor(state, 1 / 60, ENERGETIC_BANDS, 'quiet-hours', DEFAULT_LAYER_VISIBILITY, false);
  }
  assert.equal(state.mode, 'vesperine');
  assert.equal(state.modeId, 8);
  assert.ok(state.travel > 0.10, 'vesperine travel should advance gently');
});

test('Mīzān binds to mizan motion mode 9 with Abbasid dome 5-layer parallax and gentle sanctuary glide', () => {
  const profile = getVisualizerMotionProfile('mizan');
  assert.equal(profile.mode, 'mizan');
  assert.equal(getMotionModeId('mizan'), 9);
  assert.ok(profile.baseSpeed <= 0.34, `expected reverent sanctuary drift, got ${profile.baseSpeed}`);
  assert.equal(profile.parallax.field, 0.25);
  assert.equal(profile.parallax.ribbons, 1.15);
  assert.equal(profile.parallax.dust, 1.45);

  const state = createMotionState('mizan');
  for (let i = 0; i < 30; i++) {
    stepMotionConductor(state, 1 / 60, ENERGETIC_BANDS, 'mizan', DEFAULT_LAYER_VISIBILITY, false);
  }
  assert.equal(state.mode, 'mizan');
  assert.equal(state.modeId, 9);
  assert.ok(state.travel > 0.10, 'mizan travel should advance reverently');
});

test('expandDynamicHeadroom preserves calm stillness on ambient signals and expands headroom on drops', () => {
  // Ambient stillness: quiet signals below knee (0.36) are strictly sublinear or equal to input
  assert.ok(expandDynamicHeadroom(0.15, 0.0) <= 0.15);
  assert.ok(expandDynamicHeadroom(0.30, 0.0) <= 0.30);
  assert.equal(expandDynamicHeadroom(0.0, 0.0), 0.0);

  // Smoothness across the knee
  const justBelow = expandDynamicHeadroom(0.359, 0.0);
  const justAbove = expandDynamicHeadroom(0.361, 0.0);
  assert.ok(Math.abs(justAbove - justBelow) < 0.01);

  // Large drop headroom expansion: when dropSurge is high (1.0) and band is saturated (1.0),
  // dynamic headroom expands cleanly beyond 1.45x (typically ~1.65x)
  const fullDropHeadroom = expandDynamicHeadroom(1.0, 1.0);
  assert.ok(fullDropHeadroom >= 1.45 && fullDropHeadroom <= 1.70, `expected 1.45-1.70, got ${fullDropHeadroom}`);

  // Without drop surge, standard peak headroom is poised (~1.12x)
  const idlePeak = expandDynamicHeadroom(1.0, 0.0);
  assert.ok(idlePeak >= 1.05 && idlePeak <= 1.20, `expected 1.05-1.20, got ${idlePeak}`);

  // Monotonicity: strictly increasing with audio band strength
  assert.ok(expandDynamicHeadroom(0.2, 0.5) < expandDynamicHeadroom(0.5, 0.5));
  assert.ok(expandDynamicHeadroom(0.5, 0.5) < expandDynamicHeadroom(0.8, 0.5));
  assert.ok(expandDynamicHeadroom(0.8, 0.5) < expandDynamicHeadroom(1.0, 0.5));
});

test('rolling-baseline drop detector gates drops behind energy contrast and refractory cooldown', () => {
  const state = createMotionState('gyroid-tunnel');

  const quietBands: AudioBands = {
    bass: 0.12,
    lowMid: 0.10,
    highMid: 0.10,
    mid: 0.10,
    high: 0.08,
    energy: 0.11,
    beat: 0.0,
    rawRms: 0.10,
  };

  // Seed 2.5s of quiet baseline (150 frames @ 60Hz)
  for (let i = 0; i < 150; i++) {
    stepMotionConductor(state, 1 / 60, quietBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }

  assert.ok(state.dropLongBaseline < 0.20, `expected adapted baseline < 0.20, got ${state.dropLongBaseline}`);
  assert.equal(state.dropSurge, 0.0, 'dropSurge should remain 0 during quiet baseline');

  // 1. Snare/hi-hat chatter without sub-bass/low-mid should NOT trigger drop detector
  const highChatterBands: AudioBands = {
    bass: 0.12,
    lowMid: 0.10,
    highMid: 0.90,
    mid: 0.40,
    high: 0.95,
    energy: 0.35,
    beat: 0.0,
    rawRms: 0.30,
  };
  stepMotionConductor(state, 1 / 60, highChatterBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  stepMotionConductor(state, 1 / 60, highChatterBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  assert.ok(state.dropTarget < 0.10, 'treble/snare chatter should not trigger drop detector');
  assert.ok(state.dropSurge < 0.10, 'dropSurge should remain calm on treble chatter');

  // 2. Genuine sub-bass & low-mid drop spike
  const dropBands: AudioBands = {
    bass: 0.98,
    lowMid: 0.88,
    highMid: 0.50,
    mid: 0.60,
    high: 0.40,
    energy: 0.92,
    beat: 1.0,
    rawRms: 0.90,
  };
  for (let i = 0; i < 5; i++) {
    stepMotionConductor(state, 1 / 60, dropBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }
  assert.ok(state.dropSurge > 0.30, `dropSurge should commandingly swell within 83ms, got ${state.dropSurge}`);
  assert.ok(state.dropCooldownTimer > 0.30, `refractory cooldown should engage, got ${state.dropCooldownTimer}`);

  for (let i = 0; i < 5; i++) {
    stepMotionConductor(state, 1 / 60, dropBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }
  assert.ok(state.dropSurge > 0.50, `dropSurge should reach commanding crest by 167ms, got ${state.dropSurge}`);
  assert.ok(state.dropHeadroom > 1.30, `dropHeadroom should expand, got ${state.dropHeadroom}`);
  assert.ok(state.visBass > 1.20, `visBass should have expanded dynamic headroom on drop, got ${state.visBass}`);

  // 3. Rapid staccato hit during refractory period should NOT re-trigger fresh drop surge
  const cooldownBefore = state.dropCooldownTimer;
  stepMotionConductor(state, 1 / 60, dropBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  assert.ok(state.dropCooldownTimer < cooldownBefore, 'cooldown timer should tick down');

  // 4. Ink-in-water silky decay: after drop ends, decay settles without negative bounce or snapping
  for (let i = 0; i < 90; i++) {
    stepMotionConductor(state, 1 / 60, quietBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }
  assert.ok(state.dropSurge < 0.20, `dropSurge should silkily decay, got ${state.dropSurge}`);
  assert.ok(state.dropSurge >= 0.0, 'dropSurge must never bounce below zero');
  assert.equal(state.dropCooldownTimer, 0.0, 'cooldown timer should expire cleanly after 1s');
});


