import { defineConfig, devices } from '@playwright/test';

// Browser tests for the web build. They run against the static export in
// `dist`, served locally, with the API answered by the tests themselves.
// `pnpm test:e2e` builds the export first.

// The port of the `serve:web` script in package.json.
const PORT = 8091;

const environment = process.env as Record<string, string | undefined>;
const isCI = Boolean(environment.CI);

// Set this to use a Chromium that is already on the machine instead of the
// one Playwright downloads.
const executablePath = environment.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const chromium = executablePath ? { launchOptions: { executablePath } } : {};

// Members mostly open the web app on a phone, so every test also runs at
// phone size: 360 by 740 CSS pixels, a touch screen, and a phone's user agent.
const PHONE_VIEWPORT = { width: 360, height: 740 };

// iPhone browsers all use the WebKit engine, whichever name they carry. The
// project for it exists only when this variable is set to 1, because WebKit
// has to be installed first (`playwright install webkit`) and is not on every
// development machine. CI sets it in a job of its own.
const withWebKit = environment.PLAYWRIGHT_WEBKIT === '1';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...chromium } },
    {
      name: 'phone',
      use: {
        // A phone's Chrome: its user agent, touch and mobile behaviour, in a
        // window of the size above.
        userAgent: devices['Pixel 7'].userAgent,
        deviceScaleFactor: devices['Pixel 7'].deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
        defaultBrowserType: 'chromium',
        viewport: PHONE_VIEWPORT,
        ...chromium,
      },
    },
    ...(withWebKit ? [{ name: 'webkit-iphone', use: { ...devices['iPhone 13'] } }] : []),
  ],
  webServer: {
    command: 'pnpm run serve:web',
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !isCI,
    timeout: 60_000,
  },
});
