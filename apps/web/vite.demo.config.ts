import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Preview build (demo/): the app with an in-browser server, as static files with relative paths.
export default defineConfig({
  root: 'demo',
  base: './',
  publicDir: '../public',
  plugins: [react()],
  build: { outDir: '../dist-demo', emptyOutDir: true, target: 'es2022' },
});
