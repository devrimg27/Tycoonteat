import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The owner's admin panel (admin/), served by the server's own admin program and by nothing else:
// it is not part of the game's web or app build.
export default defineConfig({
  root: 'admin',
  base: './',
  publicDir: false,
  plugins: [react()],
  server: {
    port: 5174,
    strictPort: true,
    proxy: { '/admin/api': process.env['ADMIN_API_URL'] ?? 'http://localhost:3001' },
  },
  // The panel's content policy allows files of its own only, so nothing is inlined.
  build: { outDir: '../dist-admin', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0 },
});
