import assert from 'node:assert/strict';
import test from 'node:test';
import {
  averageBinRange,
  calculateFrequencyBandIndices,
  computeSilentDriftBands,
  dampBand,
} from './audioAnalyzer';

test('calculateFrequencyBandIndices produces ordered, non-empty frequency bands', () => {
  const bands48k = calculateFrequencyBandIndices(48000, 512);
  assert.ok(bands48k.bassStart >= 0);
  assert.ok(bands48k.bassEnd > bands48k.bassStart);
  assert.ok(bands48k.midStart === bands48k.bassEnd);
  assert.ok(bands48k.midEnd > bands48k.midStart);
  assert.ok(bands48k.highStart === bands48k.midEnd);
  assert.ok(bands48k.highEnd <= 512);
  assert.ok(bands48k.highEnd > bands48k.highStart);

  const bands44k = calculateFrequencyBandIndices(44100, 512);
  assert.ok(bands44k.highEnd > bands44k.midEnd);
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

test('dampBand applies faster attack and smoother release damping', () => {
  const initial = 0.2;
  const targetRise = 0.8;
  const attack = dampBand(initial, targetRise, 0.5, 0.1);
  assert.equal(attack, 0.2 + (0.8 - 0.2) * 0.5);

  const targetFall = 0.1;
  const release = dampBand(initial, targetFall, 0.5, 0.1);
  assert.equal(release, 0.2 + (0.1 - 0.2) * 0.1);
});

test('computeSilentDriftBands stays normalized within [0, 1] and respects reduced motion', () => {
  for (let t = 0; t < 10; t += 0.5) {
    const normal = computeSilentDriftBands(t, false);
    assert.ok(normal.bass >= 0 && normal.bass <= 1.0);
    assert.ok(normal.mid >= 0 && normal.mid <= 1.0);
    assert.ok(normal.high >= 0 && normal.high <= 1.0);
    assert.ok(normal.energy >= 0 && normal.energy <= 1.0);
    assert.ok(normal.beat >= 0 && normal.beat <= 1.0);

    const reduced = computeSilentDriftBands(t, true);
    assert.ok(reduced.bass <= normal.bass + 1e-6);
    assert.ok(reduced.energy <= normal.energy + 1e-6);
  }
});
