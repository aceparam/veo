// TEMPORARY, not committed: the existing browser tests against the web image
// served by Caddy at https://app.localhost, with the content security policy
// enforced. The API is still answered by the tests.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results/caddy-local',
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: { baseURL: 'https://app.localhost', ignoreHTTPSErrors: true },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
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
});
