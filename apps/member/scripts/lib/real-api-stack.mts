// The pieces needed to run the web export against the real API on this
// machine: the export itself, the API service as its own process, and a
// static server for the export. Used by the integration test
// (`pnpm test:integration`) and by the weight measurement (`pnpm measure:web`).
//
// Both use their own ports and their own export directory, so they can run
// while `pnpm dev` and the other tests are running.
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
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

/** Port of the API these runs start. The development API uses 3001. */
export const REAL_API_PORT = 3002;
/** Port the export is served on. `serve:web` uses 8091. */
export const REAL_WEB_PORT = 8092;

/** Compiled into the export, so it must match the port the API is started on. */
export const REAL_API_BASE_URL = `http://127.0.0.1:${REAL_API_PORT}`;
/** The origin the API is told to allow. */
export const REAL_WEB_ORIGIN = `http://localhost:${REAL_WEB_PORT}`;

/** Where the export built for these runs goes. `build/` is ignored by git, lint and formatting. */
export const REAL_EXPORT_DIRECTORY = path.join(MEMBER_DIRECTORY, 'build', 'web-real-api');

// This app's types give every environment variable the type `any`.
const inherited = process.env as Record<string, string | undefined>;

/**
 * The Postgres database the API is started against: `TEST_DATABASE_URL` from
 * the environment, or from `apps/api/.env`, the same choice the API's own
 * tests make.
 */
export function realDatabaseUrl(): string {
  const fromEnvironment = inherited.TEST_DATABASE_URL;
  if (fromEnvironment) return fromEnvironment;
  try {
    const fromFile = parseEnv(
      readFileSync(path.join(API_DIRECTORY, '.env'), 'utf8'),
    ).TEST_DATABASE_URL;
    if (fromFile) return fromFile;
  } catch {
    // No file: fall through to the message below.
  }
  throw new Error(
    'TEST_DATABASE_URL is not set. Copy apps/api/.env.example to apps/api/.env, or set the variable, and see apps/api/README.md for creating the local database.',
  );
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

/** Runs a command to its end, showing its output, and fails if it does. */
async function run(
  command: string,
  args: readonly string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
): Promise<void> {
  const child = spawn(command, args, { ...options, stdio: 'inherit' });
  const failedToStart = new Promise<never>((_, reject) => child.on('error', reject));
  const exitCode = await Promise.race([waitForClose(child), failedToStart]);
  if (exitCode !== 0) {
    throw new Error(`"${command} ${args.join(' ')}" failed with exit code ${String(exitCode)}.`);
  }
}

/**
 * Builds the web export with the address of the API these runs start compiled
 * in. Everything else is the same build as `pnpm export:web`.
 */
export async function exportWebForRealApi(): Promise<void> {
  const expo = path.join(MEMBER_DIRECTORY, 'node_modules', 'expo', 'bin', 'cli');
  await run(
    process.execPath,
    [expo, 'export', '--platform', 'web', '--output-dir', REAL_EXPORT_DIRECTORY],
    {
      cwd: MEMBER_DIRECTORY,
      env: environmentWith({
        // A variable already in the environment wins over the same one in `.env`.
        EXPO_PUBLIC_API_BASE_URL: REAL_API_BASE_URL,
        EXPO_PUBLIC_ANDROID_STORE_URL: '',
        EXPO_PUBLIC_IOS_STORE_URL: '',
        EXPO_NO_TELEMETRY: '1',
        CI: '1',
      }),
    },
  );
}

export interface RunningApi {
  readonly baseUrl: string;
  /** Everything the service has written to standard output so far: one JSON line per event. */
  readonly output: () => string;
  /** Stops the service and waits until the process has ended. */
  stop(): Promise<void>;
}

/**
 * Starts the real API (`node src/main.ts` in `apps/api`) against the real
 * Postgres and waits until it is listening. Only the export's origin may read
 * its answers, as in a deployment.
 */
export async function startRealApi(): Promise<RunningApi> {
  const child = spawn(process.execPath, ['src/main.ts'], {
    cwd: API_DIRECTORY,
    env: environmentWith({
      DATABASE_URL: realDatabaseUrl(),
      CORS_ALLOWED_ORIGINS: REAL_WEB_ORIGIN,
      MINIMUM_VERSION_ANDROID: '0.1.0',
      MINIMUM_VERSION_IOS: '0.1.0',
      HOST: '127.0.0.1',
      PORT: String(REAL_API_PORT),
    }),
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

  return {
    baseUrl: REAL_API_BASE_URL,
    output: () => stdout,
    async stop() {
      child.kill('SIGTERM');
      await closed;
    },
  };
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

  await new Promise<void>((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) =>
      reject(
        error.code === 'EADDRINUSE'
          ? new Error(`Port ${port} is already in use, so the export cannot be served there.`)
          : error,
      ),
    );
    server.listen(port, '127.0.0.1', () => resolve());
  });
  return server;
}

/** Stops a server started by `serveExport`, dropping connections a browser left open. */
export function stopServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}
