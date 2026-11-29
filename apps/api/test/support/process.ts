import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

/** The `apps/api` directory, where the package scripts run. */
export const API_DIRECTORY = fileURLToPath(new URL('../..', import.meta.url));

export interface Finished {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Only what a child process needs to run at all. Nothing from the developer's
 * own configuration leaks into a test this way.
 */
function baseEnvironment(): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const name of ['PATH', 'HOME', 'GOPATH', 'OASDIFF_BIN']) {
    const value = process.env[name];
    if (value !== undefined) environment[name] = value;
  }
  return environment;
}

function start(file: string, args: readonly string[], environment: Record<string, string>) {
  return spawn(process.execPath, [file, ...args], {
    cwd: API_DIRECTORY,
    env: { ...baseEnvironment(), ...environment },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** Runs `node <file>` in `apps/api` with exactly the given environment and waits for it to end. */
export function runNode(
  file: string,
  environment: Record<string, string> = {},
  args: readonly string[] = [],
): Promise<Finished> {
  return new Promise((resolve, reject) => {
    const child = start(file, args, environment);
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr?.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', reject);
    child.on('close', (exitCode) => resolve({ exitCode, stdout, stderr }));
  });
}

/** A port that was free a moment ago. */
export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

export interface RunningService {
  readonly baseUrl: string;
  /** Everything the service has written to standard output so far. */
  readonly output: () => string;
  stop(): Promise<Finished>;
}

/** Starts the real service (`node src/main.ts`) and waits until it is listening. */
export async function startService(environment: Record<string, string>): Promise<RunningService> {
  const port = await freePort();
  const child: ChildProcess = start('src/main.ts', [], {
    ...environment,
    HOST: '127.0.0.1',
    PORT: String(port),
  });

  let stdout = '';
  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
  const closed = new Promise<Finished>((resolve) => {
    child.on('close', (exitCode) => resolve({ exitCode, stdout, stderr }));
  });

  await new Promise<void>((resolve, reject) => {
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
      if (stdout.includes('"event":"listening"')) resolve();
    });
    child.on('error', reject);
    void closed.then((finished) =>
      reject(new Error(`The service stopped before it was listening:\n${finished.stderr}`)),
    );
  });

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    output: () => stdout,
    stop() {
      child.kill('SIGTERM');
      return closed;
    },
  };
}
