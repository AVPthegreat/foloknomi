// Vite config. The built files go to client/dist (the server serves that folder).
// For local testing against a separate game server, set FOLONOMY_SERVER (default http://127.0.0.1:8790):
// `vite` and `vite preview` proxy /ws, /api and /shared there, so the page still talks to its own origin.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const target = process.env.FOLONOMY_SERVER || 'http://127.0.0.1:8790';
const proxy = {
  '/ws': { target: target.replace(/^http/, 'ws'), ws: true },
  '/api': { target },
  '/shared': { target },
};

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, target: ['es2020', 'chrome111', 'safari16'], sourcemap: false },
  server: { port: 8791, strictPort: true, proxy, fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] } },
  preview: { port: 8791, strictPort: true, proxy },
});
