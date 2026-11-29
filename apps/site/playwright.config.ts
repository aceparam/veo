import { defineConfig, devices } from '@playwright/test';

// The tests run against the production build (`next build`), served on its own
// port so a development server on the usual port can keep running.
const port = Number(process.env.SITE_TEST_PORT ?? 3101);
const baseURL = `http://localhost:${port}`;

// Playwright finds the Chromium it downloaded for this version by itself. Set
// this only where the browser lives somewhere else.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  // The HTML report holds the accessibility results of each run, so CI can
  // keep it as evidence.
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL,
    trace: 'off',
    launchOptions: { executablePath },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `node node_modules/next/dist/bin/next start --port ${port}`,
    url: baseURL,
    env: { NEXT_TELEMETRY_DISABLED: '1' },
    reuseExistingServer: false,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
