import test from 'node:test';
import assert from 'node:assert/strict';
import {CURATED_VISTAS, getNextVista, getVistaById, getVistasForRealm} from './vistas';
import {estimateFractalDistance} from './math';
import {getRealmById, FRACTAL_REALMS} from './realms';
import {canonicalV2ToSceneState, sceneStateToCanonicalV2, encodeCanonicalV2Hash, decodeCanonicalV2Hash} from './permalink';

test('all 20 curated vistas have canonical v: 2 schema with landscape photographer composition', () => {
  assert.equal(CURATED_VISTAS.length, 20);

  for (const vista of CURATED_VISTAS) {
    // 1. Evocative titles and subtitles
    assert.ok(vista.name.length >= 3, `Vista ${vista.id} has short name: "${vista.name}"`);
    assert.ok(vista.subtitle.length >= 10, `Vista ${vista.id} has short subtitle: "${vista.subtitle}"`);
    assert.ok(!vista.name.includes('8-fold'), `Vista ${vista.id} contains formula jargon in title`);

    // 2. Canonical v: 2 state validity
    const s = vista.state;
    assert.equal(s.v, 2);
    assert.equal(s.realmId, vista.realmId);
    assert.ok(Number.isFinite(s.camera.pos.x));
    assert.ok(Number.isFinite(s.camera.pos.y));
    assert.ok(Number.isFinite(s.camera.pos.z));
    assert.ok(Number.isFinite(s.camera.yaw));
    assert.ok(Number.isFinite(s.camera.pitch));
    assert.ok(Number.isFinite(s.camera.roll));
    assert.ok(s.camera.fov >= 1.0 && s.camera.fov <= 1.4);

    // Lens composition
    assert.ok(s.lens.focusDist > 0.5 && s.lens.focusDist < 5.0);
    assert.ok(s.lens.fStop >= 1.4 && s.lens.fStop <= 8.0);

    // Lighting separation
    assert.ok(s.environment.sunElevation >= 10 && s.environment.sunElevation <= 85);
    assert.ok(s.environment.keyIntensity >= 0.8 && s.environment.keyIntensity <= 2.0);

    // Surface & patina
    assert.ok(s.surface.textureStrength >= 0.3 && s.surface.textureStrength <= 1.0);
    assert.ok(s.surface.patina >= 0 && s.surface.patina <= 1.0);

    // 3. Clearance check (photographic view without clipping into solid geometry)
    const realm = getRealmById(vista.realmId);
    const clearance = estimateFractalDistance(vista.pos, vista.realmId, realm.defaults);
    assert.ok(
      clearance >= 0.11,
      `Vista "${vista.name}" (${vista.realmId}) is too close to solid geometry: clearance=${clearance.toFixed(4)}`,
    );

    // 4. Roundtrip fidelity through canonical state transformers and hash encoder
    const sceneState = canonicalV2ToSceneState(s);
    assert.equal(sceneState.realmId, vista.realmId);
    assert.equal(sceneState.pos.x, vista.pos.x);
    assert.equal(sceneState.pos.y, vista.pos.y);
    assert.equal(sceneState.pos.z, vista.pos.z);

    const reCanonical = sceneStateToCanonicalV2(sceneState);
    assert.equal(reCanonical.realmId, s.realmId);
    assert.equal(reCanonical.surface.materialId, s.surface.materialId);

    const hash = encodeCanonicalV2Hash(s);
    assert.ok(hash.startsWith('#v2='));
    const decoded = decodeCanonicalV2Hash(hash);
    assert.ok(decoded);
    assert.equal(decoded.realmId, s.realmId);
  }
});

test('curated vistas are distributed evenly with 5 per realm', () => {
  for (const realm of FRACTAL_REALMS) {
    const vistas = getVistasForRealm(realm.id);
    assert.equal(vistas.length, 5, `Realm ${realm.id} should have 5 curated vistas`);
  }
});

test('getNextVista cycles forward and backward cleanly', () => {
  const mbVistas = getVistasForRealm('mandelbulb');
  assert.equal(mbVistas.length, 5);

  // From null, cycling forward gives first vista
  const first = getNextVista(null, 'mandelbulb', 1);
  assert.equal(first.id, mbVistas[0].id);

  // Cycling forward through all 5 loops back to first
  let cur = mbVistas[0];
  for (let i = 1; i < 5; i++) {
    cur = getNextVista(cur.id, 'mandelbulb', 1);
    assert.equal(cur.id, mbVistas[i].id);
  }
  const looped = getNextVista(cur.id, 'mandelbulb', 1);
  assert.equal(looped.id, mbVistas[0].id);

  // Cycling backward loops cleanly
  const prev = getNextVista(mbVistas[0].id, 'mandelbulb', -1);
  assert.equal(prev.id, mbVistas[4].id);
});

test('getVistaById retrieves specific vista', () => {
  const v = getVistaById('mandelbulb-horizon');
  assert.ok(v);
  assert.equal(v.name, 'Dawn Ridge');
});
