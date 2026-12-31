import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getQualityDefines,
  getResonanceFragmentSource,
  STARFIELD_OVERLAY_FRAGMENT_SOURCE,
} from './shaders';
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
  'schwarz-p-tunnel',
  'brass-astrolabe',
  'kaleido-torus',
  'mandelbrot-dive',
];

const QUALITY_TIERS: QualityTier[] = ['auto', 'crisp', 'light'];

test('all 14 shaders produce valid WebGL2 source code with 4-band uniforms and version header', () => {
  assert.equal(RESONANCE_SHADERS.length, 14);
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

test('Mandelbrot Infinite Dive uses explicit native highp float32, analytic DE relief normals, gold-leaf inlay, dust, and ribbons', () => {
  const src = getResonanceFragmentSource('mandelbrot-dive', 'auto');
  assert.match(src, /uniform highp vec2 uDiveCenterA;/);
  assert.match(src, /uniform highp vec2 uDiveCenterB;/);
  assert.match(src, /uniform highp float uDiveBlend;/);
  assert.match(src, /highp float safeZoom = clamp\(zoom, 0\.25, 9800\.0\);/);
  assert.match(src, /highp vec2 c = center \+ rotUv \/ safeZoom;/);
  assert.match(src, /0\.5 \* rLen \* logR \/ dzLen/);
  assert.match(src, /highp float dePx = de \* safeZoom \* minDim;/);
  assert.match(src, /highp vec2 screenGrad =/);
  assert.match(src, /float pocketAO =/);
  assert.match(src, /float hairline =/);
  assert.match(src, /vec3 evalDustMotes\(/);
  assert.match(src, /vec3 evalHarmonicRibbons\(/);
  assert.doesNotMatch(src, /dsAdd|dsMul|dsSqr/);
});

test('new tunnel, astrolabe, and toggleable Starfield overlay shaders have valid WebGL2 structure', () => {
  const schwarz = getResonanceFragmentSource('schwarz-p-tunnel', 'auto');
  assert.match(schwarz, /float schwarzPTunnelSDF\(/);
  assert.match(schwarz, /vec3 calcSchwarzPNormal\(/);

  const astrolabe = getResonanceFragmentSource('brass-astrolabe', 'auto');
  assert.match(astrolabe, /void evalArmillaryRing\(/);
  assert.match(astrolabe, /for \(int layer = 0; layer < STAR_LAYERS; layer\+\+\)/);

  const kaleido = getResonanceFragmentSource('kaleido-torus', 'auto');
  assert.match(kaleido, /float kaleidoTorusSDF\(/);
  assert.match(kaleido, /vec2 conduitCenter\(/);

  assert.ok(STARFIELD_OVERLAY_FRAGMENT_SOURCE.startsWith('#version 300 es'));
  assert.match(STARFIELD_OVERLAY_FRAGMENT_SOURCE, /uniform vec2 uResolution;/);
  assert.match(STARFIELD_OVERLAY_FRAGMENT_SOURCE, /uniform vec3 uColorHighlight;/);
  assert.match(STARFIELD_OVERLAY_FRAGMENT_SOURCE, /uniform vec3 uColorAccent;/);
  assert.match(STARFIELD_OVERLAY_FRAGMENT_SOURCE, /out vec4 fragColor;/);
});

test('getQualityDefines sets higher budgets for crisp and compact D3D11-safe budgets for light', () => {
  const mbCrisp = getQualityDefines('crisp', 'mandelbulb');
  const mbLight = getQualityDefines('light', 'mandelbulb');
  assert.match(mbCrisp, /MAX_STEPS 80/);
  assert.match(mbLight, /MAX_STEPS 36/);

  const gyroidCrisp = getQualityDefines('crisp', 'gyroid-tunnel');
  const gyroidLight = getQualityDefines('light', 'gyroid-tunnel');
  assert.match(gyroidCrisp, /MAX_STEPS 84/);
  assert.match(gyroidLight, /MAX_STEPS 38/);

  const schwarzCrisp = getQualityDefines('crisp', 'schwarz-p-tunnel');
  const schwarzLight = getQualityDefines('light', 'schwarz-p-tunnel');
  assert.match(schwarzCrisp, /MAX_STEPS 84/);
  assert.match(schwarzLight, /MAX_STEPS 38/);

  const kaleidoCrisp = getQualityDefines('crisp', 'kaleido-torus');
  const kaleidoLight = getQualityDefines('light', 'kaleido-torus');
  assert.match(kaleidoCrisp, /MAX_STEPS 84/);
  assert.match(kaleidoLight, /MAX_STEPS 38/);

  const astroCrisp = getQualityDefines('crisp', 'brass-astrolabe');
  const astroLight = getQualityDefines('light', 'brass-astrolabe');
  assert.match(astroCrisp, /STAR_LAYERS 4/);
  assert.match(astroLight, /STAR_LAYERS 2/);

  const diveCrisp = getQualityDefines('crisp', 'mandelbrot-dive');
  const diveLight = getQualityDefines('light', 'mandelbrot-dive');
  assert.match(diveCrisp, /MAX_ITERS 152/);
  assert.match(diveLight, /MAX_ITERS 88/);
});
