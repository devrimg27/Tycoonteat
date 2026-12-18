import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The game API (apps/server) is reached on the same origin under /api (WebSocket included).
const api = { '/api': { target: process.env['API_URL'] ?? 'http://localhost:3000', ws: true } };

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy: api },
  preview: { port: 4173, strictPort: true, proxy: api },
});
