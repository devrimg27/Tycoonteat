import { defineConfig } from '@playwright/test';

// Packages have no UI; Playwright is installed for parity and future integration tests.
export default defineConfig({ testDir: './e2e' });
