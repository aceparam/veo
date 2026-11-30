// Tests for the secret scan (task 7.3, and task 4.5 of
// deploy-invite-only-pilot for the vendors' credentials), run by `pnpm test`.
// Each one builds a small throwaway git repository outside this one and scans
// it.
//
// The credentials planted there are not real, and they are assembled while
// the test runs, so that this file itself contains nothing a scanner would
// flag.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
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

/** Random letters and digits, new on every run. */
function lettersAndDigits(length) {
  let text = '';
  while (text.length < length)
    text += randomBytes(32)
      .toString('base64')
      .replace(/[^A-Za-z0-9]/g, '');
  return text.slice(0, length);
}

// A key in the form of the email delivery service's: the prefix, eight
// characters, an underscore and twenty-four more.
const fakeResendKey = () =>
  [['r', 'e'].join(''), lettersAndDigits(8), lettersAndDigits(24)].join('_');

// A managed database password in the form the host's control panel shows.
const fakeDatabasePassword = () => [['AV', 'NS'].join(''), lettersAndDigits(20)].join('_');

// The address of a managed database cluster in the host's Bangalore region,
// with made-up numbers. On its own it is not a secret.
const DATABASE_HOST = 'db-postgresql-blr1-00000-do-user-0000000-0.b.db.ondigitalocean.com';

/** A connection string as the host's control panel gives it, with a password. */
const fakeConnectionString = (role, password) =>
  `${['postgres', 'ql'].join('')}://${role}:${password}@${DATABASE_HOST}:25060/defaultdb?sslmode=require`;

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

describe("the secret scan and the vendors' credentials", () => {
  /** Plants one line in an uncommitted file, scans, and returns what the scan said. */
  function scanWith(fileName, line) {
    const repository = newRepository();
    writeFileSync(path.join(repository, fileName), `${line}\n`);
    return scan(repository);
  }

  it("flags an API key of the email delivery service, in an environment file's form", () => {
    const key = fakeResendKey();
    const { status, output } = scanWith('settings.txt', `RESEND_API_KEY=${key}`);

    assert.equal(status, 1, output);
    assert.match(output, /resend-api-key/);
    assert.match(output, /settings\.txt/);
    assert.ok(!output.includes(key), 'the key is repeated in the output');
  });

  it('flags that key wherever it is written: in code, with no name beside it', () => {
    const { status, output } = scanWith('send.ts', `const client = connect('${fakeResendKey()}');`);
    assert.equal(status, 1, output);
    assert.match(output, /resend-api-key/);
  });

  it("flags a connection string for the host's managed database, with its password", () => {
    const password = fakeDatabasePassword();
    const { status, output } = scanWith(
      'notes.md',
      `DATABASE_URL=${fakeConnectionString('doadmin', password)}`,
    );

    assert.equal(status, 1, output);
    assert.match(output, /digitalocean-database-connection-string/);
    assert.ok(!output.includes(password), 'the password is repeated in the output');
  });

  it('flags that connection string when the password is in no known form', () => {
    // The application's own role, with a password somebody chose.
    const { status, output } = scanWith(
      'compose.yaml',
      `      DATABASE_URL: "${fakeConnectionString('app', lettersAndDigits(28))}"`,
    );
    assert.equal(status, 1, output);
    assert.match(output, /digitalocean-database-connection-string/);
  });

  it("flags the managed database's password on its own", () => {
    const { status, output } = scanWith('notes.md', `The password is ${fakeDatabasePassword()}`);
    assert.equal(status, 1, output);
    assert.match(output, /digitalocean-database-password/);
  });

  it('flags a vendor credential that was committed and then deleted', () => {
    const repository = newRepository();
    writeFileSync(path.join(repository, 'settings.txt'), `RESEND_API_KEY=${fakeResendKey()}\n`);
    git(repository, 'add', '.');
    git(repository, 'commit', '--quiet', '-m', 'Add a key by mistake');
    git(repository, 'rm', '--quiet', 'settings.txt');
    git(repository, 'commit', '--quiet', '-m', 'Remove it again');

    const { status, output } = scan(repository);

    assert.equal(status, 1, output);
    assert.match(output, /resend-api-key/);
    assert.match(output, /in the commit history/);
  });

  it('does not flag the same forms written as placeholders, as a checklist shows them', () => {
    const repository = newRepository();
    writeFileSync(
      path.join(repository, 'checklist.md'),
      [
        `DATABASE_URL=${fakeConnectionString('app', '<the password>')}`,
        `DATABASE_URL=${fakeConnectionString('app', '${DATABASE_PASSWORD}')}`,
        `The cluster is ${DATABASE_HOST}, port 25060.`,
        'RESEND_API_KEY=re_xxxxxxxxx',
        'Keys start with "re_" and database passwords with "AVNS_".',
        'const re_export_everything_from_the_other_module = true;',
        '',
      ].join('\n'),
    );

    const { status, output } = scan(repository);

    assert.equal(status, 0, output);
  });

  it('cannot be switched off by a configuration file in what it scans', () => {
    const repository = newRepository();
    writeFileSync(
      path.join(repository, '.gitleaks.toml'),
      "title = \"No rules at all\"\n[allowlist]\npaths = ['''.*''']\n",
    );
    writeFileSync(path.join(repository, 'settings.txt'), `RESEND_API_KEY=${fakeResendKey()}\n`);
    writeFileSync(path.join(repository, 'deploy-key.pem'), FAKE_PRIVATE_KEY);

    const { status, output } = scan(repository);

    assert.equal(status, 1, output);
    assert.match(output, /resend-api-key/);
    assert.match(output, /deploy-key\.pem/);
  });
});
