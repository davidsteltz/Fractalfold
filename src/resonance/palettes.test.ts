import assert from 'node:assert/strict';
import test from 'node:test';
import {getResonancePalette, RESONANCE_PALETTES} from './palettes';
import type {ResonancePaletteId} from './types';

test('all 13 resonance palettes have valid normalized rgb values and heirloom matte-mineral bounds', () => {
  const expectedIds: ResonancePaletteId[] = [
    'patina-alabaster',
    'obsidian-cinnabar',
    'lapis-parchment',
    'celadon-pewter',
    'mycelial-amber',
    'golden-honmoon',
    'hearth-spruce',
    'vesperine-twilight',
    'abbasid-lapis-bronze',
    'antique-gold',
    'brushed-silver',
    'turquoise-slate',
    'crimson-ash',
  ];

  assert.equal(RESONANCE_PALETTES.length, 13);

  for (const id of expectedIds) {
    const pal = getResonancePalette(id);
    assert.equal(pal.id, id);
    assert.ok(pal.name.length > 0);
    assert.ok(pal.shortName.length > 0);
    assert.ok(pal.subtitle.length > 0);

    for (const rgb of [pal.groundRgb, pal.midRgb, pal.highlightRgb, pal.accentRgb]) {
      assert.equal(rgb.length, 3);
      for (const comp of rgb) {
        assert.ok(comp >= 0 && comp <= 1, `RGB component ${comp} out of bounds`);
      }
    }

    // Verify deep charcoal/soot/slate grounds for all palettes (ground lightness under 0.12)
    const groundLightness =
      0.2126 * pal.groundRgb[0] + 0.7152 * pal.groundRgb[1] + 0.0722 * pal.groundRgb[2];
    assert.ok(groundLightness < 0.12, `${id} ground is not a deep dark matte base`);
  }

  // Verify the 9 Artisan's Orrery matte-mineral palettes are grouped cleanly
  const mineralGroup = RESONANCE_PALETTES.filter((p) => p.group === 'mineral');
  assert.equal(mineralGroup.length, 9);
});

test('getResonancePalette falls back gracefully on unknown id', () => {
  // @ts-expect-error testing unknown id fallback
  const fallback = getResonancePalette('unknown-palette');
  assert.equal(fallback.id, 'patina-alabaster');
});
