import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Dev only: where the Vite dev server proxies /api. Default = backend on :8099 (ingress mode);
// set API_TARGET=http://127.0.0.1:8100 for a second, kiosk-mode backend. 127.0.0.1 (not
// "localhost") avoids Node resolving to ::1 while the backend listens on IPv4.
const apiTarget = process.env.API_TARGET ?? 'http://127.0.0.1:8099';

export default defineConfig({
  // base './' is REQUIRED: under HA Ingress the app is served from a dynamic prefix
  // (/api/hassio_ingress/<token>/), so every asset and API URL must be relative.
  base: './',
  plugins: [svelte()],
  build: { target: 'es2022', outDir: 'dist', sourcemap: false },
  // SECURITY: the dev server listens on loopback only.
  server: { host: '127.0.0.1', strictPort: true, proxy: { '/api': apiTarget } },
});
