export type AudioInputMode = 'silent' | 'mic' | 'file' | 'tab';

export type QualityTier = 'auto' | 'crisp' | 'light';

export type MotionMode = 'tunnel' | 'dive' | 'spiral' | 'orbit' | 'plate' | 'canopy' | 'honmoon' | 'hearth' | 'vesperine' | 'mizan';

export interface LayerWeights {
  field: number;
  fractals: number;
  ribbons: number;
  dust: number;
  lighting: number;
}

export interface LayerVisibility {
  field: boolean;
  ribbons: boolean;
  dust: boolean;
  lighting: boolean;
}

export interface LayerParallax {
  field: number;
  ribbons: number;
  dust: number;
}

export interface VisualizerMotionProfile {
  mode: MotionMode;
  baseSpeed: number;
  curveAmp: readonly [number, number];
  curveFreq: readonly [number, number];
  rollSpeed: number;
  bankStrength: number;
  ribbonLag: number;
  layers: LayerWeights;
  parallax: LayerParallax;
}

export type ResonanceShaderId =
  | 'chladni'
  | 'apollonian'
  | 'nova'
  | 'mandelbulb'
  | 'menger'
  | 'kaliset'
  | 'mandelbox'
  | 'kifs-cathedral'
  | 'apollonian-spheres'
  | 'gyroid-tunnel'
  | 'schwarz-p-tunnel'
  | 'brass-astrolabe'
  | 'kaleido-torus'
  | 'mandelbrot-dive'
  | 'mycelial-canopy'
  | 'honmoon-arena'
  | 'luthiers-grain'
  | 'quiet-hours'
  | 'mizan';

export type ResonancePaletteId =
  | 'patina-alabaster'
  | 'obsidian-cinnabar'
  | 'lapis-parchment'
  | 'celadon-pewter'
  | 'mycelial-amber'
  | 'golden-honmoon'
  | 'hearth-spruce'
  | 'vesperine-twilight'
  | 'abbasid-lapis-bronze'
  | 'antique-gold'
  | 'brushed-silver'
  | 'turquoise-slate'
  | 'crimson-ash';

export interface AudioBands {
  bass: number;     // 0.0 - 1.0 (sub + low-end ~20-160 Hz)
  lowMid: number;   // 0.0 - 1.0 (warm body / chords ~160-750 Hz)
  highMid: number;  // 0.0 - 1.0 (harmonics / voices / melody ~750-2800 Hz)
  mid: number;      // 0.0 - 1.0 (blended midrange ~160-2800 Hz for legacy shaders)
  high: number;     // 0.0 - 1.0 (treble / air / shimmer ~2800-16000 Hz)
  energy: number;   // 0.0 - 1.0 (gentle smoothed overall loudness envelope)
  beat: number;     // 0.0 - 1.0 (adaptive onset flux pulse with smooth attack & decay)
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
  keyCode: string;
  name: string;
  shortName: string;
  category: '2D Analytical' | '3D Raymarched SDF' | '3D Orrery Space' | '2D + Pseudo-3D Dive';
  formula: string;
  description: string;
  reactiveDescription: string;
}

export const RESONANCE_SHADERS: readonly ShaderDescriptor[] = [
  {
    id: 'chladni',
    index: 0,
    keyNumber: '1',
    keyCode: 'Digit1',
    name: 'Chladni Plate',
    shortName: 'Chladni',
    category: '2D Analytical',
    formula: 'a·sin(nπx)sin(mπy) - b·sin(mπx)sin(nπy) = 0',
    description: 'Standing-wave nodal acoustic interference plate with metallic powder dispersion.',
    reactiveDescription: 'Bass & Mid modulate harmonic mode integers; Treble sharpens nodal ridges.',
  },
  {
    id: 'apollonian',
    index: 1,
    keyNumber: '2',
    keyCode: 'Digit2',
    name: 'Apollonian Gasket',
    shortName: 'Gasket',
    category: '2D Analytical',
    formula: 'z ↦ r²(z - c)/|z - c|² + c',
    description: 'Recursive circle-packing inversion fractal with gilded hairline boundaries.',
    reactiveDescription: 'Bass breathes curvature radius; Mid rotates inversion angle; Treble ignites rim shimmer.',
  },
  {
    id: 'nova',
    index: 2,
    keyNumber: '3',
    keyCode: 'Digit3',
    name: 'Nova Fractal',
    shortName: 'Nova',
    category: '2D Analytical',
    formula: 'z_{k+1} = z_k - R·f(z)/f\'(z) + c',
    description: 'Relaxed Newton-Raphson complex-plane basins with intricate filament boundaries.',
    reactiveDescription: 'Bass shifts relaxation parameter; Mid sweeps root phase; Treble intensifies edge glint.',
  },
  {
    id: 'mandelbulb',
    index: 3,
    keyNumber: '4',
    keyCode: 'Digit4',
    name: 'Mandelbulb 3D',
    shortName: 'Mandelbulb',
    category: '3D Raymarched SDF',
    formula: 'v ↦ v^8 + c (spherical triplex coordinate fold)',
    description: 'Sculpted power-8 triplex bulb with deep shadow crevices and satin rim illumination.',
    reactiveDescription: 'Bass pulses breathing scale; Mid orbits camera azimuth; Treble blooms rim gleam.',
  },
  {
    id: 'menger',
    index: 4,
    keyNumber: '5',
    keyCode: 'Digit5',
    name: 'Menger Arches',
    shortName: 'Menger',
    category: '3D Raymarched SDF',
    formula: 'Sponge cube subdivision + Kleinian hyperbolic lattice',
    description: 'Vaulted architectural colonnade with layered slate depth fog and geometric pillars.',
    reactiveDescription: 'Bass dilates arch spans; Mid drifts flight forward; Treble highlights edge fissures.',
  },
  {
    id: 'kaliset',
    index: 5,
    keyNumber: '6',
    keyCode: 'Digit6',
    name: 'Kaliset 3D IFS',
    shortName: 'Kaliset',
    category: '3D Raymarched SDF',
    formula: 'x ↦ |x|/|x|² · S - C (iterated kaleidoscopic fold)',
    description: 'Kaleidoscopic iterated function system with crystalline folding planes.',
    reactiveDescription: 'Bass modulates fold offset; Mid tumbles lattice rotation; Treble sparks cavity reflections.',
  },
  {
    id: 'mandelbox',
    index: 6,
    keyNumber: '7',
    keyCode: 'Digit7',
    name: 'Mandelbox Lattice',
    shortName: 'Mandelbox',
    category: '3D Raymarched SDF',
    formula: 'v ↦ s·sphereFold(boxFold(v)) + c',
    description: 'Brushed architectural vaults and stepped alcoves carved from mineral stone and brass.',
    reactiveDescription: 'Bass breathes vault scale and gallery depth; Mids glide camera drift; Treble gleams stepped bevels.',
  },
  {
    id: 'kifs-cathedral',
    index: 7,
    keyNumber: '8',
    keyCode: 'Digit8',
    name: 'KIFS Folded Cathedral',
    shortName: 'Cathedral',
    category: '3D Raymarched SDF',
    formula: 'Kaleidoscopic octahedral origami vault folds',
    description: 'Crisp folded stone origami arches opening and contracting inside a vaulted chamber.',
    reactiveDescription: 'Low- & High-Mid open folded origami arches smoothly; Bass lifts vault ribs; Treble kisses carved ridges.',
  },
  {
    id: 'apollonian-spheres',
    index: 8,
    keyNumber: '9',
    keyCode: 'Digit9',
    name: 'Apollonian Sphere Packing',
    shortName: 'Orrery Spheres',
    category: '3D Raymarched SDF',
    formula: 'p ↦ s·wrap(p)/|wrap(p)|² (3D sphere inversion)',
    description: 'Nested ivory-and-bronze planetary spheres evoking literal orrery mechanics in deep space.',
    reactiveDescription: 'Bass breathes planetary packing curvature; Mids rotate the orrery azimuth; Treble catches bronze meridians.',
  },
  {
    id: 'gyroid-tunnel',
    index: 9,
    keyNumber: '0',
    keyCode: 'Digit0',
    name: 'Gyroid / Schwarz D Tunnel',
    shortName: 'Gyroid Tunnel',
    category: '3D Raymarched SDF',
    formula: 'sin(x)cos(y) + sin(y)cos(z) + sin(z)cos(x) = 0',
    description: 'Sculpted ceramic-and-bone minimal-surface acoustic tunnels gliding forward with the beat.',
    reactiveDescription: 'Bass & Beat drive smooth forward glide; Mids morph Gyroid/Schwarz D relief; Treble glazes curved walls.',
  },
  {
    id: 'schwarz-p-tunnel',
    index: 10,
    keyNumber: '-',
    keyCode: 'Minus',
    name: 'Schwarz P / Neovius Tunnel',
    shortName: 'Schwarz P',
    category: '3D Raymarched SDF',
    formula: 'cos(x) + cos(y) + cos(z) + 4/3·cos(x)cos(y)cos(z) = 0',
    description: 'Pillared minimal-surface twin to the Gyroid, gliding through carved stone-and-brass vaults.',
    reactiveDescription: 'Bass breathes soaring vaulted arches open; Mids morph Schwarz P & Neovius buttresses; Treble glints brass cornices.',
  },
  {
    id: 'brass-astrolabe',
    index: 11,
    keyNumber: '=',
    keyCode: 'Equal',
    name: 'Brass Astrolabe Starfield',
    shortName: 'Astrolabe',
    category: '3D Orrery Space',
    formula: '3D gimbaled armillary rings + 4-plane parallax starfield',
    description: 'Deep cosmic starfield interwoven with crisp rotating armillary rings, meridian arcs, and etched compass ticks.',
    reactiveDescription: 'Bass paces starfield flight & ring breathing; Mids orbit gimbaled brass arcs; Treble sparkles etched degree ticks.',
  },
  {
    id: 'kaleido-torus',
    index: 12,
    keyNumber: 'K',
    keyCode: 'KeyK',
    name: 'Infinite Kaleido-Torus Conduit',
    shortName: 'Kaleido-Torus',
    category: '3D Raymarched SDF',
    formula: '8-fold curved acoustic conduit + Chladni ribbed rings',
    description: 'Endless curved acoustic tunnel lined with crisp Chladni-inspired metallic ribbed rings sweeping into deep shadow.',
    reactiveDescription: 'Bass & Beat send resonant light pulses down the ribbed rings; Mids modulate fold harmonics; Treble sharpens brass rims.',
  },
  {
    id: 'mandelbrot-dive',
    index: 13,
    keyNumber: 'D',
    keyCode: 'KeyD',
    name: 'Mandelbrot Infinite Dive',
    shortName: 'Mandelbrot Dive',
    category: '2D + Pseudo-3D Dive',
    formula: 'z_{k+1} = z_k² + c (highp analytic DE carved relief)',
    description: 'Heirloom etched-mineral deep-zoom tour through boundary-hugging Mandelbrot landmarks with gold-leaf ridge inlay.',
    reactiveDescription: 'Bass breathes dive cadence & rim gleam; Mids flow warm harmonic ribbons; Treble lifts raking speculars and dust.',
  },
  {
    id: 'mycelial-canopy',
    index: 14,
    keyNumber: 'C',
    keyCode: 'KeyC',
    name: 'Mycelial Canopy',
    shortName: 'Canopy',
    category: '3D Raymarched SDF',
    formula: 'KIFS budding caps + radial sinusoidal gill pleats',
    description: 'Antique botanical mycology cathedral of carved ivory gills, smoked amber domes, mossy stipes, and rising bioluminescent spores.',
    reactiveDescription: 'Bass breathes vaulted cap expansion & gill depth; Mids pulse branching hyphal filaments; Treble ignites rising spore motes.',
  },
  {
    id: 'honmoon-arena',
    index: 15,
    keyNumber: 'A',
    keyCode: 'KeyA',
    name: 'Honmoon Arena',
    shortName: 'Honmoon',
    category: '2D Analytical',
    formula: '8-fold Chladni cymatic rings + faceted diamond barrier seal',
    description: 'Etched golden and mother-of-pearl Honmoon barrier seal with faceted spirit-blade geometry, triple orbital light arcs, and rising arena motes.',
    reactiveDescription: 'Bass breathes the barrier seal & deep crimson drops; Mids swing triple spirit-blade ribbons; Energy shifts gold into mother-of-pearl.',
  },
  {
    id: 'luthiers-grain',
    index: 16,
    keyNumber: 'L',
    keyCode: 'KeyL',
    name: "Luthier's Grain",
    shortName: 'Luthier',
    category: '2D Analytical',
    formula: 'Domain-warped fBM spruce rings + Chladni soundboard rosette',
    description: 'Hand-rubbed spruce & walnut soundboard with concentric growth rings, inlaid bone-and-amber rosette, taut harmonic strings, and sunlit hearth embers.',
    reactiveDescription: 'Bass swells Chladni tap-tone ripples across the soundboard; Mids pluck vibrating acoustic string harmonics; Treble catches satin grain & cabin dust.',
  },
  {
    id: 'quiet-hours',
    index: 17,
    keyNumber: 'Q',
    keyCode: 'KeyQ',
    name: 'Quiet Hours (Vesperine)',
    shortName: 'Quiet Hours',
    category: '3D Raymarched SDF',
    formula: 'Intertwined bark portal arches + 3-step KIFS canopy + lumenfruit lantern SDF',
    description: 'Nocturnal botanical sanctuary of intertwined charcoal-bark portal arches, glowing golden lumenfruit orbs, matte turquoise hydrangea hollows, and six-pointed canopy stars.',
    reactiveDescription: 'Bass breathes golden lumenfruit warmth; Mids curl indigo-and-silver ink wisps through branches; Treble sparks crisp six-pointed star motes & rising crimson embers.',
  },
  {
    id: 'mizan',
    index: 18,
    keyNumber: 'Z',
    keyCode: 'KeyZ',
    name: 'Mīzān (Abbasid Dome)',
    shortName: 'Mīzān',
    category: '3D Raymarched SDF',
    formula: 'Tiered muqarnas vaults + 8-point star oculus + 3-step KIFS girih lattice',
    description: 'Strictly aniconic Vaulted Abbasid Dome carved in travertine, royal lapis, glazed turquoise, and antique bronze beneath an eight-pointed star oculus sunbeam.',
    reactiveDescription: 'Bass breathes muqarnas acoustics & golden sunbeam warmth; Mids trace interlacing 8-point star gold-leaf arcs; Treble lifts sunlit limestone dust & bronze rim sheen.',
  },
];

export interface ResonancePalette {
  id: ResonancePaletteId;
  name: string;
  shortName: string;
  subtitle: string;
  group: 'mineral' | 'studio';
  ground: string;      // 60% dominant neutral canvas (deep matte shadow)
  mid: string;         // 30% structural matte pigment surface
  highlight: string;   // 10% soft satin mineral highlight
  accent: string;      // restrained metallic / mineral gleam
  groundRgb: [number, number, number];
  midRgb: [number, number, number];
  highlightRgb: [number, number, number];
  accentRgb: [number, number, number];
}
