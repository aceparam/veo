import { defineConfig, devices } from '@playwright/test';

import { REAL_WEB_ORIGIN } from './scripts/lib/real-api-stack.mts';

// The integration test: the web export in a real browser, calling the real
// API, which runs against the real Postgres. `pnpm test:integration` builds
// the export first. The test starts and stops the API itself; only the server
// for the export is started here.

const environment = process.env as Record<string, string | undefined>;
const isCI = Boolean(environment.CI);

// Set this to use a browser that is already on the machine instead of the one
// Playwright downloads.
const executablePath = environment.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

export default defineConfig({
  testDir: './integration',
  outputDir: './test-results/integration',
  // One API process on one port: the tests take turns.
  fullyParallel: false,
  workers: 1,
  forbidOnly: isCI,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: REAL_WEB_ORIGIN,
    trace: 'off',
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node scripts/serve-export.mts',
    url: REAL_WEB_ORIGIN,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
