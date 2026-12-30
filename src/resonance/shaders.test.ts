import assert from 'node:assert/strict';
import test from 'node:test';
import {getQualityDefines, getResonanceFragmentSource} from './shaders';
import type {QualityTier, ResonanceShaderId} from './types';

const SHADER_IDS: ResonanceShaderId[] = [
  'chladni',
  'apollonian',
  'nova',
  'mandelbulb',
  'menger',
  'kaliset',
];

const QUALITY_TIERS: QualityTier[] = ['auto', 'crisp', 'light'];

test('all 6 shaders produce valid WebGL2 source code with common uniforms and version header', () => {
  for (const id of SHADER_IDS) {
    for (const tier of QUALITY_TIERS) {
      const src = getResonanceFragmentSource(id, tier);
      assert.ok(src.startsWith('#version 300 es'), `${id} missing #version 300 es header`);
      assert.match(src, /uniform vec2 uResolution;/, `${id} missing uResolution`);
      assert.match(src, /uniform float uBass;/, `${id} missing uBass`);
      assert.match(src, /uniform float uMid;/, `${id} missing uMid`);
      assert.match(src, /uniform float uHigh;/, `${id} missing uHigh`);
      assert.match(src, /uniform float uEnergy;/, `${id} missing uEnergy`);
      assert.match(src, /uniform float uBeat;/, `${id} missing uBeat`);
      assert.match(src, /uniform vec3 uColorGround;/, `${id} missing uColorGround`);
      assert.match(src, /uniform vec3 uColorHighlight;/, `${id} missing uColorHighlight`);
      assert.match(src, /out vec4 fragColor;/, `${id} missing out fragColor`);
    }
  }
});

test('getQualityDefines sets higher budgets for crisp and lower for light', () => {
  const mbCrisp = getQualityDefines('crisp', 'mandelbulb');
  const mbLight = getQualityDefines('light', 'mandelbulb');
  assert.match(mbCrisp, /MAX_STEPS 80/);
  assert.match(mbLight, /MAX_STEPS 36/);

  const mengerCrisp = getQualityDefines('crisp', 'menger');
  const mengerLight = getQualityDefines('light', 'menger');
  assert.match(mengerCrisp, /MAX_STEPS 96/);
  assert.match(mengerLight, /MAX_STEPS 40/);

  const apollonianCrisp = getQualityDefines('crisp', 'apollonian');
  const apollonianLight = getQualityDefines('light', 'apollonian');
  assert.match(apollonianCrisp, /MAX_ITERS 12/);
  assert.match(apollonianLight, /MAX_ITERS 7/);
});
