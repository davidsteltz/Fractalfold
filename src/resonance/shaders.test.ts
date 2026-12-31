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
  'mycelial-canopy',
  'honmoon-arena',
  'luthiers-grain',
  'quiet-hours',
  'mizan',
];

const QUALITY_TIERS: QualityTier[] = ['auto', 'crisp', 'light'];

test('all 19 shaders produce valid WebGL2 source code with 4-band and Motion Conductor uniforms', () => {
  assert.equal(RESONANCE_SHADERS.length, 19);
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

test('Mandelbrot Infinite Dive uses Perturbation Theory uOrbitTex, crisp gold-leaf edge strokes, speckle damping, and celadon halo', () => {
  const src = getResonanceFragmentSource('mandelbrot-dive', 'auto');
  assert.match(src, /uniform highp sampler2D uOrbitTex;/);
  assert.match(src, /uniform highp float uDiveScale;/);
  assert.match(src, /uniform highp float uDiveAngle;/);
  assert.match(src, /uniform highp float uDiveMist;/);
  assert.match(src, /uniform int uOrbitLen;/);
  assert.doesNotMatch(src, /uDiveCenter|uDiveBlend/);
  assert.match(src, /texelFetch\(uOrbitTex, ivec2\(idx & 63, idx >> 6\), 0\)/);
  assert.match(src, /highp float safeScale = clamp\(scale, 1e-18, 4\.0\);/);
  assert.match(src, /highp vec2 dc = rotUv \* safeScale;/);
  assert.match(src, /\(0\.5 \* rLen \* logR \/ dzHatLen\) \* minDim/);
  assert.match(src, /highp float pxScale = clamp\(minDim \/ 960\.0, 0\.88, 1\.22\);/);
  assert.match(src, /float deFw = fwidth\(dePx\);/);
  assert.match(src, /float crowdFactor =/);
  assert.match(src, /float laceVelvet =/);
  assert.match(src, /vec3 obsidianBase =/);
  assert.match(src, /float celadonOuter =/);
  assert.match(src, /vec3 coolCeladon =/);
  assert.match(src, /float lampSweep =/);
  assert.match(src, /uBeat/);
  assert.match(src, /uEnergy/);
  assert.match(src, /float hairline = clamp\(max\(strokePeak, strokeCore \* 0\.92\), 0\.0, 1\.0\);/);
  assert.match(src, /fragColor = vec4\(col, edgeGuard\);/);
  assert.doesNotMatch(src, /dsAdd|dsMul|dsSqr/);
});

test('unified 5-Layer Stage Compositor shader binds all 5 layers and depth-integrates Mandelbrot Dive', () => {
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
    assert.match(comp, /float ridgePresence =/);
    assert.match(comp, /float ribbonWeave =/);
    assert.match(comp, /void evalLayer1Field\(/);
    assert.match(comp, /float tidalSwell =/);
    assert.match(comp, /vec3 evalLayer3Ribbons\(/);
    assert.match(comp, /float crestGlow =/);
    assert.match(comp, /vec3 evalLayer4Dust\(/);
    assert.match(comp, /uniform float uMotionFov;/);
    assert.match(comp, /uniform float uMotionGeoBloom;/);
    assert.match(comp, /uniform float uMotionLightBurst;/);
    assert.match(comp, /uniform float uMotionSparkle;/);
    assert.match(comp, /uniform float uMotionTension;/);
    assert.match(comp, /uniform float uMotionExposure;/);
    assert.match(comp, /uniform float uMotionVignettePull;/);
    assert.match(comp, /float motionFovScale\(/);
    assert.match(comp, /float dropBloomSurge =/);
    assert.match(comp, /float expMod =/);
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
  assert.match(diveCrisp, /MAX_ITERS 1280/);
  assert.match(diveLight, /MAX_ITERS 720/);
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
    'mycelial-canopy',
    'quiet-hours',
    'mizan',
  ];
  const non3d: ResonanceShaderId[] = [
    'chladni',
    'apollonian',
    'nova',
    'brass-astrolabe',
    'mandelbrot-dive',
    'honmoon-arena',
    'luthiers-grain',
  ];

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

test('Brass Astrolabe, Gyroid Tunnel, Kaleido-Torus, and Layer 4 Dust Trails implement look-dev refinements safely', () => {
  const astro = getResonanceFragmentSource('brass-astrolabe', 'auto');
  assert.match(astro, /float innerRim =/);
  assert.match(astro, /float outerRim =/);
  assert.match(astro, /float arcFocus =/);
  assert.match(astro, /float aniso =/);
  assert.match(astro, /float foreshorten =/);

  const gyroid = getResonanceFragmentSource('gyroid-tunnel', 'auto');
  assert.match(gyroid, /float calcGyroidAO\(/);
  assert.match(gyroid, /float deepThroatFog =/);
  assert.match(gyroid, /baseAo, 9\.2, 0\.095/);

  const kaleido = getResonanceFragmentSource('kaleido-torus', 'auto');
  assert.match(kaleido, /const float ringFreq = 2\.20;/);
  assert.doesNotMatch(kaleido, /ringFreq = 2\.4 \+/);

  const comp = getComposite5LayerFragmentSource('auto');
  assert.match(comp, /float tailDissolve =/);
  assert.match(comp, /float tailFactor = uMotionMode == 4/);
  assert.match(comp, /float fieldWarmth =/);
  assert.match(comp, /float midLean =/);
  assert.match(comp, /float bassRipple =/);
  assert.match(comp, /float trebleScale = uMotionMode == 4 \? 0\.25 : 1\.0/);
  assert.match(comp, /vec2 trebleDrift =/);
  assert.match(comp, /vec3 warmBassTint =/);
  assert.match(comp, /float trebleGlint =/);
  assert.match(comp, /float crowdHighlightDamp =/);
  assert.match(comp, /const float compKnee = 0\.74;/);
});

test('2D analytical presets use 4-tap RGSS, fwidth derivative line AA, and soft-knee highlight roll-off without touching 3D raymarching', () => {
  for (const id of ['nova', 'chladni', 'apollonian', 'honmoon-arena', 'luthiers-grain'] as const) {
    const src = getResonanceFragmentSource(id, 'auto');
    assert.match(src, /vec2\(\s*0\.125,\s*-0\.375\)/, `${id} missing RGSS tap 1`);
    assert.match(src, /vec2\(-0\.125,\s*0\.375\)/, `${id} missing RGSS tap 2`);
    assert.match(src, /vec2\(\s*0\.375,\s*0\.125\)/, `${id} missing RGSS tap 3`);
    assert.match(src, /vec2\(-0\.375,\s*-0\.125\)/, `${id} missing RGSS tap 4`);
    assert.match(src, /fwidth\(/, `${id} missing fwidth AA`);
    assert.match(src, /res2dSoftKnee\(/, `${id} missing soft-knee highlight roll-off`);
  }

  const nova = getResonanceFragmentSource('nova', 'auto');
  assert.match(nova, /float crowdDamp =/);
  assert.match(nova, /float trapFw = max\(fwidth\(trap\), 0\.006\);/);

  const dive = getResonanceFragmentSource('mandelbrot-dive', 'auto');
  assert.match(dive, /float deAa = clamp\(deFw \* 0\.34/);
  assert.match(dive, /const float diveKnee = 0\.64;/);
});

test('Mycelial Canopy builds radial gill pleats, KIFS mini-cap buds, backlit translucency, and uMotionMode == 5 filaments/spores', () => {
  const canopy = getResonanceFragmentSource('mycelial-canopy', 'auto');
  assert.match(canopy, /float primaryGill =/);
  assert.match(canopy, /float secondaryGill =/);
  assert.match(canopy, /float mycBuddingMiniCap\(/);
  assert.match(canopy, /float gillTrans =/);

  const comp = getComposite5LayerFragmentSource('auto');
  assert.match(comp, /uMotionMode == 5/);
  assert.match(comp, /vec3 mycoFilaments =/);
});

test('Honmoon Arena fuses cymatic seal, diamond blades, gold-to-pearl spectrum, crimson bass drop, 3 ribbons, lattice, and ACES roll-off', () => {
  const honmoon = getResonanceFragmentSource('honmoon-arena', 'auto');
  assert.match(honmoon, /vec3 honmoonPearlSpectrum\(/);
  assert.match(honmoon, /float cymaticWave =/);
  assert.match(honmoon, /float bladeKite =/);
  assert.match(honmoon, /float bassDrop =/);
  assert.match(honmoon, /vec3 crimsonDrop =/);
  assert.match(honmoon, /float edgeGuard = mix\(1\.0, 0\.38, filamentMask\)/);

  const comp = getComposite5LayerFragmentSource('auto');
  assert.match(comp, /uMotionMode == 6/);
  assert.match(comp, /vec3 triRibbons =/);
  assert.match(comp, /float latticeWeb =/);
  assert.match(comp, /vec3 acesX =/);
});

test("Luthier's Grain builds procedural woodgrain fBM, marquetry rosette, Chladni tap-tones, and uMotionMode == 7 strings, embers, and barn lighting", () => {
  const luthier = getResonanceFragmentSource('luthiers-grain', 'auto');
  assert.match(luthier, /float luthierGrainHeight\(/);
  assert.match(luthier, /vec3 grainN =/);
  assert.match(luthier, /float marquetryInlay =/);
  assert.match(luthier, /float tapLine =/);
  assert.match(luthier, /float holeVoid =/);
  assert.match(luthier, /GRAIN_OCTAVES/);

  const comp = getComposite5LayerFragmentSource('auto');
  assert.match(comp, /uMotionMode == 7/);
  assert.match(comp, /vec3 stringHarmonics =/);
  assert.match(comp, /float barnShaft =/);
  assert.match(comp, /vec3 hearthEmber =/);
});

test('Quiet Hours builds intertwined bark portal arches, golden lumenfruit lanterns, hollow 6-point star glints, hydrangea shadow hollows, and uMotionMode == 8 nocturnal layers', () => {
  const qhCrisp = getQualityDefines('crisp', 'quiet-hours');
  const qhLight = getQualityDefines('light', 'quiet-hours');
  assert.match(qhCrisp, /MAX_STEPS 80/);
  assert.match(qhLight, /MAX_STEPS 38/);

  const qh = getResonanceFragmentSource('quiet-hours', 'auto');
  assert.match(qh, /float quietHoursSDF\(/);
  assert.match(qh, /float qhStar6\(/);
  assert.match(qh, /vec3 charcoalBark =/);
  assert.match(qh, /vec3 lumenGold =/);
  assert.match(qh, /vec3 hydrangeaTeal =/);
  assert.match(qh, /vec3 emberCrimson =/);

  const comp = getComposite5LayerFragmentSource('auto');
  assert.match(comp, /uMotionMode == 8/);
  assert.match(comp, /vec3 indigoWisp =/);
  assert.match(comp, /vec3 lumenWarmth =/);
  assert.match(comp, /float hollowStar =/);
});

test('Mīzān builds tiered muqarnas dome, 8-star oculus, 3-step KIFS girih arches, and uMotionMode == 9 sunbeam & octagram layers', () => {
  const mzCrisp = getQualityDefines('crisp', 'mizan');
  const mzLight = getQualityDefines('light', 'mizan');
  assert.match(mzCrisp, /MAX_STEPS 80/);
  assert.match(mzLight, /MAX_STEPS 38/);

  const mz = getResonanceFragmentSource('mizan', 'auto');
  assert.match(mz, /float mizanSDF\(/);
  assert.match(mz, /float mzOctagram\(/);
  assert.match(mz, /void mzGirih\(/);
  assert.match(mz, /vec3 travertineCol =/);
  assert.match(mz, /vec3 lapisGlazeCol =/);
  assert.match(mz, /vec3 turqGlazeCol =/);
  assert.match(mz, /vec3 bronzeCol =/);

  const comp = getComposite5LayerFragmentSource('auto');
  assert.match(comp, /uMotionMode == 9/);
  assert.match(comp, /vec3 goldLeaf =/);
  assert.match(comp, /float oculusRay =/);
  assert.match(comp, /uMotionMode == 6 \|\| uMotionMode == 7 \|\| uMotionMode == 8 \|\| uMotionMode == 9/);
});
