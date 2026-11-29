// The secret scan: fails if a credential is found in the repository.
//
//   node scripts/secret-scan.mjs           (or: pnpm check:secrets)
//
// It looks in two places with gitleaks:
//
// 1. Every commit reachable from any branch or tag, so a secret that was
//    committed and later deleted is still found. (CI must fetch the full
//    history for this to mean anything.)
// 2. The files as they are now, including changes that are not committed
//    yet, so it can be run before committing. Files that git ignores, such as
//    `.env` and `node_modules`, are not read: they never reach the repository.
//
//   --repository <directory>   Scan this repository instead. Used by the tests.
//
// What is found is printed with the secret itself blanked out. Exit status: 0
// nothing found, 1 at least one finding, 2 the scan could not run.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { locateGitleaks, ToolError } from './lib/gitleaks.mjs';

/** The exit status gitleaks is told to use for "found something". */
const FOUND = 1;

/**
 * The rules: gitleaks' own, plus the credentials of the deployment's vendors.
 * Always this file, never a `.gitleaks.toml` in whatever is being scanned.
 */
const RULES = path.join(import.meta.dirname, 'gitleaks.toml');

function gitleaks(program, args, cwd) {
  const result = spawnSync(
    program,
    [
      ...args,
      '--config',
      RULES,
      '--no-banner',
      '--redact',
      '--verbose',
      '--exit-code',
      String(FOUND),
    ],
    { cwd, stdio: 'inherit' },
  );
  if (result.error) throw new ToolError(`gitleaks could not be run: ${result.error.message}`);
  if (result.status !== 0 && result.status !== FOUND) {
    throw new ToolError(`gitleaks stopped with exit status ${String(result.status)}.`);
  }
  return result.status === FOUND;
}

/** Copies every file git does not ignore, as it is now, into a new directory. */
function snapshotOfWorkingTree(repository) {
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: repository, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
    .split('\0')
    .filter(Boolean);

  const snapshot = mkdtempSync(path.join(tmpdir(), 'secret-scan-'));
  for (const file of new Set(files)) {
    const from = path.join(repository, file);
    // Only regular files have content of their own. A path that git lists
    // but that is deleted in the working tree has none, and a symbolic link
    // is only the name of another file, which is scanned where it lives.
    const status = lstatSync(from, { throwIfNoEntry: false });
    if (!status?.isFile()) continue;
    const to = path.join(snapshot, file);
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
  return snapshot;
}

function main() {
  const { values } = parseArgs({ options: { repository: { type: 'string' } } });
  const repository = path.resolve(values.repository ?? path.join(import.meta.dirname, '..'));
  const program = locateGitleaks();

  try {
    execFileSync('git', ['rev-parse', '--git-dir'], { cwd: repository, stdio: 'pipe' });
  } catch {
    throw new ToolError(`${repository} is not a git repository.`);
  }

  console.log('Scanning every commit on every branch and tag...');
  const inHistory = gitleaks(program, ['git', '.'], repository);

  console.log('\nScanning the files as they are now, committed or not...');
  const snapshot = snapshotOfWorkingTree(repository);
  let inFiles;
  try {
    inFiles = gitleaks(program, ['dir', '.'], snapshot);
  } finally {
    rmSync(snapshot, { recursive: true, force: true });
  }

  if (inHistory || inFiles) {
    const where = [inHistory && 'the commit history', inFiles && 'the current files']
      .filter(Boolean)
      .join(' and ');
    console.error(
      `\nThe secret scan failed: gitleaks found what looks like a credential in ${where}. ` +
        'A credential that has been committed must be revoked, not only deleted.',
    );
    return 1;
  }
  console.log('\nNo secrets found.');
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  if (!(error instanceof ToolError)) throw error;
  console.error(`The secret scan could not run. ${error.message}`);
  process.exitCode = 2;
}
