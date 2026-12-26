import { defineConfig, devices } from '@playwright/test';

/**
 * AEGENTIX end-to-end tests.
 *
 * The React dev server is started automatically and every `/api/v1/**` request
 * is answered by the stateful mock in `e2e/mock-backend.ts`, so the suite runs
 * without PostgreSQL, the FastAPI backend or Ollama. Backend integration is
 * covered separately by pytest (`scripts/test-backend.*`).
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
