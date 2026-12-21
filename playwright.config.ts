import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.SPOTLIGHT_E2E_PORT ?? 4173);

export default defineConfig({
  testDir: './tests',
  testMatch: /e2e\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}/Spotlight/`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    serviceWorkers: 'allow',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 960 } } },
  ],
  webServer: {
    command: `node scripts/serve-dist.mjs --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/Spotlight/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
