# Apeiron — Explore boundlessly.

Interactive WebGL2 raymarched 3D fractal explorer with four mathematical realms (Mandelbulb Abyss, Menger Cathedral, Apollonian Spires, Kleinian Canyon), free-flight controls, real-time shape morphing, and live lighting, shading, and color environment settings.

## Local Development

```bash
npm install
npm run dev
```

## Deploy to GitHub Pages

This project is pre-configured with relative Vite asset paths (`base: './'`) and a GitHub Actions deployment workflow (`.github/workflows/deploy.yml`):

1. Push this repository to GitHub (default branch `main`).
2. In your GitHub repository, open **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.

Every push to `main` (or manual trigger under the **Actions** tab) will automatically build `dist/` and publish to `https://<your-username>.github.io/<repo-name>/`.

## Configuration

Default lighting, shading, and material settings are defined in `src/fractal/environment.ts` (`DEFAULT_FRACTAL_ENVIRONMENT_CONFIG`) and can be adjusted live inside the Environment tab.

