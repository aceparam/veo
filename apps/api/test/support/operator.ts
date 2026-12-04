import type { NoticeSettings, ProfileEmailWording } from '../../src/modules/operator/index.ts';
import { runOperatorCommand } from '../../src/modules/operator/index.ts';
import type { TestApp } from './app.ts';
import { MEMBER_ORIGIN, TEST_CONTACT } from './app.ts';

/** What the profile commands' emails are worded with in the tests. */
export const TEST_EMAIL_WORDING: ProfileEmailWording = {
  productName: 'Pilot Name',
  contact: TEST_CONTACT,
};

/** Where the test service says the member web app is served. */
export const TEST_MEMBER_APP_URL = `${MEMBER_ORIGIN}/app`;

export interface CommandOptions {
  readonly interactive?: boolean;
  readonly invitationsForTheFounderOnly?: boolean;
  readonly notices?: NoticeSettings;
  readonly emailWording?: ProfileEmailWording | null;
}

export interface CommandResult {
  readonly exitCode: number;
  /** What the command printed, line by line. */
  readonly printed: string[];
  /** What the command complained about, line by line. */
  readonly complaints: string[];
  /** What the command asked for on standard input, question by question. */
  readonly asked: string[];
}

/**
 * Runs an operator command against the database and the clock of a test API,
 * the way `src/operator.ts` runs it against the service's.
 *
 * `input` is what the command finds on standard input: the email address or
 * the invitation code, or several lines, one for each question. Without it,
 * standard input ends with nothing on it.
 *
 * `options` says what the command is run with besides: whether a person is
 * at a terminal (not, unless said), whether invitations are for the founder
 * alone (not, unless said: the tests of invitations that are not about the
 * gate run as a deployment whose documents are published would), and what
 * `members:notify` sends with.
 */
export async function runCommand(
  testApp: TestApp,
  args: readonly string[],
  input?: string,
  options: CommandOptions = {},
): Promise<CommandResult> {
  const printed: string[] = [];
  const complaints: string[] = [];
  const asked: string[] = [];
  const lines = input === undefined ? [] : input.split('\n');
  const exitCode = await runOperatorCommand(args, {
    db: testApp.db,
    clock: testApp.clock.now,
    memberAppUrl: TEST_MEMBER_APP_URL,
    ask: (question) => {
      asked.push(question);
      return Promise.resolve(lines.shift() ?? null);
    },
    interactive: options.interactive ?? false,
    invitationsForTheFounderOnly: options.invitationsForTheFounderOnly ?? false,
    notices: options.notices ?? null,
    emailWording: options.emailWording === undefined ? TEST_EMAIL_WORDING : options.emailWording,
    print: (line) => printed.push(line),
    complain: (line) => complaints.push(line),
  });
  return { exitCode, printed, complaints, asked };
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
