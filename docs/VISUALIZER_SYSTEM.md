# Fractalfold — *An Artisan's Orrery* Visualizer System

Technical and look-dev reference for Fractalfold's **Resonance Chamber** and **5-Layer Visualizer System**.

---

## 1. Design Vocabulary (*An Artisan's Orrery*)

Fractalfold avoids glossy, saturated neon CGI in favor of tactile scientific craft:
- **Materials:** Carved basalt, weathered limestone, kiln-glazed ceramic, smoked obsidian, raw vellum, tarnished brass, brushed pewter, and antique gold-leaf inlay.
- **Tonal Balance (60 / 30 / 10):** Deep matte shadow grounds (`60%`), sculpted mineral midtones (`30%`), and restrained satin or burnished metallic highlights (`10%`).
- **HUD Restraint:** Translucent obsidian-glass controls with quiet auto-fade during stillness so the artwork commands the frame.

---

## 2. The 5-Layer Visualizer System

Every Resonance Chamber preset renders into **Layer 2 (Fractals)** and is unified on screen by `COMPOSITE_5_LAYER_FRAGMENT_SOURCE` (`src/resonance/shaders.ts`), keeping strictly five synchronized layers:

| Layer | Role | Parallax | Physics & Audio Behavior |
| :--- | :--- | :--- | :--- |
| **1. Field** | Deep atmosphere, volumetric haze, distant parallax stars | `0.20× – 0.30×` (heavy & damped) | Anchors the chamber inside deep shadow pockets; `mid` harmonic lift warms inner-field haze. Respects the toggleable Starfield overlay. |
| **2. Fractals** | Hero mathematical geometry | `1.00×` (locked master path) | Drives mode motion, surface patina, and hairline reliefs across all 14 presets (list below). |
| **3. Ribbons** | Harmonic brass-and-silk contour arcs | `1.10× – 1.20×` (elastic / trailing) | Lags smoothly behind `curveOffset` and `roll` (`uMotionRibbonLag`, `uMotionRibbonRoll`), carries a broad `bass` radial phase ripple, and banks with `mid` harmonics. Depth-weaves softly through Mandelbrot Dive valleys. |
| **4. Dust** | Multi-depth foreground motes & dissolving velocity trails | `1.35× – 1.60×` (brisk foreground) | Trails align to the active motion vector (`tunnel`, `dive`, `spiral`, `orbit`, `plate`), lengthen softly on `bass` swells, and catch subtle `treble` sparkle/drift. Intentionally restrained on **Chladni Plate** for clean live-stage clarity. |
| **5. Lighting** | Reactive optical envelope & tone finishing | Screen-coupled | Sweeping raking key light (`uMotionLightDir`) with `bass` warm-ridge nudging, restrained `treble` edge glints (damped on bright clusters), cool peripheral Fresnel rim, vanishing-point haze, optical vignette, and soft-knee highlight compression. |

### Hero Geometries (Layer 2 Presets)
- **3D Minimal-Surface & Conduit Tunnels:** *Gyroid / Schwarz D Tunnel*, *Schwarz P / Neovius Tunnel*, *Infinite Kaleido-Torus Conduit*, *Menger Arches*
- **3D Carved Fractal Chambers & Orrery Space:** *Mandelbulb 3D*, *Mandelbox Lattice*, *KIFS Folded Cathedral*, *Kaliset 3D IFS*, *Apollonian Sphere Packing*, *Brass Astrolabe Starfield*
- **2D Analytical & Deep-Zoom Dive:** *Chladni Plate*, *Apollonian Gasket*, *Nova Fractal*, *Mandelbrot Infinite Dive*

---

## 3. Shared Motion Conductor & *"Ink in Water"* Physics

Located in `src/resonance/motionConductor.ts`, `stepMotionConductor()` mutates a single pre-allocated `MotionState` struct inside `requestAnimationFrame` (zero heap allocations and zero React `setState` calls per frame):

- **State Vector:** `phase`, `travel`, `curveOffsetX/Y`, `ribbonLagX/Y`, `roll`, `rollVel`, `ribbonRoll`, `zoom`/`scale`, `velocity`, `lightDirX/Y/Z`, plus smooth per-layer weights and parallax multipliers.
- **Clamped `dt`:** Both the render loop and conductor clamp `dt` to `<= 0.05 s` so tab switches or device sleep never cause sudden motion jumps.
- **Asymmetric *"Ink in Water"* Envelopes:** Band energy from the Web Audio `AnalyserNode` (`AudioReactiveEngine` in `src/resonance/audioAnalyzer.ts`) passes through a cascaded second-order viscous filter (`dampViscous2ndOrder`) producing zero-snap onset and long exponential silk decay:
  - **Bass (`visBass`):** ~65–90 ms warm bloom, ~450–650 ms silk release
  - **Mid (`visLowMid`, `visHighMid`, `visMid`):** ~55–80 ms bloom, ~350–520 ms silk release
  - **Treble (`visTreble`):** ~40–65 ms crisp bloom, ~220–360 ms silk release
- **Second-Order Spring Inertia:** `velocity`, `curveOffset`, and `roll` banking integrate through a sub-stepped damped harmonic spring (`stepSpring2ndOrder`) so turns bank and settle with physical weight.
- **Cross-Layer Coupling:**
  - *Bass swell* → deepens fractal travel/breathing, sends a radial phase wave across Ribbons, nudges raking key/rim warmth onto ridges, and extends Dust trail tails.
  - *Mid lift* → drives Ribbon amplitude/banking tilt and warms Layer 1 Field haze.
  - *Treble shimmer* → triggers crisp ridge specular glints in Lighting and subtle foreground sparkle/drift in Dust.

---

## 4. Curated Mineral Palettes

Defined in `src/resonance/palettes.ts` using deep neutral grounds, structural pigment mids, chalk/vellum highlights, and burnished metallic accents:

1. **Patina & Alabaster** (`patina-alabaster`) — Deep soot shadow (`#0d0f0e`), verdigris copper (`#3b5d56`), warm chalky stone (`#d6cfc2`), tarnished brass (`#c29b57`).
2. **Obsidian & Cinnabar** (`obsidian-cinnabar`) — Volcanic slate (`#0d0c0e`), muted iron (`#463536`), warm vermilion clay (`#c4583f`), smoked amber (`#d49a56`).
3. **Lapis & Parchment** (`lapis-parchment`) — Charcoal indigo (`#0b0e18`), crushed ultramarine (`#2b426b`), raw vellum (`#d9ceb8`), antique gold leaf (`#caa153`).
4. **Celadon & Pewter** (`celadon-pewter`) — Deep pine shadow (`#0a110f`), wet river stone (`#394a48`), kiln-glazed sage (`#a9bfb2`), brushed tin (`#cfd6d4`).

Additional studio palettes (*Antique Gold & Charcoal*, *Brushed Silver & Obsidian*, *Muted Turquoise & Slate*, *Oxblood & Ash*) share the same matte-mineral luminance bounds.

---

## 5. Mandelbrot Deep-Zoom & 2D Analytical Precision

### Perturbation Theory Architecture (`src/resonance/perturbationOrbit.ts`, `mandelbrotTour.ts`)
- **224-Bit CPU Reference Orbit:** Selecting a landmark computes one high-precision reference orbit $Z_n = (X_n, Y_n)$ using native JavaScript `BigInt` fixed-point arithmetic (zero external math packages, zero per-frame `BigInt` allocation).
- **`RGBA32F` `DataTexture` Upload:** The normalized sequence is packed into a `Float32Array` (`uOrbitTex`, `NEAREST` filtering) alongside scale-normalized analytic derivatives ($\widehat{dz} = \text{scale} \cdot dz$).
- **GPU `Δz` Iteration:** Per pixel, only the small perturbation $\Delta z_{n+1} = 2 Z_n \Delta z_n + \Delta z_n^2 + \Delta c$ runs in `highp float32`, maintaining crisp analytic distance estimation (`DE`) hairlines past `10¹⁶×` magnification without float32 blockiness.
- **Single-Layer Optical Mist Transitions:** Landmark transitions breathe smoothly through a single atmospheric mist/vignette veil (`uDiveMist`) instead of alpha-blending unrelated landmarks together.

### 2D Anti-Aliasing & Highlight Roll-Off
- **4-Tap Rotated-Grid Supersampling (`RGSS`):** Lightweight 2D analytical presets (*Nova Fractal*, *Chladni Plate*, *Apollonian Gasket*) average `( +0.125, -0.375 )`, `( -0.125, +0.375 )`, `( +0.375, +0.125 )`, and `( -0.375, -0.125 )` sub-pixel offsets.
- **`fwidth` Line AA & Soft-Knee Roll-Off:** Contour edges scale smoothness with `fwidth()` and pass through a $C^1$ soft-knee highlight compressor (`res2dSoftKnee` / `compKnee`) so crowded spiral intersections glow like gold/cream ink instead of clipping flat white.

---

## 6. Engineering & Performance Guardrails

- **Windows Chrome/Edge ANGLE/D3D11 Safety:**
  - Compact GLSL loops with quality-tier `#define` budgets (`auto`, `crisp`, `light` via `getQualityDefines`), no heavy simplex noise nests, and uniform control flow around `fwidth()`.
  - Async shader compilation polling via `KHR_parallel_shader_compile` (`src/fractal/webgl.ts`) keeps UI responsive during preset switches.
  - WebGL2 context requests `preserveDrawingBuffer: false` and `powerPreference: 'high-performance'`.
- **Zero Secret Env Prompts:** All defaults live in plain TypeScript config objects (`src/fractal/environment.ts`, `src/resonance/motionConductor.ts`); no `VITE_FRACTAL_*` environment variable reads or `.env` placeholders are required.
- **On-Demand Export & Cleanup:** PNG captures run synchronously inside the active WebGL draw turn (`captureFrame()`), while WebM loop capture (`src/fractal/loopRecorder.ts`) initializes lazily and disposes intermediate canvases and `ObjectURL` handles on completion/unmount.
- **Mobile 60 fps Pacing:** `Auto` quality dynamically steps render DPR scale between `0.65×` and `1.0×` when sustained FPS drops, and embedded previews default to `light` quality.

---

## 7. Checklist: Adding a New Visualizer

1. **Register Descriptor (`src/resonance/types.ts`):** Add the `ResonanceShaderId` union entry and metadata object in `RESONANCE_SHADERS`.
2. **Add 5-Layer Motion Profile (`src/resonance/motionConductor.ts`):** Add a `VISUALIZER_MOTION_PROFILES` entry defining `mode`, `baseSpeed`, `curveAmp`, `curveFreq`, `rollSpeed`, `bankStrength`, `ribbonLag`, default `layers` weights (`fractals: 1.0`), and `parallax` multipliers (`field` `0.2–0.3×`, `ribbons` `1.1–1.2×`, `dust` `1.35–1.6×`).
3. **Implement Layer 2 Shader (`src/resonance/shaders.ts`):**
   - Add `getQualityDefines` step/sample budgets for `crisp`, `auto`, and `light`.
   - Write the fragment body using `COMMON_UNIFORMS_HEADER` and Shared Motion Conductor uniforms (`uMotionPhase`, `uMotionTravel`, `uMotionCurve`, `uMotionRoll`, `uMotionLightDir`).
   - **For 3D raymarched geometries:** Capture `gHitDist` and `gSurfCurvature` and call `resSurfaceMaterial(...)` for world-space micro-bump, crevice patina, and translucent rim glow.
   - **For 2D analytical presets:** Wrap evaluation in a helper called with 4-tap RGSS, scale line transitions with `fwidth()`, and finish with `res2dSoftKnee(col)`.
4. **Verify & Test:**
   - Extend `src/resonance/shaders.test.ts` and `src/resonance/motionConductor.test.ts` with shader compilation, uniform, and profile assertions.
   - Run `npx tsx --test src/fractal/*.test.ts src/resonance/*.test.ts` and `npm run lint && npm run build`.
   - Visually inspect on Windows ANGLE/D3D11 and mobile under both *Silent Drift* and live audio across palettes.
