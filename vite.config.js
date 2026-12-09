import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  build: {
    // three.js is the only large dependency; one chunk keeps GitHub Pages simple.
    chunkSizeWarningLimit: 600,
  },
  server: {
    host: '127.0.0.1',
    port: 4173,
  },
});
