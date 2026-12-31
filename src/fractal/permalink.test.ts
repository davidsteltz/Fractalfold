import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeShareHash,
  encodeShareHash,
  sceneStateToCanonicalV2,
  canonicalV2ToSceneState,
  type CanonicalSceneStateV2,
} from './permalink';
import {applyPalettePreset, getDefaultEnvironmentForRealm} from './environment';

test('CanonicalSceneStateV2 audits all parameters and roundtrips with encodeShareHash', () => {
  const baseEnv = getDefaultEnvironmentForRealm('mandelbulb');
  const env = {
    ...applyPalettePreset(baseEnv, 'volcanic-copper'),
    atmospherePresetId: 'golden-hour' as const,
    materialId: 'coral' as const,
    textureStrength: 0.85,
    patina: 0.42,
    patinaTimelapseSpeed: 5,
    sunAzimuth: -110,
    sunElevation: 28,
    keyIntensity: 1.45,
    ambientOcclusion: 0.65,
    specular: 0.55,
    exposure: 1.15,
  };

  const original = {
    realmId: 'mandelbulb' as const,
    pos: {x: 1.234, y: -0.567, z: 2.891},
    yaw: 0.876,
    pitch: -0.234,
    roll: 0.145,
    fov: 1.35,
    params: {power: 8.5, scale: 1.25, fog: 0.32, speed: 1.5},
    environment: env,
    cinemaFocus: {locked: true, focusDist: 3.14, fStop: 1.4},
  };

  const hash = encodeShareHash(original);
  assert.ok(hash.startsWith('#v2='), 'Hash should start with #v2=');

  const decoded = decodeShareHash(hash);
  assert.ok(decoded);
  assert.equal(decoded.v, 2);
  assert.equal(decoded.realmId, 'mandelbulb');
  assert.ok(Math.abs(decoded.pos.x - 1.234) < 0.002);
  assert.ok(Math.abs(decoded.pos.y + 0.567) < 0.002);
  assert.ok(Math.abs(decoded.pos.z - 2.891) < 0.002);
  assert.ok(Math.abs(decoded.yaw - 0.876) < 0.002);
  assert.ok(Math.abs(decoded.pitch + 0.234) < 0.002);
  assert.ok(Math.abs((decoded.roll ?? 0) - 0.145) < 0.002);
  assert.ok(Math.abs((decoded.fov ?? 1.25) - 1.35) < 0.002);

  // Fractal
  assert.equal(decoded.params.power, 8.5);
  assert.equal(decoded.params.scale, 1.25);
  assert.equal(decoded.params.fog, 0.32);
  assert.equal(decoded.params.speed, 1.5);

  // Surface & Patina
  assert.equal(decoded.environment.materialId, 'coral');
  assert.equal(decoded.environment.textureStrength, 0.85);
  assert.equal(decoded.environment.patina, 0.42);
  assert.equal(decoded.environment.patinaTimelapseSpeed, 5);

  // Lighting & Environment
  assert.equal(decoded.environment.sunAzimuth, -110);
  assert.equal(decoded.environment.sunElevation, 28);
  assert.equal(decoded.environment.keyIntensity, 1.45);
  assert.equal(decoded.environment.ambientOcclusion, 0.65);
  assert.equal(decoded.environment.specular, 0.55);
  assert.equal(decoded.environment.exposure, 1.15);
  assert.equal(decoded.environment.paletteId, 'volcanic-copper');
  assert.equal(decoded.environment.atmospherePresetId, 'golden-hour');

  // Lens
  assert.equal(decoded.cinemaFocus?.locked, true);
  assert.equal(decoded.cinemaFocus?.focusDist, 3.14);
  assert.equal(decoded.cinemaFocus?.fStop, 1.4);
});

test('decodeShareHash is backwards-compatible with older v1 query-param links', () => {
  const v1Hash = '#v=menger&p=0.120,0.340,1.560&a=-0.750,0.120&f=3.00,1.20,0.18&e=35,45,1.20,0.50,0.30,1.05,0.60,basalt,alpine-slate&d=2.40,2.8';
  const decoded = decodeShareHash(v1Hash);
  assert.ok(decoded);
  assert.equal(decoded.realmId, 'menger');
  assert.ok(Math.abs(decoded.pos.x - 0.12) < 0.002);
  assert.ok(Math.abs(decoded.pos.y - 0.34) < 0.002);
  assert.ok(Math.abs(decoded.pos.z - 1.56) < 0.002);
  assert.ok(Math.abs(decoded.yaw + 0.75) < 0.002);
  assert.ok(Math.abs(decoded.pitch - 0.12) < 0.002);
  assert.equal(decoded.params.power, 3.0);
  assert.equal(decoded.params.scale, 1.2);
  assert.equal(decoded.environment.materialId, 'basalt');
  assert.equal(decoded.environment.paletteId, 'alpine-slate');
  assert.equal(decoded.cinemaFocus?.locked, true);
  assert.equal(decoded.cinemaFocus?.focusDist, 2.4);
  assert.equal(decoded.cinemaFocus?.fStop, 2.8);
});

test('sceneStateToCanonicalV2 and canonicalV2ToSceneState round-trip custom palette colors', () => {
  const baseEnv = getDefaultEnvironmentForRealm('kleinian');
  const canonical: CanonicalSceneStateV2 = {
    v: 2,
    realmId: 'kleinian',
    camera: {
      pos: {x: 0, y: 0, z: 2.5},
      yaw: 0,
      pitch: 0,
      roll: 0,
      fov: 1.25,
    },
    lens: {
      locked: false,
      focusDist: 2.2,
      fStop: 2.2,
    },
    fractal: {power: 1.8, scale: 1.0, fog: 0.2, speed: 1.0},
    surface: {materialId: 'crystal', textureStrength: 0.7, patina: 0.2, patinaTimelapseSpeed: 0},
    environment: {
      sunAzimuth: 60,
      sunElevation: 40,
      keyIntensity: 1.0,
      ambientOcclusion: 0.4,
      specular: 0.2,
      exposure: 1.0,
      paletteId: 'custom',
      customColors: {
        shadow: '112233',
        mid: '445566',
        highlight: '778899',
        sky: 'aabbcc',
      },
    },
  };

  const sceneState = canonicalV2ToSceneState(canonical);
  assert.equal(sceneState.environment.paletteId, 'custom');
  assert.equal(sceneState.environment.colorShadow, '#112233');
  assert.equal(sceneState.environment.colorMid, '#445566');
  assert.equal(sceneState.environment.colorHighlight, '#778899');
  assert.equal(sceneState.environment.colorSky, '#aabbcc');

  const backToCanonical = sceneStateToCanonicalV2(sceneState);
  assert.deepEqual(backToCanonical.environment.customColors, {
    shadow: '112233',
    mid: '445566',
    highlight: '778899',
    sky: 'aabbcc',
  });
});

test('encodeShareHash and decodeShareHash round-trip Prism Sanctuary with smoked-prism palette', () => {
  const env = getDefaultEnvironmentForRealm('prism-sanctuary');
  const hash = encodeShareHash({
    realmId: 'prism-sanctuary',
    pos: {x: 0.0, y: -0.18, z: 2.85},
    yaw: 0.0,
    pitch: 0.09,
    params: {power: 3.0, scale: 1.0, fog: 0.24, speed: 0.95},
    environment: env,
    cinemaFocus: {locked: false, focusDist: 2.4, fStop: 2.8},
  });
  const decoded = decodeShareHash(hash);
  assert.ok(decoded);
  assert.equal(decoded.realmId, 'prism-sanctuary');
  assert.equal(decoded.environment.paletteId, 'smoked-prism');
  assert.equal(decoded.environment.materialId, 'native');
  assert.ok(Math.abs(decoded.pos.z - 2.85) < 0.002);
});

test('encodeShareHash and decodeShareHash round-trip Vesperine with vesperine-twilight palette', () => {
  const env = getDefaultEnvironmentForRealm('vesperine');
  const hash = encodeShareHash({
    realmId: 'vesperine',
    pos: {x: 0.0, y: -0.18, z: 2.65},
    yaw: 0.0,
    pitch: 0.10,
    params: {power: 3.0, scale: 1.02, fog: 0.28, speed: 0.85},
    environment: env,
    cinemaFocus: {locked: false, focusDist: 2.35, fStop: 2.8},
  });
  const decoded = decodeShareHash(hash);
  assert.ok(decoded);
  assert.equal(decoded.realmId, 'vesperine');
  assert.equal(decoded.environment.paletteId, 'vesperine-twilight');
  assert.equal(decoded.environment.materialId, 'native');
  assert.ok(Math.abs(decoded.pos.z - 2.65) < 0.002);
});

test('encodeShareHash and decodeShareHash round-trip Mīzān with abbasid-lapis-bronze palette', () => {
  const env = getDefaultEnvironmentForRealm('mizan');
  const hash = encodeShareHash({
    realmId: 'mizan',
    pos: {x: 0.0, y: -0.46, z: 2.35},
    yaw: 0.0,
    pitch: 0.28,
    params: {power: 3.0, scale: 1.02, fog: 0.24, speed: 0.78},
    environment: env,
    cinemaFocus: {locked: false, focusDist: 2.45, fStop: 3.2},
  });
  const decoded = decodeShareHash(hash);
  assert.ok(decoded);
  assert.equal(decoded.realmId, 'mizan');
  assert.equal(decoded.environment.paletteId, 'abbasid-lapis-bronze');
  assert.equal(decoded.environment.materialId, 'native');
  assert.ok(Math.abs(decoded.pos.z - 2.35) < 0.002);
});
