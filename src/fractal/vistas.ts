import {
  type AtmospherePresetId,
  type PalettePresetId,
  type SurfaceMaterialId,
  getDefaultEnvironmentForRealm,
} from './environment';
import type {CanonicalSceneStateV2} from './permalink';
import {getRealmById, type RealmId, type Vec3} from './realms';

export interface CuratedVista {
  id: string;
  realmId: RealmId;
  name: string;
  subtitle: string;
  /**
   * Landscape-photographer composition stored in Canonical v: 2 schema.
   * Encapsulates exact camera angle, FOV/focal length, focus distance/DOF,
   * lighting direction, palette, material, and patina.
   */
  state: CanonicalSceneStateV2;
  /** Direct accessors for backward-compatibility and immediate telemetry */
  pos: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  fov: number;
  focusDist?: number;
  atmospherePreset?: AtmospherePresetId;
  paletteId?: PalettePresetId;
}

interface VistaCompositionConfig {
  id: string;
  realmId: RealmId;
  name: string;
  subtitle: string;
  pos: Vec3;
  yaw: number;
  pitch: number;
  roll?: number;
  fov?: number;
  focusDist?: number;
  fStop?: number;
  power?: number;
  scale?: number;
  fog?: number;
  speed?: number;
  materialId?: SurfaceMaterialId;
  textureStrength?: number;
  patina?: number;
  patinaTimelapseSpeed?: number;
  sunAzimuth?: number;
  sunElevation?: number;
  keyIntensity?: number;
  ambientOcclusion?: number;
  specular?: number;
  exposure?: number;
  paletteId?: PalettePresetId;
  atmospherePresetId?: AtmospherePresetId;
}

function buildCuratedVista(cfg: VistaCompositionConfig): CuratedVista {
  const realm = getRealmById(cfg.realmId);
  const def = realm.defaults;
  const env = getDefaultEnvironmentForRealm(cfg.realmId);

  const roll = cfg.roll ?? 0;
  const fov = cfg.fov ?? 1.25;
  const focusDist = cfg.focusDist ?? 2.2;
  const fStop = cfg.fStop ?? 2.8;

  const state: CanonicalSceneStateV2 = {
    v: 2,
    realmId: cfg.realmId,
    camera: {
      pos: {x: cfg.pos.x, y: cfg.pos.y, z: cfg.pos.z},
      yaw: cfg.yaw,
      pitch: cfg.pitch,
      roll,
      fov,
    },
    lens: {
      locked: cfg.focusDist !== undefined,
      focusDist,
      fStop,
    },
    fractal: {
      power: cfg.power ?? def.power,
      scale: cfg.scale ?? def.scale,
      fog: cfg.fog ?? def.fog,
      speed: cfg.speed ?? def.speed ?? 1.0,
    },
    surface: {
      materialId: cfg.materialId ?? env.materialId ?? 'native',
      textureStrength: cfg.textureStrength ?? env.textureStrength ?? 0.5,
      patina: cfg.patina ?? env.patina ?? 0,
      patinaTimelapseSpeed: cfg.patinaTimelapseSpeed ?? env.patinaTimelapseSpeed ?? 0,
    },
    environment: {
      sunAzimuth: cfg.sunAzimuth ?? env.sunAzimuth,
      sunElevation: cfg.sunElevation ?? env.sunElevation,
      keyIntensity: cfg.keyIntensity ?? env.keyIntensity,
      ambientOcclusion: cfg.ambientOcclusion ?? env.ambientOcclusion,
      specular: cfg.specular ?? env.specular,
      exposure: cfg.exposure ?? env.exposure,
      paletteId: cfg.paletteId ?? env.paletteId ?? 'obsidian-gold',
      atmospherePresetId: cfg.atmospherePresetId ?? env.atmospherePresetId ?? 'studio-gallery',
    },
  };

  return {
    id: cfg.id,
    realmId: cfg.realmId,
    name: cfg.name,
    subtitle: cfg.subtitle,
    state,
    pos: cfg.pos,
    yaw: cfg.yaw,
    pitch: cfg.pitch,
    roll,
    fov,
    focusDist: cfg.focusDist,
    atmospherePreset: cfg.atmospherePresetId,
    paletteId: cfg.paletteId,
  };
}

/**
 * 20 Landscape-Photographer Presets across all 4 realms.
 *
 * Each vista is composed with photographic intent:
 * - Clear 3/4 or dramatic silhouette framing with a strong foreground anchor
 * - Purposeful key-to-rim light separation and calibrated raking shadows
 * - Matched focal length (compressed telephoto vs monumental wide angle)
 * - Coordinated surface patina and material weathering
 * - Verified clear of solid geometry (clearance >= 0.15)
 */
export const CURATED_VISTAS: readonly CuratedVista[] = [
  // =========================================================================
  // Realm 1: Mandelbulb Abyss (Plate I)
  // =========================================================================
  buildCuratedVista({
    id: 'mandelbulb-horizon',
    realmId: 'mandelbulb',
    name: 'Dawn Ridge',
    subtitle: 'Raking morning light over the primary fold',
    pos: {x: 0.28, y: 0.38, z: 2.70},
    yaw: -0.16,
    pitch: -0.10,
    roll: -0.015,
    fov: 1.22,
    focusDist: 1.85,
    fStop: 2.8,
    atmospherePresetId: 'golden-hour',
    paletteId: 'obsidian-gold',
    materialId: 'coral',
    textureStrength: 0.65,
    patina: 0.22,
    sunAzimuth: -44,
    sunElevation: 22,
    keyIntensity: 1.45,
    specular: 0.72,
  }),
  buildCuratedVista({
    id: 'mandelbulb-alcove',
    realmId: 'mandelbulb',
    name: 'Gilded Alcove',
    subtitle: 'Intimate macro perspective deep within the equatorial fold',
    pos: {x: 1.38, y: 0.34, z: 1.32},
    yaw: -0.78,
    pitch: -0.14,
    roll: 0.02,
    fov: 1.15,
    focusDist: 1.05,
    fStop: 1.8,
    atmospherePresetId: 'studio-gallery',
    paletteId: 'sandstone-brass',
    materialId: 'coral',
    textureStrength: 0.75,
    patina: 0.48,
    sunAzimuth: 115,
    sunElevation: 34,
    keyIntensity: 1.3,
    specular: 0.6,
  }),
  buildCuratedVista({
    id: 'mandelbulb-zenith',
    realmId: 'mandelbulb',
    name: 'Zenith Monolith',
    subtitle: 'Steep aerial silhouette framing deep shadow chasms',
    pos: {x: -0.45, y: 1.72, z: 1.48},
    yaw: 0.28,
    pitch: -0.72,
    roll: 0.01,
    fov: 1.30,
    focusDist: 1.45,
    fStop: 3.2,
    atmospherePresetId: 'zenith-stark',
    paletteId: 'solar-flare',
    materialId: 'basalt',
    textureStrength: 0.55,
    patina: 0.15,
    sunAzimuth: 15,
    sunElevation: 78,
    keyIntensity: 1.6,
    specular: 0.9,
  }),
  buildCuratedVista({
    id: 'mandelbulb-spire',
    realmId: 'mandelbulb',
    name: 'Twilight Spire',
    subtitle: 'Silhouetted promontories caught in evening rim light',
    pos: {x: 0.85, y: 1.15, z: 1.85},
    yaw: -0.42,
    pitch: -0.32,
    roll: -0.01,
    fov: 1.20,
    focusDist: 1.25,
    fStop: 2.4,
    atmospherePresetId: 'twilight-dusk',
    paletteId: 'amethyst-void',
    materialId: 'native',
    textureStrength: 0.6,
    patina: 0.35,
    sunAzimuth: -128,
    sunElevation: 14,
    keyIntensity: 1.25,
    specular: 0.55,
  }),
  buildCuratedVista({
    id: 'mandelbulb-basin',
    realmId: 'mandelbulb',
    name: 'Abyssal Calyx',
    subtitle: 'Low-angle upward view through rising atmospheric mist',
    pos: {x: -1.25, y: -0.45, z: 1.95},
    yaw: 0.58,
    pitch: 0.22,
    roll: 0.02,
    fov: 1.28,
    focusDist: 1.35,
    fStop: 2.2,
    atmospherePresetId: 'abyssal-mist',
    paletteId: 'celestial-pearl',
    materialId: 'crystal',
    textureStrength: 0.5,
    patina: 0.2,
    sunAzimuth: -70,
    sunElevation: 18,
    keyIntensity: 1.1,
    specular: 0.45,
  }),

  // =========================================================================
  // Realm 2: Menger Cathedral (Plate II)
  // =========================================================================
  buildCuratedVista({
    id: 'menger-portal',
    realmId: 'menger',
    name: 'Nave of Solitude',
    subtitle: 'Perspective symmetry down the monumental central gallery',
    pos: {x: 0.08, y: 0.12, z: 2.52},
    yaw: -0.06,
    pitch: -0.04,
    roll: 0.01,
    fov: 1.22,
    focusDist: 2.1,
    fStop: 3.5,
    atmospherePresetId: 'studio-gallery',
    paletteId: 'sandstone-brass',
    materialId: 'masonry',
    textureStrength: 0.6,
    patina: 0.28,
    sunAzimuth: -52,
    sunElevation: 36,
    keyIntensity: 1.35,
    specular: 0.65,
  }),
  buildCuratedVista({
    id: 'menger-cloister',
    realmId: 'menger',
    name: 'Sunken Cloister',
    subtitle: 'Recursive architectural niche with weathered copper patina',
    pos: {x: 0.04, y: 0.06, z: 1.44},
    yaw: 0.16,
    pitch: 0.06,
    roll: 0.0,
    fov: 1.16,
    focusDist: 0.95,
    fStop: 2.0,
    atmospherePresetId: 'abyssal-mist',
    paletteId: 'celestial-pearl',
    materialId: 'coral',
    textureStrength: 0.72,
    patina: 0.52,
    sunAzimuth: 140,
    sunElevation: 25,
    keyIntensity: 1.2,
    specular: 0.5,
  }),
  buildCuratedVista({
    id: 'menger-mezzanine',
    realmId: 'menger',
    name: 'Mezzanine Colonnade',
    subtitle: 'High diagonal vantage point over cascading architectural tiers',
    pos: {x: 1.52, y: 0.96, z: 1.62},
    yaw: -0.76,
    pitch: -0.38,
    roll: -0.02,
    fov: 1.24,
    focusDist: 1.55,
    fStop: 2.6,
    atmospherePresetId: 'golden-hour',
    paletteId: 'obsidian-gold',
    materialId: 'masonry',
    textureStrength: 0.65,
    patina: 0.18,
    sunAzimuth: -62,
    sunElevation: 19,
    keyIntensity: 1.5,
    specular: 0.8,
  }),
  buildCuratedVista({
    id: 'menger-atrium',
    realmId: 'menger',
    name: 'Cathedral Vault',
    subtitle: 'Monumental upward gaze through recursive geometric ceilings',
    pos: {x: 0.0, y: 1.25, z: 1.35},
    yaw: 0.0,
    pitch: -0.45,
    roll: 0.0,
    fov: 1.32,
    focusDist: 1.15,
    fStop: 3.0,
    atmospherePresetId: 'zenith-stark',
    paletteId: 'volcanic-copper',
    materialId: 'native',
    textureStrength: 0.58,
    patina: 0.35,
    sunAzimuth: 5,
    sunElevation: 75,
    keyIntensity: 1.55,
    specular: 0.7,
  }),
  buildCuratedVista({
    id: 'menger-crypt',
    realmId: 'menger',
    name: 'Crypt of Shadows',
    subtitle: 'Low-level perspective through shadowed hypostyle chambers',
    pos: {x: 0.72, y: -0.55, z: 1.55},
    yaw: -0.38,
    pitch: 0.28,
    roll: 0.01,
    fov: 1.20,
    focusDist: 1.25,
    fStop: 2.2,
    atmospherePresetId: 'twilight-dusk',
    paletteId: 'amethyst-void',
    materialId: 'basalt',
    textureStrength: 0.5,
    patina: 0.38,
    sunAzimuth: -135,
    sunElevation: 16,
    keyIntensity: 1.2,
    specular: 0.5,
  }),

  // =========================================================================
  // Realm 3: Apollonian Spires (Plate III)
  // =========================================================================
  buildCuratedVista({
    id: 'apollonian-grotto',
    realmId: 'apollonian',
    name: 'Jade Amphitheatre',
    subtitle: 'Sweeping curve of recursive spheres in translucent jade',
    pos: {x: 0.72, y: 0.72, z: 2.72},
    yaw: -0.35,
    pitch: -0.14,
    roll: -0.01,
    fov: 1.25,
    focusDist: 1.8,
    fStop: 2.8,
    atmospherePresetId: 'studio-gallery',
    paletteId: 'glacial-jade',
    materialId: 'crystal',
    textureStrength: 0.55,
    patina: 0.25,
    sunAzimuth: -45,
    sunElevation: 32,
    keyIntensity: 1.3,
    specular: 0.65,
  }),
  buildCuratedVista({
    id: 'apollonian-mirror',
    realmId: 'apollonian',
    name: 'Quartz Colonnade',
    subtitle: 'Stacked tangent spheres with violet edge reflections',
    pos: {x: 0.56, y: 0.62, z: 1.58},
    yaw: -0.42,
    pitch: -0.08,
    roll: 0.0,
    fov: 1.10,
    focusDist: 0.85,
    fStop: 1.8,
    atmospherePresetId: 'twilight-dusk',
    paletteId: 'amethyst-void',
    materialId: 'crystal',
    textureStrength: 0.6,
    patina: 0.16,
    sunAzimuth: -125,
    sunElevation: 18,
    keyIntensity: 1.35,
    specular: 0.85,
  }),
  buildCuratedVista({
    id: 'apollonian-nave',
    realmId: 'apollonian',
    name: 'Celestial Arch',
    subtitle: 'Monumental spherical intersections framing open mist',
    pos: {x: -0.82, y: 1.18, z: 2.25},
    yaw: 0.34,
    pitch: -0.26,
    roll: 0.015,
    fov: 1.28,
    focusDist: 1.65,
    fStop: 3.2,
    atmospherePresetId: 'abyssal-mist',
    paletteId: 'celestial-pearl',
    materialId: 'native',
    textureStrength: 0.45,
    patina: 0.2,
    sunAzimuth: -68,
    sunElevation: 24,
    keyIntensity: 1.15,
    specular: 0.5,
  }),
  buildCuratedVista({
    id: 'apollonian-crystal',
    realmId: 'apollonian',
    name: 'Emerald Crevasse',
    subtitle: 'Diagonal fissure bathed in rich sunset highlights',
    pos: {x: 0.9, y: 0.9, z: 2.25},
    yaw: -0.32,
    pitch: -0.16,
    roll: -0.01,
    fov: 1.18,
    focusDist: 1.1,
    fStop: 2.0,
    atmospherePresetId: 'golden-hour',
    paletteId: 'emerald-cavern',
    materialId: 'crystal',
    textureStrength: 0.68,
    patina: 0.36,
    sunAzimuth: -50,
    sunElevation: 20,
    keyIntensity: 1.45,
    specular: 0.75,
  }),
  buildCuratedVista({
    id: 'apollonian-summit',
    realmId: 'apollonian',
    name: 'Apex Spire',
    subtitle: 'High-altitude vantage point over infinite nested spheres',
    pos: {x: 0.7, y: 1.1, z: 2.75},
    yaw: 0.28,
    pitch: -0.35,
    roll: 0.0,
    fov: 1.32,
    focusDist: 1.45,
    fStop: 3.0,
    atmospherePresetId: 'zenith-stark',
    paletteId: 'solar-flare',
    materialId: 'masonry',
    textureStrength: 0.55,
    patina: 0.24,
    sunAzimuth: 10,
    sunElevation: 72,
    keyIntensity: 1.5,
    specular: 0.7,
  }),

  // =========================================================================
  // Realm 4: Kleinian Canyon (Plate IV)
  // =========================================================================
  buildCuratedVista({
    id: 'kleinian-viaduct',
    realmId: 'kleinian',
    name: 'Obsidian Viaduct',
    subtitle: 'Monumental stone bridges glowing against sunset embers',
    pos: {x: 0.4, y: 1.5, z: 5.5},
    yaw: -0.07,
    pitch: -0.24,
    roll: 0.0,
    fov: 1.25,
    focusDist: 2.8,
    fStop: 3.5,
    atmospherePresetId: 'golden-hour',
    paletteId: 'volcanic-copper',
    materialId: 'basalt',
    textureStrength: 0.7,
    patina: 0.32,
    sunAzimuth: -48,
    sunElevation: 18,
    keyIntensity: 1.5,
    specular: 0.8,
  }),
  buildCuratedVista({
    id: 'kleinian-seam',
    realmId: 'kleinian',
    name: 'Molten Sunder',
    subtitle: 'Volcanic chasm catching twilight sky reflections',
    pos: {x: 0.18, y: 0.65, z: 3.35},
    yaw: -0.04,
    pitch: -0.16,
    roll: 0.01,
    fov: 1.15,
    focusDist: 1.25,
    fStop: 2.0,
    atmospherePresetId: 'twilight-dusk',
    paletteId: 'solar-flare',
    materialId: 'basalt',
    textureStrength: 0.6,
    patina: 0.2,
    sunAzimuth: -130,
    sunElevation: 15,
    keyIntensity: 1.3,
    specular: 0.65,
  }),
  buildCuratedVista({
    id: 'kleinian-floor',
    realmId: 'kleinian',
    name: 'Basalt Overlook',
    subtitle: 'Stepped terraces descending into shadowy depths',
    pos: {x: -2.2, y: 2.15, z: 4.3},
    yaw: 0.48,
    pitch: -0.38,
    roll: 0.02,
    fov: 1.28,
    focusDist: 2.6,
    fStop: 3.2,
    atmospherePresetId: 'studio-gallery',
    paletteId: 'alpine-slate',
    materialId: 'native',
    textureStrength: 0.6,
    patina: 0.25,
    sunAzimuth: -55,
    sunElevation: 30,
    keyIntensity: 1.25,
    specular: 0.55,
  }),
  buildCuratedVista({
    id: 'kleinian-rim',
    realmId: 'kleinian',
    name: 'Terrace of Ash',
    subtitle: 'Raking sunlight carving out layered geologic strata',
    pos: {x: 1.45, y: 1.65, z: 4.45},
    yaw: -0.28,
    pitch: -0.3,
    roll: -0.015,
    fov: 1.22,
    focusDist: 2.1,
    fStop: 2.8,
    atmospherePresetId: 'zenith-stark',
    paletteId: 'obsidian-gold',
    materialId: 'masonry',
    textureStrength: 0.65,
    patina: 0.3,
    sunAzimuth: 15,
    sunElevation: 68,
    keyIntensity: 1.5,
    specular: 0.7,
  }),
  buildCuratedVista({
    id: 'kleinian-gorge',
    realmId: 'kleinian',
    name: 'Abyssal Gorge',
    subtitle: 'Low perspective along the canyon floor into rising vapor',
    pos: {x: -1.15, y: 0.85, z: 3.85},
    yaw: 0.35,
    pitch: -0.22,
    roll: 0.01,
    fov: 1.26,
    focusDist: 1.65,
    fStop: 2.4,
    atmospherePresetId: 'abyssal-mist',
    paletteId: 'emerald-cavern',
    materialId: 'basalt',
    textureStrength: 0.6,
    patina: 0.4,
    sunAzimuth: -72,
    sunElevation: 16,
    keyIntensity: 1.15,
    specular: 0.5,
  }),

  // =========================================================================
  // Realm 5: Mycelial Canopy (Plate V)
  // =========================================================================
  buildCuratedVista({
    id: 'mycelial-vault',
    realmId: 'mycelial',
    name: 'Ivory Vault',
    subtitle: 'Standing beneath monumental radial gill pleats in forest haze',
    pos: {x: 1.08, y: -0.42, z: 2.35},
    yaw: -0.42,
    pitch: 0.30,
    roll: 0.0,
    fov: 1.25,
    focusDist: 2.4,
    fStop: 3.2,
    atmospherePresetId: 'golden-hour',
    paletteId: 'mycelial-amber',
    materialId: 'native',
    textureStrength: 0.78,
    patina: 0.28,
    sunAzimuth: 52,
    sunElevation: 24,
    keyIntensity: 1.45,
    specular: 0.42,
  }),
  buildCuratedVista({
    id: 'mycelial-gills',
    realmId: 'mycelial',
    name: 'Backlit Lamellae',
    subtitle: 'Warm sunlight filtering downward through paper-thin ivory gills',
    pos: {x: 0.82, y: 0.12, z: 1.05},
    yaw: -0.66,
    pitch: 0.42,
    roll: 0.015,
    fov: 1.18,
    focusDist: 1.25,
    fStop: 2.2,
    atmospherePresetId: 'golden-hour',
    paletteId: 'mycelial-amber',
    materialId: 'native',
    textureStrength: 0.82,
    patina: 0.22,
    sunAzimuth: 36,
    sunElevation: 48,
    keyIntensity: 1.75,
    specular: 0.48,
  }),
  buildCuratedVista({
    id: 'mycelial-buds',
    realmId: 'mycelial',
    name: 'Collar Cluster',
    subtitle: 'Recursive budding mini-caps emerging above mossy hyphal roots',
    pos: {x: 1.18, y: -0.62, z: 0.48},
    yaw: 1.32,
    pitch: -0.08,
    roll: -0.01,
    fov: 1.22,
    focusDist: 1.15,
    fStop: 2.4,
    atmospherePresetId: 'studio-gallery',
    paletteId: 'emerald-cavern',
    materialId: 'native',
    textureStrength: 0.76,
    patina: 0.42,
    sunAzimuth: -48,
    sunElevation: 26,
    keyIntensity: 1.35,
    specular: 0.36,
  }),
  buildCuratedVista({
    id: 'mycelial-canopy-overlook',
    realmId: 'mycelial',
    name: 'Amber Canopy',
    subtitle: 'High perspective across smoked umber caps and twilight clearings',
    pos: {x: 1.15, y: 2.25, z: 3.10},
    yaw: -0.35,
    pitch: -0.46,
    roll: 0.0,
    fov: 1.28,
    focusDist: 2.7,
    fStop: 4.0,
    atmospherePresetId: 'twilight-dusk',
    paletteId: 'obsidian-gold',
    materialId: 'native',
    textureStrength: 0.74,
    patina: 0.30,
    sunAzimuth: 112,
    sunElevation: 15,
    keyIntensity: 1.3,
    specular: 0.55,
  }),
  buildCuratedVista({
    id: 'mycelial-nave',
    realmId: 'mycelial',
    name: 'Spore Nave',
    subtitle: 'Receding stipe colonnade drifting into deep mossy mist',
    pos: {x: 1.10, y: -0.20, z: 4.15},
    yaw: 0.0,
    pitch: 0.18,
    roll: 0.0,
    fov: 1.24,
    focusDist: 2.6,
    fStop: 2.8,
    atmospherePresetId: 'abyssal-mist',
    paletteId: 'mycelial-amber',
    materialId: 'native',
    textureStrength: 0.75,
    patina: 0.36,
    sunAzimuth: 28,
    sunElevation: 32,
    keyIntensity: 1.15,
    specular: 0.38,
  }),
];

export function getVistasForRealm(realmId: RealmId): CuratedVista[] {
  return CURATED_VISTAS.filter((v) => v.realmId === realmId);
}

export function getVistaById(id: string): CuratedVista | undefined {
  return CURATED_VISTAS.find((v) => v.id === id);
}

/**
 * Cycles to the next or previous curated vista in the current realm.
 */
export function getNextVista(
  currentVistaId: string | null,
  realmId: RealmId,
  direction: 1 | -1 = 1,
): CuratedVista {
  const realmVistas = getVistasForRealm(realmId);
  if (realmVistas.length === 0) {
    return CURATED_VISTAS[0];
  }
  const currentIndex = realmVistas.findIndex((v) => v.id === currentVistaId);
  if (currentIndex === -1) {
    return direction === 1 ? realmVistas[0] : realmVistas[realmVistas.length - 1];
  }
  const nextIndex = (currentIndex + direction + realmVistas.length) % realmVistas.length;
  return realmVistas[nextIndex];
}
