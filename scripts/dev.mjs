// Starts the API, the member web app and the public site together.
//
//   pnpm dev
//
// Each one is started by its own `dev` or `web` script, so this file holds no
// second copy of how to run them. Their output is shown line by line with the
// name of the application in front. Ctrl+C stops all three; if one of them
// stops by itself, the others are stopped too and the command fails.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';

const root = path.join(import.meta.dirname, '..');

const applications = [
  {
    name: 'api',
    filter: '@app/api',
    script: 'dev',
    address: 'http://127.0.0.1:3001/v1/health',
    port: 3001,
    envFile: 'apps/api/.env',
  },
  {
    name: 'member',
    filter: '@app/member',
    script: 'web',
    address: 'http://localhost:8081',
    port: 8081,
    envFile: 'apps/member/.env',
  },
  {
    name: 'site',
    filter: '@app/site',
    script: 'dev',
    address: 'http://localhost:3100',
    port: 3100,
    // The site reads no configuration.
    envFile: null,
  },
];

/** How long a stopped application gets to end by itself before it is killed. */
const STOP_GRACE_MS = 10_000;
/** How long to wait for an application to answer before saying that it has not. */
const READY_TIMEOUT_MS = 120_000;

const width = Math.max(...applications.map((application) => application.name.length));
function say(name, line, stream = process.stdout) {
  stream.write(`[${name.padEnd(width)}] ${line}\n`);
}

// A missing configuration file would only show up as one failing application
// among three streams of output. Refuse to start instead, and say what to do.
const missing = applications.filter(
  ({ envFile }) => envFile !== null && !existsSync(path.join(root, envFile)),
);
if (missing.length > 0) {
  for (const { envFile } of missing) {
    console.error(`${envFile} is missing. Create it with: cp ${envFile}.example ${envFile}`);
  }
  console.error('Nothing was started. See README.md for the one-time set-up.');
  process.exit(1);
}

/** Whether something on this machine is already listening on the port. */
async function inUse(port) {
  const listening = (host) =>
    new Promise((resolve) => {
      const socket = connect({ port, host });
      const answer = (result) => {
        socket.destroy();
        resolve(result);
      };
      socket.once('connect', () => answer(true));
      socket.once('error', () => answer(false));
      socket.setTimeout(1000, () => answer(false));
    });
  const results = await Promise.all(['127.0.0.1', '::1'].map(listening));
  return results.some(Boolean);
}

// The ports are fixed: the member app's address is one of the origins the API
// allows, and a bundler that quietly moved to the next free port would be
// refused by the API. So a port that is taken stops the command here.
const taken = [];
for (const application of applications) {
  if (await inUse(application.port)) taken.push(application);
}
if (taken.length > 0) {
  for (const { name, port } of taken) {
    console.error(`Port ${port} is already in use, and the ${name} application needs it.`);
  }
  console.error('Nothing was started. Stop whatever is using the port and try again.');
  process.exit(1);
}

const running = new Map();
let stopping = false;
let exitCode = 0;

function signalGroup(child, signal) {
  try {
    process.kill(-child.pid, signal);
  } catch {
    // The group has already ended.
  }
}

function stop() {
  if (stopping) return;
  stopping = true;
  if (running.size === 0) process.exit(exitCode);
  for (const child of running.values()) signalGroup(child, 'SIGTERM');
  setTimeout(() => {
    for (const [name, child] of running) {
      say(name, 'did not stop in time and was killed.', process.stderr);
      signalGroup(child, 'SIGKILL');
    }
  }, STOP_GRACE_MS).unref();
}

for (const application of applications) {
  // Each application gets its own process group, so that stopping it also
  // stops everything it started (the package manager, the bundler, a watcher).
  const child = spawn('pnpm', ['--filter', application.filter, 'run', application.script], {
    cwd: root,
    // Do not open a browser window for one of the three; the addresses are printed below.
    env: { ...process.env, BROWSER: 'none' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  running.set(application.name, child);

  createInterface({ input: child.stdout }).on('line', (line) => say(application.name, line));
  createInterface({ input: child.stderr }).on('line', (line) =>
    say(application.name, line, process.stderr),
  );

  child.on('error', (error) => {
    say(application.name, `could not be started: ${error.message}`, process.stderr);
    running.delete(application.name);
    exitCode = 1;
    stop();
  });
  child.on('close', (code, signal) => {
    running.delete(application.name);
    if (!stopping) {
      say(
        application.name,
        `stopped unexpectedly (${signal ?? `exit code ${code}`}). Stopping the others.`,
        process.stderr,
      );
      exitCode = 1;
      stop();
    }
    if (running.size === 0) process.exit(exitCode);
  });
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    if (!stopping) console.log('\nStopping the API, the member web app and the site...');
    stop();
  });
}

/** Resolves true once the address answers at all, false if it never does in time. */
async function answers(address) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline && !stopping) {
    try {
      await fetch(address, { signal: AbortSignal.timeout(READY_TIMEOUT_MS) });
      return true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  return false;
}

const ready = await Promise.all(applications.map(({ address }) => answers(address)));
if (!stopping) {
  console.log('');
  applications.forEach(({ name, address }, index) => {
    if (ready[index]) say(name, `running at ${address}`);
    else say(name, `is not answering at ${address}. See its output above.`, process.stderr);
  });
  if (ready.every(Boolean)) console.log('All three are running. Press Ctrl+C to stop them.\n');
}
