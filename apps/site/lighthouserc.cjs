// The landing page's performance budget (spec: public-site, "Performance
// budget"), checked with Lighthouse CI.
//
// Lighthouse's default settings are the standard mobile test profile: a
// mid-range phone (4x CPU slowdown) on slow 4G (150 ms round trip, 1.6 Mbit/s).
// Nothing here changes them.
const { chromium } = require('playwright-core');

const port = Number(process.env.SITE_BUDGET_PORT ?? 3102);

// The server started below inherits this: no usage data leaves the machine.
process.env.NEXT_TELEMETRY_DISABLED = '1';

// A change that pushes a measurement past its budget fails the check. Do not
// raise a budget to make a change pass: the limits come from the spec.
const budgets = {
  // Largest content visible within 2.5 seconds.
  'largest-contentful-paint': 2500,
  // Layout shift no greater than 0.1.
  'cumulative-layout-shift': 0.1,
  // Blocking time no greater than 200 milliseconds.
  'total-blocking-time': 200,
  // No more than 170 kilobytes of compressed script on first load, counted as
  // the bytes transferred for every script the page requests while it loads.
  'resource-summary:script:size': 170 * 1000,
};

// The page is measured five times and the median of each measurement is
// checked, which is how Lighthouse recommends absorbing run-to-run noise.
// (Lighthouse CI's own default is the best run, which would hide regressions.)
const assertions = Object.fromEntries(
  Object.entries(budgets).map(([measurement, limit]) => [
    measurement,
    ['error', { maxNumericValue: limit, aggregationMethod: 'median' }],
  ]),
);

module.exports = {
  budgets,
  ci: {
    collect: {
      // The landing page, and the two documents a person opens from sign-up
      // on a phone (spec: legal-documents), held to the same budget. Each
      // address is measured five times and checked on its own.
      url: [
        `http://localhost:${port}/`,
        `http://localhost:${port}/terms`,
        `http://localhost:${port}/privacy`,
      ],
      startServerCommand: `node node_modules/next/dist/bin/next start --port ${port}`,
      startServerReadyPattern: 'Ready in',
      numberOfRuns: 5,
      // CHROME_PATH chooses the browser. Without it, the Chromium that
      // Playwright installed for the tests is used.
      chromePath: process.env.CHROME_PATH || chromium.executablePath(),
      settings: {
        chromeFlags: process.env.SITE_BUDGET_CHROME_FLAGS ?? '--headless=new --no-sandbox',
        enableErrorReporting: false,
      },
    },
    assert: { assertions },
  },
};
