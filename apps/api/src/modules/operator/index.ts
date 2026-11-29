import { parseArgs } from 'node:util';

import { emailAddressSchema, invitationCodeSchema } from '@app/contract';

import { recordAccountEvent } from '../account-events/index.ts';
import type { Member } from '../accounts/index.ts';
import { lockMemberByEmail, setMemberStatus } from '../accounts/index.ts';
import type { Clock } from '../clock/index.ts';
import type { Db, Executor } from '../database/index.ts';
import {
  createInvitations,
  INVITATION_LIFETIME_MS,
  invitationLink,
  INVITATIONS_PER_COMMAND,
  isInvitationLabel,
  revokeInvitation,
} from '../invitations/index.ts';
import { purgeStaleData } from '../retention/index.ts';
import { endAllSessions } from '../sessions/index.ts';
import { discardCodesFor } from '../sign-in/index.ts';

// The operator's commands. They are the only way to create or revoke an
// invitation and to suspend or restore an account: no route does either.
// Each runs with the service's own configuration, against its database.

export const operatorCommands = [
  'invite:create',
  'invite:revoke',
  'account:suspend',
  'account:restore',
  'account:end-sessions',
  'data:purge',
] as const;
export type OperatorCommand = (typeof operatorCommands)[number];

export const USAGE = [
  'Commands:',
  `  invite:create --count N [--label x]   Create N invitations (1 to ${INVITATIONS_PER_COMMAND}) and print their links and codes.`,
  '                                        A label is 1 to 24 lower-case letters, digits or hyphens.',
  '                                        It is a note for you, such as "pilot-1": not a person\'s name.',
  '                                        The codes are printed once. Do not keep the output.',
  '  invite:revoke <code>                  Revoke an invitation that has not been used.',
  '  account:suspend <email>               Suspend an account and end its sessions.',
  '  account:restore <email>               Lift the suspension of an account.',
  '  account:end-sessions <email>          End every session of an account.',
  '  data:purge                            Delete everything that has been kept as long as it may be.',
].join('\n');

export interface OperatorDependencies {
  readonly db: Db;
  readonly clock: Clock;
  /** Where the member web app is served, with no trailing slash. Invitation links start with it. */
  readonly memberAppUrl: string;
  /** Writes one line of the command's answer. */
  readonly print: (line: string) => void;
  /** Writes one line saying what was wrong with the command. */
  readonly complain: (line: string) => void;
}

/** What a command was asked wrongly, in words for the operator. Nothing is changed when it is thrown. */
class UsageError extends Error {}

function isCommand(name: string | undefined): name is OperatorCommand {
  return operatorCommands.includes(name as OperatorCommand);
}

/** The one value a command takes after its name, such as an email address. */
function onlyValue(rest: readonly string[], what: string): string {
  const [value, ...more] = rest;
  if (value === undefined || more.length > 0)
    throw new UsageError(`Give ${what}, and nothing else.`);
  return value;
}

function emailFrom(rest: readonly string[]): string {
  const parsed = emailAddressSchema.safeParse(onlyValue(rest, 'one email address'));
  if (!parsed.success) throw new UsageError('That is not an email address.');
  return parsed.data;
}

async function createInvitationsCommand(
  rest: readonly string[],
  { db, clock, memberAppUrl, print }: OperatorDependencies,
): Promise<void> {
  let options: { count?: string; label?: string };
  try {
    options = parseArgs({
      args: [...rest],
      options: { count: { type: 'string' }, label: { type: 'string' } },
      allowPositionals: false,
      strict: true,
    }).values;
  } catch {
    throw new UsageError('Use: invite:create --count N [--label x]');
  }

  const { count, label } = options;
  if (
    count === undefined ||
    !/^[1-9]\d{0,2}$/.test(count) ||
    Number(count) > INVITATIONS_PER_COMMAND
  ) {
    throw new UsageError(`--count must be a whole number from 1 to ${INVITATIONS_PER_COMMAND}.`);
  }
  if (label !== undefined && !isInvitationLabel(label)) {
    throw new UsageError(
      'A label must be 1 to 24 lower-case letters, digits or hyphens. It is a note for you, such as "pilot-1": not a person\'s name, and nothing else that describes a person.',
    );
  }

  const now = clock();
  const codes = await createInvitations(db, {
    count: Number(count),
    now,
    ...(label === undefined ? {} : { label }),
  });
  const expires = new Date(now.getTime() + INVITATION_LIFETIME_MS).toISOString();
  print(
    `Created ${codes.length} ${codes.length === 1 ? 'invitation' : 'invitations'}. Each works once, until ${expires}.`,
  );
  print('The codes are shown now and stored nowhere: they cannot be shown again.');
  for (const code of codes) {
    print('');
    print(`Link: ${invitationLink(memberAppUrl, code)}`);
    print(`Code: ${code}`);
  }
}

async function revokeInvitationCommand(
  rest: readonly string[],
  { db, clock, print }: OperatorDependencies,
): Promise<void> {
  const parsed = invitationCodeSchema.safeParse(onlyValue(rest, 'one invitation code'));
  if (!parsed.success) throw new UsageError('That is not an invitation code.');
  // The code may be given as the whole link.
  const code = parsed.data.includes('#')
    ? parsed.data.slice(parsed.data.indexOf('#') + 1)
    : parsed.data;

  if (!(await revokeInvitation(db, code, clock()))) {
    throw new UsageError(
      'No invitation was revoked. The code is unknown, or the invitation was already used or revoked.',
    );
  }
  print('The invitation is revoked. It is refused from now on.');
}

/**
 * Finds the member a command is about, inside the command's transaction, and
 * locks the member's row until the command has finished. Signing in takes
 * the same lock, so a sign-in that is under way has either finished, and its
 * session is there for the command to end, or has not started and will see
 * what the command did.
 */
async function memberFor(db: Executor, email: string): Promise<Member> {
  const found = await lockMemberByEmail(db, email);
  if (!found) throw new UsageError('No account has that email address.');
  return found;
}

async function suspendCommand(
  rest: readonly string[],
  { db, clock, print }: OperatorDependencies,
): Promise<void> {
  const email = emailFrom(rest);
  const now = clock();
  const ended = await db.transaction(async (tx) => {
    const found = await memberFor(tx, email);
    await setMemberStatus(tx, found.id, 'suspended');
    const sessions = await endAllSessions(tx, found.id, now);
    // A code that was sent before the suspension must not work after it.
    // Verification refuses a suspended member anyway; this removes the code.
    await discardCodesFor(tx, email);
    await recordAccountEvent(tx, { memberId: found.id, kind: 'suspended', at: now });
    return sessions;
  });
  print(`The account is suspended. Sessions ended: ${ended}.`);
}

async function restoreCommand(
  rest: readonly string[],
  { db, clock, print }: OperatorDependencies,
): Promise<void> {
  const email = emailFrom(rest);
  const now = clock();
  await db.transaction(async (tx) => {
    const found = await memberFor(tx, email);
    await setMemberStatus(tx, found.id, 'active');
    await recordAccountEvent(tx, { memberId: found.id, kind: 'restored', at: now });
  });
  print('The suspension is lifted. The person can sign in again.');
}

async function endSessionsCommand(
  rest: readonly string[],
  { db, clock, print }: OperatorDependencies,
): Promise<void> {
  const email = emailFrom(rest);
  const now = clock();
  const ended = await db.transaction(async (tx) => {
    const found = await memberFor(tx, email);
    const sessions = await endAllSessions(tx, found.id, now);
    await recordAccountEvent(tx, { memberId: found.id, kind: 'sessions_ended', at: now });
    return sessions;
  });
  print(`Sessions ended: ${ended}. The person has to sign in again everywhere.`);
}

async function purgeCommand(
  rest: readonly string[],
  { db, clock, print }: OperatorDependencies,
): Promise<void> {
  if (rest.length > 0) throw new UsageError('data:purge takes nothing after its name.');
  const removed = await purgeStaleData(db, clock());
  print('Deleted what has been kept as long as it may be:');
  print(`  sign-in codes: ${removed.signInCodes}`);
  print(`  limit counts: ${removed.rateLimits}`);
  print(`  sessions: ${removed.sessions}`);
  print(`  invitations: ${removed.invitations}`);
  print(`  account events: ${removed.accountEvents}`);
  print(`  closed-account records: ${removed.closedAccounts}`);
}

const run: Record<
  OperatorCommand,
  (rest: readonly string[], dependencies: OperatorDependencies) => Promise<void>
> = {
  'invite:create': createInvitationsCommand,
  'invite:revoke': revokeInvitationCommand,
  'account:suspend': suspendCommand,
  'account:restore': restoreCommand,
  'account:end-sessions': endSessionsCommand,
  'data:purge': purgeCommand,
};

/**
 * Runs one operator command: its name, then what it takes. Returns the exit
 * code: 0 when the command did what was asked, 1 when it was asked wrongly
 * or had nothing to act on, and then nothing was changed.
 *
 * What a command prints never includes an email address: the operator typed
 * it, and the output may be kept in a terminal's history or a log.
 */
export async function runOperatorCommand(
  args: readonly string[],
  dependencies: OperatorDependencies,
): Promise<number> {
  const [name, ...rest] = args;
  if (!isCommand(name)) {
    dependencies.complain(name === undefined ? 'No command was given.' : 'That is not a command.');
    dependencies.complain(USAGE);
    return 1;
  }
  try {
    await run[name](rest, dependencies);
    return 0;
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    dependencies.complain(error.message);
    return 1;
  }
}
