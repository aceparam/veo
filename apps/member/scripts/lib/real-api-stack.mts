// The pieces needed to run the web export against the real API on this
// machine: the export itself, the API service as its own process, and a
// static server for the export. Used by the integration test
// (`pnpm test:integration`) and by the weight measurement (`pnpm measure:web`).
//
// Both use their own ports and their own export directory, so they can run
// while `pnpm dev` and the other tests are running.
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import type { Server } from 'node:http';
import { createServer } from 'node:http';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { gzipSync } from 'node:zlib';

/** The `apps/member` directory. */
export const MEMBER_DIRECTORY = path.join(import.meta.dirname, '..', '..');
/** The `apps/api` directory. */
export const API_DIRECTORY = path.join(MEMBER_DIRECTORY, '..', 'api');

/** The root of the repository, where `pnpm --filter` commands are run. */
export const REPOSITORY_DIRECTORY = path.join(MEMBER_DIRECTORY, '..', '..');

/** Port of the API these runs start. The development API uses 3001. */
export const REAL_API_PORT = 3002;
/** Port the export is served on. `serve:web` uses 8091. */
export const REAL_WEB_PORT = 8092;
/** Port of a page that stands in for the public site in the integration test. */
export const REAL_PUBLIC_SITE_PORT = 8093;
/** Port of a page the API was never told about, in the integration test. */
export const REAL_UNKNOWN_PORT = 8094;

// The page and the API are on one host name, `localhost`, on different ports.
// A browser keeps a cookie for a host name whatever the port, and does not
// send the cookie of `localhost` to `127.0.0.1` or the reverse, so with two
// names nobody could stay signed in (design decision 13). Two ports of one
// name are still two origins, so the API's rules for other origins apply.

/** Compiled into the export, so it must match the port the API is started on. */
export const REAL_API_BASE_URL = `http://localhost:${REAL_API_PORT}`;
/** The origin of the member web app: the one origin the API lets make signed-in requests. */
export const REAL_WEB_ORIGIN = `http://localhost:${REAL_WEB_PORT}`;
/**
 * An origin the API lets read its answers but not make signed-in requests,
 * as the public site is in a deployment.
 */
export const REAL_PUBLIC_SITE_ORIGIN = `http://localhost:${REAL_PUBLIC_SITE_PORT}`;
/** An origin on the same host name that the API is not told about. */
export const REAL_UNKNOWN_ORIGIN = `http://localhost:${REAL_UNKNOWN_PORT}`;

/**
 * How to reach the operator, given to the API for its emails and compiled
 * into the export for its screens, so the two agree. A placeholder address.
 */
export const REAL_CONTACT = { email: 'help@example.com', replyDays: 2 } as const;

/**
 * What a person agrees to at sign-up, as the API these runs start serves it.
 * The addresses are placeholders that nothing opens.
 */
export const REAL_DOCUMENTS = {
  terms: { version: 'integration-terms-1', url: 'https://documents.example.com/terms' },
  privacyNotice: {
    version: 'integration-privacy-1',
    url: 'https://documents.example.com/privacy',
  },
  ageDeclaration: { version: 'integration-age-1' },
} as const;

/** Where the export built for these runs goes. `build/` is ignored by git, lint and formatting. */
export const REAL_EXPORT_DIRECTORY = path.join(MEMBER_DIRECTORY, 'build', 'web-real-api');

// This app's types give every environment variable the type `any`.
const inherited = process.env as Record<string, string | undefined>;

/** One variable from the environment or, failing that, from `apps/api/.env`. */
function apiSetting(name: string): string | undefined {
  const fromEnvironment = inherited[name];
  if (fromEnvironment) return fromEnvironment;
  try {
    return parseEnv(readFileSync(path.join(API_DIRECTORY, '.env'), 'utf8'))[name] || undefined;
  } catch {
    // No file.
    return undefined;
  }
}

/** The server and database a connection string names, without the credentials. */
function databaseOf(url: string): string {
  if (!URL.canParse(url)) return url;
  const { hostname, port, pathname } = new URL(url);
  const host = hostname === 'localhost' || hostname === '::1' ? '127.0.0.1' : hostname;
  return `${host}:${port || '5432'}${pathname}`;
}

/**
 * The Postgres database the API is started against: the test database,
 * `TEST_DATABASE_URL` from the environment or from `apps/api/.env`, in its
 * `public` schema. That is the database the API's own tests use, where each
 * of their files works in a schema of its own, so these runs and those tests
 * do not touch each other's rows.
 *
 * These runs create accounts, so they must never be pointed at a database
 * somebody keeps data in. They refuse to run when the test database is the
 * same one as `DATABASE_URL`, the database `pnpm dev` uses.
 */
export function realDatabaseUrl(): string {
  const url = apiSetting('TEST_DATABASE_URL');
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Copy apps/api/.env.example to apps/api/.env, or set the variable, and see apps/api/README.md for creating the local database.',
    );
  }
  const development = apiSetting('DATABASE_URL');
  if (development && databaseOf(development) === databaseOf(url)) {
    throw new Error(
      'TEST_DATABASE_URL names the same database as DATABASE_URL. The integration test and the weight measurement create and delete accounts, so they only run against a database kept for tests. Point TEST_DATABASE_URL at one, as apps/api/.env.example does.',
    );
  }
  return url;
}

/**
 * The server secret of the API these runs start: new random text each time
 * this file is loaded, so it is in no file. The counts behind the hourly
 * limits are stored under a key derived from it, so a run starts with every
 * count at nothing, however many runs the same database has seen in the last
 * hour and without deleting anything from it.
 */
const signInCodeKey = randomBytes(48).toString('base64url');

/**
 * Every setting of the API these runs start, the optional ones included.
 * The same values go to the service, to the migration and to the operator
 * commands, so all three work on one database and print the same addresses.
 *
 * The optional settings left out are set to nothing on purpose. An operator
 * command is run through its package script, which also reads
 * `apps/api/.env`; a variable that is already set, even to nothing, wins over
 * the file, so a developer's own settings do not reach a run.
 */
function apiSettings(): Record<string, string> {
  return {
    DATABASE_URL: realDatabaseUrl(),
    // The member web app and the stand-in for the public site may read
    // answers. Only the first may make signed-in requests.
    CORS_ALLOWED_ORIGINS: `${REAL_WEB_ORIGIN},${REAL_PUBLIC_SITE_ORIGIN}`,
    MEMBER_APP_ORIGIN: REAL_WEB_ORIGIN,
    MEMBER_APP_URL: REAL_WEB_ORIGIN,
    MINIMUM_VERSION_ANDROID: '0.1.0',
    MINIMUM_VERSION_IOS: '0.1.0',
    SIGN_IN_CODE_KEY: signInCodeKey,
    // Prints each email, with its code, on standard output. The API refuses
    // this sender unless it listens on this machine alone, which HOST says.
    EMAIL_SENDER: 'development',
    CONTACT_EMAIL: REAL_CONTACT.email,
    CONTACT_REPLY_DAYS: String(REAL_CONTACT.replyDays),
    DOCUMENT_TERMS_VERSION: REAL_DOCUMENTS.terms.version,
    DOCUMENT_TERMS_URL: REAL_DOCUMENTS.terms.url,
    DOCUMENT_PRIVACY_NOTICE_VERSION: REAL_DOCUMENTS.privacyNotice.version,
    DOCUMENT_PRIVACY_NOTICE_URL: REAL_DOCUMENTS.privacyNotice.url,
    DOCUMENT_AGE_DECLARATION_VERSION: REAL_DOCUMENTS.ageDeclaration.version,
    TRUSTED_PROXY_HEADER: '',
    FEATURE_FLAGS: '',
    // Profiles are off in the code until the documents that describe them
    // are in force (PROFILES_ON). The API switches them on for this run
    // only because it sends no email and listens on this machine alone: it
    // refuses this setting with a real sender or a reachable address, which
    // is how every deployment runs.
    PROFILES_ON_FOR_LOCAL_TESTS: 'yes',
    // Chromium reaches `localhost` at this address.
    HOST: '127.0.0.1',
    PORT: String(REAL_API_PORT),
  };
}

/**
 * The environment for a child process: only what it needs to run at all, plus
 * what is given here, so nothing from the developer's own settings leaks into
 * a run. (The cast is because this app's types make `NODE_ENV` a required
 * part of an environment, and it is deliberately not passed on.)
 */
function environmentWith(variables: Record<string, string>): NodeJS.ProcessEnv {
  const environment: Record<string, string> = {};
  for (const name of ['PATH', 'HOME']) {
    const value = inherited[name];
    if (value !== undefined) environment[name] = value;
  }
  return { ...environment, ...variables } as NodeJS.ProcessEnv;
}

function waitForClose(child: ChildProcess): Promise<number | null> {
  return new Promise((resolve) => child.on('close', (exitCode) => resolve(exitCode)));
}

interface CommandOptions {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
}

/** Runs a command to its end, showing its output, and fails if it does. */
async function run(
  command: string,
  args: readonly string[],
  options: CommandOptions,
): Promise<void> {
  const child = spawn(command, args, { ...options, stdio: 'inherit' });
  const failedToStart = new Promise<never>((_, reject) => child.on('error', reject));
  const exitCode = await Promise.race([waitForClose(child), failedToStart]);
  if (exitCode !== 0) {
    throw new Error(`"${command} ${args.join(' ')}" failed with exit code ${String(exitCode)}.`);
  }
}

/**
 * Runs a command to its end and returns what it wrote to standard output.
 * Fails if the command does, with what it wrote to standard error.
 */
async function read(
  command: string,
  args: readonly string[],
  options: CommandOptions,
): Promise<string> {
  const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
  const failedToStart = new Promise<never>((_, reject) => child.on('error', reject));
  const exitCode = await Promise.race([waitForClose(child), failedToStart]);
  if (exitCode !== 0) {
    throw new Error(
      `"${command} ${args.join(' ')}" failed with exit code ${String(exitCode)}.\n${stderr}`,
    );
  }
  return stdout;
}

/**
 * Builds the web export with the address of the API these runs start compiled
 * in, and the contact details that API puts in its emails. Everything else is
 * the same build as `pnpm export:web`.
 */
export async function exportWebForRealApi(): Promise<void> {
  const expo = path.join(MEMBER_DIRECTORY, 'node_modules', 'expo', 'bin', 'cli');
  await run(
    process.execPath,
    [expo, 'export', '--platform', 'web', '--output-dir', REAL_EXPORT_DIRECTORY],
    {
      cwd: MEMBER_DIRECTORY,
      env: environmentWith({
        // Every public variable is given here, because a variable already in
        // the environment wins over the same one in `.env`: the export is the
        // same whatever a developer's own file says.
        EXPO_PUBLIC_API_BASE_URL: REAL_API_BASE_URL,
        EXPO_PUBLIC_CONTACT_EMAIL: REAL_CONTACT.email,
        EXPO_PUBLIC_CONTACT_REPLY_DAYS: String(REAL_CONTACT.replyDays),
        EXPO_PUBLIC_ANDROID_STORE_URL: '',
        EXPO_PUBLIC_IOS_STORE_URL: '',
        EXPO_NO_TELEMETRY: '1',
        CI: '1',
      }),
    },
  );
}

let migrated: Promise<void> | undefined;

/**
 * Brings the database these runs use up to date with the API's own migrate
 * command (`node src/migrate.ts` in `apps/api`), once however often it is
 * called. The command is safe to run any number of times and waits its turn
 * if something else is migrating the same database.
 */
export function migrateRealDatabase(): Promise<void> {
  migrated ??= read(process.execPath, ['src/migrate.ts'], {
    cwd: API_DIRECTORY,
    env: environmentWith({ DATABASE_URL: realDatabaseUrl() }),
  }).then(() => undefined);
  return migrated;
}

/** One line the service wrote: a log entry, or an email from the development sender. */
export interface ApiEvent {
  readonly event?: string;
  readonly method?: string;
  readonly route?: string;
  readonly status?: number;
}

/** An email as the API's development sender prints it instead of sending it. */
export interface DevelopmentEmail {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

export interface RunningApi {
  readonly baseUrl: string;
  /** Everything the service has written to standard output so far: one JSON line per event. */
  readonly output: () => string;
  /** The complete lines written so far, oldest first. Still readable after `stop`. */
  readonly events: () => ApiEvent[];
  /**
   * The emails the service has "sent" to one address so far, oldest first.
   * It prints them, with their codes, because it was started with the
   * development sender. Still readable after `stop`.
   */
  readonly emailsTo: (address: string) => DevelopmentEmail[];
  /**
   * Stops the service and waits until the process has ended. The service
   * finishes what it started after a response, such as sending an email,
   * before it ends.
   */
  stop(): Promise<void>;
}

/**
 * Migrates the database, then starts the real API (`node src/main.ts` in
 * `apps/api`) against the real Postgres and waits until it is listening. It
 * is given every setting itself and reads no `.env` file.
 */
export async function startRealApi(): Promise<RunningApi> {
  await migrateRealDatabase();
  const child = spawn(process.execPath, ['src/main.ts'], {
    cwd: API_DIRECTORY,
    env: environmentWith(apiSettings()),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
  const closed = waitForClose(child);

  await new Promise<void>((resolve, reject) => {
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
      if (stdout.includes('"event":"listening"')) resolve();
    });
    child.on('error', reject);
    void closed.then(() =>
      reject(
        new Error(
          `The API stopped before it was listening on port ${REAL_API_PORT}. Is the port in use?\n${stdout}${stderr}`,
        ),
      ),
    );
  });

  const events = () =>
    stdout
      // A line still being written has no end yet, and is left for next time.
      .slice(0, stdout.lastIndexOf('\n') + 1)
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as ApiEvent);

  return {
    baseUrl: REAL_API_BASE_URL,
    output: () => stdout,
    events,
    emailsTo: (address) =>
      events()
        .filter((entry) => entry.event === 'development_email')
        .map((entry) => entry as unknown as DevelopmentEmail)
        .filter((email) => email.to === address),
    async stop() {
      child.kill('SIGTERM');
      await closed;
    },
  };
}

export interface Invitation {
  /** The link the operator sends: the member web app's invitation page, with the code after `#`. */
  readonly link: string;
  readonly code: string;
}

/**
 * Creates one invitation the way the operator does, with the command in
 * `apps/api/README.md`, pointed at the database and the member web app of
 * these runs.
 */
export async function createInvitation(): Promise<Invitation> {
  // The documents are drafts, so the command makes an invitation only for
  // the founder; a script says so with --founder-only (task 5.2).
  const printed = await read(
    'pnpm',
    ['--filter', '@app/api', 'invite:create', '--count', '1', '--founder-only'],
    {
      cwd: REPOSITORY_DIRECTORY,
      env: environmentWith(apiSettings()),
    },
  );
  const link = /^Link: (\S+)$/m.exec(printed)?.[1];
  const code = /^Code: (\S+)$/m.exec(printed)?.[1];
  if (link === undefined || code === undefined) {
    throw new Error('The invite:create command printed no "Link:" and "Code:" lines.');
  }
  return { link, code };
}

/**
 * Serves one empty page at every address of a port: somewhere for a browser
 * to stand while a test calls the API from an origin that is not the member
 * web app.
 */
export async function serveEmptyPage(port: number): Promise<Server> {
  const server = createServer((_request, response) => {
    response
      .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      .end(
        '<!doctype html><html lang="en"><head><title>Another origin</title></head><body></body></html>',
      );
  });
  await listen(server, port, 'a page for the test cannot be served there');
  return server;
}

/** Starts a server on this machine alone, with a plain message when the port is taken. */
function listen(server: Server, port: number, consequence: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) =>
      reject(
        error.code === 'EADDRINUSE'
          ? new Error(`Port ${port} is already in use, so ${consequence}.`)
          : error,
      ),
    );
    server.listen(port, '127.0.0.1', () => resolve());
  });
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
};
const compressible = new Set(['.html', '.js', '.json', '.css', '.map', '.svg']);

/**
 * Serves a static export the way a web host would: text files gzip-compressed
 * for browsers that accept it, and the export's own not-found page, with
 * status 404, for any other address. (`expo serve` does not compress, which
 * would make every transfer size measured here meaningless.)
 */
export async function serveExport(directory: string, port: number): Promise<Server> {
  if (!existsSync(path.join(directory, 'index.html'))) {
    throw new Error(`There is no web export in ${directory}. Build it first.`);
  }
  const compressed = new Map<string, Buffer>();

  /** The file an address names, or `null`. Never a path outside the export. */
  function fileFor(pathname: string): string | null {
    const relative = path.normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, '');
    const wanted = path.join(directory, relative);
    if (wanted !== directory && !wanted.startsWith(directory + path.sep)) return null;
    for (const candidate of [wanted, `${wanted}.html`, path.join(wanted, 'index.html')]) {
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    }
    return null;
  }

  const server = createServer((request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    let found: string | null = null;
    try {
      found = fileFor(new URL(request.url ?? '/', 'http://localhost').pathname);
    } catch {
      // An address that cannot be decoded names no file.
    }
    const file = found ?? path.join(directory, '+not-found.html');
    if (!existsSync(file)) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }

    const extension = path.extname(file);
    const headers: Record<string, string> = {
      'Content-Type': contentTypes[extension] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
      Vary: 'Accept-Encoding',
    };
    const status = found === null ? 404 : 200;
    const acceptsGzip = /\bgzip\b/.test(String(request.headers['accept-encoding'] ?? ''));

    if (compressible.has(extension) && acceptsGzip) {
      let body = compressed.get(file);
      if (body === undefined) {
        // zlib's default level, which is what web hosts commonly use.
        body = gzipSync(readFileSync(file));
        compressed.set(file, body);
      }
      response.writeHead(status, {
        ...headers,
        'Content-Encoding': 'gzip',
        'Content-Length': String(body.length),
      });
      response.end(request.method === 'HEAD' ? undefined : body);
      return;
    }

    response.writeHead(status, { ...headers, 'Content-Length': String(statSync(file).size) });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).pipe(response);
  });

  await listen(server, port, 'the export cannot be served there');
  return server;
}

/** Stops a server started here, dropping connections a browser left open. */
export function stopServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}
