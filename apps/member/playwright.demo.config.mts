import { defineConfig, devices } from '@playwright/test';

// The browser tests of the clickable demo for the Pages preview, run against
// what `pnpm build:demo` wrote to build/demo-pages, served under the same
// prefix as the preview (scripts/serve-demo.mjs). `pnpm test:demo` builds it
// first. See "The demo on the Pages preview" in README.md.

const environment = process.env as Record<string, string | undefined>;
const isCI = Boolean(environment.CI);

/** The port the demo is served on. Not one the other browser tests use. */
const port = Number(environment.MEMBER_DEMO_PORT ?? 8095);

/** The site's path prefix the demo was built for. Must match `build:demo`. */
const siteBasePath = environment.SITE_BASE_PATH ?? '/preview';

const executablePath = environment.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const chromium = executablePath ? { launchOptions: { executablePath } } : {};

export default defineConfig({
  testDir: './demo/e2e',
  outputDir: './test-results/demo',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'off',
  },
  projects: [
    {
      // The founder taps through the demo on a phone. This is the `phone`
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
        ...chromium,
      },
    },
    {
      // The founder's iPhone, by its size: an iPhone 13's screen, 390 by 664
      // CSS pixels of page, with a touch screen, in Chromium, since this
      // machine cannot run WebKit. Safari itself is not tested here.
      name: 'iphone-13-size',
      use: {
        userAgent: devices['iPhone 13'].userAgent,
        deviceScaleFactor: devices['iPhone 13'].deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
        defaultBrowserType: 'chromium',
        viewport: devices['iPhone 13'].viewport,
        ...chromium,
      },
    },
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...chromium } },
  ],
  webServer: {
    command: `node scripts/serve-demo.mjs ${port} ${siteBasePath}`,
    url: `http://localhost:${port}${siteBasePath}/demo/`,
    reuseExistingServer: false,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
