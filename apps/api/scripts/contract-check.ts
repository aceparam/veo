// The contract compatibility check: fails when the API contract has changed
// in a way that would break an app that is already installed.
//
//   node scripts/contract-check.ts
//       Compares the OpenAPI document generated from the contract right now
//       with the committed baseline, packages/contract/openapi/v1.json.
//
//   node scripts/contract-check.ts --baseline-ref origin/main
//       Uses the baseline as it is committed at a git ref. This is what CI
//       runs on a pull request, where the baseline in the working tree has
//       already been regenerated along with the change.
//
//   --baseline <file>    Use this file as the baseline.
//   --candidate <file>   Check this file instead of generating the document.
//
// Exit status: 0 compatible, 1 breaking change found, 2 the check could not run.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { serializeOpenApiDocument } from '@app/contract/openapi';

import { compareOpenApiFiles, describeResult } from './contract-check/check.ts';
import { ToolError } from './contract-check/tool.ts';

const COMMITTED_BASELINE = fileURLToPath(import.meta.resolve('@app/contract/openapi/v1.json'));

function git(args: readonly string[], cwd: string): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function succeeds(args: readonly string[], cwd: string): boolean {
  try {
    git(args, cwd);
    return true;
  } catch {
    return false;
  }
}

/** The committed baseline as it is at a git ref, or `null` if that ref does not have one yet. */
function baselineAtRef(ref: string): string | null {
  const here = fileURLToPath(new URL('.', import.meta.url));
  if (
    ref.startsWith('-') ||
    !succeeds(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], here)
  ) {
    throw new ToolError(
      `"${ref}" is not a git ref in this repository. Fetch it first if it is remote.`,
    );
  }
  const root = git(['rev-parse', '--show-toplevel'], here).trim();
  const object = `${ref}:${relative(root, COMMITTED_BASELINE).replaceAll('\\', '/')}`;
  if (!succeeds(['cat-file', '-e', object], root)) return null;
  return git(['show', object], root);
}

function main(): number {
  const { values } = parseArgs({
    options: {
      baseline: { type: 'string' },
      'baseline-ref': { type: 'string' },
      candidate: { type: 'string' },
    },
  });
  if (values.baseline !== undefined && values['baseline-ref'] !== undefined) {
    throw new ToolError('Give --baseline or --baseline-ref, not both.');
  }

  const workDirectory = mkdtempSync(join(tmpdir(), 'contract-check-'));
  try {
    let baselineFile = COMMITTED_BASELINE;
    let baselineName = 'the committed baseline';
    if (values.baseline !== undefined) {
      baselineFile = resolve(values.baseline);
      baselineName = values.baseline;
    } else if (values['baseline-ref'] !== undefined) {
      const published = baselineAtRef(values['baseline-ref']);
      if (published === null) {
        console.log(
          `There is no baseline at ${values['baseline-ref']} yet, so there is nothing to stay compatible with.`,
        );
        return 0;
      }
      baselineFile = join(workDirectory, 'baseline.json');
      writeFileSync(baselineFile, published);
      baselineName = `the baseline at ${values['baseline-ref']}`;
    }

    let candidateFile: string;
    if (values.candidate !== undefined) {
      candidateFile = resolve(values.candidate);
    } else {
      candidateFile = join(workDirectory, 'candidate.json');
      writeFileSync(candidateFile, serializeOpenApiDocument());
    }

    const result = compareOpenApiFiles(baselineFile, candidateFile);
    const report = `Compared with ${baselineName}.\n${describeResult(result)}`;
    if (result.compatible) console.log(report);
    else console.error(report);
    return result.compatible ? 0 : 1;
  } finally {
    rmSync(workDirectory, { recursive: true, force: true });
  }
}

try {
  process.exitCode = main();
} catch (error) {
  // A wrong option, a missing tool or an unreadable document: not a verdict.
  const expected = error instanceof ToolError || (error as { code?: unknown }).code !== undefined;
  if (!expected) throw error;
  console.error(`The contract check could not run. ${(error as Error).message}`);
  process.exitCode = 2;
}
