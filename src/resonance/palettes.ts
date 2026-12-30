import type {ResonancePalette, ResonancePaletteId} from './types';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const num = parseInt(clean, 16);
  if (isNaN(num)) return [0, 0, 0];
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return [r, g, b];
}

export const RESONANCE_PALETTES: readonly ResonancePalette[] = [
  {
    id: 'antique-gold',
    name: 'Antique Gold & Charcoal',
    subtitle: 'Deep charcoal ground with warm antique-gold specular rim',
    ground: '#0b0e14',
    mid: '#3b4554',
    highlight: '#dfb15b',
    accent: '#f3d085',
    groundRgb: hexToRgb('#0b0e14'),
    midRgb: hexToRgb('#3b4554'),
    highlightRgb: hexToRgb('#dfb15b'),
    accentRgb: hexToRgb('#f3d085'),
  },
  {
    id: 'brushed-silver',
    name: 'Brushed Silver & Obsidian',
    subtitle: 'Obsidian ground with cool graphite planes and crisp silver edge',
    ground: '#08090d',
    mid: '#343b47',
    highlight: '#d4dce8',
    accent: '#eef2f9',
    groundRgb: hexToRgb('#08090d'),
    midRgb: hexToRgb('#343b47'),
    highlightRgb: hexToRgb('#d4dce8'),
    accentRgb: hexToRgb('#eef2f9'),
  },
  {
    id: 'turquoise-slate',
    name: 'Turquoise & Slate',
    subtitle: 'Deep slate-blue ground with gunmetal shadows and vibrant turquoise burst',
    ground: '#0a1118',
    mid: '#2c3b4d',
    highlight: '#38bdf8',
    accent: '#2dd4bf',
    groundRgb: hexToRgb('#0a1118'),
    midRgb: hexToRgb('#2c3b4d'),
    highlightRgb: hexToRgb('#38bdf8'),
    accentRgb: hexToRgb('#2dd4bf'),
  },
  {
    id: 'crimson-ash',
    name: 'Crimson & Ash',
    subtitle: 'Warm charcoal-ash ground with dark umber and restrained crimson rim',
    ground: '#140d0f',
    mid: '#422b30',
    highlight: '#e05263',
    accent: '#f87171',
    groundRgb: hexToRgb('#140d0f'),
    midRgb: hexToRgb('#422b30'),
    highlightRgb: hexToRgb('#e05263'),
    accentRgb: hexToRgb('#f87171'),
  },
];

export function getResonancePalette(id: ResonancePaletteId): ResonancePalette {
  return RESONANCE_PALETTES.find((p) => p.id === id) ?? RESONANCE_PALETTES[0];
}
