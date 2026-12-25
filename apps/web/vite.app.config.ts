import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The mobile app's web part (Capacitor's webDir). With VITE_API_URL set it is the real client of
 * that game server. Without it, it is the on-device build (demo/): the same app on the in-app
 * server the preview uses, so a debug APK can be played before a game server is deployed.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const online = (env['VITE_API_URL'] ?? '').trim() !== '';
  return {
    root: online ? '.' : 'demo',
    base: './',
    publicDir: online ? 'public' : '../public',
    plugins: [react()],
    define: {
      // The version of the web part inside the store app; a downloaded one knows its own.
      __BUILT_IN__: process.env['BUILT_IN'] ?? String(Math.floor(Date.now() / 1_000)),
    },
    build: {
      outDir: online ? 'dist-app' : '../dist-app',
      emptyOutDir: true,
      target: 'es2022',
    },
  };
});
