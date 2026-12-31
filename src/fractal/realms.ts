export type RealmId =
  | 'mandelbulb'
  | 'menger'
  | 'apollonian'
  | 'kleinian'
  | 'mycelial'
  | 'prism-sanctuary'
  | 'vesperine'
  | 'mizan';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface FractalParams {
  power: number;
  scale: number;
  fog: number;
  speed: number;
}

export interface FractalRealm {
  id: RealmId;
  plate: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII' | 'VIII';
  shaderIndex: number;
  name: string;
  subtitle: string;
  formula: string;
  accentHex: string;
  spawnPos: Vec3;
  spawnYaw: number;
  spawnPitch: number;
  orbitRadius: number;
  orbitHeight: number;
  orbitTarget: Vec3;
  defaults: FractalParams;
  paramLabels: {
    power: string;
    powerMin: number;
    powerMax: number;
    scale: string;
    scaleMin: number;
    scaleMax: number;
  };
}

export const FRACTAL_REALMS: readonly FractalRealm[] = [
  {
    id: 'mandelbulb',
    plate: 'I',
    shaderIndex: 0,
    name: 'Mandelbulb Abyss',
    subtitle: 'Eighth-power spherical coral monument in warm twilight haze',
    formula: 'z → zⁿ + c',
    accentHex: '#e2a854',
    spawnPos: {x: 0.0, y: 0.25, z: 2.75},
    spawnYaw: 0.0,
    spawnPitch: -0.06,
    orbitRadius: 2.75,
    orbitHeight: 0.42,
    orbitTarget: {x: 0, y: 0, z: 0},
    defaults: {
      power: 8.0,
      scale: 1.0,
      fog: 0.24,
      speed: 1.0,
    },
    paramLabels: {
      power: 'Exponent Power',
      powerMin: 3.0,
      powerMax: 12.0,
      scale: 'Surface Twist',
      scaleMin: 0.5,
      scaleMax: 1.8,
    },
  },
  {
    id: 'menger',
    plate: 'II',
    shaderIndex: 1,
    name: 'Menger Cathedral',
    subtitle: 'Infinite recursive sandstone colonnades and brass vaults',
    formula: 'M(k) = cube ∖ cross',
    accentHex: '#d4945a',
    spawnPos: {x: 0.0, y: 0.05, z: 2.55},
    spawnYaw: 0.0,
    spawnPitch: 0.0,
    orbitRadius: 2.55,
    orbitHeight: 0.22,
    orbitTarget: {x: 0, y: 0, z: 0},
    defaults: {
      power: 3.0,
      scale: 1.0,
      fog: 0.2,
      speed: 1.15,
    },
    paramLabels: {
      power: 'Fold Ratio',
      powerMin: 2.4,
      powerMax: 3.6,
      scale: 'Vault Twist',
      scaleMin: 0.5,
      scaleMax: 1.8,
    },
  },
  {
    id: 'apollonian',
    plate: 'III',
    shaderIndex: 2,
    name: 'Apollonian Spires',
    subtitle: 'Sphere-inverted crystalline grotto with teal mineral strata',
    formula: 'p → k·p / |p|²',
    accentHex: '#4fb8b2',
    spawnPos: {x: 0.72, y: 0.72, z: 2.72},
    spawnYaw: -0.35,
    spawnPitch: -0.14,
    orbitRadius: 2.65,
    orbitHeight: 0.72,
    orbitTarget: {x: 0, y: 0, z: 0},
    defaults: {
      power: 1.32,
      scale: 1.0,
      fog: 0.22,
      speed: 1.0,
    },
    paramLabels: {
      power: 'Inversion Scale',
      powerMin: 1.1,
      powerMax: 1.65,
      scale: 'Lattice Fold',
      scaleMin: 0.6,
      scaleMax: 1.6,
    },
  },
  {
    id: 'kleinian',
    plate: 'IV',
    shaderIndex: 3,
    name: 'Kleinian Canyon',
    subtitle: 'Folded Mandelbox basalt terraces and gilded viaducts',
    formula: 'boxFold + sphereFold',
    accentHex: '#d97b54',
    spawnPos: {x: 0.4, y: 1.5, z: 5.5},
    spawnYaw: -0.07,
    spawnPitch: -0.24,
    orbitRadius: 5.4,
    orbitHeight: 1.4,
    orbitTarget: {x: 0, y: 0, z: 0},
    defaults: {
      power: 2.35,
      scale: 1.0,
      fog: 0.14,
      speed: 1.35,
    },
    paramLabels: {
      power: 'Box Scale',
      powerMin: 1.9,
      powerMax: 2.9,
      scale: 'Terrace Fold',
      scaleMin: 0.65,
      scaleMax: 1.45,
    },
  },
  {
    id: 'mycelial',
    plate: 'V',
    shaderIndex: 4,
    name: 'Mycelial Canopy',
    subtitle: 'Carved ivory gill vaults and smoked amber caps in mossy mist',
    formula: 'KIFS(cap) + radial gills',
    accentHex: '#d69842',
    spawnPos: {x: 1.08, y: -0.42, z: 2.35},
    spawnYaw: -0.42,
    spawnPitch: 0.30,
    orbitRadius: 2.65,
    orbitHeight: -0.22,
    orbitTarget: {x: 0.0, y: 0.35, z: 0.0},
    defaults: {
      power: 3.0,
      scale: 1.0,
      fog: 0.24,
      speed: 1.0,
    },
    paramLabels: {
      power: 'Gill & Bud Density',
      powerMin: 2.0,
      powerMax: 4.5,
      scale: 'Canopy Span',
      scaleMin: 0.72,
      scaleMax: 1.32,
    },
  },
  {
    id: 'prism-sanctuary',
    plate: 'VI',
    shaderIndex: 5,
    name: 'Prism Sanctuary',
    subtitle: 'Vaulted smoked-glass arches and champagne-gold filigree in nacre mist',
    formula: 'vault(z) + KIFS(diamond)',
    accentHex: '#dfc296',
    spawnPos: {x: 0.0, y: -0.18, z: 2.85},
    spawnYaw: 0.0,
    spawnPitch: 0.09,
    orbitRadius: 0.82,
    orbitHeight: -0.14,
    orbitTarget: {x: 0.0, y: 0.16, z: 0.0},
    defaults: {
      power: 3.0,
      scale: 1.0,
      fog: 0.24,
      speed: 0.95,
    },
    paramLabels: {
      power: 'Filigree Fold',
      powerMin: 2.2,
      powerMax: 3.8,
      scale: 'Vault Span',
      scaleMin: 0.78,
      scaleMax: 1.32,
    },
  },
  {
    id: 'vesperine',
    plate: 'VII',
    shaderIndex: 6,
    name: 'Vesperine',
    subtitle: 'Intertwined bark portal arches, golden lumenfruit, and hydrangea hollows in twilight ink',
    formula: 'arch(z) + KIFS(canopy) + lumenfruit',
    accentHex: '#c9a227',
    spawnPos: {x: 0.0, y: -0.18, z: 2.65},
    spawnYaw: 0.0,
    spawnPitch: 0.07,
    orbitRadius: 0.78,
    orbitHeight: -0.16,
    orbitTarget: {x: 0.0, y: 0.14, z: 0.0},
    defaults: {
      power: 3.0,
      scale: 1.0,
      fog: 0.25,
      speed: 0.85,
    },
    paramLabels: {
      power: 'Canopy Fold',
      powerMin: 2.2,
      powerMax: 3.8,
      scale: 'Portal Span',
      scaleMin: 0.78,
      scaleMax: 1.32,
    },
  },
  {
    id: 'mizan',
    plate: 'VIII',
    shaderIndex: 7,
    name: 'Mīzān',
    subtitle: 'Vaulted Abbasid muqarnas dome, 8-pointed star oculus, and recessed girih arches in lapis & bronze',
    formula: 'muqarnas(dome) + girih(KIFS) + 8-star oculus',
    accentHex: '#caa048',
    spawnPos: {x: 0.0, y: -0.46, z: 2.35},
    spawnYaw: 0.0,
    spawnPitch: 0.28,
    orbitRadius: 0.72,
    orbitHeight: -0.34,
    orbitTarget: {x: 0.0, y: 0.55, z: 0.0},
    defaults: {
      power: 3.0,
      scale: 1.0,
      fog: 0.22,
      speed: 0.88,
    },
    paramLabels: {
      power: 'Girih & Muqarnas',
      powerMin: 2.2,
      powerMax: 3.8,
      scale: 'Sanctuary Span',
      scaleMin: 0.82,
      scaleMax: 1.28,
    },
  },
];

export function getRealmById(id: RealmId): FractalRealm {
  return FRACTAL_REALMS.find((r) => r.id === id) ?? FRACTAL_REALMS[0];
}
