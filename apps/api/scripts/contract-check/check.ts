// Compares a candidate OpenAPI document with the published baseline and
// reports every change that would break an app that is already installed.
//
// The comparison is made by oasdiff. Its defaults are adjusted in a few
// places, listed in `severityOverrides`, so that the result follows this
// product's rule: changes within /v1 are additive only.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { locateOasdiff, ToolError } from './tool.ts';

type Severity = 'err' | 'info';

interface SeverityOverride {
  readonly level: Severity;
  readonly why: string;
  readonly checks: readonly string[];
}

/**
 * Where this check is stricter or more lenient than oasdiff's defaults. The
 * check then fails on every change oasdiff rates as a warning or an error.
 *
 * Removal after a published deprecation and sunset date is left as oasdiff
 * has it. That is the route for retiring something once no supported app
 * version uses it.
 */
export const severityOverrides: readonly SeverityOverride[] = [
  {
    level: 'err',
    why: 'No field a released client may rely on is removed, including an optional one.',
    checks: ['response-optional-property-removed', 'optional-response-header-removed'],
  },
  {
    level: 'err',
    why: 'No enumeration value is removed, including one the API only sends.',
    checks: ['response-property-enum-value-removed', 'response-mediatype-enum-value-removed'],
  },
  {
    level: 'err',
    why: 'No type is changed, including a change oasdiff considers harmless.',
    checks: [
      'response-body-type-compatible',
      'response-body-type-specialized',
      'response-property-type-compatible',
      'response-property-type-specialized',
      'response-header-type-compatible',
      'response-header-type-specialized',
      'request-body-type-compatible',
      'request-body-type-generalized',
      'request-property-type-compatible',
      'request-property-type-generalized',
      'request-parameter-type-generalized',
      'request-parameter-property-type-generalized',
    ],
  },
  {
    level: 'info',
    why: 'Adding a value the API may send, such as a new error code, is additive: clients keep a code they do not know as text and ignore flags they do not know.',
    checks: ['response-property-enum-value-added', 'response-mediatype-enum-value-added'],
  },
  {
    level: 'info',
    why: 'oasdiff cannot tell a widened request pattern from a narrowed one and warns on both. Reviewed for the one change it applies to: harden-sign-in (decision 1) widened the code pattern from ^[0-9]{6}$ to ^[0-9 -]{6,20}$, which accepts every code accepted before. So that no later narrowing passes unseen, test/contract-check.test.ts pins every request pattern, found by walking the request body and parameters of each operation through every $ref and nested schema: changing one fails that test until the change is reviewed.',
    checks: ['request-property-pattern-changed'],
  },
];

export interface BreakingChange {
  /** The oasdiff check that found it, for example `response-required-property-removed`. */
  readonly id: string;
  readonly severity: 'error' | 'warning';
  /** The route it affects, for example `GET /v1/config`, when it affects one. */
  readonly route: string | null;
  /** What changed, in words. */
  readonly description: string;
}

export interface CompatibilityResult {
  readonly compatible: boolean;
  readonly breakingChanges: readonly BreakingChange[];
}

interface ReportedChange {
  readonly id?: unknown;
  readonly text?: unknown;
  readonly level?: unknown;
  readonly operation?: unknown;
  readonly path?: unknown;
}

const ERROR_LEVEL = 3;

function toBreakingChange(change: ReportedChange): BreakingChange {
  const route =
    typeof change.operation === 'string' && typeof change.path === 'string'
      ? `${change.operation} ${change.path}`
      : null;
  return {
    id: String(change.id),
    severity: change.level === ERROR_LEVEL ? 'error' : 'warning',
    route,
    description: String(change.text),
  };
}

/**
 * Compares two OpenAPI documents, given as file paths. `compatible` is true
 * when the candidate only adds to the baseline.
 *
 * Throws a `ToolError` when the comparison itself cannot be made: oasdiff is
 * not installed, or a document cannot be read.
 */
export function compareOpenApiFiles(
  baselineFile: string,
  candidateFile: string,
): CompatibilityResult {
  const oasdiff = locateOasdiff();
  const workDirectory = mkdtempSync(join(tmpdir(), 'contract-check-'));
  try {
    const severityFile = join(workDirectory, 'severity-levels.txt');
    writeFileSync(
      severityFile,
      severityOverrides
        .flatMap(({ level, checks }) => checks.map((check) => `${check} ${level}\n`))
        .join(''),
    );

    const run = spawnSync(
      oasdiff,
      [
        'breaking',
        baselineFile,
        candidateFile,
        '--fail-on=WARN',
        `--severity-levels=${severityFile}`,
        '--format=json',
        // The documents are local files; nothing is fetched from elsewhere.
        '--allow-external-refs=false',
      ],
      { encoding: 'utf8' },
    );

    if (run.error) throw new ToolError(`oasdiff could not be run: ${run.error.message}`);
    if (run.status !== 0 && run.status !== 1) {
      throw new ToolError(`oasdiff could not compare the documents: ${run.stderr.trim()}`);
    }

    let reported: unknown;
    try {
      reported = JSON.parse(run.stdout || '[]');
    } catch {
      reported = undefined;
    }
    if (!Array.isArray(reported)) {
      throw new ToolError('oasdiff gave a result that could not be read.');
    }

    const breakingChanges = (reported as ReportedChange[]).map(toBreakingChange);
    if ((run.status === 1) !== breakingChanges.length > 0) {
      throw new ToolError('oasdiff gave a result that contradicts its exit status.');
    }
    return { compatible: breakingChanges.length === 0, breakingChanges };
  } finally {
    rmSync(workDirectory, { recursive: true, force: true });
  }
}

/** Compares two OpenAPI documents held in memory. */
export function compareOpenApiDocuments(
  baseline: unknown,
  candidate: unknown,
): CompatibilityResult {
  const workDirectory = mkdtempSync(join(tmpdir(), 'contract-check-'));
  try {
    const baselineFile = join(workDirectory, 'baseline.json');
    const candidateFile = join(workDirectory, 'candidate.json');
    writeFileSync(baselineFile, JSON.stringify(baseline));
    writeFileSync(candidateFile, JSON.stringify(candidate));
    return compareOpenApiFiles(baselineFile, candidateFile);
  } finally {
    rmSync(workDirectory, { recursive: true, force: true });
  }
}

/** The result as text for a person: each breaking change on its own line. */
export function describeResult(result: CompatibilityResult): string {
  if (result.compatible) {
    return 'The contract is compatible with the baseline: nothing was removed, renamed or retyped.';
  }
  const lines = [...new Set(result.breakingChanges.map(describeChange))];
  return [
    `The contract breaks compatibility with the baseline in ${lines.length} ${lines.length === 1 ? 'place' : 'places'}:`,
    ...lines.map((line) => `- ${line}`),
    '',
    'Changes within /v1 are additive only, because app versions that are already installed keep',
    'calling it. Add a new field, value or route next to the old one instead of changing it.',
  ].join('\n');
}

function describeChange(change: BreakingChange): string {
  const where = change.route === null ? '' : `${change.route}: `;
  return `${where}${change.description} [${change.id}]`;
}
