import { defineConfig, devices } from '@playwright/test';

import { REAL_WEB_ORIGIN } from './scripts/lib/real-api-stack.mts';

// The integration test: the web export in a real browser, calling the real
// API, which runs against the real Postgres. `pnpm test:integration` builds
// the export first. The test starts and stops the API itself; only the server
// for the export is started here. The export and the API are both reached as
// `localhost`, on different ports, so that the browser keeps and sends the
// session cookie.

const environment = process.env as Record<string, string | undefined>;
const isCI = Boolean(environment.CI);

// Set this to use a browser that is already on the machine instead of the one
// Playwright downloads.
const executablePath = environment.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

export default defineConfig({
  testDir: './integration',
  // The one-origin test of the production arrangement lives in the same
  // directory and has a configuration of its own (playwright.one-origin.config.mts).
  testMatch: 'real-api.spec.mts',
  outputDir: './test-results/integration',
  // One API process on one port: the tests take turns, in both projects.
  fullyParallel: false,
  workers: 1,
  forbidOnly: isCI,
  retries: 0,
  reporter: 'list',
  // Every step here waits on a real service and a real database, on machines
  // that can be slow, so a screen is given longer to appear than the default
  // five seconds.
  expect: { timeout: 10_000 },
  use: {
    baseURL: REAL_WEB_ORIGIN,
    trace: 'off',
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      // Members mostly open the web app on a phone. This is the `phone`
      // project of playwright.config.ts: a phone's Chrome, 360 by 740 CSS
      // pixels, with a touch screen.
      name: 'phone',
      use: {
        userAgent: devices['Pixel 7'].userAgent,
        deviceScaleFactor: devices['Pixel 7'].deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
        defaultBrowserType: 'chromium',
        viewport: { width: 360, height: 740 },
      },
    },
  ],
  webServer: {
    command: 'node scripts/serve-export.mts',
    url: REAL_WEB_ORIGIN,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
