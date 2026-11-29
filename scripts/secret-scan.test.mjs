// Tests for the secret scan (task 7.3), run by `pnpm test`. Each one builds a
// small throwaway git repository outside this one and scans it.
//
// The credential planted there is not real, and it is assembled while the
// test runs, so that this file itself contains nothing a scanner would flag.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

const script = path.join(import.meta.dirname, 'secret-scan.mjs');

const marker = (edge) => `-----${edge} RSA ${['PRIVATE', 'KEY'].join(' ')}-----`;
const FAKE_PRIVATE_KEY = [
  marker('BEGIN'),
  'NOT-A-REAL-KEY-PLANTED-BY-THE-SECRET-SCAN-TEST-'.repeat(3),
  marker('END'),
  '',
].join('\n');

const repositories = [];
afterEach(() => {
  for (const repository of repositories.splice(0)) {
    rmSync(repository, { recursive: true, force: true });
  }
});

function git(repository, ...args) {
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd: repository, stdio: 'pipe' },
  );
}

/** A new repository with one harmless commit. */
function newRepository() {
  const repository = mkdtempSync(path.join(tmpdir(), 'secret-scan-test-'));
  repositories.push(repository);
  git(repository, 'init', '--quiet', '--initial-branch=main');
  writeFileSync(path.join(repository, 'README.md'), '# Nothing secret here\n');
  writeFileSync(path.join(repository, '.gitignore'), 'ignored/\n');
  git(repository, 'add', '.');
  git(repository, 'commit', '--quiet', '-m', 'First commit');
  return repository;
}

function scan(repository) {
  const result = spawnSync(process.execPath, [script, '--repository', repository], {
    encoding: 'utf8',
  });
  const output = result.stdout + result.stderr;
  // Without the tool there is nothing to test; say how to get it.
  assert.notEqual(result.status, 2, output);
  return { status: result.status, output };
}

describe('the secret scan', () => {
  it('passes on a repository with no secrets', () => {
    const { status, output } = scan(newRepository());
    assert.equal(status, 0, output);
    assert.match(output, /No secrets found/);
  });

  it('flags a credential in a file that has not been committed', () => {
    const repository = newRepository();
    writeFileSync(path.join(repository, 'deploy-key.pem'), FAKE_PRIVATE_KEY);

    const { status, output } = scan(repository);

    assert.equal(status, 1, output);
    assert.match(output, /deploy-key\.pem/);
    assert.match(output, /in the current files/);
    // The finding is reported without repeating the secret.
    assert.doesNotMatch(output, /NOT-A-REAL-KEY/);
  });

  it('flags a credential that was committed and then deleted', () => {
    const repository = newRepository();
    writeFileSync(path.join(repository, 'deploy-key.pem'), FAKE_PRIVATE_KEY);
    git(repository, 'add', '.');
    git(repository, 'commit', '--quiet', '-m', 'Add a key by mistake');
    git(repository, 'rm', '--quiet', 'deploy-key.pem');
    git(repository, 'commit', '--quiet', '-m', 'Remove it again');

    const { status, output } = scan(repository);

    assert.equal(status, 1, output);
    assert.match(output, /in the commit history/);
    assert.doesNotMatch(output, /the current files/);
  });

  it('does not read files that git ignores', () => {
    const repository = newRepository();
    mkdirSync(path.join(repository, 'ignored'));
    writeFileSync(path.join(repository, 'ignored', 'local-key.pem'), FAKE_PRIVATE_KEY);

    const { status, output } = scan(repository);

    assert.equal(status, 0, output);
  });
});
