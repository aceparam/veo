// How the member web export is measured (design decision 10), with
// Lighthouse CI. `pnpm measure:web` runs it; see scripts/measure-web.mts.
//
// The settings are the ones the public site's budget check uses
// (apps/site/lighthouserc.cjs), so the two sets of numbers can be compared.
// Lighthouse's defaults are the standard mobile test profile: a mid-range
// phone (4x CPU slowdown) on slow 4G (150 ms round trip, 1.6 Mbit/s). Nothing
// here changes them.
const { chromium } = require('playwright-core');

// The budget the performance engineer set for the member web app, plus the
// public site's limit on layout shift. Nothing asserts these: the measurement
// informs a decision and never fails a build.
const budgets = {
  // No more than 170 kilobytes of compressed script on first load, counted as
  // the bytes transferred for every script the page requests while it loads.
  'resource-summary:script:size': 170 * 1000,
  // Largest content visible within 2.5 seconds.
  'largest-contentful-paint': 2500,
  // Blocking time no greater than 200 milliseconds.
  'total-blocking-time': 200,
  // Layout shift no greater than 0.1.
  'cumulative-layout-shift': 0.1,
};

module.exports = {
  budgets,
  ci: {
    collect: {
      // The page is measured five times and the median is reported.
      numberOfRuns: 5,
      // CHROME_PATH chooses the browser. Without it, the Chromium that
      // Playwright installed for the tests is used.
      chromePath: process.env.CHROME_PATH || chromium.executablePath(),
      settings: {
        chromeFlags: process.env.MEMBER_MEASURE_CHROME_FLAGS ?? '--headless=new --no-sandbox',
        enableErrorReporting: false,
      },
    },
  },
};
