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

test('pre-drop riser detection builds clamped tension cues on 400Hz-6kHz rise with calm bass and decays smoothly on false risers', () => {
  const state = createMotionState('gyroid-tunnel');
  const ambientBands: AudioBands = {
    bass: 0.16,
    lowMid: 0.16,
    highMid: 0.18,
    mid: 0.17,
    high: 0.15,
    energy: 0.17,
    beat: 0.0,
    rawRms: 0.16,
  };

  // Settle ambient baseline for 2.0s (120 frames @ 60Hz)
  for (let i = 0; i < 120; i++) {
    stepMotionConductor(state, 1 / 60, ambientBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }
  assert.ok(state.preDropTension < 0.02, `expected calm baseline tension, got ${state.preDropTension}`);
  assert.ok(Math.abs(state.fovScale - 1.0) < 0.01, `expected baseline fovScale ~1.0, got ${state.fovScale}`);
  assert.ok(Math.abs(state.exposureScale - 1.0) < 0.01, `expected baseline exposureScale ~1.0, got ${state.exposureScale}`);

  // 1. Simulate 1.8s smooth mid/high riser (400 Hz - 6 kHz) with calm, steady sub-bass
  for (let i = 0; i < 108; i++) {
    const t = i / 107;
    const riserBands: AudioBands = {
      bass: 0.16,
      lowMid: 0.16 + 0.42 * t,
      highMid: 0.18 + 0.68 * t,
      mid: 0.17 + 0.55 * t,
      high: 0.15 + 0.60 * t,
      energy: 0.17 + 0.45 * t,
      beat: 0.0,
      rawRms: 0.17 + 0.45 * t,
    };
    stepMotionConductor(state, 1 / 60, riserBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }

  assert.ok(
    state.preDropTension > 0.45 && state.preDropTension <= 1.0,
    `expected clamped buildup tension in (0.45, 1.0], got ${state.preDropTension}`,
  );
  // Restrained cues: FOV tightens (~+5% to +12% focal length -> -3 to -5 deg), exposure pulls down -3..8%, vignette deepens
  assert.ok(
    state.fovScale >= 1.04 && state.fovScale <= 1.13,
    `expected restrained FOV tighten fovScale in [1.04, 1.13], got ${state.fovScale}`,
  );
  assert.ok(
    state.exposureScale >= 0.92 && state.exposureScale <= 0.97,
    `expected subtle exposure pull-down in [0.92, 0.97], got ${state.exposureScale}`,
  );
  assert.ok(state.vignettePull > 0.025 && state.vignettePull <= 0.08);

  // Lateral drift damp check vs zero-tension state at same phase/bands
  const dampedState = createMotionState('gyroid-tunnel');
  const undampedState = createMotionState('gyroid-tunnel');
  for (let i = 0; i < 90; i++) {
    stepMotionConductor(dampedState, 1 / 60, ambientBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
    stepMotionConductor(undampedState, 1 / 60, ambientBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }
  dampedState.preDropTension = 1.0;
  for (let i = 0; i < 60; i++) {
    // Keep preDropTension pinned via riser config vs disabled tension on undamped
    stepMotionConductor(
      dampedState,
      1 / 60,
      {bass: 0.16, lowMid: 0.5, highMid: 0.85, mid: 0.68, high: 0.72, energy: 0.55, beat: 0, rawRms: 0.5},
      'gyroid-tunnel',
      DEFAULT_LAYER_VISIBILITY,
      false,
      undefined,
      {riserSlopeThreshold: 0.0, riserMinMidHighLevel: 0.0},
    );
    stepMotionConductor(
      undampedState,
      1 / 60,
      {bass: 0.16, lowMid: 0.5, highMid: 0.85, mid: 0.68, high: 0.72, energy: 0.55, beat: 0, rawRms: 0.5},
      'gyroid-tunnel',
      DEFAULT_LAYER_VISIBILITY,
      false,
      undefined,
      {riserSlopeThreshold: 99.0},
    );
  }
  assert.ok(
    Math.abs(dampedState.rollVel) < Math.abs(undampedState.rollVel),
    'buildup tension should gently damp lateral/roll velocity',
  );

  // 2. False riser: signal drops quietly back to ambient -> tension exhales smoothly without snapping or staying dark
  for (let i = 0; i < 90; i++) {
    stepMotionConductor(state, 1 / 60, ambientBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }
  assert.ok(state.preDropTension < 0.18, `false riser tension should decay smoothly, got ${state.preDropTension}`);
  assert.ok(state.exposureScale > 0.985, `ambient exposure should recover cleanly, got ${state.exposureScale}`);

  // 3. High sub-bass variance (busy low-end groove) prevents riser tension buildup
  const bassyState = createMotionState('gyroid-tunnel');
  for (let i = 0; i < 120; i++) {
    const t = i / 119;
    const kickHit = i % 15 < 4 ? 0.88 : 0.12;
    stepMotionConductor(
      bassyState,
      1 / 60,
      {
        bass: kickHit,
        lowMid: 0.2 + 0.35 * t,
        highMid: 0.2 + 0.55 * t,
        mid: 0.2 + 0.45 * t,
        high: 0.2 + 0.50 * t,
        energy: 0.45,
        beat: kickHit,
        rawRms: 0.45,
      },
      'gyroid-tunnel',
      DEFAULT_LAYER_VISIBILITY,
      false,
    );
  }
  assert.ok(
    bassyState.preDropTension < 0.15,
    `high sub-bass variance should suppress false riser buildup, got ${bassyState.preDropTension}`,
  );
});

test('asymmetric ink-in-water drop impulses use 60-80ms attack, 600-1200ms weighted release, and ~80-120ms roll/sway phase lag', () => {
  const state = createMotionState('gyroid-tunnel');
  const quietBands: AudioBands = {
    bass: 0.12,
    lowMid: 0.12,
    highMid: 0.12,
    mid: 0.12,
    high: 0.10,
    energy: 0.12,
    beat: 0.0,
    rawRms: 0.12,
  };
  const dropBands: AudioBands = {
    bass: 0.98,
    lowMid: 0.86,
    highMid: 0.52,
    mid: 0.62,
    high: 0.45,
    energy: 0.92,
    beat: 1.0,
    rawRms: 0.90,
  };

  for (let i = 0; i < 150; i++) {
    stepMotionConductor(state, 1 / 60, quietBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
  }

  // Track single drop burst over 200ms (12 frames), then decay back to quiet for 1200ms (72 frames)
  let geoPeak = 0;
  let geoPeakFrame = 0;
  let lagPeak = 0;
  let lagPeakFrame = 0;

  for (let f = 1; f <= 12; f++) {
    stepMotionConductor(state, 1 / 60, dropBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
    if (state.dropGeoBloom > geoPeak) {
      geoPeak = state.dropGeoBloom;
      geoPeakFrame = f;
    }
    if (state.rollSwayLag > lagPeak) {
      lagPeak = state.rollSwayLag;
      lagPeakFrame = f;
    }
  }

  // Fast attack (~60-80ms): channels respond strongly by 83-100ms
  assert.ok(geoPeak > 0.60, `dropGeoBloom should bloom rapidly, got ${geoPeak}`);
  assert.ok(state.dropLightBurst > 0.60, `dropLightBurst should bloom rapidly, got ${state.dropLightBurst}`);
  assert.ok(state.dropFovPunch > 0.55, `dropFovPunch should punch rapidly, got ${state.dropFovPunch}`);
  assert.ok(state.fovScale < 0.97, `drop FOV punch should widen fovScale < 1.0, got ${state.fovScale}`);

  // Release phase: track peaks and measure viscous ink-in-water decay at ~600ms (36 frames)
  let geoAt600ms = 0;
  let lightAt600ms = 0;
  let sparkleAt600ms = 0;

  for (let f = 13; f <= 84; f++) {
    stepMotionConductor(state, 1 / 60, quietBands, 'gyroid-tunnel', DEFAULT_LAYER_VISIBILITY, false);
    if (state.dropGeoBloom > geoPeak) {
      geoPeak = state.dropGeoBloom;
      geoPeakFrame = f;
    }
    if (state.rollSwayLag > lagPeak) {
      lagPeak = state.rollSwayLag;
      lagPeakFrame = f;
    }
    if (f === 48) {
      // ~600ms after drop release starts
      geoAt600ms = state.dropGeoBloom;
      lightAt600ms = state.dropLightBurst;
      sparkleAt600ms = state.dropSparkle;
    }
  }

  const phaseOffsetMs = (lagPeakFrame - geoPeakFrame) * (1000 / 60);
  assert.ok(
    phaseOffsetMs >= 50 && phaseOffsetMs <= 160,
    `expected roll/sway lag ~80-120ms behind geometry peak, got ${phaseOffsetMs.toFixed(1)}ms`,
  );

  // Heavy bass-driven geometry and light decay significantly slower than micro-sparkle particles
  assert.ok(
    geoAt600ms > lightAt600ms * 0.95 && geoAt600ms > sparkleAt600ms * 1.4,
    `expected heavy bass geometry (${geoAt600ms.toFixed(3)}) & light (${lightAt600ms.toFixed(3)}) tail > sparkle (${sparkleAt600ms.toFixed(3)})`,
  );
  assert.ok(
    lightAt600ms > sparkleAt600ms * 1.25,
    `expected light burst (${lightAt600ms.toFixed(3)}) > micro-sparkle (${sparkleAt600ms.toFixed(3)})`,
  );

  // Viscous tail remains smoothly alive through 600-1200ms and settles cleanly without negative bounce
  assert.ok(geoAt600ms > 0.20, `geometry bloom should still drift at 600ms, got ${geoAt600ms}`);
  assert.ok(state.dropGeoBloom < geoAt600ms && state.dropGeoBloom >= 0);
  assert.ok(DEFAULT_DROP_CONFIG.impulseGeoReleaseRate < DEFAULT_DROP_CONFIG.impulseSparkleReleaseRate);
});



