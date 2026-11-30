/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const backend = process.env.BMO_BACKEND_URL ?? 'http://127.0.0.1:8000';

export default defineConfig({
  plugins: [react()],
  // Relative asset URLs so the build works wherever it is served from.
  base: './',
  server: {
    port: 5173,
    // Same-origin in dev: the browser talks to Vite, Vite forwards to FastAPI.
    proxy: {
      '/api': backend,
      '/ws': { target: backend.replace(/^http/, 'ws'), ws: true },
    },
  },
  build: {
    // Chromium on Raspberry Pi OS is recent; no need to transpile for old browsers.
    target: 'es2022',
    chunkSizeWarningLimit: 2000, // Phaser 4 is ~1.7 MB minified; it is loaded lazily.
  },
  test: {
    environment: 'node',
  },
});
