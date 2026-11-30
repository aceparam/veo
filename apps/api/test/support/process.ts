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

export interface ProcessOptions {
  /**
   * What the process finds on its standard input. Without it the process has
   * no standard input at all, as before.
   */
  readonly input?: string;
  /**
   * Leaves standard input open after `input` was written, as when a person
   * or a wrapper script is still attached to it. Default: it is closed.
   */
  readonly keepInputOpen?: boolean;
  /** Options for Node itself, before the file: for example `--import` and a module. */
  readonly nodeOptions?: readonly string[];
  /**
   * Stops the process if it is still running after this long, and reports
   * `exitCode: null`. For a test that expects the process to end by itself:
   * should it listen instead, the test fails without leaving it behind.
   */
  readonly killAfterMs?: number;
}

function start(
  file: string,
  args: readonly string[],
  environment: Record<string, string>,
  options: ProcessOptions = {},
) {
  const child = spawn(process.execPath, [...(options.nodeOptions ?? []), file, ...args], {
    cwd: API_DIRECTORY,
    env: { ...baseEnvironment(), ...environment },
    stdio: [options.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  });
  if (options.input !== undefined) {
    // The process may end without reading: that is not this test's failure.
    child.stdin?.on('error', () => undefined);
    child.stdin?.write(options.input);
    if (!options.keepInputOpen) child.stdin?.end();
  }
  return child;
}

/** Runs `node <file>` in `apps/api` with exactly the given environment and waits for it to end. */
export function runNode(
  file: string,
  environment: Record<string, string> = {},
  args: readonly string[] = [],
  options: ProcessOptions = {},
): Promise<Finished> {
  return new Promise((resolve, reject) => {
    const child = start(file, args, environment, options);
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr?.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', reject);
    const kill =
      options.killAfterMs === undefined
        ? undefined
        : setTimeout(() => child.kill('SIGKILL'), options.killAfterMs);
    child.on('close', (exitCode) => {
      clearTimeout(kill);
      child.stdin?.destroy();
      resolve({ exitCode, stdout, stderr });
    });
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
export async function startService(
  environment: Record<string, string>,
  options: Pick<ProcessOptions, 'nodeOptions'> = {},
): Promise<RunningService> {
  const port = await freePort();
  const child: ChildProcess = start(
    'src/main.ts',
    [],
    { ...environment, HOST: '127.0.0.1', PORT: String(port) },
    options,
  );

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
