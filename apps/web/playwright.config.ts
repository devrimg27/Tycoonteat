import { defineConfig, devices } from '@playwright/test';

/** The game API for the tests; it needs the PostgreSQL and Redis of docker-compose.yml. */
const API_PORT = 3100;

export default defineConfig({
  testDir: './e2e',
  use: { baseURL: 'http://localhost:4173', trace: 'off' },
  // One worker: the render-time test measures real frames and must not share the CPU.
  workers: 1,
  webServer: [
    {
      // The API program also serves the admin panel, so its page is built first.
      command: 'pnpm build:admin && pnpm --filter @tycoon/server exec tsx scripts/e2e.ts',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      env: { PORT: String(API_PORT) },
      reuseExistingServer: false,
    },
    {
      command: 'pnpm build && pnpm preview',
      url: 'http://localhost:4173',
      env: { API_URL: `http://127.0.0.1:${API_PORT}` },
      reuseExistingServer: false,
    },
  ],
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } },
    },
    {
      name: 'phone-landscape',
      use: { ...devices['Desktop Chrome'], viewport: { width: 844, height: 390 } },
    },
  ],
});
