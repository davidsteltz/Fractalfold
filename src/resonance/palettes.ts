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
    ground: '#0c0f17',
    mid: '#2e3a4d',
    highlight: '#d4af5f',
    accent: '#f6df9a',
    groundRgb: hexToRgb('#0c0f17'),
    midRgb: hexToRgb('#2e3a4d'),
    highlightRgb: hexToRgb('#d4af5f'),
    accentRgb: hexToRgb('#f6df9a'),
  },
  {
    id: 'brushed-silver',
    name: 'Brushed Silver & Obsidian',
    subtitle: 'Obsidian ground with cool graphite planes and crisp silver edge',
    ground: '#090b10',
    mid: '#2d3543',
    highlight: '#cfd8e6',
    accent: '#edf2f9',
    groundRgb: hexToRgb('#090b10'),
    midRgb: hexToRgb('#2d3543'),
    highlightRgb: hexToRgb('#cfd8e6'),
    accentRgb: hexToRgb('#edf2f9'),
  },
  {
    id: 'turquoise-slate',
    name: 'Muted Turquoise & Slate',
    subtitle: 'Deep slate ground with gunmetal shadows and muted turquoise rim',
    ground: '#080f14',
    mid: '#203342',
    highlight: '#3aa89b',
    accent: '#5eead4',
    groundRgb: hexToRgb('#080f14'),
    midRgb: hexToRgb('#203342'),
    highlightRgb: hexToRgb('#3aa89b'),
    accentRgb: hexToRgb('#5eead4'),
  },
  {
    id: 'crimson-ash',
    name: 'Oxblood & Ash',
    subtitle: 'Deep charcoal-ash ground with rich umber shadows and oxblood rim-light',
    ground: '#0f0a0d',
    mid: '#382026',
    highlight: '#9b2c3d',
    accent: '#d14d60',
    groundRgb: hexToRgb('#0f0a0d'),
    midRgb: hexToRgb('#382026'),
    highlightRgb: hexToRgb('#9b2c3d'),
    accentRgb: hexToRgb('#d14d60'),
  },
];

export function getResonancePalette(id: ResonancePaletteId): ResonancePalette {
  return RESONANCE_PALETTES.find((p) => p.id === id) ?? RESONANCE_PALETTES[0];
}
