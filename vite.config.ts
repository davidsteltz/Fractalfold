import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: '/',
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ and creates static route mirrors (resonance/index.html, 404.html)
      // for GitHub Pages SPA hosting on custom domain fractalfold.art.
      {
        name: 'github-pages-spa-routing',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }

          const indexHtmlPath = path.resolve(distDir, 'index.html');
          if (fs.existsSync(indexHtmlPath)) {
            // 1. Generate 404.html so any deep route or unrecognized URL loads the SPA on GitHub Pages
            fs.copyFileSync(indexHtmlPath, path.resolve(distDir, '404.html'));

            // 2. Generate resonance/index.html so https://fractalfold.art/resonance returns HTTP 200 OK directly
            const resonanceDir = path.resolve(distDir, 'resonance');
            if (!fs.existsSync(resonanceDir)) {
              fs.mkdirSync(resonanceDir, {recursive: true});
            }
            fs.copyFileSync(indexHtmlPath, path.resolve(resonanceDir, 'index.html'));
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
