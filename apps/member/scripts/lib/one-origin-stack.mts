// The production arrangement, as the one-origin browser test reaches it
// (`pnpm test:one-origin`): both container images behind the server's own
// scripts, a database, and a stand-in for the email delivery service, on
// this machine under `.localhost` names.
//
// `scripts/one-origin.mts` brings it up with `deploy/test/arrangement.mjs`
// before the tests start and takes it down afterwards. That tool runs the
// server's scripts, which run as root; it puts `sudo` in front of itself, so
// nothing here does.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import https from 'node:https';
import path from 'node:path';

/** The `apps/member` directory. */
const MEMBER_DIRECTORY = path.join(import.meta.dirname, '..', '..');
const REPOSITORY_DIRECTORY = path.join(MEMBER_DIRECTORY, '..', '..');
const TOOL = path.join(REPOSITORY_DIRECTORY, 'deploy', 'test', 'arrangement.mjs');

/** The name the tool knows this arrangement by. */
export const ARRANGEMENT_NAME = 'one-origin';

/** The contact address the images under test are built with (see `.github/workflows/ci.yml`). */
export const ONE_ORIGIN_CONTACT_EMAIL = 'help@example.com';

/** The address the API under test sends email from, which `deploy/compose.ci.yaml` gives it. */
export const ONE_ORIGIN_FROM_ADDRESS = 'signin@example.com';

/** What `deploy/test/arrangement.mjs up` prints about a running arrangement. */
export interface RunningArrangement {
  /** The origin of the member app and the API: `https://app.localhost`. */
  readonly memberOrigin: string;
  /**
   * The name the web image under test was built under: a made-up one, which
   * the screens and the emails must say in place of the message catalogue's.
   */
  readonly productName: string;
  /**
   * The name of the person who runs the service, which the web image under
   * test was built with, made up like the other: the sign-up screen says it.
   */
  readonly responsibleName: string;
  readonly httpPort: number;
  readonly httpsPort: number;
  /** The file holding the web server's own certificate authority. */
  readonly webAuthority: string;
  /** The public keys of that authority, as a browser names a key it is told to accept. */
  readonly webAuthorityKeyHashes: readonly string[];
  /** The address of the web server's container. */
  readonly webAddress: string;
  /** The tests' window into the email stand-in. */
  readonly emailWindow: string;
  /** Whether the API logs to the system journal here, as on the server. */
  readonly journal: boolean;
  readonly stateFile: string;
}

// This app's types give every environment variable the type `any`.
const inherited = process.env as Record<string, string | undefined>;

/** Runs the tool. Returns its status and what it wrote. */
export function arrangementTool(args: readonly string[]) {
  const [command, ...rest] = args;
  // The name goes before anything that is handed on to another program.
  const result = spawnSync(
    process.execPath,
    [TOOL, command ?? '', '--name', ARRANGEMENT_NAME, ...rest],
    {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function tool(args: readonly string[]): string {
  const { status, stdout, stderr } = arrangementTool(args);
  if (status !== 0) {
    throw new Error(
      `"arrangement.mjs ${args.join(' ')}" failed with status ${String(status)}.\n${stderr}`,
    );
  }
  return stdout;
}

/** The arrangement `scripts/one-origin.mts` brought up, from the file it names in the environment. */
export function runningArrangement(): RunningArrangement {
  const file = inherited.ONE_ORIGIN_STATE;
  if (!file) {
    throw new Error(
      'ONE_ORIGIN_STATE is not set. Run the one-origin test with "pnpm --filter @app/member test:one-origin", which starts the arrangement first.',
    );
  }
  return { ...(JSON.parse(readFileSync(file, 'utf8')) as RunningArrangement), stateFile: file };
}

/** Docker Compose on the arrangement: `compose('stop', 'api')`. Fails if the command does. */
export function compose(...args: string[]): string {
  return tool(['compose', '--', ...args]);
}

/** Creates one invitation with the server's operator wrapper, on a terminal of its own. */
export function createInvitation(): { link: string; code: string } {
  return JSON.parse(tool(['invite'])) as { link: string; code: string };
}

/** Everything the API (or the web server) has written since the arrangement came up, a line each. */
export function logLines(service: 'api' | 'web'): string[] {
  return tool(['log', service]).split('\n').filter(Boolean);
}

/** One line of the API's log. */
export interface ApiLogLine {
  readonly event?: string;
  readonly method?: string;
  readonly route?: string;
  readonly status?: number;
}

export function apiLog(): ApiLogLine[] {
  return logLines('api').flatMap((line) => {
    try {
      return [JSON.parse(line) as ApiLogLine];
    } catch {
      return [];
    }
  });
}

/** An email as the stand-in for the delivery service was handed it. */
export interface DeliveredEmail {
  readonly from: string;
  readonly to: readonly string[];
  readonly subject: string;
  readonly text: string;
  readonly reply_to?: string;
}

/** Every email the stand-in has accepted so far, oldest first. */
export async function deliveredEmails(running: RunningArrangement): Promise<DeliveredEmail[]> {
  const answer = await fetch(`${running.emailWindow}/messages`);
  return (await answer.json()) as DeliveredEmail[];
}

/** How the delivery service's stand-in answers from now on. */
export async function emailServiceBehaves(
  running: RunningArrangement,
  behaviour: { mode: 'accept' | 'refuse' | 'quota' | 'slow'; delayMs?: number },
): Promise<void> {
  const answer = await fetch(`${running.emailWindow}/behaviour`, {
    method: 'POST',
    body: JSON.stringify(behaviour),
  });
  if (!answer.ok) throw new Error('The email stand-in did not take the instruction.');
}

export interface DirectAnswer {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly text: string;
}

/**
 * One request to a name the web server answers on, made by this process and
 * not by a browser, on a connection of its own, with the web server's
 * certificate checked against its own authority.
 */
export function directRequest(
  running: RunningArrangement,
  options: {
    name?: string;
    method?: string;
    path: string;
    headers?: Record<string, string>;
    body?: string;
  },
): Promise<DirectAnswer> {
  const name = options.name ?? new URL(running.memberOrigin).hostname;
  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        host: '127.0.0.1',
        port: running.httpsPort,
        servername: name,
        method: options.method ?? 'GET',
        path: options.path,
        headers: { Host: name, ...options.headers },
        ca: readFileSync(running.webAuthority),
        agent: false,
        timeout: 30_000,
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (text += chunk));
        response.on('end', () =>
          resolve({ status: response.statusCode ?? 0, headers: response.headers, text }),
        );
      },
    );
    request.on('timeout', () => request.destroy(new Error('The request timed out.')));
    request.on('error', reject);
    request.end(options.body);
  });
}
