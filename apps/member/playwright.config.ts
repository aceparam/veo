import { defineConfig, devices } from '@playwright/test';

// Browser tests for the web build. They run against the static export in
// `dist`, served locally, with the API answered by the tests themselves.
// `pnpm test:e2e` builds the export first.

// The port of the `serve:web` script in package.json.
const PORT = 8091;

const environment = process.env as Record<string, string | undefined>;
const isCI = Boolean(environment.CI);

// Set this to use a browser that is already on the machine instead of the one
// Playwright downloads.
const executablePath = environment.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm run serve:web',
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !isCI,
    timeout: 60_000,
  },
});
