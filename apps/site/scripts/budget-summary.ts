// Prints what the last `lhci collect` measured next to each budget, so the
// numbers are in the log whether the check passes or fails. `lhci assert`
// decides the result; this script only reports.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

interface Audit {
  numericValue?: number;
  details?: { items?: { resourceType?: string; transferSize?: number }[] };
}
interface Report {
  audits: Record<string, Audit | undefined>;
}

const siteDirectory = path.join(import.meta.dirname, '..');
const reportsDirectory = path.join(siteDirectory, '.lighthouseci');
const { budgets } = createRequire(import.meta.url)('../lighthouserc.cjs') as {
  budgets: Record<string, number>;
};

/** Reads one measurement, named the way Lighthouse CI names its assertions. */
function measure(report: Report, measurement: string): number | undefined {
  const [auditId, resourceType] = measurement.split(':');
  const audit = report.audits[auditId ?? ''];
  if (resourceType === undefined) return audit?.numericValue;
  return audit?.details?.items?.find((item) => item.resourceType === resourceType)?.transferSize;
}

const reports = readdirSync(reportsDirectory)
  .filter((file) => /^lhr-.*\.json$/.test(file))
  .sort()
  .map((file) => JSON.parse(readFileSync(path.join(reportsDirectory, file), 'utf8')) as Report);

if (reports.length === 0) {
  console.error(`No Lighthouse reports in ${reportsDirectory}. Run "lhci collect" first.`);
  process.exit(1);
}

console.log(`Measured over ${reports.length} runs (the median is the value checked):`);
for (const [measurement, limit] of Object.entries(budgets)) {
  const values = reports
    .map((report) => measure(report, measurement) ?? Number.NaN)
    .sort((a, b) => a - b);
  const median = values[Math.floor(values.length / 2)] ?? Number.NaN;
  const verdict = median <= limit ? 'within budget' : 'OVER BUDGET';
  console.log(
    `  ${measurement}: median ${round(median)}, budget ${limit}, ${verdict}` +
      ` (runs: ${values.map(round).join(', ')})`,
  );
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
