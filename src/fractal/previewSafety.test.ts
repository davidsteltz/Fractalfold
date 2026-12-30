import assert from 'node:assert/strict';
import test from 'node:test';
import {getPreviewSafetyProfile, isEmbeddedPreviewContext} from './previewSafety';

test('isEmbeddedPreviewContext executes safely without throwing', () => {
  const result = isEmbeddedPreviewContext();
  assert.equal(typeof result, 'boolean');
});

test('getPreviewSafetyProfile provides calibrated values for both embedded and standalone contexts', () => {
  const profile = getPreviewSafetyProfile();
  assert.equal(typeof profile.isEmbedded, 'boolean');
  assert.ok(profile.dprCap >= 1.0 && profile.dprCap <= 1.35);
  assert.ok(profile.baseRaymarchSteps >= 48 && profile.baseRaymarchSteps <= 96);
  assert.ok(profile.depthPrepassSteps >= 32 && profile.depthPrepassSteps <= 56);
  assert.ok(profile.maxProgressiveSamples >= 8 && profile.maxProgressiveSamples <= 64);
});
