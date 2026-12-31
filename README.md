# Fractalfold — An Artisan's Orrery

> *Part of the Steltz Design house: **Studio** · **Parlor** (Riffleroller) · **Orrery** (Fractalfold) · **Courtyard** (PubWall)*

**Explore boundlessly.** Fly through carved mineral fractals and set them to music—rendered live in WebGL2 with physical patina, heirloom lighting, and zero pre-baked assets. Pics or it didn't happen.

---

## Two Instruments in One Chamber

### 1. Apeiron (Real-Time 3D Exploration)
Free-flight and orbital exploration across four procedural 3D signed-distance realms (**Mandelbulb Abyss**, **Menger Cathedral**, **Apollonian Spires**, and **Kleinian Canyon**):
- **Cinematic Look-Dev:** Linear HDR shading with ACES Filmic tone mapping, raking key light, cool shadow fill, atmospheric depth haze, and subtle film grain.
- **Procedural Surface Texture & Patina:** World-space micro-bump and SDF curvature-driven edge burnishing & crevice oxidation (Coral Bronze, Carved Stone, Quartz Strata, Basalt Ore) with live patina time-lapse.
- **Optical Polish:** Autofocus-on-settle depth of field and progressive Halton stillness refinement that sharpens resting frames automatically without interrupting flight.
- **Capture & Postcards:** Instant high-DPI PNG stills, WebM loop recording, and shareable camera/atmosphere permalinks.

### 2. Resonance Chamber (Audio-Reactive 5-Layer Wing)
A 14-preset music-reactive visualizer stage built on a unified **5-Layer Visualizer System** and **Shared Motion Conductor**:
- **Live Audio & Silent Drift:** Accepts microphone input, desktop Chromium tab/system audio, or local audio files (`.mp3`, `.wav`, `.flac`, `.ogg`), falling back gracefully to hypnotic *Silent Drift* envelopes when paused or silent.
- **Cohesive Physical Space:** Field, Fractals, Ribbons, Dust, and Lighting share one damped continuous motion state with *"ink in water"* asymmetric envelopes and cross-layer harmonic coupling.
- **Deep Mandelbrot Perturbation:** CPU `BigInt` fixed-point reference orbits paired with GPU `float32` `Δz` perturbation deliver crisp `10¹⁶×+` dives with zero pixelation or double-exposure ghosting.

For full architectural, shader, and contributor details, see **[`docs/VISUALIZER_SYSTEM.md`](./docs/VISUALIZER_SYSTEM.md)**.

---

## Getting Started

### Prerequisites
- Node.js 20+ and npm (or Bun)

### Local Development
```bash
npm install
npm run dev
```
The Vite dev server runs at `http://localhost:3000`.

### Build, Typecheck & Tests
```bash
# TypeScript validation
npm run lint

# Pure logic, perturbation orbit, motion conductor & shader source unit tests
npx tsx --test src/fractal/*.test.ts src/resonance/*.test.ts

# Production bundle (outputs to dist/)
npm run build

# Preview production build
npm run preview
```

---

## Repository Map

- `src/fractal/` — Apeiron 3D raymarching shaders, camera/fly/orbit physics, Halton progressive stillness refinement, environment presets, PNG/WebM loop export, and permalink encoding.
- `src/resonance/` — Resonance Chamber 5-Layer Compositor, Shared Motion Conductor, Web Audio 4-band + beat analyzer, Perturbation Theory `BigInt` orbit solver, curated mineral palettes, and 14 visualizer shaders.
- `docs/VISUALIZER_SYSTEM.md` — Deep-dive reference for *An Artisan's Orrery* visual language, 5-layer physics, ANGLE/D3D11 guardrails, and adding new visualizers.
