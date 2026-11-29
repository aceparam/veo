import { defineConfig, devices } from '@playwright/test';

import { runningArrangement } from './scripts/lib/one-origin-stack.mts';

// The one-origin test: a real browser against the production arrangement.
// Both container images run behind the server's own scripts, the web server
// serves the member app and the API on one origin over HTTPS, and email goes
// to a stand-in for the delivery service. `pnpm test:one-origin` brings the
// arrangement up first (scripts/one-origin.mts) and takes it down afterwards.
//
// It runs at phone size only, which is how members use the app: in Chromium,
// and in WebKit at iPhone size when PLAYWRIGHT_WEBKIT is 1 (CI sets it in a
// job of its own, because WebKit has to be installed first).
//
// HOW THE BROWSER TRUSTS THE CERTIFICATE. The web server signs certificates
// for `.localhost` names with an authority it makes itself when it first
// starts, which no browser knows.
//
// - Chromium is told the public keys of that authority, and accepts a
//   certificate chain that holds one of them. Certificate checking stays on:
//   a certificate from anything else is still an error.
// - WebKit has no such switch, so there the test ignores certificate errors
//   (`ignoreHTTPSErrors`). What that could hide is shown not to be hidden:
//   the journey asserts that the session cookie, which a browser only keeps
//   from a secure origin, is set with its `__Host-` name and is sent.

const environment = process.env as Record<string, string | undefined>;
const isCI = Boolean(environment.CI);
const executablePath = environment.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const withWebKit = environment.PLAYWRIGHT_WEBKIT === '1';

const running = runningArrangement();
// The member app is built to call its own origin without a port, so the web
// server has to be on the HTTPS port itself.
const baseURL = running.memberOrigin;

export default defineConfig({
  testDir: './integration',
  testMatch: 'one-origin.spec.mts',
  outputDir: './test-results/one-origin',
  // One arrangement, which the tests stop and restart parts of: one at a time.
  fullyParallel: false,
  workers: 1,
  forbidOnly: isCI,
  retries: 0,
  reporter: 'list',
  expect: { timeout: 15_000 },
  use: { baseURL, trace: 'off' },
  projects: [
    {
      // The `phone` project of playwright.config.ts: a phone's Chrome, 360 by
      // 740 CSS pixels, with a touch screen.
      name: 'phone',
      use: {
        userAgent: devices['Pixel 7'].userAgent,
        deviceScaleFactor: devices['Pixel 7'].deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
        defaultBrowserType: 'chromium',
        viewport: { width: 360, height: 740 },
        launchOptions: {
          ...(executablePath ? { executablePath } : {}),
          args: [
            `--ignore-certificate-errors-spki-list=${running.webAuthorityKeyHashes.join(',')}`,
          ],
        },
      },
    },
    ...(withWebKit
      ? [{ name: 'webkit-iphone', use: { ...devices['iPhone 13'], ignoreHTTPSErrors: true } }]
      : []),
  ],
});
