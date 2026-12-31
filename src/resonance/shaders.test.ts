import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getComposite5LayerFragmentSource,
  getQualityDefines,
  getResonanceFragmentSource,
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

test('all 14 shaders produce valid WebGL2 source code with 4-band and Motion Conductor uniforms', () => {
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
      assert.match(src, /uniform float uMotionPhase;/, `${id} missing uMotionPhase`);
      assert.match(src, /uniform float uMotionTravel;/, `${id} missing uMotionTravel`);
      assert.match(src, /uniform vec2 uMotionCurve;/, `${id} missing uMotionCurve`);
      assert.match(src, /uniform float uMotionRoll;/, `${id} missing uMotionRoll`);
      assert.match(src, /uniform vec3 uMotionLightDir;/, `${id} missing uMotionLightDir`);
      assert.match(src, /uniform vec3 uColorGround;/, `${id} missing uColorGround`);
      assert.match(src, /uniform vec3 uColorHighlight;/, `${id} missing uColorHighlight`);
      assert.match(src, /out vec4 fragColor;/, `${id} missing out fragColor`);
    }
  }
});

test('Mandelbrot Infinite Dive uses explicit native highp float32, analytic DE relief normals, and alpha edge-guard', () => {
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
  assert.match(src, /fragColor = vec4\(col, edgeGuard\);/);
  assert.doesNotMatch(src, /dsAdd|dsMul|dsSqr/);
});

test('unified 5-Layer Stage Compositor shader binds all 5 layers and Motion Conductor vectors across quality tiers', () => {
  for (const tier of QUALITY_TIERS) {
    const comp = getComposite5LayerFragmentSource(tier);
    assert.ok(comp.startsWith('#version 300 es'));
    assert.match(comp, /uniform sampler2D uTexA;/);
    assert.match(comp, /uniform sampler2D uTexB;/);
    assert.match(comp, /uniform int uMotionMode;/);
    assert.match(comp, /uniform vec2 uMotionRibbonLag;/);
    assert.match(comp, /uniform float uMotionRibbonRoll;/);
    assert.match(comp, /uniform vec4 uLayerWeights;/);
    assert.match(comp, /uniform float uLightingWeight;/);
    assert.match(comp, /uniform vec3 uParallax;/);
    assert.match(comp, /uniform float uStarfieldOn;/);
    assert.match(comp, /void evalLayer1Field\(/);
    assert.match(comp, /vec3 evalLayer3Ribbons\(/);
    assert.match(comp, /vec3 evalLayer4Dust\(/);
  }
});

test('new tunnel and astrolabe shaders synchronize travel and roll with the Shared Motion Conductor', () => {
  const gyroid = getResonanceFragmentSource('gyroid-tunnel', 'auto');
  assert.match(gyroid, /float camZ = uMotionTravel;/);

  const schwarz = getResonanceFragmentSource('schwarz-p-tunnel', 'auto');
  assert.match(schwarz, /float schwarzPTunnelSDF\(/);
  assert.match(schwarz, /float camZ = uMotionTravel;/);

  const astrolabe = getResonanceFragmentSource('brass-astrolabe', 'auto');
  assert.match(astrolabe, /void evalArmillaryRing\(/);
  assert.match(astrolabe, /uMotionTravel/);

  const kaleido = getResonanceFragmentSource('kaleido-torus', 'auto');
  assert.match(kaleido, /float kaleidoTorusSDF\(/);
  assert.match(kaleido, /float camZ = uMotionTravel;/);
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

test('injects world-space micro-bump, unbiased curvature patina, and mineral translucency strictly into 3D raymarched Chamber shaders', () => {
  const raymarched3d: ResonanceShaderId[] = [
    'mandelbulb',
    'menger',
    'kaliset',
    'mandelbox',
    'kifs-cathedral',
    'apollonian-spheres',
    'gyroid-tunnel',
    'schwarz-p-tunnel',
    'kaleido-torus',
  ];
  const non3d: ResonanceShaderId[] = ['chladni', 'apollonian', 'nova', 'brass-astrolabe', 'mandelbrot-dive'];

  for (const id of raymarched3d) {
    const src = getResonanceFragmentSource(id, 'auto');
    assert.match(src, /float resSampleBump\(/, `${id} missing resSampleBump`);
    assert.match(src, /gHitDist = d;/, `${id} missing gHitDist capture`);
    assert.match(src, /gSurfCurvature = clamp/, `${id} missing gSurfCurvature`);
    assert.match(src, /resSurfaceMaterial\(/, `${id} missing resSurfaceMaterial`);
    assert.match(src, /float fineFade =/, `${id} missing anti-shimmer fineFade`);
    assert.match(src, /surf\.sssGlow/, `${id} missing mineral translucency`);
  }

  for (const id of non3d) {
    const src = getResonanceFragmentSource(id, 'auto');
    assert.doesNotMatch(src, /resSurfaceMaterial/, `${id} should remain untouched`);
    assert.doesNotMatch(src, /gSurfCurvature/, `${id} should not include 3D SDF curvature`);
  }
});

