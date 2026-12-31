import type {RealmId} from './realms';

export type PalettePresetId =
  | 'obsidian-gold'
  | 'sandstone-brass'
  | 'glacial-jade'
  | 'volcanic-copper'
  | 'mycelial-amber'
  | 'smoked-prism'
  | 'alpine-slate'
  | 'amethyst-void'
  | 'emerald-cavern'
  | 'celestial-pearl'
  | 'solar-flare'
  | 'vesperine-twilight'
  | 'abbasid-lapis-bronze';

export type AtmospherePresetId =
  | 'studio-gallery'
  | 'golden-hour'
  | 'abyssal-mist'
  | 'zenith-stark'
  | 'twilight-dusk';

export interface AtmospherePreset {
  id: AtmospherePresetId;
  name: string;
  subtitle: string;
  sunAzimuth: number;       // degrees: -180..180
  sunElevation: number;     // degrees: 5..85
  keyIntensity: number;     // 0.3..2.4
  ambientOcclusion: number; // 0.0..1.0
  specular: number;         // 0.0..1.2
  exposure: number;         // 0.6..1.8
}

export type SurfaceMaterialId =
  | 'native'
  | 'coral'
  | 'masonry'
  | 'crystal'
  | 'basalt';

export interface SurfaceMaterialPreset {
  id: SurfaceMaterialId;
  name: string;
  description: string;
}

export interface ColorPalettePreset {
  id: PalettePresetId;
  name: string;
  colorShadow: string;
  colorMid: string;
  colorHighlight: string;
  colorSky: string;
}

export interface EnvironmentSettings {
  paletteId: PalettePresetId | 'custom';
  atmospherePresetId?: AtmospherePresetId | 'custom';
  materialId: SurfaceMaterialId;
  textureStrength: number;  // 0.0..1.0
  sunAzimuth: number;       // degrees: -180..180
  sunElevation: number;     // degrees: 5..85
  keyIntensity: number;     // 0.3..2.4
  ambientOcclusion: number; // 0.0..1.0
  specular: number;         // 0.0..1.2
  exposure: number;         // 0.6..1.8
  patina: number;           // 0.0..1.0 (verdigris / oxidized minerals in crevices)
  patinaTimelapseSpeed: number; // 0 (off), 1 (1x slow), 5 (5x live), 20 (20x fast)
  colorShadow: string;
  colorMid: string;
  colorHighlight: string;
  colorSky: string;
}

export const SURFACE_MATERIALS: readonly SurfaceMaterialPreset[] = [
  {
    id: 'native',
    name: 'Realm Native',
    description: 'Signature procedural material crafted for each realm',
  },
  {
    id: 'coral',
    name: 'Coral Bronze',
    description: 'Calcified organic pores with warm patinated crests',
  },
  {
    id: 'masonry',
    name: 'Carved Stone',
    description: 'Chiseled ashlar sandstone blocks with inlaid brass seams',
  },
  {
    id: 'crystal',
    name: 'Quartz Strata',
    description: 'Banded mineral veins and sparkling crystalline micro-facets',
  },
  {
    id: 'basalt',
    name: 'Basalt Ore',
    description: 'Fractured volcanic rock strata threaded with gilded veins',
  },
];

const REALM_NATIVE_MATERIAL_INDEX: Record<RealmId, number> = {
  mandelbulb: 0,
  menger: 1,
  apollonian: 2,
  kleinian: 3,
  mycelial: 4,
  'prism-sanctuary': 5,
  vesperine: 6,
  mizan: 7,
};

const REALM_NATIVE_MATERIAL_LABEL: Record<RealmId, string> = {
  mandelbulb: 'Coral Bronze',
  menger: 'Carved Stone',
  apollonian: 'Quartz Strata',
  kleinian: 'Basalt Ore',
  mycelial: 'Mycelial Ivory',
  'prism-sanctuary': 'Prism Nacre',
  vesperine: 'Vesperine Bark & Gold',
  mizan: 'Abbasid Stone & Lapis',
};

const MATERIAL_SHADER_INDEX: Record<Exclude<SurfaceMaterialId, 'native'>, number> = {
  coral: 0,
  masonry: 1,
  crystal: 2,
  basalt: 3,
};

export function resolveMaterialShaderIndex(
  materialId: SurfaceMaterialId,
  realmId: RealmId,
): number {
  if (materialId === 'native') {
    return REALM_NATIVE_MATERIAL_INDEX[realmId];
  }
  return MATERIAL_SHADER_INDEX[materialId];
}

export function getRealmNativeMaterialLabel(realmId: RealmId): string {
  return REALM_NATIVE_MATERIAL_LABEL[realmId];
}

export const COLOR_PALETTES: readonly ColorPalettePreset[] = [
  {
    id: 'obsidian-gold',
    name: 'Obsidian Gold',
    colorShadow: '#0b0c10',
    colorMid: '#524436',
    colorHighlight: '#b6925c',
    colorSky: '#08090d',
  },
  {
    id: 'sandstone-brass',
    name: 'Sandstone Brass',
    colorShadow: '#332e2b',
    colorMid: '#b89c7d',
    colorHighlight: '#dba857',
    colorSky: '#3d2e22',
  },
  {
    id: 'glacial-jade',
    name: 'Glacial Jade',
    colorShadow: '#173d47',
    colorMid: '#b3bfc2',
    colorHighlight: '#4dc2b8',
    colorSky: '#1a363d',
  },
  {
    id: 'volcanic-copper',
    name: 'Volcanic Copper',
    colorShadow: '#212129',
    colorMid: '#524f57',
    colorHighlight: '#d67547',
    colorSky: '#301d18',
  },
  {
    id: 'mycelial-amber',
    name: 'Mycelial Amber',
    colorShadow: '#0a0d0b',
    colorMid: '#4f3d28',
    colorHighlight: '#e6dcc6',
    colorSky: '#0f1612',
  },
  {
    id: 'smoked-prism',
    name: 'Smoked Prism',
    colorShadow: '#0c0f18',
    colorMid: '#283044',
    colorHighlight: '#dfc296',
    colorSky: '#080b14',
  },
  {
    id: 'alpine-slate',
    name: 'Alpine Slate',
    colorShadow: '#1b2433',
    colorMid: '#5c728a',
    colorHighlight: '#d6e3f0',
    colorSky: '#1c2a3a',
  },
  {
    id: 'amethyst-void',
    name: 'Amethyst Void',
    colorShadow: '#150f24',
    colorMid: '#99749b',
    colorHighlight: '#dec0ee',
    colorSky: '#221533',
  },
  {
    id: 'emerald-cavern',
    name: 'Emerald Cavern',
    colorShadow: '#0d241c',
    colorMid: '#4b856b',
    colorHighlight: '#7ae2b7',
    colorSky: '#122c23',
  },
  {
    id: 'celestial-pearl',
    name: 'Celestial Pearl',
    colorShadow: '#1e2229',
    colorMid: '#8e9aa8',
    colorHighlight: '#f2f5fa',
    colorSky: '#1b2029',
  },
  {
    id: 'solar-flare',
    name: 'Solar Flare',
    colorShadow: '#1c1514',
    colorMid: '#a85038',
    colorHighlight: '#f5b642',
    colorSky: '#2b1410',
  },
  {
    id: 'vesperine-twilight',
    name: 'Vesperine Twilight',
    colorShadow: '#16283f',
    colorMid: '#23272e',
    colorHighlight: '#c9a227',
    colorSky: '#16283f',
  },
  {
    id: 'abbasid-lapis-bronze',
    name: 'Abbasid Lapis & Bronze',
    colorShadow: '#16110e',
    colorMid: '#c4b193',
    colorHighlight: '#caa048',
    colorSky: '#102142',
  },
];

export const ATMOSPHERE_PRESETS: readonly AtmospherePreset[] = [
  {
    id: 'studio-gallery',
    name: 'Studio Gallery',
    subtitle: 'Calibrated architectural 3-point daylight',
    sunAzimuth: 86,
    sunElevation: 22,
    keyIntensity: 1.52,
    ambientOcclusion: 0.86,
    specular: 0.16,
    exposure: 0.62,
  },
  {
    id: 'golden-hour',
    name: 'Golden Hour',
    subtitle: 'Low warm amber sun with long dramatic rim highlights',
    sunAzimuth: 48,
    sunElevation: 13,
    keyIntensity: 1.85,
    ambientOcclusion: 0.65,
    specular: 0.68,
    exposure: 1.16,
  },
  {
    id: 'abyssal-mist',
    name: 'Abyssal Mist',
    subtitle: 'Subdued high ambient haze and deep volumetric depth',
    sunAzimuth: 0,
    sunElevation: 52,
    keyIntensity: 0.85,
    ambientOcclusion: 0.88,
    specular: 0.28,
    exposure: 1.04,
  },
  {
    id: 'zenith-stark',
    name: 'Zenith High Noon',
    subtitle: 'Blazing top illumination and razor-sharp contrast',
    sunAzimuth: 85,
    sunElevation: 75,
    keyIntensity: 2.15,
    ambientOcclusion: 0.76,
    specular: 0.82,
    exposure: 0.98,
  },
  {
    id: 'twilight-dusk',
    name: 'Twilight Dusk',
    subtitle: 'Ethereal dusk horizon with deep purple luminescence',
    sunAzimuth: 142,
    sunElevation: 7,
    keyIntensity: 0.92,
    ambientOcclusion: 0.78,
    specular: 0.54,
    exposure: 1.28,
  },
];

const REALM_DEFAULT_PALETTE: Record<RealmId, PalettePresetId> = {
  mandelbulb: 'obsidian-gold',
  menger: 'sandstone-brass',
  apollonian: 'glacial-jade',
  kleinian: 'volcanic-copper',
  mycelial: 'mycelial-amber',
  'prism-sanctuary': 'smoked-prism',
  vesperine: 'vesperine-twilight',
  mizan: 'abbasid-lapis-bronze',
};

const REALM_DEFAULT_TEXTURE: Record<RealmId, number> = {
  mandelbulb: 0.72,
  menger: 0.76,
  apollonian: 0.72,
  kleinian: 0.78,
  mycelial: 0.78,
  'prism-sanctuary': 0.80,
  vesperine: 0.82,
  mizan: 0.84,
};

function clampNum(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function isValidHexColor(value: string): boolean {
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim());
}

export function normalizeHexColor(value: string, fallback: string): string {
  const trimmed = value.trim();
  if (!isValidHexColor(trimmed)) return fallback;
  if (trimmed.length === 4) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return trimmed.toLowerCase();
}

export function hexToRgb01(hex: string): [number, number, number] {
  const clean = normalizeHexColor(hex, '#808080').slice(1);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

export function sunAnglesToDirection(
  azimuthDeg: number,
  elevationDeg: number,
): [number, number, number] {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (clampNum(elevationDeg, 2, 89) * Math.PI) / 180;
  const cosEl = Math.cos(el);
  const x = Math.sin(az) * cosEl;
  const y = Math.sin(el);
  const z = Math.cos(az) * cosEl;
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

export function getPaletteById(id: PalettePresetId): ColorPalettePreset {
  return COLOR_PALETTES.find((p) => p.id === id) ?? COLOR_PALETTES[0];
}

export function getAtmospherePresetById(id: AtmospherePresetId): AtmospherePreset {
  return ATMOSPHERE_PRESETS.find((a) => a.id === id) ?? ATMOSPHERE_PRESETS[0];
}

export interface FractalEnvironmentConfig {
  palette?: PalettePresetId;
  atmospherePresetId: AtmospherePresetId;
  material: SurfaceMaterialId;
  textureStrength?: number;
  sunAzimuth: number;
  sunElevation: number;
  keyIntensity: number;
  ambientOcclusion: number;
  specular: number;
  exposure: number;
  patina: number;
  patinaTimelapseSpeed: number;
  colorShadow?: string;
  colorMid?: string;
  colorHighlight?: string;
  colorSky?: string;
}

/**
 * Plain TypeScript default configuration preserving the active Plate I / Studio Gallery
 * calibration verbatim without reading runtime environment variables.
 */
export const DEFAULT_FRACTAL_ENVIRONMENT_CONFIG: Readonly<FractalEnvironmentConfig> = {
  atmospherePresetId: 'studio-gallery',
  material: 'native',
  sunAzimuth: 86,
  sunElevation: 22,
  keyIntensity: 1.52,
  ambientOcclusion: 0.86,
  specular: 0.16,
  exposure: 0.62,
  patina: 0.0,
  patinaTimelapseSpeed: 0,
};

export function getDefaultEnvironmentForRealm(realmId: RealmId): EnvironmentSettings {
  const preset = getPaletteById(REALM_DEFAULT_PALETTE[realmId]);
  return {
    paletteId: preset.id,
    atmospherePresetId: DEFAULT_FRACTAL_ENVIRONMENT_CONFIG.atmospherePresetId,
    materialId: DEFAULT_FRACTAL_ENVIRONMENT_CONFIG.material,
    textureStrength: REALM_DEFAULT_TEXTURE[realmId],
    sunAzimuth: DEFAULT_FRACTAL_ENVIRONMENT_CONFIG.sunAzimuth,
    sunElevation: DEFAULT_FRACTAL_ENVIRONMENT_CONFIG.sunElevation,
    keyIntensity: DEFAULT_FRACTAL_ENVIRONMENT_CONFIG.keyIntensity,
    ambientOcclusion: DEFAULT_FRACTAL_ENVIRONMENT_CONFIG.ambientOcclusion,
    specular: DEFAULT_FRACTAL_ENVIRONMENT_CONFIG.specular,
    exposure: DEFAULT_FRACTAL_ENVIRONMENT_CONFIG.exposure,
    patina: DEFAULT_FRACTAL_ENVIRONMENT_CONFIG.patina,
    patinaTimelapseSpeed: DEFAULT_FRACTAL_ENVIRONMENT_CONFIG.patinaTimelapseSpeed,
    colorShadow: preset.colorShadow,
    colorMid: preset.colorMid,
    colorHighlight: preset.colorHighlight,
    colorSky: preset.colorSky,
  };
}

export function applyPalettePreset(
  current: EnvironmentSettings,
  presetId: PalettePresetId,
): EnvironmentSettings {
  const preset = getPaletteById(presetId);
  return {
    ...current,
    paletteId: preset.id,
    colorShadow: preset.colorShadow,
    colorMid: preset.colorMid,
    colorHighlight: preset.colorHighlight,
    colorSky: preset.colorSky,
  };
}

export function applyAtmospherePreset(
  current: EnvironmentSettings,
  presetId: AtmospherePresetId,
): EnvironmentSettings {
  const preset = getAtmospherePresetById(presetId);
  return {
    ...current,
    atmospherePresetId: preset.id,
    sunAzimuth: preset.sunAzimuth,
    sunElevation: preset.sunElevation,
    keyIntensity: preset.keyIntensity,
    ambientOcclusion: preset.ambientOcclusion,
    specular: preset.specular,
    exposure: preset.exposure,
  };
}

const PALETTE_ACCENT_MAP: Record<PalettePresetId, string> = {
  'obsidian-gold': '#e2a854',
  'sandstone-brass': '#dda45e',
  'glacial-jade': '#65cfc6',
  'volcanic-copper': '#e2885c',
  'mycelial-amber': '#d69842',
  'smoked-prism': '#dfc296',
  'alpine-slate': '#a8c6e8',
  'amethyst-void': '#d7aff0',
  'emerald-cavern': '#6de2b5',
  'celestial-pearl': '#dce5f2',
  'solar-flare': '#f5b642',
  'vesperine-twilight': '#c9a227',
  'abbasid-lapis-bronze': '#caa048',
};

/**
 * Resolves a luminous, high-contrast UI accent color harmonized with the active palette or realm.
 * Guarantees dark-mode legibility even when a user picks a very dark custom highlight swatch.
 */
export function resolveAdaptiveAccentHex(
  environment: EnvironmentSettings,
  realmAccentHex: string,
): string {
  if (environment.paletteId !== 'custom') {
    return PALETTE_ACCENT_MAP[environment.paletteId] ?? realmAccentHex;
  }
  const [r, g, b] = hexToRgb01(environment.colorHighlight);
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (luma >= 0.42) {
    return normalizeHexColor(environment.colorHighlight, realmAccentHex);
  }
  // Lift dark custom highlights toward soft parchment so hairlines and text stay AA-legible
  const lift = Math.min(0.65, (0.48 - luma) * 1.15);
  const toByte = (c: number) =>
    Math.round(Math.max(0, Math.min(1, c + (0.94 - c) * lift)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function clampConfigNumber(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return clampNum(value, min, max);
}

/**
 * Applies typed configuration overrides on top of a realm's default environment.
 */
export function applyEnvironmentConfig(
  base: EnvironmentSettings,
  config: Partial<FractalEnvironmentConfig>,
): EnvironmentSettings {
  let next: EnvironmentSettings = {...base};

  if (config.palette && COLOR_PALETTES.some((p) => p.id === config.palette)) {
    next = applyPalettePreset(next, config.palette);
  }

  if (config.material && SURFACE_MATERIALS.some((m) => m.id === config.material)) {
    next.materialId = config.material;
  }

  next.textureStrength = clampConfigNumber(config.textureStrength, 0.0, 1.0, next.textureStrength);
  next.sunAzimuth = clampConfigNumber(config.sunAzimuth, -180, 180, next.sunAzimuth);
  next.sunElevation = clampConfigNumber(config.sunElevation, 5, 85, next.sunElevation);
  next.keyIntensity = clampConfigNumber(config.keyIntensity, 0.3, 2.4, next.keyIntensity);
  next.ambientOcclusion = clampConfigNumber(config.ambientOcclusion, 0.0, 1.0, next.ambientOcclusion);
  next.specular = clampConfigNumber(config.specular, 0.0, 1.2, next.specular);
  next.exposure = clampConfigNumber(config.exposure, 0.6, 1.8, next.exposure);
  next.patina = clampConfigNumber(config.patina, 0.0, 1.0, next.patina);

  let hasCustomColor = false;
  if (config.colorShadow && isValidHexColor(config.colorShadow)) {
    next.colorShadow = normalizeHexColor(config.colorShadow, next.colorShadow);
    hasCustomColor = true;
  }
  if (config.colorMid && isValidHexColor(config.colorMid)) {
    next.colorMid = normalizeHexColor(config.colorMid, next.colorMid);
    hasCustomColor = true;
  }
  if (config.colorHighlight && isValidHexColor(config.colorHighlight)) {
    next.colorHighlight = normalizeHexColor(config.colorHighlight, next.colorHighlight);
    hasCustomColor = true;
  }
  if (config.colorSky && isValidHexColor(config.colorSky)) {
    next.colorSky = normalizeHexColor(config.colorSky, next.colorSky);
    hasCustomColor = true;
  }
  if (hasCustomColor) {
    next.paletteId = 'custom';
  }

  return next;
}
