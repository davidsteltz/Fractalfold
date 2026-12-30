export type AudioInputMode = 'silent' | 'mic' | 'file' | 'tab';

export type QualityTier = 'auto' | 'crisp' | 'light';

export type ResonanceShaderId =
  | 'chladni'
  | 'apollonian'
  | 'nova'
  | 'mandelbulb'
  | 'menger'
  | 'kaliset';

export type ResonancePaletteId =
  | 'antique-gold'
  | 'brushed-silver'
  | 'turquoise-slate'
  | 'crimson-ash';

export interface AudioBands {
  bass: number;     // 0.0 - 1.0 (sub + low-end ~20-160 Hz)
  mid: number;      // 0.0 - 1.0 (body / vocals / instruments ~160-2000 Hz)
  high: number;     // 0.0 - 1.0 (presence / air / percussion ~2000-16000 Hz)
  energy: number;   // 0.0 - 1.0 (weighted overall loudness envelope)
  beat: number;     // 0.0 - 1.0 (adaptive onset flux pulse with fast attack & exponential decay)
  rawRms: number;   // 0.0 - 1.0 (unfiltered audio root mean square)
}

export interface AudioInputStatus {
  mode: AudioInputMode;
  active: boolean;
  error: string | null;
  fileName?: string;
  duration?: number;
  currentTime?: number;
  paused?: boolean;
  muted?: boolean;
  fallbackActive?: boolean;
}

export interface ShaderDescriptor {
  id: ResonanceShaderId;
  index: number;
  keyNumber: string;
  name: string;
  category: '2D Analytical' | '3D Raymarched SDF';
  formula: string;
  description: string;
  reactiveDescription: string;
}

export const RESONANCE_SHADERS: readonly ShaderDescriptor[] = [
  {
    id: 'chladni',
    index: 0,
    keyNumber: '1',
    name: 'Chladni Plate',
    category: '2D Analytical',
    formula: 'a·sin(nπx)sin(mπy) - b·sin(mπx)sin(nπy) = 0',
    description: 'Standing-wave nodal acoustic interference plate with metallic powder dispersion.',
    reactiveDescription: 'Bass & Mid modulate harmonic mode integers; High sharpens nodal ridges.',
  },
  {
    id: 'apollonian',
    index: 1,
    keyNumber: '2',
    name: 'Apollonian Gasket',
    category: '2D Analytical',
    formula: 'z ↦ r²(z - c)/|z - c|² + c',
    description: 'Recursive circle-packing inversion fractal with gilded hairline boundaries.',
    reactiveDescription: 'Bass breathes curvature radius; Mid rotates inversion angle; High ignites rim shimmer.',
  },
  {
    id: 'nova',
    index: 2,
    keyNumber: '3',
    name: 'Nova Fractal',
    category: '2D Analytical',
    formula: 'z_{k+1} = z_k - R·f(z)/f\'(z) + c',
    description: 'Relaxed Newton-Raphson complex-plane basins with intricate filament boundaries.',
    reactiveDescription: 'Bass shifts relaxation parameter; Mid sweeps root phase; High intensifies edge glint.',
  },
  {
    id: 'mandelbulb',
    index: 3,
    keyNumber: '4',
    name: 'Mandelbulb 3D',
    category: '3D Raymarched SDF',
    formula: 'v ↦ v^8 + c (spherical triplex coordinate fold)',
    description: 'Sculpted power-8 triplex bulb with deep shadow crevices and specular rim illumination.',
    reactiveDescription: 'Bass pulses breathing scale; Mid orbits camera azimuth; High blooms rim glow & AO.',
  },
  {
    id: 'menger',
    index: 4,
    keyNumber: '5',
    name: 'Menger Arches',
    category: '3D Raymarched SDF',
    formula: 'Sponge cube subdivision + Kleinian hyperbolic lattice',
    description: 'Vaulted architectural colonnade with layered slate depth fog and geometric pillars.',
    reactiveDescription: 'Bass dilates arch spans; Mid drifts flight forward; High highlights edge fissures.',
  },
  {
    id: 'kaliset',
    index: 5,
    keyNumber: '6',
    name: 'Kaliset 3D IFS',
    category: '3D Raymarched SDF',
    formula: 'x ↦ |x|/|x|² · S - C (iterated kaleidoscopic fold)',
    description: 'Kaleidoscopic iterated function system with crystalline folding planes.',
    reactiveDescription: 'Bass modulates fold offset; Mid tumbles lattice rotation; High sparks cavity reflections.',
  },
];

export interface ResonancePalette {
  id: ResonancePaletteId;
  name: string;
  subtitle: string;
  ground: string;      // 60% dominant neutral canvas
  mid: string;         // 30% structural surfaces
  highlight: string;   // 10% specular / rim accent
  accent: string;      // vibrant pulse point
  groundRgb: [number, number, number];
  midRgb: [number, number, number];
  highlightRgb: [number, number, number];
  accentRgb: [number, number, number];
}
