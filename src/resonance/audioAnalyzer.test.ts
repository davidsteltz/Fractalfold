import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AudioReactiveEngine,
  averageBinRange,
  calculateFrequencyBandIndices,
  computeSilentDriftBands,
  dampBand,
  extractReactiveBandEnergy,
  stepBeatDetector,
} from './audioAnalyzer';

test('calculateFrequencyBandIndices produces ordered, non-empty 4-band frequency ranges', () => {
  const bands48k = calculateFrequencyBandIndices(48000, 1024);
  assert.ok(bands48k.bassStart >= 0);
  assert.ok(bands48k.bassEnd > bands48k.bassStart);
  assert.equal(bands48k.lowMidStart, bands48k.bassEnd);
  assert.ok(bands48k.lowMidEnd > bands48k.lowMidStart);
  assert.equal(bands48k.highMidStart, bands48k.lowMidEnd);
  assert.ok(bands48k.highMidEnd > bands48k.highMidStart);
  assert.equal(bands48k.midStart, bands48k.lowMidStart);
  assert.equal(bands48k.midEnd, bands48k.highMidEnd);
  assert.equal(bands48k.highStart, bands48k.highMidEnd);
  assert.ok(bands48k.highEnd <= 1024);
  assert.ok(bands48k.highEnd > bands48k.highStart);

  const bands44k = calculateFrequencyBandIndices(44100, 512);
  assert.ok(bands44k.highEnd > bands44k.highMidEnd);
});

test('averageBinRange handles valid ranges and edge bounds', () => {
  const data = new Uint8Array([255, 255, 255, 0, 0]);
  const avgFull = averageBinRange(data, 0, 3);
  assert.equal(avgFull, 1.0);

  const avgZero = averageBinRange(data, 3, 5);
  assert.equal(avgZero, 0.0);

  const avgEmpty = averageBinRange(data, 5, 2);
  assert.equal(avgEmpty, 0.0);
});

test('extractReactiveBandEnergy preserves sparse high-frequency instrument presence and suppresses noise floor', () => {
  const sparseHigh = new Uint8Array(600);
  // 24 active hi-hat bins out of 560 bins (compressed audio above ~8 kHz is silent)
  for (let i = 40; i < 64; i++) sparseHigh[i] = 210;
  const linearMean = averageBinRange(sparseHigh, 0, 560);
  const reactive = extractReactiveBandEnergy(sparseHigh, 0, 560);
  assert.ok(linearMean < 0.05, `expected low linear mean, got ${linearMean}`);
  assert.ok(reactive > 0.20, `expected peak-aware extraction to preserve presence, got ${reactive}`);

  const quietFloor = new Uint8Array(100).fill(3);
  assert.equal(extractReactiveBandEnergy(quietFloor, 0, 100), 0);
});

test('stepBeatDetector triggers cleanly on AnalyserNode-smoothed kick drums and decays smoothly', () => {
  const state = {prevBass: 0.14, bassBaseline: 0.14, beatDecay: 0};
  // Simulate smoothed AnalyserNode kick rising across 3 frames (~0.14 -> 0.26 -> 0.36 -> 0.42)
  let peakBeat = 0;
  for (const level of [0.22, 0.32, 0.39, 0.42, 0.30, 0.20, 0.15]) {
    const b = stepBeatDetector(state, level, 1 / 60, false);
    peakBeat = Math.max(peakBeat, b);
  }
  assert.ok(peakBeat >= 0.42, `expected beat onset to fire cleanly on smoothed kick, got ${peakBeat}`);
  assert.ok(state.beatDecay < peakBeat, 'beat should decay smoothly after transient');
});

test('dampBand applies faster attack and smoother release damping', () => {
  const initial = 0.2;
  const targetRise = 0.8;
  const attack = dampBand(initial, targetRise, 0.5, 0.1);
  assert.equal(attack, 0.2 + (0.8 - 0.2) * 0.5);

  const targetFall = 0.1;
  const release = dampBand(initial, targetFall, 0.5, 0.1);
  assert.equal(release, 0.2 + (0.1 - 0.2) * 0.1);
});

test('computeSilentDriftBands stays normalized within [0, 1] across all 4 bands and respects reduced motion', () => {
  for (let t = 0; t < 10; t += 0.5) {
    const normal = computeSilentDriftBands(t, false);
    assert.ok(normal.bass >= 0 && normal.bass <= 1.0);
    assert.ok(normal.lowMid >= 0 && normal.lowMid <= 1.0);
    assert.ok(normal.highMid >= 0 && normal.highMid <= 1.0);
    assert.ok(normal.mid >= 0 && normal.mid <= 1.0);
    assert.ok(normal.high >= 0 && normal.high <= 1.0);
    assert.ok(normal.energy >= 0 && normal.energy <= 1.0);
    assert.ok(normal.beat >= 0 && normal.beat <= 1.0);

    const reduced = computeSilentDriftBands(t, true);
    assert.ok(reduced.bass <= normal.bass + 1e-6);
    assert.ok(reduced.lowMid <= normal.lowMid + 1e-6);
    assert.ok(reduced.highMid <= normal.highMid + 1e-6);
    assert.ok(reduced.energy <= normal.energy + 1e-6);
  }
});

test('AudioReactiveEngine.update reuses band state in-place with zero per-frame allocations', () => {
  const engine = new AudioReactiveEngine({sensitivity: 1.0, reducedMotion: false});
  const first = engine.update(1.0);
  const second = engine.update(1.016);
  assert.equal(first, second);
  assert.ok(second.bass > 0 && second.lowMid > 0 && second.highMid > 0);
  engine.destroy();
});
