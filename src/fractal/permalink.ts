import {
  applyPalettePreset,
  COLOR_PALETTES,
  getDefaultEnvironmentForRealm,
  SURFACE_MATERIALS,
  type AtmospherePresetId,
  type EnvironmentSettings,
  type PalettePresetId,
  type SurfaceMaterialId,
} from './environment';
import {clamp} from './math';
import type {CinemaFocusState} from './progressive';
import {FRACTAL_REALMS, getRealmById, type FractalParams, type RealmId, type Vec3} from './realms';

/**
 * Unified Canonical Versioned Scene State Object (v: 2).
 * Fully encapsulates every parameter affecting composition, camera framing,
 * optical lens, material patina, lighting direction, and tone.
 */
export interface CanonicalSceneStateV2 {
  v: 2;
  realmId: RealmId;
  camera: {
    pos: Vec3;
    yaw: number;
    pitch: number;
    roll: number;
    fov: number;
  };
  lens: {
    locked: boolean;
    focusDist: number;
    fStop: number;
  };
  fractal: {
    power: number;
    scale: number;
    fog: number;
    speed: number;
  };
  surface: {
    materialId: SurfaceMaterialId;
    textureStrength: number;
    patina: number;
    patinaTimelapseSpeed: number;
  };
  environment: {
    sunAzimuth: number;
    sunElevation: number;
    keyIntensity: number;
    ambientOcclusion: number;
    specular: number;
    exposure: number;
    paletteId: PalettePresetId | 'custom';
    atmospherePresetId?: AtmospherePresetId | 'custom';
    customColors?: {
      shadow: string;
      mid: string;
      highlight: string;
      sky: string;
    };
  };
}

/**
 * Live application state bridge for shareable scenes.
 */
export interface ShareableSceneState {
  v?: 1 | 2;
  realmId: RealmId;
  pos: Vec3;
  yaw: number;
  pitch: number;
  roll?: number;
  fov?: number;
  params: FractalParams;
  environment: EnvironmentSettings;
  cinemaFocus?: CinemaFocusState;
}

const VALID_REALM_IDS = new Set<string>(FRACTAL_REALMS.map((r) => r.id));
const VALID_PALETTE_IDS = new Set<string>([...COLOR_PALETTES.map((p) => p.id), 'custom']);
const VALID_MATERIAL_IDS = new Set<string>(SURFACE_MATERIALS.map((m) => m.id));
const HEX_RE = /^[0-9a-fA-F]{6}$/;

function parseNum(raw: unknown, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return clamp(n, min, max);
}

function stripHash(hex: string): string {
  return hex.replace(/^#/, '').toLowerCase();
}

/**
 * Universal UTF-8 safe base64url encoding (works in Node.js and Browser environments).
 */
export function toBase64Url(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf-8').toString('base64url');
  }
  const utf8Bytes = encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, (_, p1) =>
    String.fromCharCode(parseInt(p1, 16)),
  );
  return btoa(utf8Bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Universal UTF-8 safe base64url decoding (works in Node.js and Browser environments).
 */
export function fromBase64Url(base64url: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(base64url, 'base64url').toString('utf-8');
  }
  let base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  const binary = atob(base64);
  const uriComponent = Array.from(binary)
    .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
    .join('');
  return decodeURIComponent(uriComponent);
}

/**
 * Converts live application scene state into the Canonical V2 representation.
 */
export function sceneStateToCanonicalV2(state: ShareableSceneState): CanonicalSceneStateV2 {
  const env = state.environment;
  const focus = state.cinemaFocus;

  return {
    v: 2,
    realmId: state.realmId,
    camera: {
      pos: {
        x: Number(state.pos.x.toFixed(3)),
        y: Number(state.pos.y.toFixed(3)),
        z: Number(state.pos.z.toFixed(3)),
      },
      yaw: Number(state.yaw.toFixed(3)),
      pitch: Number(state.pitch.toFixed(3)),
      roll: Number((state.roll ?? 0).toFixed(3)),
      fov: Number((state.fov ?? 1.25).toFixed(3)),
    },
    lens: {
      locked: Boolean(focus?.locked),
      focusDist: Number((focus?.focusDist ?? 2.2).toFixed(2)),
      fStop: Number((focus?.fStop ?? 2.2).toFixed(1)),
    },
    fractal: {
      power: Number(state.params.power.toFixed(2)),
      scale: Number(state.params.scale.toFixed(2)),
      fog: Number(state.params.fog.toFixed(2)),
      speed: Number((state.params.speed ?? 1.0).toFixed(2)),
    },
    surface: {
      materialId: env.materialId ?? 'native',
      textureStrength: Number((env.textureStrength ?? 0.5).toFixed(2)),
      patina: Number((env.patina ?? 0).toFixed(2)),
      patinaTimelapseSpeed: env.patinaTimelapseSpeed ?? 0,
    },
    environment: {
      sunAzimuth: Math.round(env.sunAzimuth),
      sunElevation: Math.round(env.sunElevation),
      keyIntensity: Number(env.keyIntensity.toFixed(2)),
      ambientOcclusion: Number(env.ambientOcclusion.toFixed(2)),
      specular: Number(env.specular.toFixed(2)),
      exposure: Number(env.exposure.toFixed(2)),
      paletteId: env.paletteId ?? 'obsidian-gold',
      atmospherePresetId: env.atmospherePresetId,
      customColors:
        env.paletteId === 'custom'
          ? {
              shadow: stripHash(env.colorShadow),
              mid: stripHash(env.colorMid),
              highlight: stripHash(env.colorHighlight),
              sky: stripHash(env.colorSky),
            }
          : undefined,
    },
  };
}

/**
 * Restores live application scene state from Canonical V2 representation.
 */
export function canonicalV2ToSceneState(c: CanonicalSceneStateV2): ShareableSceneState {
  const realm = getRealmById(c.realmId);
  let env = getDefaultEnvironmentForRealm(c.realmId);

  env = {
    ...env,
    materialId: VALID_MATERIAL_IDS.has(c.surface.materialId) ? c.surface.materialId : env.materialId,
    textureStrength: parseNum(c.surface.textureStrength, env.textureStrength, 0, 1),
    patina: parseNum(c.surface.patina, 0, 0, 1),
    patinaTimelapseSpeed: parseNum(c.surface.patinaTimelapseSpeed, 0, 0, 20),
    sunAzimuth: parseNum(c.environment.sunAzimuth, env.sunAzimuth, -180, 180),
    sunElevation: parseNum(c.environment.sunElevation, env.sunElevation, 5, 85),
    keyIntensity: parseNum(c.environment.keyIntensity, env.keyIntensity, 0.3, 2.4),
    ambientOcclusion: parseNum(c.environment.ambientOcclusion, env.ambientOcclusion, 0, 1),
    specular: parseNum(c.environment.specular, env.specular, 0, 1.2),
    exposure: parseNum(c.environment.exposure, env.exposure, 0.6, 1.8),
  };

  if (c.environment.atmospherePresetId) {
    env.atmospherePresetId = c.environment.atmospherePresetId;
  }

  if (VALID_PALETTE_IDS.has(c.environment.paletteId)) {
    if (c.environment.paletteId !== 'custom') {
      env = applyPalettePreset(env, c.environment.paletteId);
    } else {
      env.paletteId = 'custom';
      if (c.environment.customColors) {
        const {shadow, mid, highlight, sky} = c.environment.customColors;
        if (HEX_RE.test(shadow) && HEX_RE.test(mid) && HEX_RE.test(highlight) && HEX_RE.test(sky)) {
          env.colorShadow = `#${shadow}`;
          env.colorMid = `#${mid}`;
          env.colorHighlight = `#${highlight}`;
          env.colorSky = `#${sky}`;
        }
      }
    }
  }

  return {
    v: 2,
    realmId: c.realmId,
    pos: {
      x: parseNum(c.camera.pos.x, realm.spawnPos.x, -7.2, 7.2),
      y: parseNum(c.camera.pos.y, realm.spawnPos.y, -7.2, 7.2),
      z: parseNum(c.camera.pos.z, realm.spawnPos.z, -7.2, 7.2),
    },
    yaw: parseNum(c.camera.yaw, realm.spawnYaw, -Math.PI * 2, Math.PI * 2),
    pitch: parseNum(c.camera.pitch, realm.spawnPitch, -1.35, 1.35),
    roll: parseNum(c.camera.roll, 0, -Math.PI, Math.PI),
    fov: parseNum(c.camera.fov, 1.25, 0.5, 3.0),
    params: {
      power: parseNum(c.fractal.power, realm.defaults.power, realm.paramLabels.powerMin, realm.paramLabels.powerMax),
      scale: parseNum(c.fractal.scale, realm.defaults.scale, realm.paramLabels.scaleMin, realm.paramLabels.scaleMax),
      fog: parseNum(c.fractal.fog, realm.defaults.fog, 0.04, 0.55),
      speed: parseNum(c.fractal.speed, realm.defaults.speed, 0, 5),
    },
    environment: env,
    cinemaFocus: c.lens.locked
      ? {
          locked: true,
          focusDist: parseNum(c.lens.focusDist, 2.2, 0.16, 10.5),
          fStop: parseNum(c.lens.fStop, 2.2, 1.4, 16),
        }
      : undefined,
  };
}

/**
 * Compact payload representation for base64url serialization.
 */
interface SerializedV2Payload {
  v: 2;
  r: RealmId;
  cp: [number, number, number];
  ca: [number, number, number];
  fov?: number;
  lens?: [number, number, number];
  f: [number, number, number, number];
  s: [string, number, number, number];
  e: [number, number, number, number, number, number, string, string?];
  c?: [string, string, string, string];
}

/**
 * Encodes a CanonicalSceneStateV2 object into a compact deterministic URL hash (#v2=...).
 */
export function encodeCanonicalV2Hash(canonical: CanonicalSceneStateV2): string {
  const payload: SerializedV2Payload = {
    v: 2,
    r: canonical.realmId,
    cp: [canonical.camera.pos.x, canonical.camera.pos.y, canonical.camera.pos.z],
    ca: [canonical.camera.yaw, canonical.camera.pitch, canonical.camera.roll],
    fov: canonical.camera.fov !== 1.25 ? canonical.camera.fov : undefined,
    f: [
      canonical.fractal.power,
      canonical.fractal.scale,
      canonical.fractal.fog,
      canonical.fractal.speed,
    ],
    s: [
      canonical.surface.materialId,
      canonical.surface.textureStrength,
      canonical.surface.patina,
      canonical.surface.patinaTimelapseSpeed,
    ],
    e: [
      canonical.environment.sunAzimuth,
      canonical.environment.sunElevation,
      canonical.environment.keyIntensity,
      canonical.environment.ambientOcclusion,
      canonical.environment.specular,
      canonical.environment.exposure,
      canonical.environment.paletteId,
      canonical.environment.atmospherePresetId,
    ],
  };

  if (canonical.lens.locked) {
    payload.lens = [1, canonical.lens.focusDist, canonical.lens.fStop];
  }

  if (canonical.environment.customColors) {
    const {shadow, mid, highlight, sky} = canonical.environment.customColors;
    payload.c = [shadow, mid, highlight, sky];
  }

  const json = JSON.stringify(payload);
  return `#v2=${toBase64Url(json)}`;
}

/**
 * Decodes a canonical V2 URL hash (#v2=...) into CanonicalSceneStateV2 or null.
 */
export function decodeCanonicalV2Hash(rawHash: string): CanonicalSceneStateV2 | null {
  const trimmed = rawHash.replace(/^#/, '').trim();
  if (!trimmed || !trimmed.startsWith('v2=')) return null;
  const rawVal = trimmed.slice(3);
  try {
    const jsonStr = rawVal.startsWith('{') ? decodeURIComponent(rawVal) : fromBase64Url(rawVal);
    const data = JSON.parse(jsonStr) as Partial<SerializedV2Payload>;
    if (!data || data.v !== 2 || !data.r || !VALID_REALM_IDS.has(data.r)) return null;
    return {
      v: 2,
      realmId: data.r as RealmId,
      camera: {
        pos: {
          x: Array.isArray(data.cp) ? data.cp[0] : 0,
          y: Array.isArray(data.cp) ? data.cp[1] : 0,
          z: Array.isArray(data.cp) ? data.cp[2] : 0,
        },
        yaw: Array.isArray(data.ca) ? data.ca[0] : 0,
        pitch: Array.isArray(data.ca) ? data.ca[1] : 0,
        roll: Array.isArray(data.ca) ? data.ca[2] ?? 0 : 0,
        fov: data.fov ?? 1.25,
      },
      lens: {
        locked: Boolean(data.lens && data.lens[0]),
        focusDist: data.lens ? data.lens[1] : 2.2,
        fStop: data.lens ? data.lens[2] : 2.2,
      },
      fractal: {
        power: Array.isArray(data.f) ? data.f[0] : 8.0,
        scale: Array.isArray(data.f) ? data.f[1] : 1.0,
        fog: Array.isArray(data.f) ? data.f[2] : 0.24,
        speed: Array.isArray(data.f) ? data.f[3] ?? 1.0 : 1.0,
      },
      surface: {
        materialId: (Array.isArray(data.s) && data.s[0] ? data.s[0] : 'native') as SurfaceMaterialId,
        textureStrength: Array.isArray(data.s) ? data.s[1] : 0.5,
        patina: Array.isArray(data.s) ? data.s[2] ?? 0 : 0,
        patinaTimelapseSpeed: Array.isArray(data.s) ? data.s[3] ?? 0 : 0,
      },
      environment: {
        sunAzimuth: Array.isArray(data.e) ? data.e[0] : 45,
        sunElevation: Array.isArray(data.e) ? data.e[1] : 35,
        keyIntensity: Array.isArray(data.e) ? data.e[2] : 1.2,
        ambientOcclusion: Array.isArray(data.e) ? data.e[3] : 0.45,
        specular: Array.isArray(data.e) ? data.e[4] : 0.3,
        exposure: Array.isArray(data.e) ? data.e[5] : 1.0,
        paletteId: (Array.isArray(data.e) && data.e[6] ? data.e[6] : 'obsidian-gold') as PalettePresetId,
        atmospherePresetId: Array.isArray(data.e) ? (data.e[7] as AtmospherePresetId) : undefined,
        customColors:
          Array.isArray(data.c) && data.c.length === 4
            ? {
                shadow: data.c[0],
                mid: data.c[1],
                highlight: data.c[2],
                sky: data.c[3],
              }
            : undefined,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Encodes the canonical scene state into a compact deterministic URL hash (#v2=...).
 */
export function encodeShareHash(state: ShareableSceneState): string {
  return encodeCanonicalV2Hash(sceneStateToCanonicalV2(state));
}

/**
 * Decodes a shareable URL hash back into a validated scene state.
 * Supports canonical v2 (#v2=...), direct v2 JSON, and backwards-compatible v1 hashes (#v=...).
 */
export function decodeShareHash(rawHash: string): ShareableSceneState | null {
  const trimmed = rawHash.replace(/^#/, '').trim();
  if (!trimmed) return null;

  // 1. Try V2 canonical base64url or JSON encoding
  if (trimmed.startsWith('v2=')) {
    const rawVal = trimmed.slice(3);
    try {
      let jsonStr: string;
      if (rawVal.startsWith('{')) {
        jsonStr = decodeURIComponent(rawVal);
      } else {
        jsonStr = fromBase64Url(rawVal);
      }
      const data = JSON.parse(jsonStr) as Partial<SerializedV2Payload>;
      if (data && data.v === 2 && data.r && VALID_REALM_IDS.has(data.r)) {
        const canonical: CanonicalSceneStateV2 = {
          v: 2,
          realmId: data.r as RealmId,
          camera: {
            pos: {
              x: Array.isArray(data.cp) ? data.cp[0] : 0,
              y: Array.isArray(data.cp) ? data.cp[1] : 0,
              z: Array.isArray(data.cp) ? data.cp[2] : 0,
            },
            yaw: Array.isArray(data.ca) ? data.ca[0] : 0,
            pitch: Array.isArray(data.ca) ? data.ca[1] : 0,
            roll: Array.isArray(data.ca) ? data.ca[2] ?? 0 : 0,
            fov: data.fov ?? 1.25,
          },
          lens: {
            locked: Boolean(data.lens && data.lens[0]),
            focusDist: data.lens ? data.lens[1] : 2.2,
            fStop: data.lens ? data.lens[2] : 2.2,
          },
          fractal: {
            power: Array.isArray(data.f) ? data.f[0] : 8.0,
            scale: Array.isArray(data.f) ? data.f[1] : 1.0,
            fog: Array.isArray(data.f) ? data.f[2] : 0.24,
            speed: Array.isArray(data.f) ? data.f[3] ?? 1.0 : 1.0,
          },
          surface: {
            materialId: (Array.isArray(data.s) && data.s[0] ? data.s[0] : 'native') as SurfaceMaterialId,
            textureStrength: Array.isArray(data.s) ? data.s[1] : 0.5,
            patina: Array.isArray(data.s) ? data.s[2] ?? 0 : 0,
            patinaTimelapseSpeed: Array.isArray(data.s) ? data.s[3] ?? 0 : 0,
          },
          environment: {
            sunAzimuth: Array.isArray(data.e) ? data.e[0] : 45,
            sunElevation: Array.isArray(data.e) ? data.e[1] : 35,
            keyIntensity: Array.isArray(data.e) ? data.e[2] : 1.2,
            ambientOcclusion: Array.isArray(data.e) ? data.e[3] : 0.45,
            specular: Array.isArray(data.e) ? data.e[4] : 0.3,
            exposure: Array.isArray(data.e) ? data.e[5] : 1.0,
            paletteId: (Array.isArray(data.e) && data.e[6] ? data.e[6] : 'obsidian-gold') as PalettePresetId,
            atmospherePresetId: Array.isArray(data.e) ? (data.e[7] as AtmospherePresetId) : undefined,
            customColors:
              Array.isArray(data.c) && data.c.length === 4
                ? {
                    shadow: data.c[0],
                    mid: data.c[1],
                    highlight: data.c[2],
                    sky: data.c[3],
                  }
                : undefined,
          },
        };
        return canonicalV2ToSceneState(canonical);
      }
    } catch {
      // Fall through to v1 query param parser
    }
  }

  // 2. Backwards-compatible V1 parser (#v=...)
  if (!trimmed.includes('v=')) return null;

  const sp = new URLSearchParams(trimmed);
  const realmRaw = sp.get('v') ?? '';
  if (!VALID_REALM_IDS.has(realmRaw)) return null;

  const realmId = realmRaw as RealmId;
  const realm = getRealmById(realmId);

  // Camera position & angles
  const posParts = (sp.get('p') ?? '').split(',');
  const pos: Vec3 = {
    x: parseNum(posParts[0], realm.spawnPos.x, -7.2, 7.2),
    y: parseNum(posParts[1], realm.spawnPos.y, -7.2, 7.2),
    z: parseNum(posParts[2], realm.spawnPos.z, -7.2, 7.2),
  };

  const angParts = (sp.get('a') ?? '').split(',');
  const yaw = parseNum(angParts[0], realm.spawnYaw, -Math.PI * 2, Math.PI * 2);
  const pitch = parseNum(angParts[1], realm.spawnPitch, -1.35, 1.35);
  const roll = angParts.length >= 3 ? parseNum(angParts[2], 0, -Math.PI, Math.PI) : 0;

  // Fractal shape parameters
  const fParts = (sp.get('f') ?? '').split(',');
  const params: FractalParams = {
    power: parseNum(fParts[0], realm.defaults.power, realm.paramLabels.powerMin, realm.paramLabels.powerMax),
    scale: parseNum(fParts[1], realm.defaults.scale, realm.paramLabels.scaleMin, realm.paramLabels.scaleMax),
    fog: parseNum(fParts[2], realm.defaults.fog, 0.04, 0.55),
    speed: realm.defaults.speed,
  };

  // Environment settings
  let environment = getDefaultEnvironmentForRealm(realmId);
  const eParts = (sp.get('e') ?? '').split(',');
  if (eParts.length >= 7) {
    environment = {
      ...environment,
      sunAzimuth: parseNum(eParts[0], environment.sunAzimuth, -180, 180),
      sunElevation: parseNum(eParts[1], environment.sunElevation, 5, 85),
      keyIntensity: parseNum(eParts[2], environment.keyIntensity, 0.3, 2.4),
      ambientOcclusion: parseNum(eParts[3], environment.ambientOcclusion, 0, 1),
      specular: parseNum(eParts[4], environment.specular, 0, 1.2),
      exposure: parseNum(eParts[5], environment.exposure, 0.6, 1.8),
      textureStrength: parseNum(eParts[6], environment.textureStrength, 0, 1),
    };

    const matRaw = eParts[7];
    if (matRaw && VALID_MATERIAL_IDS.has(matRaw)) {
      environment.materialId = matRaw as SurfaceMaterialId;
    }

    const palRaw = eParts[8];
    if (palRaw && VALID_PALETTE_IDS.has(palRaw)) {
      if (palRaw !== 'custom') {
        environment = applyPalettePreset(environment, palRaw as PalettePresetId);
      } else {
        environment.paletteId = 'custom';
      }
    }
  }

  const cParts = (sp.get('c') ?? '').split(',');
  if (environment.paletteId === 'custom' && cParts.length === 4) {
    const [c0, c1, c2, c3] = cParts;
    if (HEX_RE.test(c0) && HEX_RE.test(c1) && HEX_RE.test(c2) && HEX_RE.test(c3)) {
      environment = {
        ...environment,
        colorShadow: `#${c0}`,
        colorMid: `#${c1}`,
        colorHighlight: `#${c2}`,
        colorSky: `#${c3}`,
      };
    }
  }

  // Optional locked cinema focus
  let cinemaFocus: CinemaFocusState | undefined;
  const dParts = (sp.get('d') ?? '').split(',');
  if (dParts.length === 2) {
    const focusDist = parseNum(dParts[0], 2.0, 0.16, 10.5);
    const fStop = parseNum(dParts[1], 2.2, 1.4, 16);
    cinemaFocus = {locked: true, focusDist, fStop};
  }

  return {
    v: 1,
    realmId,
    pos,
    yaw,
    pitch,
    roll,
    params,
    environment,
    cinemaFocus,
  };
}
