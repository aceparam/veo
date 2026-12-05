// The production arrangement on this machine, for the checks on every change
// and for a look by hand: both images, run by digest from a registry, behind
// the server's own scripts (deploy/server), with a database and a stand-in
// for the email service beside them (deploy/compose.ci.yaml).
//
// Used by deploy/test/arrangement.test.mjs, by deploy/test/monitor.test.mjs
// and, through deploy/test/arrangement.mjs, by the member app's one-origin
// browser test. Everything here runs as root, as the scripts do on the
// server; the command-line tool puts `sudo` in front of itself when it is
// not.
//
// It needs a container daemon, `openssl`, and the two images, built for the
// domain "localhost" and under the made-up name the checks look for (the top
// of images.test.mjs gives the commands).
// API_IMAGE and WEB_IMAGE name other tags than app-api:ci and app-web:ci.
//
// THE JOURNAL. On the server the API's log goes to the system journal. Where
// this machine has one, the arrangement uses it too, exactly as written in
// compose.yaml. Where it has none, compose.no-journal.yaml is laid on top and
// `journal` is false: the log is then kept with the container, and nothing
// about the journal is proved.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes, X509Certificate } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import https from 'node:https';
import tls from 'node:tls';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { SIGN_IN_CODE_LENGTH } from '../../../packages/contract/src/sign-in.ts';
import { makeAuthorityAndCertificate } from './certificates.mjs';

export const REPOSITORY = path.join(import.meta.dirname, '..', '..', '..');
const DEPLOY = path.join(REPOSITORY, 'deploy');
export const SERVER_SCRIPTS = path.join(DEPLOY, 'server');

/** The names the web image under test answers on: it is built for the domain "localhost". */
export const MEMBER_NAME = 'app.localhost';
export const SITE_NAME = 'localhost';
export const WWW_NAME = 'www.localhost';
export const MEMBER_ORIGIN = `https://${MEMBER_NAME}`;

/**
 * The name the web image under test is built to run under
 * (`--build-arg "PRODUCT_NAME=Pilot Name"`; .github/workflows/ci.yml does
 * so). It is made up, and plainly so. The checks look for it on a page of the
 * site, on a screen of the member app and in an email, which is how they
 * know that the setting reaches all three, and that the name in the message
 * catalogue, a codename, is shown by none of them.
 */
export const PRODUCT_NAME = 'Pilot Name';

/**
 * The name of the person who runs the service, which the web image under
 * test is built with (`--build-arg "RESPONSIBLE_PERSON_NAME=Asha Example
 * Person"`, with a made-up city beside it; .github/workflows/ci.yml does
 * so). Made up, and plainly so. The checks look for it in the member app's
 * scripts and, in a browser, on the sign-up screen; and they see that the
 * API is told neither the name nor the city.
 */
export const RESPONSIBLE_PERSON_NAME = 'Asha Example Person';

/** The registry the images are pushed to and pulled from, so that they have digests. */
const REGISTRY = 'localhost:5010';
const REGISTRY_CONTAINER = 'pilot-test-registry';
const REGISTRY_IMAGE =
  'registry:3@sha256:82f6ff4a7f982960c8aa51617fea3aabc485df6e55cce80d22deb1de36f1bc3c';
export const API_REPOSITORY = `${REGISTRY}/pilot-api`;
export const WEB_REPOSITORY = `${REGISTRY}/pilot-web`;

export const API_IMAGE = process.env.API_IMAGE || 'app-api:ci';
export const WEB_IMAGE = process.env.WEB_IMAGE || 'app-web:ci';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function requireRoot() {
  if (process.getuid?.() !== 0) {
    throw new Error(
      'The arrangement runs the server scripts, which run as root. Run this with sudo (CI does).',
    );
  }
}

/** Runs a command to its end. Never throws: returns its status and what it wrote. */
export function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    ...options,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
  };
}

/** Runs a command that must succeed, and returns what it printed. */
export function must(command, args, options = {}) {
  const result = run(command, args, options);
  if (result.status !== 0) {
    throw new Error(
      `"${command} ${args.join(' ')}" failed with status ${result.status}.\n${result.output}`,
    );
  }
  return result.stdout.trim();
}

export async function until(what, condition, seconds = 30) {
  for (let waited = 0; waited < seconds * 4; waited += 1) {
    if (await condition()) return;
    await sleep(250);
  }
  throw new Error(`Timed out after ${seconds} s waiting for ${what}.`);
}

/** Whether this machine has a system journal that Docker can write to. */
export function journalAvailable() {
  if (process.env.ARRANGEMENT_JOURNAL === 'off') return false;
  return (
    existsSync('/run/systemd/journal/socket') &&
    spawnSync('journalctl', ['--version'], { stdio: 'ignore' }).status === 0
  );
}

// --- The registry -------------------------------------------------------------

function startRegistry() {
  const running = run('docker', ['inspect', '--format', '{{.State.Running}}', REGISTRY_CONTAINER]);
  if (running.stdout.trim() !== 'true') {
    run('docker', ['rm', '--force', '--volumes', REGISTRY_CONTAINER]);
    must('docker', [
      'run',
      '--detach',
      '--name',
      REGISTRY_CONTAINER,
      '--publish',
      '127.0.0.1:5010:5000',
      '--log-driver',
      'local',
      REGISTRY_IMAGE,
    ]);
  }
}

/**
 * Pushes a local image to the registry and returns its digest there, which is
 * how the arrangement, like the server, names it from then on.
 */
export async function publish(localImage, repository) {
  startRegistry();
  const tag = `${repository}:${createHash('sha256').update(localImage).digest('hex').slice(0, 12)}`;
  must('docker', ['tag', localImage, tag]);
  let pushed = { status: 1, output: '' };
  // The registry needs a moment after it starts.
  for (let attempt = 0; attempt < 20 && pushed.status !== 0; attempt += 1) {
    pushed = run('docker', ['push', '--quiet', tag]);
    if (pushed.status !== 0) await sleep(500);
  }
  if (pushed.status !== 0) throw new Error(`Pushing ${tag} failed.\n${pushed.output}`);
  const digests = JSON.parse(
    must('docker', ['image', 'inspect', '--format', '{{json .RepoDigests}}', tag]),
  );
  const found = digests.find((entry) => entry.startsWith(`${repository}@`));
  if (!found) throw new Error(`${tag} has no digest in ${repository} after it was pushed.`);
  // The registry has it now. Its name here is dropped, so that what this
  // machine holds under the registry's name is what a deploy pulled.
  run('docker', ['image', 'rm', tag]);
  return found.slice(repository.length + 1);
}

/** Every image `buildVariant` makes is named under this, and removed with the registry. */
export const VARIANT_PREFIX = 'pilot-test-variant/';

/** Builds an image from another with a few changed lines, for a version that differs on purpose. */
export function buildVariant(tag, definition, files = {}) {
  if (!tag.startsWith(VARIANT_PREFIX))
    throw new Error(`Name a variant ${VARIANT_PREFIX}<something>.`);
  const context = path.join(tmpdir(), `pilot-variant-${randomBytes(4).toString('hex')}`);
  mkdirSync(context, { recursive: true });
  try {
    writeFileSync(path.join(context, 'Dockerfile'), definition);
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(context, name)), { recursive: true });
      writeFileSync(path.join(context, name), text);
    }
    // From an image that is already on this machine: nothing is fetched.
    must('docker', [
      'build',
      '--quiet',
      '--pull=false',
      '--network',
      'none',
      '--tag',
      tag,
      context,
    ]);
  } finally {
    rmSync(context, { recursive: true, force: true });
  }
  return tag;
}

// --- The run's own certificate authorities --------------------------------------

/**
 * Makes two authorities for this run, and one certificate from each: one for
 * the database, and one for the email service's name, which the stand-in
 * presents. Two, so that trusting one proves nothing about the other: the
 * API is told to trust the email one for the whole process, and must accept
 * the database's certificate only because the stored connection string names
 * the database's authority.
 */
function makeCertificates(directory) {
  makeAuthorityAndCertificate(directory, {
    authority: 'email-authority',
    file: 'email',
    name: 'api.resend.com',
  });
  makeAuthorityAndCertificate(directory, {
    authority: 'database-authority',
    file: 'postgres',
    name: 'postgres',
  });
}

// --- The arrangement ---------------------------------------------------------------

/** Where an arrangement of a given name keeps its files, so that `down` can find them again. */
export function directoryOf(name) {
  const base = process.env.ARRANGEMENT_DIRECTORY || path.join(tmpdir(), 'pilot-arrangements');
  return path.join(base, name);
}

/**
 * An arrangement that is described but not yet running. `name` keeps two of
 * them apart; `publishPorts` gives the ports of this machine that lead to the
 * web server (a browser needs them; the other checks reach the web server at
 * its container's own address and need none).
 */
export function describeArrangement({
  name = 'checks',
  httpPort = 80,
  httpsPort = 443,
  readyTimeout = 120,
} = {}) {
  const directory = directoryOf(name);
  const journal = journalAvailable();
  const project = `pilot-${name}`;
  const files = [
    path.join(DEPLOY, 'compose.yaml'),
    path.join(DEPLOY, 'compose.ci.yaml'),
    ...(journal ? [] : [path.join(DEPLOY, 'compose.no-journal.yaml')]),
  ];
  return {
    name,
    project,
    directory,
    journal,
    etc: path.join(directory, 'etc'),
    state: path.join(directory, 'state'),
    ci: path.join(directory, 'ci'),
    stateFile: path.join(directory, 'arrangement.json'),
    httpPort,
    httpsPort,
    /** What the server's scripts and Docker Compose are told. Nothing else of this process reaches them. */
    environment: {
      PATH: process.env.PATH ?? '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      HOME: process.env.HOME ?? '/root',
      PILOT_ETC: path.join(directory, 'etc'),
      PILOT_STATE: path.join(directory, 'state'),
      PILOT_COMPOSE_FILE: files.join(':'),
      PILOT_PROJECT: project,
      PILOT_READY_TIMEOUT: String(readyTimeout),
      CI_DIRECTORY: path.join(directory, 'ci'),
      WEB_HTTP_PORT: String(httpPort),
      WEB_HTTPS_PORT: String(httpsPort),
    },
  };
}

function saved(arrangement) {
  return JSON.parse(readFileSync(arrangement.stateFile, 'utf8'));
}

/** The environment for a script or for Docker Compose, with the two placeholder database passwords. */
export function environmentOf(arrangement, extra = {}) {
  const { databasePassword, administratorPassword } = existsSync(arrangement.stateFile)
    ? saved(arrangement)
    : {};
  return {
    ...arrangement.environment,
    ...(databasePassword ? { CI_DATABASE_PASSWORD: databasePassword } : {}),
    ...(administratorPassword ? { CI_ADMINISTRATOR_PASSWORD: administratorPassword } : {}),
    ...extra,
  };
}

/** The pair of digests on record as running, as the scripts keep it. */
export function currentPair(arrangement) {
  const [api, web] = readFileSync(path.join(arrangement.state, 'current'), 'utf8')
    .trim()
    .split('\n');
  return { api, web };
}

/** Docker Compose on the arrangement, with the running version's digests unless others are given. */
export function compose(arrangement, args, { digests, ...options } = {}) {
  const pair =
    digests ??
    (existsSync(path.join(arrangement.state, 'current'))
      ? currentPair(arrangement)
      : saved(arrangement).digests);
  return run(
    'docker',
    [
      'compose',
      '--ansi',
      'never',
      ...arrangement.environment.PILOT_COMPOSE_FILE.split(':').flatMap((file) => ['--file', file]),
      '--project-name',
      arrangement.project,
      ...args,
    ],
    {
      ...options,
      env: environmentOf(arrangement, { API_DIGEST: pair.api, WEB_DIGEST: pair.web }),
    },
  );
}

/** Runs one of the server's scripts as it is run on the server, with lines on its standard input. */
export function script(arrangement, name, args = [], { input = '', environment = {} } = {}) {
  return run('bash', [path.join(SERVER_SCRIPTS, name), ...args], {
    input,
    env: environmentOf(arrangement, environment),
  });
}

/**
 * Runs one of the server's scripts on a terminal of its own, typing the given
 * lines, and returns everything that appeared on that terminal. This is how a
 * person runs them: the script sees a terminal on every stream.
 */
export function scriptOnTerminal(arrangement, name, args = [], lines = []) {
  const command = ['bash', path.join(SERVER_SCRIPTS, name), ...args]
    .map((part) => `'${part.replaceAll("'", `'\\''`)}'`)
    .join(' ');
  const result = spawnSync('script', ['--quiet', '--return', '--command', command, '/dev/null'], {
    encoding: 'utf8',
    input: lines.map((line) => `${line}\n`).join(''),
    env: environmentOf(arrangement, { TERM: 'dumb' }),
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}`.replaceAll('\r', '') };
}

/** A command line of the given words, each quoted for a shell. */
export function commandLine(words) {
  return words.map((word) => `'${word.replaceAll("'", `'\\''`)}'`).join(' ');
}

/**
 * Runs a command on a terminal of its own and types at it the way a person
 * does: each line is typed only once the terminal shows what `wait` looks
 * for, counted from the last thing typed. Returns everything that appeared
 * on the terminal. Nothing is typed ahead, so nothing depends on what a
 * program does with keys pressed before it asked.
 */
export function onTerminal(command, environment, steps, { timeoutMs = 120_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('script', ['--quiet', '--return', '--command', command, '/dev/null'], {
      env: { ...environment, TERM: 'dumb' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    let seen = 0;
    let next = 0;
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(
        new Error(
          `The terminal session did not finish in time. It was waiting for step ${next + 1} of ${steps.length}.`,
        ),
      );
    }, timeoutMs);
    const read = (chunk) => {
      output += chunk.toString().replaceAll('\r', '');
      while (next < steps.length && steps[next].wait.test(output.slice(seen))) {
        seen = output.length;
        child.stdin.write(`${steps[next].type}\n`);
        next += 1;
      }
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('error', reject);
    child.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status, output, typed: next });
    });
  });
}

/**
 * The container of a service, by its identifier, or '' when there is none.
 *
 * Asked of Docker by the labels Compose puts on every container it starts,
 * and not of `docker compose ps`: Compose reads the whole arrangement first,
 * the files its `env_file` entries name among it, and some versions refuse
 * to when one of those files does not parse (a stored address with a NUL
 * byte in it, which a check here writes on purpose to see the scripts
 * refuse it). The answer would then be no container at all, for a container
 * that is running. One-off containers (`run`) are left out, as
 * `docker compose ps` leaves them out.
 */
export function containerOf(arrangement, service) {
  return (
    must('docker', [
      'ps',
      '--all',
      '--quiet',
      '--no-trunc',
      '--filter',
      `label=com.docker.compose.project=${arrangement.project}`,
      '--filter',
      `label=com.docker.compose.service=${service}`,
      '--filter',
      'label=com.docker.compose.oneoff=False',
    ]).split('\n')[0] ?? ''
  );
}

/** The address of a service's container on the arrangement's own network. */
export function addressOf(arrangement, service) {
  return must('docker', [
    'inspect',
    '--format',
    '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}',
    containerOf(arrangement, service),
  ]);
}

/** Everything one of the two long-running containers has written, from the journal where there is one. */
export function logOf(arrangement, service) {
  if (arrangement.journal) {
    return must('journalctl', [
      '--identifier',
      `${arrangement.project}-${service}`,
      // Not what an earlier arrangement of the same name wrote.
      '--since',
      `@${saved(arrangement).createdAt}`,
      '--output',
      'cat',
      '--no-pager',
      '--quiet',
    ]);
  }
  return compose(arrangement, ['logs', '--no-log-prefix', service]).output;
}

/** The API's log lines, parsed. A line that is not JSON is left out. */
export function apiEvents(arrangement) {
  return logOf(arrangement, 'api')
    .split('\n')
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
}

/**
 * Prepares an arrangement and deploys a first version with the server's own
 * deploy script. Returns what a check needs to reach it.
 */
export async function bringUp(arrangement, { apiImage = API_IMAGE, webImage = WEB_IMAGE } = {}) {
  requireRoot();
  for (const image of [apiImage, webImage]) {
    if (run('docker', ['image', 'inspect', image]).status !== 0) {
      throw new Error(
        `The image ${image} does not exist. Build it first; the top of deploy/test/images.test.mjs says how.`,
      );
    }
  }
  takeDown(arrangement);
  for (const directory of [arrangement.etc, arrangement.state, arrangement.ci]) {
    mkdirSync(directory, { recursive: true });
  }
  makeCertificates(arrangement.ci);
  // The database's authority, where the server keeps it. (The other one is
  // the email stand-in's, which the server has no counterpart of.)
  copyFileSync(
    path.join(arrangement.ci, 'database-authority.crt'),
    path.join(arrangement.etc, 'database-ca.crt'),
  );
  chmodSync(path.join(arrangement.etc, 'database-ca.crt'), 0o644);

  const digests = {
    api: await publish(apiImage, API_REPOSITORY),
    web: await publish(webImage, WEB_REPOSITORY),
  };
  // Placeholders, made for this run and gone with it. They are recognisable
  // on purpose: the checks search for them where they must not be.
  const databasePassword = `planted-database-password-${randomBytes(8).toString('hex')}`;
  // The database's administrator, whose password the server never keeps.
  const administratorPassword = `planted-administrator-password-${randomBytes(8).toString('hex')}`;
  const emailCredential = `re_planted_${randomBytes(12).toString('hex')}`;
  const createdAt = Math.floor(Date.now() / 1000);
  const settled = { digests, databasePassword, administratorPassword, emailCredential, createdAt };
  writeFileSync(arrangement.stateFile, JSON.stringify(settled, null, 2));

  // The secrets, through the script the operator uses, on its standard input.
  const secrets = script(arrangement, 'set-secret', [], {
    input: `postgres://app:${databasePassword}@postgres:5432/app?sslmode=require\n${emailCredential}\n`,
  });
  if (secrets.status !== 0) throw new Error(`set-secret failed.\n${secrets.output}`);

  // Docker Compose reads every file the arrangement names before it starts
  // anything, and the deploy script has not made this one yet.
  writeFileSync(path.join(arrangement.state, 'api-settings.env'), '');
  const beside = compose(arrangement, ['up', '--detach', '--wait', 'postgres', 'email'], {
    digests,
  });
  if (beside.status !== 0) {
    throw new Error(`The database and the email stand-in did not start.\n${beside.output}`);
  }

  // The database is as the host's control panel leaves it: the service's
  // user exists and owns nothing. So a deploy stops at the migrations ...
  const unprepared = script(arrangement, 'deploy.sh', [digests.api, digests.web]);
  if (unprepared.stdout.trim() !== 'deploy: failed (migration)') {
    throw new Error(
      `A deploy to a database that was not prepared said "${unprepared.output.trim()}", not "deploy: failed (migration)". ` +
        "The database of the checks no longer stands for a managed one, where the service's user owns nothing.\n" +
        readDeployLog(arrangement),
    );
  }
  // ... until the administrator has given the service's user its two rights,
  // through the script the founder uses, with the password on its standard
  // input.
  const prepared = prepareDatabase(arrangement, { input: `${administratorPassword}\n` });
  if (prepared.status !== 0) throw new Error(`prepare-database failed.\n${prepared.output}`);
  writeFileSync(
    arrangement.stateFile,
    JSON.stringify(
      {
        ...settled,
        preparation: { deployBefore: unprepared.stdout.trim(), helper: prepared.output },
      },
      null,
      2,
    ),
  );

  const deployed = script(arrangement, 'deploy.sh', [digests.api, digests.web]);
  if (deployed.stdout.trim() !== 'deploy: ok') {
    throw new Error(
      `The first deploy said "${deployed.output.trim()}".\n${readDeployLog(arrangement)}`,
    );
  }
  // The checks look for one name on the pages and in the emails. An image
  // built under another would fail them one by one, each for a reason that
  // reads like a fault; say it once, here, without repeating either name.
  const given = /^PRODUCT_NAME=(.*)$/m.exec(
    readFileSync(path.join(arrangement.state, 'api-settings.env'), 'utf8'),
  )?.[1];
  if (given !== PRODUCT_NAME) {
    throw new Error(
      `The web image ${webImage} was not built under the name the checks look for. Build it with --build-arg "PRODUCT_NAME=<the name>", as the top of deploy/test/images.test.mjs shows.`,
    );
  }
  return describeRunning(arrangement);
}

/**
 * Runs the server's prepare-database script. The stored connection string
 * names the database as the containers know it ("postgres"), which this
 * machine cannot look up, so the script is told the container's address; it
 * still checks the certificate against the name.
 */
export function prepareDatabase(arrangement, { args = [], input = '', environment = {} } = {}) {
  return script(arrangement, 'prepare-database', args, {
    input,
    environment: { PILOT_DATABASE_ADDRESS: addressOf(arrangement, 'postgres'), ...environment },
  });
}

export function readDeployLog(arrangement) {
  const file = path.join(arrangement.state, 'deploy.log');
  return existsSync(file) ? readFileSync(file, 'utf8') : '(no deploy log)';
}

/** The base64 SHA-256 of a certificate's public key, as browsers name a key they are told to accept. */
function publicKeyHash(pem) {
  const der = new X509Certificate(pem).publicKey.export({ type: 'spki', format: 'der' });
  return createHash('sha256').update(der).digest('base64');
}

/** Waits for the web server's certificates and writes down how to reach everything. */
export async function describeRunning(arrangement) {
  const web = containerOf(arrangement, 'web');
  await until(
    'the web server to make its certificates',
    () =>
      run('docker', [
        'exec',
        web,
        'test',
        '-s',
        `/data/caddy/certificates/local/${MEMBER_NAME}/${MEMBER_NAME}.crt`,
      ]).status === 0,
    60,
  );
  const authority = path.join(arrangement.ci, 'caddy-root.crt');
  const root = must('docker', ['exec', web, 'cat', '/data/caddy/pki/authorities/local/root.crt']);
  const intermediate = must('docker', [
    'exec',
    web,
    'cat',
    '/data/caddy/pki/authorities/local/intermediate.crt',
  ]);
  writeFileSync(authority, `${root}\n`);
  chmodSync(authority, 0o644);
  // The member app's certificate as the web server first made it, to compare
  // with the one it keeps and serves after every deploy (a deploy must not
  // make it ask for another). Recorded once, when the arrangement comes up.
  const memberCertificate = storedCertificate(arrangement);
  const description = {
    ...saved(arrangement),
    name: arrangement.name,
    project: arrangement.project,
    journal: arrangement.journal,
    memberOrigin: MEMBER_ORIGIN,
    /** The name the web image was built under, which the pages and the emails say. */
    productName: PRODUCT_NAME,
    /** The name of the person who runs the service, which the sign-up screen says. */
    responsibleName: RESPONSIBLE_PERSON_NAME,
    httpPort: arrangement.httpPort,
    httpsPort: arrangement.httpsPort,
    /** The web server's own authority, for a client that checks certificates. */
    webAuthority: authority,
    /** The public keys of that authority, for a browser that is told which keys to accept. */
    webAuthorityKeyHashes: [publicKeyHash(root), publicKeyHash(intermediate)],
    webAddress: addressOf(arrangement, 'web'),
    /** The SHA-256 fingerprint of the member app's certificate when the arrangement came up. */
    memberCertificate,
    /** The checks' window into the email stand-in. */
    emailWindow: `http://${addressOf(arrangement, 'email')}:8025`,
  };
  writeFileSync(arrangement.stateFile, JSON.stringify(description, null, 2));
  chmodSync(arrangement.stateFile, 0o644);
  return description;
}

/** Removes everything an arrangement made: containers, network, volumes, images in the registry's name, files. */
export function takeDown(arrangement, { keepRegistry = false } = {}) {
  if (existsSync(arrangement.stateFile)) {
    compose(arrangement, [
      '--profile',
      'one-off',
      'down',
      '--volumes',
      '--remove-orphans',
      '--timeout',
      '5',
    ]);
  }
  // Whatever is left under the project's name, should the files be gone.
  for (const kind of ['container', 'volume', 'network']) {
    const flag = kind === 'container' ? ['--all'] : [];
    const found = run('docker', [
      kind,
      'ls',
      ...flag,
      '--quiet',
      '--filter',
      `label=com.docker.compose.project=${arrangement.project}`,
    ]).stdout.trim();
    if (found !== '') {
      run('docker', [kind, 'rm', ...(kind === 'network' ? [] : ['--force']), ...found.split('\n')]);
    }
  }
  rmSync(arrangement.directory, { recursive: true, force: true });
  if (!keepRegistry) removeRegistry();
}

/** Removes the registry and every local name of an image that points into it. */
export function removeRegistry() {
  run('docker', ['rm', '--force', '--volumes', REGISTRY_CONTAINER]);
  const listed = run('docker', [
    'image',
    'ls',
    '--digests',
    '--format',
    '{{.Repository}} {{.Tag}} {{.Digest}}',
  ]).stdout;
  const names = new Set();
  for (const line of listed.split('\n')) {
    const [repository, tag, digest] = line.split(' ');
    // Also the variants the checks build for themselves (`buildVariant`).
    if (!repository?.startsWith(`${REGISTRY}/`) && !repository?.startsWith(VARIANT_PREFIX))
      continue;
    if (tag && tag !== '<none>') names.add(`${repository}:${tag}`);
    if (digest && digest !== '<none>') names.add(`${repository}@${digest}`);
  }
  if (names.size > 0) run('docker', ['image', 'rm', ...names]);
}

// --- Talking to it ---------------------------------------------------------------------

/**
 * One HTTPS request to one of the web server's names, on a connection of its
 * own, checked against the web server's authority. It goes to the web
 * server's container directly unless a port of this machine is given.
 */
export function request(
  running,
  {
    name = MEMBER_NAME,
    method = 'GET',
    path: target = '/',
    headers = {},
    body,
    address,
    port,
  } = {},
) {
  return new Promise((resolve, reject) => {
    const sent = https.request(
      {
        host: address ?? running.webAddress,
        port: port ?? 443,
        servername: name,
        method,
        path: target,
        headers: {
          Host: name,
          ...headers,
          ...(body === undefined ? {} : { 'Content-Length': Buffer.byteLength(body) }),
        },
        ca: readFileSync(running.webAuthority),
        // A connection for this request alone, closed afterwards.
        agent: false,
        timeout: 30_000,
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: response.statusCode,
            headers: response.headers,
            text,
            get json() {
              return JSON.parse(text);
            },
          });
        });
      },
    );
    sent.on('timeout', () => sent.destroy(new Error('The request timed out.')));
    sent.on('error', reject);
    sent.end(body);
  });
}

/**
 * The SHA-256 fingerprint of the certificate the web server keeps for a name,
 * on its volume: the first certificate in the file, which is the server's own.
 */
export function storedCertificate(arrangement, name = MEMBER_NAME) {
  return new X509Certificate(
    must('docker', [
      'exec',
      containerOf(arrangement, 'web'),
      'cat',
      `/data/caddy/certificates/local/${name}/${name}.crt`,
    ]),
  ).fingerprint256;
}

/** The SHA-256 fingerprint of the certificate the web server presents for a name. */
export function servedCertificate(running, name = MEMBER_NAME) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: running.webAddress,
      port: 443,
      servername: name,
      ca: readFileSync(running.webAuthority),
      timeout: 30_000,
    });
    socket.on('secureConnect', () => {
      const { fingerprint256 } = socket.getPeerCertificate();
      socket.end();
      resolve(fingerprint256);
    });
    socket.on('timeout', () => socket.destroy(new Error('The connection timed out.')));
    socket.on('error', reject);
  });
}

/** The headers by which every client says what it is. */
export const CLIENT = { 'X-Client-Platform': 'web', 'X-Client-Version': '0.1.0' };

/** Asks the email stand-in something through its window. */
export async function emailWindow(running, route, behaviour) {
  const answer = await fetch(`${running.emailWindow}${route}`, {
    method: behaviour === undefined ? 'GET' : 'POST',
    ...(behaviour === undefined ? {} : { body: JSON.stringify(behaviour) }),
  });
  if (!answer.ok) throw new Error(`The email stand-in answered ${answer.status} to ${route}.`);
  return answer.json();
}

/** The emails handed to the stand-in for one address so far, oldest first. */
export async function emailsTo(running, address) {
  const messages = await emailWindow(running, '/messages');
  return messages.filter((message) => message.to?.length === 1 && message.to[0] === address);
}

/** The code in an email: the only number of `SIGN_IN_CODE_LENGTH` digits in its text. */
export function codeIn(email) {
  const shape = new RegExp(`(?<![0-9])[0-9]{${SIGN_IN_CODE_LENGTH}}(?![0-9])`, 'g');
  const numbers = email.text.match(shape) ?? [];
  if (numbers.length !== 1) {
    throw new Error(
      `The email holds ${numbers.length} ${SIGN_IN_CODE_LENGTH}-digit numbers, and should hold one.`,
    );
  }
  return numbers[0];
}

/**
 * Runs a small program in a container of the API image on the arrangement's
 * network: a caller with a network address of its own, which trusts the web
 * server's authority and finds the web server's names. The program is given
 * as text and what it prints is returned.
 */
export function fromInsideTheNetwork(arrangement, running, program, { input } = {}) {
  const api = `${API_REPOSITORY}@${currentPair(arrangement).api}`;
  const args = [
    'run',
    '--rm',
    // What the program is to be told goes to its standard input. Anything
    // given to a container another way is written down by Docker.
    ...(input === undefined ? [] : ['--interactive']),
    '--network',
    `${arrangement.project}_default`,
    '--log-driver',
    'none',
    '--label',
    `com.docker.compose.project=${arrangement.project}`,
    ...[MEMBER_NAME, SITE_NAME, WWW_NAME].flatMap((host) => [
      '--add-host',
      `${host}:${running.webAddress}`,
    ]),
    '--volume',
    `${running.webAuthority}:/caddy-root.crt:ro`,
    '--env',
    'NODE_EXTRA_CA_CERTS=/caddy-root.crt',
    api,
    'node',
    '--input-type=module',
    '--eval',
    program,
  ];
  return run('docker', args, input === undefined ? {} : { input });
}

/** Starts a command without waiting for it, and gives a promise of its status and output. */
export function later(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, output }));
  });
}

export { execFileSync };
