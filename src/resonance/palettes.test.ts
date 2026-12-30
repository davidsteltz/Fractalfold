import assert from 'node:assert/strict';
import test from 'node:test';
import {getResonancePalette, RESONANCE_PALETTES} from './palettes';
import type {ResonancePaletteId} from './types';

test('all resonance palettes have valid normalized rgb values and non-empty metadata', () => {
  const expectedIds: ResonancePaletteId[] = [
    'antique-gold',
    'brushed-silver',
    'turquoise-slate',
    'crimson-ash',
  ];

  assert.equal(RESONANCE_PALETTES.length, 4);

  for (const id of expectedIds) {
    const pal = getResonancePalette(id);
    assert.equal(pal.id, id);
    assert.ok(pal.name.length > 0);
    assert.ok(pal.subtitle.length > 0);

    for (const rgb of [pal.groundRgb, pal.midRgb, pal.highlightRgb, pal.accentRgb]) {
      assert.equal(rgb.length, 3);
      for (const comp of rgb) {
        assert.ok(comp >= 0 && comp <= 1, `RGB component ${comp} out of bounds`);
      }
    }

    // Verify dark charcoal/slate grounds for all palettes (ground lightness under 0.12)
    const groundLightness = 0.2126 * pal.groundRgb[0] + 0.7152 * pal.groundRgb[1] + 0.0722 * pal.groundRgb[2];
    assert.ok(groundLightness < 0.12, `${id} ground is not a deep dark charcoal/slate base`);
  }
});

test('getResonancePalette falls back gracefully on unknown id', () => {
  // @ts-expect-error testing unknown id fallback
  const fallback = getResonancePalette('unknown-palette');
  assert.equal(fallback.id, 'antique-gold');
});
