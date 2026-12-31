import assert from 'node:assert/strict';
import test from 'node:test';
import {getQualityDefines, getResonanceFragmentSource} from './shaders';
import {RESONANCE_SHADERS, type QualityTier, type ResonanceShaderId} from './types';

const SHADER_IDS: ResonanceShaderId[] = [
  'chladni',
  'apollonian',
  'nova',
  'mandelbulb',
  'menger',
  'kaliset',
  'mandelbox',
  'kifs-cathedral',
  'apollonian-spheres',
  'gyroid-tunnel',
  'mandelbrot-dive',
];

const QUALITY_TIERS: QualityTier[] = ['auto', 'crisp', 'light'];

test('all 11 shaders produce valid WebGL2 source code with 4-band uniforms and version header', () => {
  assert.equal(RESONANCE_SHADERS.length, 11);
  for (const id of SHADER_IDS) {
    for (const tier of QUALITY_TIERS) {
      const src = getResonanceFragmentSource(id, tier);
      assert.ok(src.startsWith('#version 300 es'), `${id} missing #version 300 es header`);
      assert.match(src, /uniform vec2 uResolution;/, `${id} missing uResolution`);
      assert.match(src, /uniform float uBass;/, `${id} missing uBass`);
      assert.match(src, /uniform float uLowMid;/, `${id} missing uLowMid`);
      assert.match(src, /uniform float uHighMid;/, `${id} missing uHighMid`);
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

test('Mandelbrot Infinite Dive includes double-single precision, relief normals, dust motes, and harmonic ribbons', () => {
  const src = getResonanceFragmentSource('mandelbrot-dive', 'auto');
  assert.match(src, /vec2 dsAdd\(/);
  assert.match(src, /vec2 dsMul\(/);
  assert.match(src, /vec2 dsSqr\(/);
  assert.match(src, /uniform vec2 uDiveCenterAHi;/);
  assert.match(src, /uniform vec2 uDiveCenterALo;/);
  assert.match(src, /uniform float uDiveBlend;/);
  assert.match(src, /vec3 evalDustMotes\(/);
  assert.match(src, /vec3 evalHarmonicRibbons\(/);
});

test('getQualityDefines sets higher budgets for crisp and compact D3D11-safe budgets for light', () => {
  const mbCrisp = getQualityDefines('crisp', 'mandelbulb');
  const mbLight = getQualityDefines('light', 'mandelbulb');
  assert.match(mbCrisp, /MAX_STEPS 80/);
  assert.match(mbLight, /MAX_STEPS 36/);

  const boxCrisp = getQualityDefines('crisp', 'mandelbox');
  const boxLight = getQualityDefines('light', 'mandelbox');
  assert.match(boxCrisp, /MAX_STEPS 78/);
  assert.match(boxLight, /MAX_STEPS 36/);

  const gyroidCrisp = getQualityDefines('crisp', 'gyroid-tunnel');
  const gyroidLight = getQualityDefines('light', 'gyroid-tunnel');
  assert.match(gyroidCrisp, /MAX_STEPS 84/);
  assert.match(gyroidLight, /MAX_STEPS 38/);

  const diveCrisp = getQualityDefines('crisp', 'mandelbrot-dive');
  const diveLight = getQualityDefines('light', 'mandelbrot-dive');
  assert.match(diveCrisp, /MAX_ITERS 136/);
  assert.match(diveLight, /MAX_ITERS 76/);
});
