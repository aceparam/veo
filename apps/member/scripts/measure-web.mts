// Measures the member web export against the web performance budget
// (design decision 10).
//
//   node scripts/measure-web.mts
//
// It builds the export, starts the real API against the real Postgres, serves
// the export gzip-compressed, and loads the first page five times with
// Lighthouse CI under the standard mobile test profile. It prints the median
// of each measurement next to its budget.
//
// This is a measurement, not a gate: it exits 0 whatever the numbers are, and
// 1 only when the measurement could not be made or is not valid, for example
// because the page never reached the API.
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import {
  exportWebForRealApi,
  MEMBER_DIRECTORY,
  REAL_EXPORT_DIRECTORY,
  REAL_WEB_ORIGIN,
  REAL_WEB_PORT,
  serveExport,
  startRealApi,
  stopServer,
} from './lib/real-api-stack.mts';

interface Audit {
  numericValue?: number;
  details?: {
    items?: {
      resourceType?: string;
      transferSize?: number;
      url?: string;
      statusCode?: number;
    }[];
  };
}
interface Report {
  audits: Record<string, Audit | undefined>;
}

const require = createRequire(import.meta.url);
const { budgets } = require('../lighthouserc.cjs') as { budgets: Record<string, number> };
const reportsDirectory = path.join(MEMBER_DIRECTORY, '.lighthouseci');

const labels: Record<string, { name: string; unit: string }> = {
  'resource-summary:script:size': { name: 'Compressed first-load script', unit: 'bytes' },
  'largest-contentful-paint': { name: 'Largest content visible', unit: 'ms' },
  'total-blocking-time': { name: 'Blocking time', unit: 'ms' },
  'cumulative-layout-shift': { name: 'Layout shift', unit: '' },
};

/** Reads one measurement, named the way Lighthouse CI names its assertions. */
function measure(report: Report, measurement: string): number | undefined {
  const [auditId, resourceType] = measurement.split(':');
  const audit = report.audits[auditId ?? ''];
  if (resourceType === undefined) return audit?.numericValue;
  return audit?.details?.items?.find((item) => item.resourceType === resourceType)?.transferSize;
}

/**
 * Whether the page got its configuration from the API, so that what rendered
 * was the app's first screen: sign-in, since nobody is signed in during a
 * measurement.
 */
function reachedTheApi(report: Report): boolean {
  const requests = report.audits['network-requests']?.details?.items ?? [];
  return requests.some(
    (request) => request.url?.endsWith('/v1/config') === true && request.statusCode === 200,
  );
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

async function lighthouse(): Promise<void> {
  const lhci = require.resolve('@lhci/cli/src/cli.js');
  const child = spawn(
    process.execPath,
    [lhci, 'collect', '--config=lighthouserc.cjs', `--url=${REAL_WEB_ORIGIN}/`],
    { cwd: MEMBER_DIRECTORY, stdio: 'inherit' },
  );
  const exitCode = await new Promise<number | null>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  if (exitCode !== 0) throw new Error(`Lighthouse CI failed with exit code ${String(exitCode)}.`);
}

/** The scripts the built first page asks for, with their sizes as files. */
function firstLoadScripts(): { file: string; bytes: number; gzipBytes: number }[] {
  const html = readFileSync(path.join(REAL_EXPORT_DIRECTORY, 'index.html'), 'utf8');
  const sources = new Set(
    [...html.matchAll(/<script[^>]*\ssrc="([^"]+\.js)"/g)].map((match) => match[1] ?? ''),
  );
  return [...sources].map((source) => {
    const content = readFileSync(path.join(REAL_EXPORT_DIRECTORY, source));
    return {
      file: path.basename(source).replace(/-[0-9a-f]{32}\.js$/, '.js'),
      bytes: content.length,
      gzipBytes: gzipSync(content).length,
    };
  });
}

async function main(): Promise<boolean> {
  await exportWebForRealApi();

  const api = await startRealApi();
  let reports: Report[];
  try {
    const server = await serveExport(REAL_EXPORT_DIRECTORY, REAL_WEB_PORT);
    try {
      await lighthouse();
    } finally {
      await stopServer(server);
    }
    reports = readdirSync(reportsDirectory)
      .filter((file) => /^lhr-.*\.json$/.test(file))
      .sort()
      .map((file) => JSON.parse(readFileSync(path.join(reportsDirectory, file), 'utf8')) as Report);
  } finally {
    await api.stop();
  }

  if (reports.length === 0) {
    console.error(`Lighthouse left no reports in ${reportsDirectory}.`);
    return false;
  }
  const withoutApi = reports.filter((report) => !reachedTheApi(report)).length;
  if (withoutApi > 0) {
    console.error(
      `In ${withoutApi} of ${reports.length} runs the page did not get its configuration from the API, ` +
        'so what was measured was not the sign-in screen. The measurement is not valid.',
    );
    return false;
  }

  console.log(`\nMember web export, first page, ${new Date().toISOString().slice(0, 10)}.`);
  console.log(
    `Lighthouse mobile profile, ${reports.length} runs, signed out: the sign-in screen rendered from the real API in every run.`,
  );
  console.log('Median of each measurement, with its budget (nothing is enforced):');
  for (const [measurement, limit] of Object.entries(budgets)) {
    const values = reports
      .map((report) => measure(report, measurement) ?? Number.NaN)
      .sort((a, b) => a - b);
    const median = values[Math.floor(values.length / 2)] ?? Number.NaN;
    const { name, unit } = labels[measurement] ?? { name: measurement, unit: '' };
    const verdict = median <= limit ? 'within budget' : 'OVER BUDGET';
    console.log(
      `  ${name}: median ${round(median)} ${unit}, budget ${limit} ${unit}, ${verdict}`.replace(
        / ,/g,
        ',',
      ) + ` (runs: ${values.map(round).join(', ')})`,
    );
  }

  const scripts = firstLoadScripts();
  const total = scripts.reduce((sum, script) => sum + script.gzipBytes, 0);
  console.log('\nScripts the first page loads, as files (gzip at the default level):');
  for (const script of scripts.sort((a, b) => b.gzipBytes - a.gzipBytes)) {
    console.log(`  ${script.file}: ${script.gzipBytes} bytes gzipped, ${script.bytes} bytes raw`);
  }
  console.log(`  total: ${total} bytes gzipped`);
  console.log(`\nThe Lighthouse reports are in ${reportsDirectory}.`);
  return true;
}

try {
  process.exitCode = (await main()) ? 0 : 1;
} catch (error) {
  console.error(`The measurement could not be made. ${(error as Error).message}`);
  process.exitCode = 1;
}
