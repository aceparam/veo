// Tests of the two images as built (tasks 3.1 to 3.4 of
// deploy-invite-only-pilot). They start real containers, so they need a
// container daemon and the two images, built for the domain "localhost",
// under a made-up product name and with a made-up name and city for the
// person who runs the service, which these tests look for:
//
//   docker build --file deploy/api.Dockerfile --tag app-api:ci .
//   docker build --file deploy/web.Dockerfile --tag app-web:ci \
//     --build-arg WEB_IMAGE_PURPOSE=checks \
//     --build-arg DOMAIN=localhost --build-arg "PRODUCT_NAME=Pilot Name" \
//     --build-arg "RESPONSIBLE_PERSON_NAME=Asha Example Person" \
//     --build-arg "RESPONSIBLE_PERSON_CITY=Example City" \
//     --build-arg CONTACT_EMAIL=help@example.com --build-arg CONTACT_REPLY_DAYS=2 .
//   pnpm test:images          (or: node --test deploy/test/images.test.mjs)
//
// API_IMAGE and WEB_IMAGE name other tags. `pnpm test` does not run this file.
//
// The web server is reached at its container's own address on the containers'
// network, so no port of this machine is used. That works on Linux, which is
// where CI runs it.
//
// WHAT STANDS IN FOR THE API. For most of what the web server does, these
// tests run a stub behind it (stub-api.mjs) that echoes each request. That is
// what shows exactly which headers the web server passes on, and lets a test
// take the API away and bring it back. The last group puts the real API
// behind the web server. The sign-up, sign-in and delete-account journey
// through both, with email, is the one-origin test of tasks 4.1 and 4.2.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import tls from 'node:tls';
import { parseEnv } from 'node:util';

import { documentsEn } from '../../packages/i18n/src/documents/en.ts';
import {
  documentPageMeta,
  documentVersionVariables,
} from '../../packages/i18n/src/documents/versions.ts';
import { en } from '../../packages/i18n/src/en.ts';
import { metaElementsOf, readableTextOf } from '../tools/check-export.mjs';
import { emailCompanyNameOf } from '../tools/settings.mjs';
import { makeAuthorityAndCertificate } from './lib/certificates.mjs';

const API_IMAGE = process.env.API_IMAGE || 'app-api:ci';
const WEB_IMAGE = process.env.WEB_IMAGE || 'app-web:ci';

// The Postgres the API's own tests use in CI, pinned to one exact image.
const POSTGRES_IMAGE =
  'postgres:16.15@sha256:f9a7b9ebf6f56201f949db745e47bc423c0f0f8294bafe991cc10bf74b029657';

const MEMBER = 'app.localhost';
const SITE = 'localhost';
const WWW = 'www.localhost';

/**
 * The name the web image under test is built to run under. It is made up. A
 * deployment's real name is written nowhere in the repository.
 */
const PRODUCT_NAME = 'Pilot Name';
/**
 * The name and city of the person who runs the service, which the web image
 * under test is built with. Made up, as every name here is.
 */
const RESPONSIBLE_PERSON_NAME = 'Asha Example Person';
const RESPONSIBLE_PERSON_CITY = 'Example City';
/** The name in the message catalogue: a codename, which no deployed page or email may show. */
const CATALOGUE_NAME = en['product.name'];
const theCatalogueName = new RegExp(`(?<![A-Za-z0-9])${CATALOGUE_NAME}(?![A-Za-z0-9])`, 'i');

const LONG_LIVED = 'public, max-age=31536000, immutable';
const MEMBER_POLICY =
  /^default-src 'self'; script-src 'self' 'sha256-[A-Za-z0-9+/]{43}='; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'$/;
const SITE_POLICY = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'";

// Every name made here carries this, so that a run cleans up only after itself.
const run = `image-test-${randomBytes(4).toString('hex')}`;
const network = `${run}-net`;
const scratch = mkdtempSync(path.join(tmpdir(), `${run}-`));
const containers = new Set();
const volumes = new Set();

function docker(...args) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** Runs a container to its end. Never throws: returns its exit status and everything it wrote. */
function dockerRun(...args) {
  const result = spawnSync('docker', ['run', '--rm', ...args], { encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function start(name, ...args) {
  containers.add(name);
  docker('run', '--detach', '--name', name, '--network', network, ...args);
}

function remove(name) {
  spawnSync('docker', ['rm', '--force', '--volumes', name], { stdio: 'ignore' });
  containers.delete(name);
}

const addressOf = (name) =>
  docker('inspect', '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', name);
const logsOf = (name) => {
  const result = spawnSync('docker', ['logs', name], { encoding: 'utf8' });
  return `${result.stdout}${result.stderr}`;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(what, condition, seconds = 30) {
  for (let waited = 0; waited < seconds * 4; waited += 1) {
    if (condition()) return;
    await sleep(250);
  }
  assert.fail(`Timed out after ${seconds} s waiting for ${what}.`);
}

before(() => {
  for (const image of [API_IMAGE, WEB_IMAGE]) {
    const found = spawnSync('docker', ['image', 'inspect', image], { stdio: 'ignore' });
    assert.equal(
      found.status,
      0,
      `The image ${image} does not exist. Build it first; the top of this file says how.`,
    );
  }
  docker('network', 'create', network);
});

after(() => {
  for (const name of [...containers]) remove(name);
  for (const volume of volumes)
    spawnSync('docker', ['volume', 'rm', '--force', volume], { stdio: 'ignore' });
  spawnSync('docker', ['network', 'rm', network], { stdio: 'ignore' });
  rmSync(scratch, { recursive: true, force: true });
});

/** What a deployed API is told that is not a secret. See deploy/tools/settings.mjs. */
const deployedSettings = {
  CORS_ALLOWED_ORIGINS: `https://${MEMBER}`,
  MEMBER_APP_ORIGIN: `https://${MEMBER}`,
  MEMBER_APP_URL: `https://${MEMBER}`,
  PRODUCT_NAME,
  MINIMUM_VERSION_ANDROID: '0.1.0',
  MINIMUM_VERSION_IOS: '0.1.0',
  CONTACT_EMAIL: 'help@example.com',
  CONTACT_REPLY_DAYS: '2',
  TRUSTED_PROXY_HEADER: 'X-Caller-Address',
  EMAIL_SENDER: 'resend',
  EMAIL_FROM: 'signin@example.com',
};
const environmentOf = (variables) =>
  Object.entries(variables).flatMap(([name, value]) => ['--env', `${name}=${value}`]);

// A placeholder password for a database that exists only during a run.
const DATABASE_PASSWORD = 'local-dev-only';

/** Where a container that checks the database's certificate finds the authority. */
const DATABASE_AUTHORITY = '/etc/test/database-ca.crt';

/**
 * Starts a Postgres container and waits until it accepts connections.
 * Returns its address for a command (`url`), and what a deployed API is
 * given: the same address ending in the full check of the database's
 * certificate (`checkedUrl`), and the authority to check it against, as
 * arguments for `docker run` (`authority`). The API refuses to start with the
 * real sender and anything less.
 */
async function startDatabase(name) {
  const directory = path.join(scratch, name);
  mkdirSync(directory, { recursive: true });
  // A directory of this run alone; the files in it are read from containers.
  chmodSync(scratch, 0o755);
  chmodSync(directory, 0o755);
  makeAuthorityAndCertificate(directory, { authority: 'authority', file: 'server', name });
  start(
    name,
    ...environmentOf({
      POSTGRES_USER: 'app',
      POSTGRES_PASSWORD: DATABASE_PASSWORD,
      POSTGRES_DB: 'app_image',
    }),
    '--volume',
    `${path.join(directory, 'server.crt')}:/test/server.crt:ro`,
    '--volume',
    `${path.join(directory, 'server.key')}:/test/server.key:ro`,
    '--entrypoint',
    'sh',
    POSTGRES_IMAGE,
    '-ec',
    // Postgres only reads a key that belongs to its own user.
    'install -o postgres -g postgres -m 0600 /test/server.key /etc/postgres-server.key; ' +
      'exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/test/server.crt -c ssl_key_file=/etc/postgres-server.key',
  );
  await until('Postgres to accept connections', () => {
    const ready = spawnSync(
      'docker',
      [
        'exec',
        name,
        'pg_isready',
        '--username',
        'app',
        '--dbname',
        'app_image',
        '--host',
        '127.0.0.1',
      ],
      { stdio: 'ignore' },
    );
    return ready.status === 0;
  });
  const url = `postgres://app:${DATABASE_PASSWORD}@${name}:5432/app_image`;
  return {
    url,
    checkedUrl: `${url}?sslmode=verify-full&sslrootcert=${DATABASE_AUTHORITY}`,
    authority: ['--volume', `${path.join(directory, 'authority.crt')}:${DATABASE_AUTHORITY}:ro`],
  };
}

/** Runs a container to its end with one line on its standard input. */
function dockerRunWithInput(line, ...args) {
  const result = spawnSync('docker', ['run', '--rm', '--interactive', ...args], {
    encoding: 'utf8',
    input: `${line}\n`,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

// ---------------------------------------------------------------------------
describe('the API image', () => {
  // The settings of a deployed API: the real email sender, which makes every
  // start-up guard apply. The credential is made up for this run, in the
  // service's form; nothing here asks for a code, so no email is ever sent.
  const settings = environmentOf({
    ...deployedSettings,
    SIGN_IN_CODE_KEY: randomBytes(48).toString('base64url'),
    RESEND_API_KEY: ['re', randomBytes(6).toString('hex'), randomBytes(12).toString('hex')].join(
      '_',
    ),
  });

  const database = `${run}-postgres`;
  let databaseUrl = '';
  let checkedDatabase;

  before(async () => {
    checkedDatabase = await startDatabase(database);
    databaseUrl = checkedDatabase.url;
  });

  it('runs as an unprivileged user, in the API directory, with the service as its command', () => {
    const config = JSON.parse(
      docker('image', 'inspect', '--format', '{{json .Config}}', API_IMAGE),
    );
    assert.equal(config.User, 'node');
    assert.equal(config.WorkingDir, '/workspace/apps/api');
    // The exec form, so that Node itself receives the signal to stop.
    assert.deepEqual(config.Cmd, ['node', 'src/main.ts']);
    assert.ok(config.Env.includes('HOST=0.0.0.0'), 'HOST is not set to every address');
    const { output } = dockerRun(
      API_IMAGE,
      'sh',
      '-c',
      'id -u; touch src/main.ts 2>&1 || echo cannot-write',
    );
    assert.match(output, /^1000\n/);
    assert.match(output, /cannot-write/);
  });

  it('runs the Node version the repository names', () => {
    const wanted = readFileSync(
      path.join(import.meta.dirname, '..', '..', '.node-version'),
      'utf8',
    ).trim();
    assert.equal(dockerRun(API_IMAGE, 'node', '--version').output.trim(), `v${wanted}`);
  });

  it('holds no environment file, no test, no development tool and no package manager', () => {
    // The whole file system of a container of the image, as one list.
    const name = `${run}-files`;
    docker('create', '--name', name, API_IMAGE);
    containers.add(name);
    const listing = path.join(scratch, 'api-files.txt');
    const exported = spawnSync('sh', ['-c', `docker export ${name} | tar --list > ${listing}`], {
      encoding: 'utf8',
    });
    assert.equal(exported.status, 0, exported.stderr);
    remove(name);
    const files = readFileSync(listing, 'utf8').split('\n').filter(Boolean);
    assert.ok(files.length > 1000, 'the listing is too short to be the image');
    const matching = (pattern) => files.filter((file) => pattern.test(file));

    assert.deepEqual(matching(/(^|\/)\.env(\.|$)/), [], 'an environment file');
    // Ours: anything under the workspace that is not an installed package.
    const ours = files.filter(
      (file) => file.startsWith('workspace/') && !file.includes('node_modules/'),
    );
    assert.deepEqual(
      ours.filter((file) =>
        /\.(test|spec)\.|(^|\/)(test|tests|e2e|integration|__tests__|test-support)\//.test(file),
      ),
      [],
      'a test file',
    );
    assert.deepEqual(
      matching(
        /node_modules\/(\.pnpm\/)?(typescript|vitest|vite|drizzle-kit|pnpm|npm|yarn|corepack|@types\+|@types\/)[@/]/,
      ),
      [],
      'a development tool or a package manager among the installed packages',
    );
    assert.deepEqual(
      matching(
        /(^|\/)(npm|npx|pnpm|pnpx|yarn|yarnpkg|corepack)$|^opt\/yarn|^usr\/local\/lib\/node_modules\//,
      ),
      [],
      'a package manager',
    );
    assert.deepEqual(matching(/pnpm-lock\.yaml$|pnpm-workspace\.yaml$/), [], "pnpm's own files");

    // And it does hold what the service runs from, in the workspace layout.
    for (const needed of [
      'workspace/apps/api/src/main.ts',
      'workspace/apps/api/src/migrate.ts',
      'workspace/apps/api/src/operator.ts',
      'workspace/apps/api/drizzle/meta/_journal.json',
      'workspace/apps/api/package.json',
      'workspace/packages/contract/src/index.ts',
      'workspace/packages/i18n/src/index.ts',
    ]) {
      assert.ok(files.includes(needed), `${needed} is missing`);
    }
    assert.deepEqual(
      ours.filter((file) => /^workspace\/(apps|packages)\/[^/]+\/$/.test(file)),
      ['workspace/apps/api/', 'workspace/packages/contract/', 'workspace/packages/i18n/'],
    );
  });

  it('refuses to start with the development sender', () => {
    const { status, output } = dockerRun(
      ...settings,
      '--env',
      'EMAIL_SENDER=development',
      '--env',
      `DATABASE_URL=${databaseUrl}`,
      API_IMAGE,
    );
    assert.equal(status, 1, output);
    assert.match(output, /The API cannot start/);
    assert.match(output, /EMAIL_SENDER must not be "development"/);
    assert.doesNotMatch(output, /listening/);
  });

  it('refuses to start with no sender at all', () => {
    const { status, output } = dockerRun(
      ...settings,
      '--env',
      'EMAIL_SENDER=',
      '--env',
      `DATABASE_URL=${databaseUrl}`,
      API_IMAGE,
    );
    assert.equal(status, 1, output);
    assert.match(output, /EMAIL_SENDER/);
  });

  // A deployment runs under a name of its own. The image can only run as a
  // deployment (the development sender is refused in it, above), so it can
  // never send email under the name in the message catalogue.
  it('refuses to start without a product name, naming the setting', () => {
    const without = { ...deployedSettings };
    delete without.PRODUCT_NAME;
    for (const nothing of [[], ['--env', 'PRODUCT_NAME='], ['--env', 'PRODUCT_NAME=   ']]) {
      const { status, output } = dockerRun(
        ...environmentOf({
          ...without,
          SIGN_IN_CODE_KEY: randomBytes(48).toString('base64url'),
          RESEND_API_KEY: `re_${randomBytes(18).toString('hex')}`,
        }),
        ...nothing,
        '--env',
        `DATABASE_URL=${databaseUrl}`,
        API_IMAGE,
      );
      assert.equal(status, 1, output);
      assert.match(output, /The API cannot start/);
      assert.match(output, /- PRODUCT_NAME is required when EMAIL_SENDER is not "development"/);
      assert.doesNotMatch(output, /listening/);
      assert.doesNotMatch(output, theCatalogueName);
    }
  });

  it('refuses to start under the name in the message catalogue, in any letter case, naming the setting and not the name', () => {
    for (const name of [
      CATALOGUE_NAME,
      CATALOGUE_NAME.toLowerCase(),
      CATALOGUE_NAME.toUpperCase(),
      `${CATALOGUE_NAME} Club`,
    ]) {
      const { status, output } = dockerRun(
        ...settings,
        '--env',
        `PRODUCT_NAME=${name}`,
        '--env',
        `DATABASE_URL=${databaseUrl}`,
        API_IMAGE,
      );
      assert.equal(status, 1, output);
      assert.match(output, /- PRODUCT_NAME must not be, or contain as a word, the name in/);
      assert.doesNotMatch(output, /listening/);
      assert.doesNotMatch(output, theCatalogueName);
      assert.doesNotMatch(output, /Club/);
    }
  });

  it('refuses to start under a name that could not be written before an address, without repeating it', () => {
    for (const name of ['Pilot, Name', 'Pilot <x@example.com>', 'Pilot_Name', 'P'.repeat(31)]) {
      const { status, output } = dockerRun(
        ...settings,
        '--env',
        `PRODUCT_NAME=${name}`,
        '--env',
        `DATABASE_URL=${databaseUrl}`,
        API_IMAGE,
      );
      assert.equal(status, 1, output);
      assert.match(output, /- PRODUCT_NAME may hold only unaccented letters and digits/);
      assert.doesNotMatch(output, /listening/);
      assert.ok(!output.includes(name), 'the refusal repeats the name');
    }
  });

  it('refuses to start with the real sender and a database address that skips the certificate check', () => {
    const { status, output } = dockerRun(
      ...settings,
      '--env',
      `DATABASE_URL=${databaseUrl}?sslmode=no-verify`,
      API_IMAGE,
    );
    assert.equal(status, 1, output);
    assert.match(output, /DATABASE_URL must not switch off the check/);
    assert.doesNotMatch(output, new RegExp(DATABASE_PASSWORD));
  });

  it('refuses to start with the real sender and a database address that does not ask for the certificate to be checked', () => {
    for (const address of [databaseUrl, `${databaseUrl}?sslmode=require`]) {
      const { status, output } = dockerRun(
        ...settings,
        '--env',
        `DATABASE_URL=${address}`,
        API_IMAGE,
      );
      assert.equal(status, 1, output);
      assert.match(output, /DATABASE_URL must say sslmode=verify-full/);
      assert.doesNotMatch(output, /listening/);
      assert.doesNotMatch(output, new RegExp(DATABASE_PASSWORD));
    }
  });

  it('applies the migrations as a one-off container that is given only the database address', () => {
    const migrate = () =>
      dockerRun(
        '--network',
        network,
        '--env',
        `DATABASE_URL=${databaseUrl}`,
        API_IMAGE,
        'node',
        'src/migrate.ts',
      );
    const first = migrate();
    assert.equal(first.status, 0, first.output);
    assert.match(first.output, /Migrations are up to date/);
    // Safe to run again.
    assert.equal(migrate().status, 0);
    const tables = docker(
      'exec',
      database,
      'psql',
      '--username',
      'app',
      '--dbname',
      'app_image',
      '--tuples-only',
      '--no-align',
      '--command',
      "select count(*) from information_schema.tables where table_schema = 'public'",
    );
    assert.ok(Number(tables) >= 8, `only ${tables} tables exist`);
  });

  it('fails the migration, with a status that says so, when the database cannot be reached', () => {
    const { status, output } = dockerRun(
      '--network',
      network,
      '--env',
      'DATABASE_URL=postgres://app:local-dev-only@nothing-here.invalid:5432/app_image',
      API_IMAGE,
      'node',
      'src/migrate.ts',
    );
    assert.equal(status, 1, output);
    assert.doesNotMatch(output, /local-dev-only/);
  });

  it('runs each operator command as a one-off container, given only what that command needs', () => {
    const only = (variables) => ['--network', network, ...environmentOf(variables)];
    const operator = (...command) => [API_IMAGE, 'node', 'src/operator.ts', ...command];

    // Creating an invitation needs the database and the address links start
    // with. The documents are drafts, so it is made only for the founder:
    // with nobody to ask, it is refused without --founder-only (task 5.2).
    const invitationSettings = only({
      DATABASE_URL: databaseUrl,
      MEMBER_APP_URL: `https://${MEMBER}`,
    });
    const refused = dockerRun(
      ...invitationSettings,
      ...operator('invite:create', '--count', '1', '--label', 'image-test'),
    );
    assert.equal(refused.status, 1, refused.output);
    assert.match(refused.output, /only the founder may use an invitation now/);
    assert.doesNotMatch(refused.output, /^Code: /m);
    const created = dockerRun(
      ...invitationSettings,
      ...operator('invite:create', '--count', '1', '--label', 'image-test', '--founder-only'),
    );
    assert.equal(created.status, 0, created.output);
    const code = /^Code: (\S+)$/m.exec(created.output)?.[1];
    assert.ok(code, 'invite:create printed no code');
    assert.match(created.output, new RegExp(`^Link: https://${MEMBER}/invitation#`, 'm'));

    // The others need the database alone, and read what they act on from
    // standard input, so that it is never on a command line.
    const database = only({ DATABASE_URL: databaseUrl });
    const revoked = dockerRunWithInput(code, ...database, ...operator('invite:revoke'));
    assert.equal(revoked.status, 0, revoked.output);
    assert.ok(!revoked.output.includes(code), 'invite:revoke repeated the code');

    const asArgument = dockerRun(...database, ...operator('invite:revoke', code));
    assert.equal(asArgument.status, 1, 'a code given as an argument was accepted');

    for (const command of [
      'account:suspend',
      'account:restore',
      'account:end-sessions',
      'account:delete',
    ]) {
      // Nobody has this address, so the command finds nothing to act on: it
      // ran, reached the database, and says so without repeating the address.
      const { status, output } = dockerRunWithInput(
        'nobody@example.com',
        ...database,
        ...operator(command),
      );
      assert.equal(status, 1, `${command}: ${output}`);
      assert.match(output, /No account has that email address/, command);
      assert.doesNotMatch(output, /nobody@example\.com/, command);
    }

    const purged = dockerRun(...database, ...operator('data:purge'));
    assert.equal(purged.status, 0, purged.output);

    // The profile commands need the database and the wording of their email
    // (add-member-profiles, task 2.6), and no secret.
    const worded = only({
      DATABASE_URL: databaseUrl,
      CONTACT_EMAIL: 'help@example.com',
      CONTACT_REPLY_DAYS: '2',
      PRODUCT_NAME: 'Pilot Name',
    });
    for (const [command, ...options] of [
      ['profile:hide', '--reason', 'under-review'],
      ['profile:show'],
      ['profile:remove', '--reason', 'about-someone-else'],
      ['profile:delete'],
    ]) {
      const { status, output } = dockerRunWithInput(
        'nobody@example.com',
        ...worded,
        ...operator(command, ...options, '--confirmed'),
      );
      assert.equal(status, 1, `${command}: ${output}`);
      assert.match(output, /No profile was found for that address/, command);
      assert.doesNotMatch(output, /nobody@example\.com/, command);
    }
    const cleared = dockerRun(...database, ...operator('profiles:clear-agreements', '--confirmed'));
    assert.equal(cleared.status, 0, cleared.output);
    assert.match(cleared.output, /^Profile agreements cleared: \d+\.$/m);
  });

  it('starts with the real sender on every address of its container, answers the health routes, and stops within a second of SIGTERM when idle', async () => {
    const name = `${run}-api`;
    start(
      name,
      ...settings,
      '--env',
      `DATABASE_URL=${checkedDatabase.checkedUrl}`,
      ...checkedDatabase.authority,
      API_IMAGE,
    );
    await until('the API to listen', () => logsOf(name).includes('"event":"listening"'));

    // Asked from another container, as the web server will.
    const ask = (route) =>
      dockerRun(
        '--network',
        network,
        API_IMAGE,
        'node',
        '--input-type=module',
        '--eval',
        `const answer = await fetch('http://${name}:3001${route}'); console.log(answer.status, await answer.text());`,
      ).output.trim();
    assert.equal(ask('/v1/health'), '200 {"status":"ok"}');
    assert.match(ask('/v1/health/ready'), /^200 \{"status":"ready"/);
    // The first process is Node itself, not a shell that would swallow the signal.
    assert.equal(
      docker('exec', name, 'sh', '-c', 'tr "\\0" " " < /proc/1/cmdline').trim(),
      'node src/main.ts',
    );

    const asked = Date.now();
    docker('kill', '--signal', 'SIGTERM', name);
    docker('wait', name);
    const state = JSON.parse(docker('inspect', '--format', '{{json .State}}', name));
    const took = new Date(state.FinishedAt).getTime() - asked;
    assert.equal(state.ExitCode, 0, logsOf(name));
    assert.ok(took < 1000, `stopping took ${took} ms`);
    assert.match(logsOf(name), /"event":"stopping","signal":"SIGTERM"/);
    remove(name);
  });
});

// ---------------------------------------------------------------------------
describe('the web image', () => {
  const web = `${run}-web`;
  const stub = `${run}-stub`;
  const data = `${run}-caddy-data`;
  const authority = path.join(scratch, 'caddy-root.crt');
  let webAddress = '';

  function startWeb() {
    start(web, '--volume', `${data}:/data`, WEB_IMAGE);
  }
  function startStub() {
    start(
      stub,
      '--network-alias',
      'api',
      '--volume',
      `${path.join(import.meta.dirname, 'stub-api.mjs')}:/stub-api.mjs:ro`,
      API_IMAGE,
      'node',
      '/stub-api.mjs',
    );
  }
  const stubIsUp = () => logsOf(stub).includes('The stub API is listening.');

  /** The curl arguments that send a request for a name to the web server's container. */
  function curlArguments(url, extra) {
    const { hostname } = new URL(url);
    return [
      '--silent',
      '--show-error',
      '--noproxy',
      '*',
      '--max-time',
      '30',
      '--cacert',
      authority,
      '--resolve',
      `${hostname}:443:${webAddress}`,
      '--resolve',
      `${hostname}:80:${webAddress}`,
      '--dump-header',
      '-',
      '--output',
      path.join(scratch, 'body'),
      '--write-out',
      '\n%{http_code} %{time_total} %{http_version}',
      ...extra,
      url,
    ];
  }

  function parse(stdout) {
    const lines = stdout.replaceAll('\r', '').split('\n');
    const [status, seconds, version] = (lines.pop() ?? '').split(' ');
    const headers = {};
    for (const line of lines.slice(1)) {
      const at = line.indexOf(':');
      if (at === -1) continue;
      const name = line.slice(0, at).toLowerCase();
      // Kept as a list, so that a header sent twice is seen as two.
      (headers[name] ??= []).push(line.slice(at + 1).trim());
    }
    return {
      status: Number(status),
      seconds: Number(seconds),
      version,
      headers,
      header: (name) => headers[name]?.join(', '),
      body: readFileSync(path.join(scratch, 'body')),
      get text() {
        return this.body.toString('utf8');
      },
      get json() {
        return JSON.parse(this.text);
      },
    };
  }

  /** One request. Returns the status, the headers and the body. */
  function get(url, ...extra) {
    const result = spawnSync('curl', curlArguments(url, extra), { encoding: 'utf8' });
    assert.equal(result.status, 0, `curl ${url}: ${result.stderr}`);
    return parse(result.stdout);
  }

  /** The same request, without waiting for it: for a request that is held. */
  function getLater(url, ...extra) {
    return new Promise((resolve, reject) => {
      const child = spawn('curl', curlArguments(url, extra), { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      child.stdout.on('data', (chunk) => (stdout += chunk));
      child.on('error', reject);
      child.on('close', () => resolve(parse(stdout)));
    });
  }

  /** What the stub says it received, as lower-case header names to lists of values. */
  function received(answer) {
    const { rawHeaders, ...rest } = answer.json;
    const headers = {};
    for (let index = 0; index < rawHeaders.length; index += 2) {
      (headers[rawHeaders[index].toLowerCase()] ??= []).push(rawHeaders[index + 1]);
    }
    return { ...rest, headers };
  }

  const everywhere = (answer, where) => {
    assert.deepEqual(answer.headers['strict-transport-security'], ['max-age=86400'], where);
    assert.deepEqual(answer.headers['x-content-type-options'], ['nosniff'], where);
    assert.deepEqual(answer.headers['x-robots-tag'], ['noindex, nofollow'], where);
  };
  const memberAppHeaders = (answer, where) => {
    everywhere(answer, where);
    assert.match(answer.header('content-security-policy') ?? '', MEMBER_POLICY, where);
    assert.equal(answer.header('x-frame-options'), 'DENY', where);
    assert.equal(answer.header('referrer-policy'), 'no-referrer', where);
    assert.equal(
      answer.header('permissions-policy'),
      'camera=(), microphone=(), geolocation=(), payment=()',
      where,
    );
    assert.equal(answer.header('cross-origin-opener-policy'), 'same-origin', where);
    assert.equal(answer.header('cross-origin-resource-policy'), 'same-origin', where);
  };
  const apiHeaders = (answer, where) => {
    everywhere(answer, where);
    // The page protections are for pages; the API's answers do not carry them.
    assert.equal(answer.header('content-security-policy'), undefined, where);
  };

  before(async () => {
    volumes.add(data);
    docker('volume', 'create', data);
    startStub();
    startWeb();
    webAddress = addressOf(web);
    await until(
      'the web server to make its certificates',
      () =>
        spawnSync('docker', [
          'exec',
          web,
          'test',
          '-s',
          `/data/caddy/certificates/local/${MEMBER}/${MEMBER}.crt`,
        ]).status === 0,
    );
    writeFileSync(
      authority,
      docker('exec', web, 'cat', '/data/caddy/pki/authorities/local/root.crt'),
    );
    await until('the stub API', stubIsUp);
  });

  describe('as an image', () => {
    it('runs as a user of its own, on files it cannot change', () => {
      assert.equal(docker('image', 'inspect', '--format', '{{.Config.User}}', WEB_IMAGE), 'caddy');
      const said = docker(
        'exec',
        web,
        'sh',
        '-c',
        'id -u; touch /srv/member/index.html /etc/caddy/Caddyfile 2>&1 || echo cannot-write',
      );
      assert.match(said, /^1000\n/);
      assert.match(said, /cannot-write/);
    });

    it('is built for one domain, which is the one its member app calls', () => {
      const env = JSON.parse(
        docker('image', 'inspect', '--format', '{{json .Config.Env}}', WEB_IMAGE),
      );
      assert.ok(
        env.includes('DOMAIN=localhost'),
        'this test needs an image built with DOMAIN=localhost',
      );
      const scripts = docker(
        'exec',
        web,
        'sh',
        '-c',
        `grep -rlF 'https://${MEMBER}' /srv/member/_expo | wc -l`,
      );
      assert.ok(
        Number(scripts) >= 1,
        'no script of the member app holds the configured API address',
      );
    });

    it('is built under one name, which its pages show and which it hands the API', () => {
      const handed = dockerRun(
        '--entrypoint',
        'cat',
        WEB_IMAGE,
        '/etc/deployment/api-settings.env',
      ).output;
      assert.match(
        handed,
        new RegExp(`^PRODUCT_NAME=${PRODUCT_NAME}$`, 'm'),
        'this test needs an image built with --build-arg "PRODUCT_NAME=Pilot Name"',
      );
      // Every page of both exports, as a person reads it: the name it was
      // built under is there, and the name in the message catalogue is not.
      const pages = docker('exec', web, 'sh', '-c', 'find /srv -name "*.html"').split('\n');
      assert.ok(pages.length >= 7, pages.join(' '));
      for (const page of pages) {
        const text = readableTextOf(docker('exec', web, 'cat', page));
        assert.doesNotMatch(text, theCatalogueName, page);
        assert.ok(text.includes(PRODUCT_NAME), `${page} does not say the name`);
      }
      // The public site is rendered when the image is built and carries no
      // catalogue: nothing in it holds the catalogue's name at all.
      const inTheSite = docker(
        'exec',
        web,
        'sh',
        '-c',
        `grep -rliw '${CATALOGUE_NAME}' /srv/site | wc -l`,
      );
      assert.equal(inTheSite, '0');
      // The name is not in the image's own description, which a registry shows.
      const described = docker('image', 'inspect', '--format', '{{json .Config}}', WEB_IMAGE);
      assert.ok(!described.includes(PRODUCT_NAME), "the image's description holds the name");
    });

    it('is built with the name of the person who runs the service, which the member app holds and the API is not handed', () => {
      // Compiled into the member app's scripts, where the sign-up screen reads
      // it. The name is handed to the shell as an argument, never written
      // into the command, so that an apostrophe in it cannot end a quotation.
      const filesHolding = (text, directory) =>
        Number(
          docker('exec', web, 'sh', '-c', 'grep -rlF -- "$1" "$2" | wc -l', 'sh', text, directory),
        );
      assert.ok(
        filesHolding(RESPONSIBLE_PERSON_NAME, '/srv/member/_expo') >= 1,
        'this test needs an image built with --build-arg "RESPONSIBLE_PERSON_NAME=Asha Example Person"',
      );
      // Not among what the image hands the API: neither the name nor the city.
      const handed = dockerRun(
        '--entrypoint',
        'cat',
        WEB_IMAGE,
        '/etc/deployment/api-settings.env',
      ).output;
      assert.doesNotMatch(handed, /RESPONSIBLE_PERSON/);
      assert.ok(!handed.includes(RESPONSIBLE_PERSON_NAME));
      assert.ok(!handed.includes(RESPONSIBLE_PERSON_CITY));
      // And in the image's own description, which a registry shows, there is neither.
      const described = docker('image', 'inspect', '--format', '{{json .Config}}', WEB_IMAGE);
      assert.ok(!described.includes(RESPONSIBLE_PERSON_NAME));
      assert.ok(!described.includes(RESPONSIBLE_PERSON_CITY));
      const history = docker(
        'image',
        'history',
        '--no-trunc',
        '--format',
        '{{.CreatedBy}}',
        WEB_IMAGE,
      );
      assert.ok(!history.includes(RESPONSIBLE_PERSON_NAME), "the image's history holds the name");
      assert.ok(!history.includes(RESPONSIBLE_PERSON_CITY), "the image's history holds the city");
    });

    // The member app links to the terms and the privacy notice and does not
    // carry their text: the export step refuses one that does. Seen here on
    // the image itself, with one sentence of each document.
    it('holds no sentence of the terms or of the privacy notice in the member app', () => {
      const count = (command) => Number(docker('exec', web, 'sh', '-c', `${command} | wc -l`));
      for (const key of ['site.privacy.inShort.kept', 'site.terms.promises.plain']) {
        const sentence = documentsEn[key].split('. ')[0];
        assert.ok(sentence.length > 30 && !/['"{]/.test(sentence), key);
        assert.equal(count(`grep -rlF '${sentence}' /srv/member`), 0, key);
      }
      // A sentence the app does show is found the same way, so the search works.
      const shown = en['member.signUp.notice.collected'].split('. ')[0];
      assert.ok(count(`grep -rlF '${shown}' /srv/member`) >= 1);
    });

    it('holds no address of a development machine, no robots.txt and no hidden surprise', () => {
      const count = (command) => Number(docker('exec', web, 'sh', '-c', `${command} | wc -l`));
      assert.equal(
        count(
          "grep -rlE '(^|[^A-Za-z0-9.-])(localhost|127\\.0\\.0\\.1|10\\.0\\.2\\.2):[0-9]+' /srv",
        ),
        0,
      );
      assert.equal(count('find /srv -name robots.txt'), 0);
      assert.equal(count('find /srv -name "*.env" -o -name ".env*" -o -name "*.map"'), 0);
    });

    it('carries no certificate or key of its own: they are made where it runs', () => {
      const { output } = dockerRun(
        '--entrypoint',
        'sh',
        WEB_IMAGE,
        '-c',
        'find /data /config /tmp -type f | wc -l',
      );
      assert.equal(output.trim(), '0');
    });

    it('is the official web server with nothing built in', () => {
      const { output } = dockerRun(WEB_IMAGE, 'caddy', 'list-modules', '--versions');
      assert.match(output, /Standard modules: \d+/);
      // A plugin would be listed under one of these headings.
      assert.doesNotMatch(output, /Non-standard modules|Unknown modules/);
    });

    it('holds a configuration that is written the way `caddy fmt` writes it', () => {
      const { status, output } = dockerRun(
        WEB_IMAGE,
        'caddy',
        'fmt',
        '--diff',
        '/etc/caddy/Caddyfile',
      );
      assert.equal(status, 0, `Run "caddy fmt --overwrite" on deploy/Caddyfile.\n${output}`);
    });

    it('does not start without a domain', () => {
      const { status, output } = dockerRun('--env', 'DOMAIN=', WEB_IMAGE);
      assert.notEqual(status, 0, output);
    });
  });

  describe('the member app', () => {
    it('answers each screen address directly, as a page that is fetched fresh every time', () => {
      for (const address of ['/', '/invitation', '/account', '/delete-account']) {
        const answer = get(`https://${MEMBER}${address}`);
        assert.equal(answer.status, 200, address);
        assert.equal(answer.header('content-type'), 'text/html; charset=utf-8', address);
        assert.equal(answer.header('cache-control'), 'no-cache', address);
        assert.match(answer.text, /^<!DOCTYPE html>/, address);
        memberAppHeaders(answer, address);
      }
      // Four different screens, not one page four times.
      const pages = ['/', '/invitation', '/account', '/delete-account'].map(
        (address) => get(`https://${MEMBER}${address}`).text,
      );
      assert.equal(new Set(pages).size, 4);
    });

    it("answers every profile's address with the export's one profile page, which holds no profile, and the members list with its page (decision 11)", () => {
      // The pages as the export wrote them.
      const profilePage = { text: docker('exec', web, 'cat', '/srv/member/members/[id].html') };
      const list = { text: docker('exec', web, 'cat', '/srv/member/members/index.html') };
      assert.notEqual(profilePage.text, list.text);
      for (const address of [
        '/members/4f1c2b9e-0000-4000-8000-00000000000a',
        '/members/00000000-0000-4000-8000-000000000000',
        '/members/not-an-id',
      ]) {
        const answer = get(`https://${MEMBER}${address}`);
        assert.equal(answer.status, 200, address);
        assert.equal(answer.text.trim(), profilePage.text, address);
        assert.equal(answer.header('content-type'), 'text/html; charset=utf-8', address);
        assert.equal(answer.header('cache-control'), 'no-cache', address);
        memberAppHeaders(answer, address);
      }
      for (const address of ['/members', '/members/']) {
        const answer = get(`https://${MEMBER}${address}`);
        assert.equal(answer.status, 200, address);
        assert.equal(answer.text.trim(), list.text, address);
        assert.equal(answer.header('cache-control'), 'no-cache', address);
      }
      // Nothing more deeply nested, and nothing with a dot, is a profile.
      for (const address of ['/members/a/b', '/members/x.json']) {
        assert.equal(get(`https://${MEMBER}${address}`).status, 404, address);
      }
      // No page carries a preview's tags: a shared link shows only the name.
      assert.doesNotMatch(profilePage.text, /og:|twitter:|<meta name="description"/);
    });

    it('answers an encoded slash or a dot-segment after /members/ with no profile page and no file outside the export (the security review of task 2.7)', () => {
      const page = (file) => docker('exec', web, 'cat', `/srv/member/${file}`).trim();
      const profilePage = page('members/[id].html');
      // The pages such an address may meet, all of the export: Caddy decodes
      // the path and resolves its dots within the export, so `%2e%2e` is the
      // front door's page and the others are not found.
      const allowed = new Map([
        [page('index.html'), 200],
        [page('+not-found.html'), 404],
      ]);
      const passwd = docker('exec', web, 'cat', '/etc/passwd').split('\n')[0];
      for (const address of [
        '/members/a%2Fb',
        '/members/%2e%2e',
        '/members/..%2f..%2fetc%2fpasswd',
      ]) {
        // As sent: curl would otherwise resolve the dots itself.
        const answer = get(`https://${MEMBER}${address}`, '--path-as-is');
        const text = answer.text.trim();
        assert.notEqual(text, profilePage, address);
        assert.equal(answer.status, allowed.get(text), `${address}: ${String(answer.status)}`);
        assert.ok(!answer.text.includes(passwd), address);
        assert.doesNotMatch(answer.text, /root:[^:]*:0:0:/, address);
      }
    });

    it('answers an address that is no screen with its own not-found page and status 404', () => {
      const notFound = get(`https://${MEMBER}/+not-found.html`);
      assert.equal(notFound.status, 200);
      for (const address of [
        '/no-such-screen',
        '/invitation/',
        '/account/extra',
        '/_expo/',
        '/assets/',
        '/_expo/.routes.json',
        '/v1x',
      ]) {
        const answer = get(`https://${MEMBER}${address}`);
        assert.equal(answer.status, 404, address);
        assert.equal(answer.text, notFound.text, address);
        assert.equal(answer.header('cache-control'), 'no-cache', address);
        memberAppHeaders(answer, address);
      }
    });

    it('sends a script named by its content as long-lived, and compressed', () => {
      const address = /\/_expo\/static\/js\/web\/entry-[0-9a-f]+\.js/.exec(
        get(`https://${MEMBER}/`).text,
      )?.[0];
      assert.ok(address, 'the first page names no entry script');

      const plain = get(`https://${MEMBER}${address}`);
      assert.equal(plain.status, 200);
      assert.equal(plain.header('cache-control'), LONG_LIVED);
      assert.match(plain.header('content-type') ?? '', /javascript/);
      assert.equal(plain.header('content-encoding'), undefined);
      memberAppHeaders(plain, 'a script');

      for (const encoding of ['gzip', 'zstd']) {
        const compressed = get(
          `https://${MEMBER}${address}`,
          '--header',
          `Accept-Encoding: ${encoding}`,
        );
        assert.equal(compressed.header('content-encoding'), encoding);
        assert.equal(compressed.header('cache-control'), LONG_LIVED);
        assert.ok(compressed.body.length < plain.body.length / 2, `${encoding} saved too little`);
      }
      // A browser offers both; pages are compressed as well.
      assert.match(
        get(`https://${MEMBER}/`, '--header', 'Accept-Encoding: gzip, deflate, br, zstd').header(
          'content-encoding',
        ) ?? '',
        /^(zstd|gzip)$/,
      );
    });

    it('answers a missing script with 404, and does not tell the browser to keep that', () => {
      const answer = get(
        `https://${MEMBER}/_expo/static/js/web/entry-00000000000000000000000000000000.js`,
      );
      assert.equal(answer.status, 404);
      assert.equal(answer.header('cache-control'), 'no-cache');
      memberAppHeaders(answer, 'a missing script');
    });

    it('is served over HTTP/2, and does not offer HTTP/3', () => {
      const answer = get(`https://${MEMBER}/`);
      assert.equal(answer.version, '2');
      assert.equal(answer.header('alt-svc'), undefined);
    });
  });

  describe("the API, under /v1 on the member app's name", () => {
    it('gets every address under /v1, whether or not it is a route, and never answers with a page', () => {
      for (const address of ['/v1', '/v1/health', '/v1/some/deep/address?with=query']) {
        const answer = get(`https://${MEMBER}${address}`);
        assert.equal(answer.status, 200, address);
        assert.equal(answer.header('content-type'), 'application/json', address);
        assert.equal(received(answer).url, address);
      }
      const missing = get(`https://${MEMBER}/v1/missing`);
      assert.equal(missing.status, 404);
      assert.equal(missing.header('content-type'), 'application/json');
      assert.equal(missing.json.stub, true);
    });

    it("carries the headers for an API answer, on a success and on an error, without touching the API's own", () => {
      for (const address of ['/v1/health', '/v1/missing']) {
        const answer = get(`https://${MEMBER}${address}`);
        apiHeaders(answer, address);
        assert.deepEqual(answer.headers['cache-control'], ['no-store'], address);
      }
      // An API that sends these headers itself does not make the browser get them twice.
      apiHeaders(get(`https://${MEMBER}/v1/health?own=1`), 'an answer with headers of its own');
    });

    it('passes a body through, for DELETE as for POST, and the cookie', () => {
      for (const method of ['POST', 'DELETE']) {
        const answer = get(
          `https://${MEMBER}/v1/account`,
          '--request',
          method,
          '--header',
          'Content-Type: application/json',
          '--header',
          'Cookie: __Host-session=example',
          '--data',
          '{"code":"123456"}',
        );
        const seen = received(answer);
        assert.equal(seen.method, method);
        assert.equal(seen.body, '{"code":"123456"}');
        assert.deepEqual(seen.headers.cookie, ['__Host-session=example']);
      }
    });

    it("is told the caller's address in one header, from the connection, whatever the caller claims", () => {
      const answer = get(
        `https://${MEMBER}/v1/health`,
        '--header',
        'X-Caller-Address: 198.51.100.1',
        '--header',
        'x-caller-address: 198.51.100.2',
        '--header',
        'X-Forwarded-For: 203.0.113.1, 203.0.113.2',
        '--header',
        'X-Real-IP: 192.0.2.1',
        '--header',
        'Forwarded: for=192.0.2.2',
      );
      const { headers } = received(answer);

      // One value: an address, with no port. Requests here come from this
      // machine's side of the containers' network.
      assert.equal(headers['x-caller-address']?.length, 1);
      const [address] = headers['x-caller-address'];
      assert.match(address, /^\d{1,3}(\.\d{1,3}){3}$/);
      const gateway = docker(
        'network',
        'inspect',
        '--format',
        '{{(index .IPAM.Config 0).Gateway}}',
        network,
      );
      assert.equal(address, gateway);

      // Nothing the caller claimed reaches the API, under any name.
      for (const name of ['x-forwarded-for', 'x-real-ip', 'forwarded']) {
        assert.equal(headers[name], undefined, name);
      }
      assert.doesNotMatch(JSON.stringify(headers), /198\.51\.100|203\.0\.113|192\.0\.2/);
    });
  });

  describe('the public site and the other names', () => {
    it('serves the public site on the bare domain, with its own smaller set of headers', () => {
      const page = get(`https://${SITE}/`);
      assert.equal(page.status, 200);
      assert.equal(page.header('content-type'), 'text/html; charset=utf-8');
      assert.equal(page.header('cache-control'), 'no-cache');
      assert.equal(page.header('content-security-policy'), SITE_POLICY);
      everywhere(page, 'the landing page');
      assert.notEqual(page.text, get(`https://${MEMBER}/`).text);

      const address = /\/_next\/static\/[^"']+\.js/.exec(page.text)?.[0];
      assert.ok(address, 'the landing page names no script');
      const script = get(`https://${SITE}${address}`, '--header', 'Accept-Encoding: gzip');
      assert.equal(script.status, 200);
      assert.equal(script.header('cache-control'), LONG_LIVED);
      assert.equal(script.header('content-encoding'), 'gzip');
      everywhere(script, 'a script of the site');
    });

    it('answers an unknown address of the site with its not-found page, and a missing script plainly', () => {
      const notFound = get(`https://${SITE}/404.html`);
      for (const address of ['/no-such-page', '/_next/static/chunks/missing.js']) {
        const answer = get(`https://${SITE}${address}`);
        assert.equal(answer.status, 404, address);
        assert.equal(answer.text, notFound.text, address);
        assert.equal(answer.header('cache-control'), 'no-cache', address);
        everywhere(answer, address);
      }
    });

    // Task 4.2 of add-terms-and-privacy-notice: the two documents are pages
    // of the site, served with the site's headers, closed to search engines,
    // and in this image, which is built for checks, shown as drafts with the
    // made-up details it was built with.
    it('serves the terms and the privacy notice with the same headers, as drafts that say who is responsible', () => {
      for (const address of ['/terms', '/privacy']) {
        const page = get(`https://${SITE}${address}`);
        assert.equal(page.status, 200, address);
        assert.equal(page.header('content-type'), 'text/html; charset=utf-8', address);
        assert.equal(page.header('cache-control'), 'no-cache', address);
        assert.equal(page.header('content-security-policy'), SITE_POLICY, address);
        assert.equal(page.header('set-cookie'), undefined, address);
        everywhere(page, address);
        assert.match(page.text, /<meta name="robots" content="noindex, nofollow"\/>/, address);

        const text = readableTextOf(page.text);
        assert.ok(text.includes(en['site.document.draft.title']), `${address} is not a draft`);
        assert.ok(text.includes(RESPONSIBLE_PERSON_NAME), `${address} does not name the person`);
        assert.ok(text.includes(RESPONSIBLE_PERSON_CITY), `${address} does not name the city`);
        assert.ok(text.includes(PRODUCT_NAME), `${address} does not say the name`);
        // Nothing on the page loads from anywhere but the site.
        for (const [, source] of page.text.matchAll(/\s(?:src|href)="([^"#]+)"/g)) {
          assert.ok(/^(\/|data:)/.test(source), `${address} loads ${source}`);
        }
      }
      // The landing page links to both.
      const landing = get(`https://${SITE}/`).text;
      assert.match(landing, /href="\/terms"/);
      assert.match(landing, /href="\/privacy"/);
    });

    // Task 6.1 of add-terms-and-privacy-notice: the versions the API is
    // handed are those of the text in this checkout, which nobody typed, and
    // the pages at the two addresses it is handed are that text.
    it('hands the API the versions of the text its pages were built from, their addresses, and a sender whose company the notice names', () => {
      const handed = parseEnv(
        dockerRun('--entrypoint', 'cat', WEB_IMAGE, '/etc/deployment/api-settings.env').output,
      );
      const held = documentVersionVariables();
      for (const [name, version] of Object.entries(held)) {
        assert.equal(
          handed[name],
          version,
          `${name}: this test needs an image built from this checkout, with no DOCUMENT_ build argument`,
        );
      }
      for (const [document, address, versionName, addressName] of [
        ['terms', '/terms', 'DOCUMENT_TERMS_VERSION', 'DOCUMENT_TERMS_URL'],
        [
          'privacyNotice',
          '/privacy',
          'DOCUMENT_PRIVACY_NOTICE_VERSION',
          'DOCUMENT_PRIVACY_NOTICE_URL',
        ],
      ]) {
        assert.equal(handed[addressName], `https://${SITE}${address}`);
        const page = get(`https://${SITE}${address}`);
        assert.equal(page.status, 200, address);
        const meta = metaElementsOf(page.text);
        assert.deepEqual(
          meta.filter(([name]) => name === documentPageMeta.document),
          [[documentPageMeta.document, document]],
          address,
        );
        assert.deepEqual(
          meta.filter(([name]) => name === documentPageMeta.version),
          [[documentPageMeta.version, handed[versionName]]],
          address,
        );
      }
      // The sender the API is handed has a company, which the notice names.
      assert.equal(handed.EMAIL_SENDER, 'resend');
      const company = emailCompanyNameOf(handed.EMAIL_SENDER);
      assert.equal(company, 'Resend');
      assert.match(
        readableTextOf(get(`https://${SITE}/privacy`).text),
        new RegExp(`(?<![A-Za-z0-9])${company}(?![A-Za-z0-9])`),
      );
    });

    it("does not reach the API through the public site's name", () => {
      const answer = get(`https://${SITE}/v1/health`);
      assert.equal(answer.status, 404);
      assert.equal(answer.header('content-type'), 'text/html; charset=utf-8');
      assert.doesNotMatch(answer.text, /"stub"/);
    });

    it('redirects www to the bare domain, keeping the address', () => {
      const answer = get(`https://${WWW}/some/page?with=query`);
      assert.equal(answer.status, 301);
      assert.equal(answer.header('location'), `https://${SITE}/some/page?with=query`);
      everywhere(answer, 'the www redirect');
    });

    it('redirects plain HTTP to HTTPS on every name, sending nothing else', () => {
      for (const name of [MEMBER, SITE, WWW]) {
        const answer = get(
          `http://${name}/invitation?x=1`,
          '--header',
          'Cookie: __Host-session=example',
        );
        assert.equal(answer.status, 308, name);
        assert.equal(answer.header('location'), `https://${name}/invitation?x=1`, name);
        assert.equal(answer.body.length, 0, name);
        assert.equal(answer.header('set-cookie'), undefined, name);
      }
    });

    it('tells search engines to stay away on every kind of answer, and never forbids them to look', () => {
      for (const url of [
        `https://${MEMBER}/`,
        `https://${SITE}/`,
        `https://${SITE}/index.txt`,
        `https://${SITE}/terms`,
        `https://${SITE}/privacy`,
        `https://${SITE}/privacy.txt`,
        `https://${WWW}/`,
        `https://${MEMBER}/v1/health`,
      ]) {
        assert.equal(get(url).header('x-robots-tag'), 'noindex, nofollow', url);
      }
      for (const name of [MEMBER, SITE]) {
        const robots = get(`https://${name}/robots.txt`);
        assert.equal(robots.status, 404, name);
        assert.doesNotMatch(robots.text, /Disallow/i, name);
      }
    });
  });

  // These stop and start the stub, so they come after everything that needs it.
  describe('while the API is away', () => {
    const caller = [
      '--header',
      'Cookie: __Host-session=COOKIE-THAT-MUST-NOT-BE-LOGGED',
      '--header',
      'User-Agent: AgentThatMustNotBeLogged/1.0',
    ];

    it('holds a request, a POST included, and delivers it once when the API is back', async () => {
      for (const [method, wait] of [
        ['GET', 3],
        ['POST', 4],
      ]) {
        remove(stub);
        const held = getLater(
          `https://${MEMBER}/v1/sign-in/codes?address=ADDRESS-THAT-MUST-NOT-BE-LOGGED`,
          ...caller,
          '--request',
          method,
          ...(method === 'POST'
            ? ['--header', 'Content-Type: application/json', '--data', '{"held":true}']
            : []),
        );
        await sleep(wait * 1000);
        startStub();
        const answer = await held;

        assert.equal(answer.status, 200, method);
        assert.ok(
          answer.seconds >= wait - 0.5,
          `${method} was answered after ${answer.seconds} s, before the API was back`,
        );
        assert.equal(received(answer).method, method);
        if (method === 'POST') assert.equal(received(answer).body, '{"held":true}');
        await until('the stub API', stubIsUp);
      }
    });

    it('gives up after about eight seconds, with its own error and the headers that apply to it', () => {
      remove(stub);
      const answer = get(
        `https://${MEMBER}/v1/account?address=ADDRESS-THAT-MUST-NOT-BE-LOGGED`,
        ...caller,
      );

      assert.equal(answer.status, 502);
      assert.ok(answer.seconds >= 7.5 && answer.seconds < 9.9, `gave up after ${answer.seconds} s`);
      assert.equal(answer.body.length, 0);
      apiHeaders(answer, "the web server's own error");
      // The member app itself is still served while the API is away.
      assert.equal(get(`https://${MEMBER}/`).status, 200);
    });

    it('writes nothing about a caller down: no address, cookie, user agent or requested address', async () => {
      // More ways for a request or a connection to go wrong.
      spawnSync('curl', [
        '--silent',
        '--noproxy',
        '*',
        '--max-time',
        '2',
        '--cacert',
        authority,
        '--resolve',
        `${MEMBER}:443:${webAddress}`,
        ...caller,
        `https://${MEMBER}/v1/abandoned?address=ADDRESS-THAT-MUST-NOT-BE-LOGGED`,
      ]);
      spawnSync('curl', [
        '--silent',
        '--noproxy',
        '*',
        '--max-time',
        '5',
        '--resolve',
        `${MEMBER}:443:${webAddress}`,
        ...caller,
        `https://${MEMBER}/`,
      ]);
      spawnSync('curl', [
        '--silent',
        '--noproxy',
        '*',
        '--max-time',
        '5',
        '--insecure',
        '--resolve',
        `unknown.localhost:443:${webAddress}`,
        'https://unknown.localhost/',
      ]);
      spawnSync('curl', [
        '--silent',
        '--noproxy',
        '*',
        '--max-time',
        '5',
        '--header',
        'Host:',
        `http://${webAddress}/`,
      ]);
      // The two calls that the part of Caddy which obtains certificates
      // answers itself, and writes down under loggers that are not left out.
      // Anybody can make them. A connection that offers the certificate
      // authority's own protocol on port 443:
      await new Promise((resolve) => {
        const socket = tls.connect({
          host: webAddress,
          port: 443,
          servername: MEMBER,
          ALPNProtocols: ['acme-tls/1'],
          ca: readFileSync(authority),
        });
        socket.setTimeout(5000, () => socket.destroy());
        socket.on('secureConnect', () => socket.destroy());
        socket.on('error', () => {});
        socket.on('close', resolve);
      });
      // And a request, over plain HTTP, for an address the authority would ask for:
      spawnSync('curl', [
        '--silent',
        '--noproxy',
        '*',
        '--max-time',
        '5',
        '--output',
        '/dev/null',
        '--resolve',
        `${MEMBER}:80:${webAddress}`,
        ...caller,
        `http://${MEMBER}/.well-known/acme-challenge/ADDRESS-THAT-MUST-NOT-BE-LOGGED`,
      ]);
      // Long enough for the abandoned request to be given up on.
      await sleep(9000);

      const log = logsOf(web);
      assert.ok(
        log.split('\n').length > 5,
        'the web server wrote almost nothing: is this its log?',
      );
      const gateway = docker(
        'network',
        'inspect',
        '--format',
        '{{(index .IPAM.Config 0).Gateway}}',
        network,
      );
      for (const forbidden of [
        gateway,
        'MUST-NOT-BE-LOGGED',
        'MustNotBeLogged',
        '__Host-session',
        'curl/',
        '/v1/',
        'acme-challenge',
        '"remote"',
        'remote_addr',
        'remote_ip',
        'remote_port',
        'client_ip',
        'user_agent',
        '"uri"',
        '"request"',
        'User-Agent',
        'Cookie',
      ]) {
        assert.ok(!log.includes(forbidden), `the web server's log holds "${forbidden}"`);
      }
      // What it does write is start-up and certificates.
      assert.match(log, /"logger":"tls\.obtain"/);
      // The connection that offered the authority's protocol was written
      // down, so the search above looked at a line about a caller: it holds
      // the name that was asked for, and not who asked. (The request over
      // plain HTTP is only written down by a server that is waiting for a
      // public authority, which this one, with ".localhost" names, is not.)
      const challenge = log.split('\n').find((line) => line.includes('"msg":"tls-alpn challenge"'));
      assert.ok(challenge, 'the connection offering acme-tls/1 was not written down at all');
      assert.deepEqual(Object.keys(JSON.parse(challenge)).sort(), [
        'error',
        'level',
        'logger',
        'msg',
        'server_name',
        'ts',
      ]);
    });
  });

  describe('across a deploy', () => {
    it('keeps its certificates when the container is replaced', async () => {
      const fingerprint = () =>
        docker('exec', web, 'sha256sum', `/data/caddy/certificates/local/${MEMBER}/${MEMBER}.crt`);
      const before = fingerprint();
      remove(web);
      startWeb();
      webAddress = addressOf(web);
      await until(
        'the new web server to answer',
        () =>
          spawnSync('curl', [
            '--silent',
            '--noproxy',
            '*',
            '--max-time',
            '2',
            '--cacert',
            authority,
            '--resolve',
            `${MEMBER}:443:${webAddress}`,
            '--output',
            '/dev/null',
            `https://${MEMBER}/`,
          ]).status === 0,
      );

      assert.equal(fingerprint(), before);
      assert.doesNotMatch(logsOf(web), /certificate obtained successfully/);
      // The authority the first container made is still the one that signs.
      assert.equal(get(`https://${MEMBER}/`).status, 200);
    });
  });
});

// ---------------------------------------------------------------------------
describe('the two images together', () => {
  const web = `${run}-web-with-api`;
  const api = `${run}-real-api`;
  const database = `${run}-postgres-together`;
  const data = `${run}-caddy-data-together`;
  const authority = path.join(scratch, 'caddy-root-together.crt');
  const client = ['--header', 'X-Client-Platform: web', '--header', 'X-Client-Version: 1.0.0'];
  let webAddress = '';

  /** One request to the member app's name. Returns the status, the headers and the body. */
  function get(address, ...extra) {
    const result = spawnSync(
      'curl',
      [
        '--silent',
        '--show-error',
        '--noproxy',
        '*',
        '--max-time',
        '30',
        '--cacert',
        authority,
        '--resolve',
        `${MEMBER}:443:${webAddress}`,
        '--include',
        ...extra,
        `https://${MEMBER}${address}`,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0, `curl ${address}: ${result.stderr}`);
    const [head, ...rest] = result.stdout.replaceAll('\r', '').split('\n\n');
    const header = (name) =>
      head
        .split('\n')
        .filter((line) => line.toLowerCase().startsWith(`${name}:`))
        .map((line) => line.slice(name.length + 1).trim());
    return { status: Number(head.split(' ')[1]), header, text: rest.join('\n\n') };
  }

  before(async () => {
    const {
      url: databaseUrl,
      checkedUrl,
      authority: databaseAuthority,
    } = await startDatabase(database);
    const migrated = dockerRun(
      '--network',
      network,
      '--env',
      `DATABASE_URL=${databaseUrl}`,
      API_IMAGE,
      'node',
      'src/migrate.ts',
    );
    assert.equal(migrated.status, 0, migrated.output);

    // The API under the name the web server looks for, publishing no port.
    start(
      api,
      '--network-alias',
      'api',
      ...databaseAuthority,
      ...environmentOf({
        ...deployedSettings,
        DATABASE_URL: checkedUrl,
        SIGN_IN_CODE_KEY: randomBytes(48).toString('base64url'),
        RESEND_API_KEY: [
          're',
          randomBytes(6).toString('hex'),
          randomBytes(12).toString('hex'),
        ].join('_'),
      }),
      API_IMAGE,
    );
    volumes.add(data);
    docker('volume', 'create', data);
    start(web, '--volume', `${data}:/data`, WEB_IMAGE);
    webAddress = addressOf(web);
    await until(
      'the web server to make its certificates',
      () =>
        spawnSync('docker', [
          'exec',
          web,
          'test',
          '-s',
          `/data/caddy/certificates/local/${MEMBER}/${MEMBER}.crt`,
        ]).status === 0,
    );
    writeFileSync(
      authority,
      docker('exec', web, 'cat', '/data/caddy/pki/authorities/local/root.crt'),
    );
    await until('the API to listen', () => logsOf(api).includes('"event":"listening"'));
  });

  it('answer the health routes through the web server, with the headers for an API answer', () => {
    const health = get('/v1/health');
    assert.equal(health.status, 200);
    assert.equal(health.text, '{"status":"ok"}');
    assert.deepEqual(health.header('strict-transport-security'), ['max-age=86400']);
    assert.deepEqual(health.header('x-content-type-options'), ['nosniff']);
    assert.deepEqual(health.header('x-robots-tag'), ['noindex, nofollow']);
    assert.match(get('/v1/health/ready').text, /^\{"status":"ready"/);
  });

  it("answer an unknown address under /v1 with the API's own error in JSON, never a page", () => {
    const answer = get('/v1/no-such-route', ...client);
    assert.equal(answer.status, 404);
    assert.deepEqual(answer.header('content-type'), ['application/json']);
    const error = JSON.parse(answer.text);
    assert.equal(error.code, 'not_found');
    assert.equal(typeof error.requestId, 'string');
    assert.deepEqual(answer.header('x-content-type-options'), ['nosniff']);
  });

  it("leave the API's own headers as they are on an error", () => {
    const answer = get('/v1/account', ...client);
    assert.equal(answer.status, 401);
    assert.equal(JSON.parse(answer.text).code, 'sign_in_required');
    assert.deepEqual(answer.header('cache-control'), ['no-store']);
    assert.deepEqual(answer.header('strict-transport-security'), ['max-age=86400']);
  });

  it('serve the member app beside the API, on the same name', () => {
    const page = get('/invitation');
    assert.equal(page.status, 200);
    assert.match(page.text, /^<!DOCTYPE html>/);
  });

  it('keep the API off every port of this machine', () => {
    assert.equal(docker('port', api), '');
    assert.equal(docker('port', web), '');
  });
});
