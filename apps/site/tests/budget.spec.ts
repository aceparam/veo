import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

// Spec: public-site, "Performance budget".
//
// `pnpm budget` measures the real page. These tests feed the same check
// made-up measurements, to prove that it passes inside the budget, fails
// outside it, and reports the measured value when it fails.

const siteDirectory = path.join(import.meta.dirname, '..');
const configPath = path.join(siteDirectory, 'lighthouserc.cjs');
const require = createRequire(import.meta.url);
const lhci = require.resolve('@lhci/cli/src/cli.js');
const { budgets } = require(configPath) as { budgets: Record<string, number> };

interface Measurements {
  largestContentMs: number;
  layoutShift: number;
  blockingMs: number;
  scriptBytes: number;
}

const withinBudget: Measurements = {
  largestContentMs: 2500,
  layoutShift: 0.1,
  blockingMs: 200,
  scriptBytes: 170_000,
};

/** Runs the budget check over a Lighthouse report holding these measurements. */
function checkBudget(measured: Measurements): { passed: boolean; output: string } {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'site-budget-'));
  try {
    const numeric = (numericValue: number) => ({ score: 1, numericValue });
    const report = {
      requestedUrl: 'http://localhost/',
      finalUrl: 'http://localhost/',
      audits: {
        'largest-contentful-paint': numeric(measured.largestContentMs),
        'cumulative-layout-shift': numeric(measured.layoutShift),
        'total-blocking-time': numeric(measured.blockingMs),
        'resource-summary': {
          score: 1,
          details: {
            items: [
              { resourceType: 'script', requestCount: 7, transferSize: measured.scriptBytes },
            ],
          },
        },
      },
    };
    mkdirSync(path.join(directory, '.lighthouseci'));
    writeFileSync(path.join(directory, '.lighthouseci', 'lhr-1.json'), JSON.stringify(report));

    const result = spawnSync(process.execPath, [lhci, 'assert', `--config=${configPath}`], {
      cwd: directory,
      encoding: 'utf8',
    });
    return { passed: result.status === 0, output: `${result.stdout}\n${result.stderr}` };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('the budgets are the ones the spec sets', () => {
  expect(budgets).toEqual({
    'largest-contentful-paint': 2500,
    'cumulative-layout-shift': 0.1,
    'total-blocking-time': 200,
    'resource-summary:script:size': 170_000,
  });
});

test('the check passes when every measurement is within its budget', () => {
  const result = checkBudget(withinBudget);

  expect(result.output).toContain('All results processed');
  expect(result.passed).toBe(true);
});

test('the check fails and reports the size when first-load script exceeds 170 kilobytes', () => {
  const result = checkBudget({ ...withinBudget, scriptBytes: 183_456 });

  expect(result.passed).toBe(false);
  expect(result.output).toContain('resource-summary');
  // The limit, and the size that was measured.
  expect(result.output).toContain('170000');
  expect(result.output).toContain('183456');
});

for (const [name, overBudget, measuredValue] of [
  ['largest content', { largestContentMs: 2501 }, '2501'],
  ['layout shift', { layoutShift: 0.11 }, '0.11'],
  ['blocking time', { blockingMs: 201 }, '201'],
] as const) {
  test(`the check fails and reports the value when ${name} exceeds its budget`, () => {
    const result = checkBudget({ ...withinBudget, ...overBudget });

    expect(result.passed).toBe(false);
    expect(result.output).toContain(measuredValue);
  });
}
