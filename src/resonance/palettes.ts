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
  // New matte-mineral palettes aligned with An Artisan's Orrery
  {
    id: 'patina-alabaster',
    name: 'Patina & Alabaster',
    shortName: 'Patina',
    subtitle: 'Deep soot shadow, verdigris copper, warm chalky stone, and tarnished brass',
    group: 'mineral',
    ground: '#0d0f0e',
    mid: '#3b5d56',
    highlight: '#d6cfc2',
    accent: '#c29b57',
    groundRgb: hexToRgb('#0d0f0e'),
    midRgb: hexToRgb('#3b5d56'),
    highlightRgb: hexToRgb('#d6cfc2'),
    accentRgb: hexToRgb('#c29b57'),
  },
  {
    id: 'obsidian-cinnabar',
    name: 'Obsidian & Cinnabar',
    shortName: 'Cinnabar',
    subtitle: 'Volcanic slate, muted iron, warm vermilion clay, and smoked amber',
    group: 'mineral',
    ground: '#0d0c0e',
    mid: '#463536',
    highlight: '#c4583f',
    accent: '#d49a56',
    groundRgb: hexToRgb('#0d0c0e'),
    midRgb: hexToRgb('#463536'),
    highlightRgb: hexToRgb('#c4583f'),
    accentRgb: hexToRgb('#d49a56'),
  },
  {
    id: 'lapis-parchment',
    name: 'Lapis & Parchment',
    shortName: 'Lapis',
    subtitle: 'Charcoal indigo, crushed ultramarine, raw vellum, and antique gold leaf',
    group: 'mineral',
    ground: '#0b0e18',
    mid: '#2b426b',
    highlight: '#d9ceb8',
    accent: '#caa153',
    groundRgb: hexToRgb('#0b0e18'),
    midRgb: hexToRgb('#2b426b'),
    highlightRgb: hexToRgb('#d9ceb8'),
    accentRgb: hexToRgb('#caa153'),
  },
  {
    id: 'celadon-pewter',
    name: 'Celadon & Pewter',
    shortName: 'Celadon',
    subtitle: 'Deep pine shadow, wet river stone, pale kiln-glazed sage, and brushed tin',
    group: 'mineral',
    ground: '#0a110f',
    mid: '#394a48',
    highlight: '#a9bfb2',
    accent: '#cfd6d4',
    groundRgb: hexToRgb('#0a110f'),
    midRgb: hexToRgb('#394a48'),
    highlightRgb: hexToRgb('#a9bfb2'),
    accentRgb: hexToRgb('#cfd6d4'),
  },
  // Existing harmonized studio palettes
  {
    id: 'antique-gold',
    name: 'Antique Gold & Charcoal',
    shortName: 'Antique Gold',
    subtitle: 'Deep charcoal ground with warm antique-gold satin rim',
    group: 'studio',
    ground: '#0c0f17',
    mid: '#2e3a4d',
    highlight: '#d4af5f',
    accent: '#f0d895',
    groundRgb: hexToRgb('#0c0f17'),
    midRgb: hexToRgb('#2e3a4d'),
    highlightRgb: hexToRgb('#d4af5f'),
    accentRgb: hexToRgb('#f0d895'),
  },
  {
    id: 'brushed-silver',
    name: 'Brushed Silver & Obsidian',
    shortName: 'Silver',
    subtitle: 'Obsidian ground with cool graphite planes and crisp brushed silver edge',
    group: 'studio',
    ground: '#090b10',
    mid: '#2d3543',
    highlight: '#cfd8e6',
    accent: '#e6ecf5',
    groundRgb: hexToRgb('#090b10'),
    midRgb: hexToRgb('#2d3543'),
    highlightRgb: hexToRgb('#cfd8e6'),
    accentRgb: hexToRgb('#e6ecf5'),
  },
  {
    id: 'turquoise-slate',
    name: 'Muted Turquoise & Slate',
    shortName: 'Turquoise',
    subtitle: 'Deep slate ground with gunmetal shadows and muted turquoise rim',
    group: 'studio',
    ground: '#080f14',
    mid: '#203342',
    highlight: '#3aa89b',
    accent: '#6ccbc0',
    groundRgb: hexToRgb('#080f14'),
    midRgb: hexToRgb('#203342'),
    highlightRgb: hexToRgb('#3aa89b'),
    accentRgb: hexToRgb('#6ccbc0'),
  },
  {
    id: 'crimson-ash',
    name: 'Oxblood & Ash',
    shortName: 'Oxblood',
    subtitle: 'Deep charcoal-ash ground with rich umber shadows and oxblood rim-light',
    group: 'studio',
    ground: '#0f0a0d',
    mid: '#382026',
    highlight: '#9b2c3d',
    accent: '#c95a6a',
    groundRgb: hexToRgb('#0f0a0d'),
    midRgb: hexToRgb('#382026'),
    highlightRgb: hexToRgb('#9b2c3d'),
    accentRgb: hexToRgb('#c95a6a'),
  },
];

export function getResonancePalette(id: ResonancePaletteId): ResonancePalette {
  return RESONANCE_PALETTES.find((p) => p.id === id) ?? RESONANCE_PALETTES[0];
}
