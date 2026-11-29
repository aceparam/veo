import { runOperatorCommand } from '../../src/modules/operator/index.ts';
import type { TestApp } from './app.ts';
import { MEMBER_ORIGIN } from './app.ts';

/** Where the test service says the member web app is served. */
export const TEST_MEMBER_APP_URL = `${MEMBER_ORIGIN}/app`;

export interface CommandResult {
  readonly exitCode: number;
  /** What the command printed, line by line. */
  readonly printed: string[];
  /** What the command complained about, line by line. */
  readonly complaints: string[];
}

/**
 * Runs an operator command against the database and the clock of a test API,
 * the way `src/operator.ts` runs it against the service's.
 */
export async function runCommand(
  testApp: TestApp,
  args: readonly string[],
): Promise<CommandResult> {
  const printed: string[] = [];
  const complaints: string[] = [];
  const exitCode = await runOperatorCommand(args, {
    db: testApp.db,
    clock: testApp.clock.now,
    memberAppUrl: TEST_MEMBER_APP_URL,
    print: (line) => printed.push(line),
    complain: (line) => complaints.push(line),
  });
  return { exitCode, printed, complaints };
}

/** The codes an `invite:create` run printed. */
export function codesPrinted(result: CommandResult): string[] {
  return result.printed
    .filter((line) => line.startsWith('Code: '))
    .map((line) => line.slice('Code: '.length));
}

/** The links an `invite:create` run printed. */
export function linksPrinted(result: CommandResult): string[] {
  return result.printed
    .filter((line) => line.startsWith('Link: '))
    .map((line) => line.slice('Link: '.length));
}
