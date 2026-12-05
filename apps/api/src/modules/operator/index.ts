import { parseArgs } from 'node:util';

import { emailAddressSchema, invitationCodeSchema } from '@app/contract';

import { deleteMemberAccount } from '../account-deletion/index.ts';
import { recordAccountEvent } from '../account-events/index.ts';
import type { Member } from '../accounts/index.ts';
import {
  clearProfileAgreements,
  CLOSED_ACCOUNT_RETENTION_MS,
  lockMemberByEmail,
  setMemberStatus,
} from '../accounts/index.ts';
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
import { clearAllWrongCodeCounts } from '../rate-limits/index.ts';
import { purgeStaleData } from '../retention/index.ts';
import { endAllSessions } from '../sessions/index.ts';
import { discardCodesFor } from '../sign-in/index.ts';
import {
  checkThePilotLimit,
  countMembersAndInvitations,
  membersCountLines,
  overTheLimitLine,
  withinThePilotLimit,
} from './count.ts';
import { FOUNDER_ONLY_EXPLANATION, FOUNDER_ONLY_OPTION, FOUNDER_WORD } from './documents-gate.ts';
import type { Ask } from './input.ts';
import type { NoticeSettings } from './notify.ts';
import { NOTIFY_USAGE, notifyMembers, NotifyUsageError } from './notify.ts';
import type { ProfileCommand, ProfileEmailWording } from './profiles.ts';
import { PROFILE_USAGE, ProfileUsageError, runProfileCommand } from './profiles.ts';

export type { MembersCount, OverTheLimit } from './count.ts';
export {
  overTheLimitLine,
  PILOT_ACCOUNT_LIMIT,
  PILOT_MEMBERS_BESIDES_THE_FOUNDER,
  withinThePilotLimit,
} from './count.ts';
export type { ConfiguredVersions, GateSources } from './documents-gate.ts';
export {
  FOUNDER_ONLY_EXPLANATION,
  FOUNDER_ONLY_OPTION,
  FOUNDER_WORD,
  invitationsForTheFounderOnly,
  reasonsForFounderOnly,
} from './documents-gate.ts';
export type { Ask, HeldAsk, LineStreams } from './input.ts';
export type { NoticeSettings } from './notify.ts';
export { SEND_WORD } from './notify.ts';
export type { ProfileCommand, ProfileEmailWording } from './profiles.ts';
export {
  PROFILE_CONFIRMATION_WORDS,
  profileCommands,
  profileEmail,
  profileTargetOf,
  removalReasonOptions,
  UNDER_REVIEW,
} from './profiles.ts';
export { createAsk } from './input.ts';

// The operator's commands. They are the only way to create or revoke an
// invitation and to suspend or restore an account: no route does either.
// Each runs against the service's database, and reads no more of the
// service's settings than it needs.
//
// A command that acts on one person or one invitation is given the email
// address or the code on standard input, never after its name: what is
// typed after a command stays in the shell's history and shows in the list
// of running programs.

export const operatorCommands = [
  'invite:create',
  'invite:revoke',
  'account:suspend',
  'account:restore',
  'account:end-sessions',
  'account:delete',
  'data:purge',
  'members:count',
  'members:notify',
  'profile:hide',
  'profile:show',
  'profile:remove',
  'profile:delete',
  'profiles:clear-agreements',
  'waits:clear-all',
] as const;
export type OperatorCommand = (typeof operatorCommands)[number];

/**
 * Whether a command needs the address of the member web app, which is the
 * one setting any command reads besides the database address. Only the
 * command that prints invitation links does.
 */
export function needsMemberAppUrl(command: OperatorCommand): boolean {
  return command === 'invite:create';
}

/**
 * `invite:create --gate` prints one of these and creates nothing: whether
 * an invitation may only be for the founder right now. The server's
 * wrapper reads it.
 */
export const GATE_OPTION = '--gate';
export const GATE_ANSWERS = {
  founderOnly: 'founder-only: yes',
  open: 'founder-only: no',
} as const;

/** The word the operator types to clear every profile agreement. */
export const CLEAR_WORD = 'CLEAR';

export const USAGE = [
  'Commands:',
  `  invite:create --count N [--label x] [--founder-only]`,
  `                                        Create N invitations (1 to ${INVITATIONS_PER_COMMAND}) and print their links and codes.`,
  '                                        A label is 1 to 24 lower-case letters, digits or hyphens.',
  '                                        It is a note for you, such as "pilot-1": not a person\'s name.',
  '                                        The codes are printed once. Do not keep the output.',
  '                                        While the documents are drafts or not yet published, it makes',
  `                                        one invitation, for the founder alone: it asks you to type ${FOUNDER_WORD},`,
  `                                        or, where nobody can be asked, needs ${FOUNDER_ONLY_OPTION}.`,
  '                                        It refuses, and creates nothing, when the accounts and the open',
  "                                        invitations, with these, would be more than the pilot's limit of eleven.",
  `  invite:create ${GATE_OPTION}                  Print "${GATE_ANSWERS.founderOnly}" or "${GATE_ANSWERS.open}" and create nothing.`,
  '  invite:revoke                         Revoke an invitation that has not been used.',
  '  account:suspend                       Suspend an account and end its sessions.',
  '  account:restore                       Lift the suspension of an account.',
  '  account:end-sessions                  End every session of an account.',
  '  account:delete                        Delete an account, as its owner can from the app. This cannot be undone.',
  '  data:purge                            Delete everything that has been kept as long as it may be.',
  "  members:count                         Count the accounts and the open invitations against the pilot's",
  '                                        limit of eleven accounts, and say whether one more invitation fits.',
  '                                        Numbers only. It changes nothing.',
  NOTIFY_USAGE,
  PROFILE_USAGE,
  '  profiles:clear-agreements [--confirmed]',
  "                                        Delete every member's agreement to show their profile, after a",
  '                                        database restore, so that no profile is shown until its member',
  `                                        agrees again. The profiles stay. Asks you to type ${CLEAR_WORD}. Prints the count.`,
  '  waits:clear-all [--confirmed]       End every wait after wrong codes, for every address: deletes every',
  '                                        count of wrong codes and nothing else. It takes no address, because',
  `                                        the counts are stored under a key the operator never holds. Asks you`,
  `                                        to type ${CLEAR_WORD}. Prints the count.`,
  '',
  'invite:revoke asks for the invitation code or link, the four account commands ask for the',
  "email address, and the four profile commands for it or the profile's address. Type it when",
  'asked, or send it as one line on standard input. Do not put it after the command: there it',
  'would stay in the shell history.',
  '',
  'Every command needs DATABASE_URL. invite:create also needs MEMBER_APP_URL and reads the three',
  'DOCUMENT_*_VERSION settings. members:notify reads the settings of the service itself, as the',
  'service does, and sends through its email sender; with --dry-run it needs no secret. The',
  'profile commands also read CONTACT_EMAIL, CONTACT_REPLY_DAYS and PRODUCT_NAME, which their',
  'emails are worded with.',
].join('\n');

export interface OperatorDependencies {
  readonly db: Db;
  readonly clock: Clock;
  /**
   * Where the member web app is served, with no trailing slash. Invitation
   * links start with it. `null` when it was not read, which is right for
   * every command but `invite:create`.
   */
  readonly memberAppUrl: string | null;
  /** Reads the one line a command is given on standard input: an email address or a code. */
  readonly ask: Ask;
  /**
   * Whether a person is at a terminal to be asked: standard input is one.
   * A command that must ask before it acts refuses otherwise, unless an
   * option says what the answer is.
   */
  readonly interactive: boolean;
  /**
   * Whether an invitation may only be for the founder right now, because
   * the documents are drafts or not yet published
   * (`invitationsForTheFounderOnly`). Read once, by whoever runs the
   * command, from the configured versions and the documents' facts.
   */
  readonly invitationsForTheFounderOnly: boolean;
  /**
   * What `members:notify` sends with: the wording's settings, the sender
   * and the daily allowance. `null` for every other command.
   */
  readonly notices: NoticeSettings | null;
  /**
   * What the profile commands' emails are worded with. `null` or left out
   * for every other command.
   */
  readonly emailWording?: ProfileEmailWording | null;
  /** Writes one line of the command's answer. */
  readonly print: (line: string) => void;
  /** Writes one line saying what was wrong with the command. */
  readonly complain: (line: string) => void;
}

/** What a command was asked wrongly, in words for the operator. Nothing is changed when it is thrown. */
class UsageError extends Error {}

export function isOperatorCommand(name: string | undefined): name is OperatorCommand {
  return operatorCommands.includes(name as OperatorCommand);
}

/** What to tell the operator about a command that does not exist. It never repeats what was typed. */
export function unknownCommandComplaint(name: string | undefined): string[] {
  return [name === undefined ? 'No command was given.' : 'That is not a command.', USAGE];
}

/**
 * The one line a command is given on standard input. Anything after the
 * command's name is refused, without being looked at and without being
 * repeated: it is most likely the address or the code, put where it would
 * be kept.
 */
async function lineFor(
  rest: readonly string[],
  ask: Ask,
  what: { readonly name: string; readonly question: string },
): Promise<string> {
  if (rest.length > 0) {
    throw new UsageError(
      `Nothing goes after this command. Do not put ${what.name} on the command line, where it stays in the shell history and shows in the list of running programs: run the command by itself and type ${what.name} when asked, or send it as one line on standard input.`,
    );
  }
  const line = await ask(what.question);
  if (line === null || line.trim() === '') {
    throw new UsageError(
      `Nothing was given. Type ${what.name} when asked, or send it as one line on standard input.`,
    );
  }
  return line;
}

async function emailFrom(rest: readonly string[], ask: Ask): Promise<string> {
  const line = await lineFor(rest, ask, {
    name: 'the email address',
    question: 'Email address of the account: ',
  });
  const parsed = emailAddressSchema.safeParse(line);
  if (!parsed.success) throw new UsageError('That is not an email address.');
  return parsed.data;
}

async function createInvitationsCommand(
  rest: readonly string[],
  dependencies: OperatorDependencies,
): Promise<void> {
  const { db, clock, memberAppUrl, print, ask } = dependencies;
  let options: { count?: string; label?: string; 'founder-only'?: boolean; gate?: boolean };
  try {
    options = parseArgs({
      args: [...rest],
      options: {
        count: { type: 'string' },
        label: { type: 'string' },
        'founder-only': { type: 'boolean' },
        gate: { type: 'boolean' },
      },
      allowPositionals: false,
      strict: true,
    }).values;
  } catch {
    throw new UsageError(`Use: invite:create --count N [--label x] [${FOUNDER_ONLY_OPTION}]`);
  }

  // What the server's wrapper asks before it runs invite:create, so that it
  // can write the line that records an invitation made under the gate (the
  // compliance review of task 3.6). One fixed line; nothing is created.
  if (options.gate === true) {
    if (Object.keys(options).length > 1) {
      throw new UsageError(`${GATE_OPTION} takes nothing else. Nothing was created.`);
    }
    print(dependencies.invitationsForTheFounderOnly ? GATE_ANSWERS.founderOnly : GATE_ANSWERS.open);
    return;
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

  if (memberAppUrl === null) {
    throw new UsageError('invite:create needs MEMBER_APP_URL, to print the invitation links.');
  }

  // The pilot's limit (decision 1 of add-terms-and-privacy-notice), counted
  // before the founder is asked anything, so that nobody types FOUNDER for
  // an invitation that will be refused. It is counted again, under a lock,
  // in the transaction that creates the invitations. No option overrides it.
  const early = await checkThePilotLimit(db, clock, Number(count));
  if (early) throw new UsageError(overTheLimitLine(early));

  // Nobody is invited on a draft (task 5.2 of add-terms-and-privacy-notice).
  if (dependencies.invitationsForTheFounderOnly) {
    for (const line of FOUNDER_ONLY_EXPLANATION) print(line);
    if (Number(count) > 1) {
      throw new UsageError(
        'Nothing was created. While the documents are drafts or not yet published, invite:create makes one invitation at a time: use --count 1.',
      );
    }
    if (options['founder-only'] === true) {
      print(`${FOUNDER_ONLY_OPTION} was given: this invitation is for the founder alone.`);
    } else if (!dependencies.interactive) {
      throw new UsageError(
        `Nothing was created. Nobody is at a terminal to be asked. If the invitation is for the founder alone, run it again with ${FOUNDER_ONLY_OPTION}.`,
      );
    } else {
      const answer = await ask(
        `Type ${FOUNDER_WORD} in capital letters if this invitation is for the founder alone, or anything else to stop: `,
      );
      if (answer?.trim() !== FOUNDER_WORD) {
        throw new UsageError('Stopped. Nothing was created.');
      }
    }
  }

  const now = clock();
  const outcome = await withinThePilotLimit(db, now, Number(count), (tx) =>
    createInvitations(tx, {
      count: Number(count),
      now,
      ...(label === undefined ? {} : { label }),
    }),
  );
  if ('refused' in outcome) throw new UsageError(overTheLimitLine(outcome.refused));
  const codes = outcome.created;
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
  { db, clock, print, ask }: OperatorDependencies,
): Promise<void> {
  const parsed = invitationCodeSchema.safeParse(
    await lineFor(rest, ask, {
      name: 'the invitation code',
      question: 'Invitation code or link: ',
    }),
  );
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
  { db, clock, print, ask }: OperatorDependencies,
): Promise<void> {
  const email = await emailFrom(rest, ask);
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
  { db, clock, print, ask }: OperatorDependencies,
): Promise<void> {
  const email = await emailFrom(rest, ask);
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
  { db, clock, print, ask }: OperatorDependencies,
): Promise<void> {
  const email = await emailFrom(rest, ask);
  const now = clock();
  const ended = await db.transaction(async (tx) => {
    const found = await memberFor(tx, email);
    const sessions = await endAllSessions(tx, found.id, now);
    await recordAccountEvent(tx, { memberId: found.id, kind: 'sessions_ended', at: now });
    return sessions;
  });
  print(`Sessions ended: ${ended}. The person has to sign in again everywhere.`);
}

/**
 * Deletes an account for a person who asked for it and cannot do it
 * themselves, for example because the account is suspended. The deletion is
 * the one the app's own route performs, so what is left behind is the same:
 * the closed-account record for its 180 days and one record that an account
 * was deleted.
 */
async function deleteCommand(
  rest: readonly string[],
  { db, clock, print, ask }: OperatorDependencies,
): Promise<void> {
  const email = await emailFrom(rest, ask);
  const now = clock();
  await db.transaction(async (tx) => {
    const found = await memberFor(tx, email);
    // The row is locked, so the member is still there.
    if (!(await deleteMemberAccount(tx, found, now))) {
      throw new Error('A member that was locked could not be deleted.');
    }
  });
  const keptUntil = new Date(now.getTime() + CLOSED_ACCOUNT_RETENTION_MS).toISOString();
  print('The account is deleted and its sessions are ended. This cannot be undone.');
  print(`One closed-account record is kept until ${keptUntil}, as after deletion from the app.`);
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
  print(`  counts of wrong codes: ${removed.wrongCodeCounts}`);
  print(`  sessions: ${removed.sessions}`);
  print(`  invitations: ${removed.invitations}`);
  print(`  account events: ${removed.accountEvents}`);
  print(`  closed-account records: ${removed.closedAccounts}`);
  print(`  copies of removed profiles: ${removed.removedProfiles}`);
}

async function countCommand(
  rest: readonly string[],
  { db, clock, print }: OperatorDependencies,
): Promise<void> {
  if (rest.length > 0) throw new UsageError('members:count takes nothing after its name.');
  for (const line of membersCountLines(await countMembersAndInvitations(db, clock))) print(line);
}

/**
 * `profiles:clear-agreements`: the step of the restore procedure that
 * deletes every profile agreement before the service reopens (the privacy
 * review of task 4.2 of add-member-profiles), so that a profile a member
 * deleted or changed after the backup was made is shown to nobody until its
 * member checks it and agrees again. It prints one line, the count, which
 * the server's wrapper writes to the system journal. Nothing about anyone.
 */
async function clearAgreementsCommand(
  rest: readonly string[],
  { db, ask, interactive, print }: OperatorDependencies,
): Promise<void> {
  const confirmed = rest.length === 1 && rest[0] === '--confirmed';
  if (rest.length > 0 && !confirmed) {
    throw new UsageError(
      'profiles:clear-agreements takes nothing after its name but --confirmed. Nothing was changed.',
    );
  }
  if (!confirmed) {
    if (!interactive) {
      throw new UsageError(
        'Nothing was changed. Nobody is at a terminal to be asked: run it again with --confirmed once you are sure.',
      );
    }
    const answer = await ask(
      `Every member's agreement to show their profile will be deleted, and no profile shown until its member agrees again. Type ${CLEAR_WORD} in capital letters to go on, or anything else to stop: `,
    );
    if (answer?.trim() !== CLEAR_WORD) throw new UsageError('Stopped. Nothing was changed.');
  }
  const cleared = await db.transaction((tx) => clearProfileAgreements(tx));
  print(`Profile agreements cleared: ${String(cleared)}.`);
}

/**
 * `waits:clear-all`: ends every wait after wrong codes (decision 2 of
 * harden-sign-in) by deleting every `code_failure` row, and nothing else.
 * The counts are stored under a keyed hash of the address, and operator
 * commands never hold the signing key, so a wait cannot be found by address:
 * this clears them all, which costs nothing but a few people's next wrong
 * codes counting from zero. It prints one line, the count, which the
 * server's wrapper writes to the system journal.
 */
async function clearWaitsCommand(
  rest: readonly string[],
  { db, ask, interactive, print }: OperatorDependencies,
): Promise<void> {
  const confirmed = rest.length === 1 && rest[0] === '--confirmed';
  if (rest.length > 0 && !confirmed) {
    throw new UsageError(
      'waits:clear-all takes nothing after its name but --confirmed. Nothing was changed.',
    );
  }
  if (!confirmed) {
    if (!interactive) {
      throw new UsageError(
        'Nothing was changed. Nobody is at a terminal to be asked: run it again with --confirmed once you are sure.',
      );
    }
    const answer = await ask(
      `Every wait after wrong codes will end, for every address. Type ${CLEAR_WORD} in capital letters to go on, or anything else to stop: `,
    );
    if (answer?.trim() !== CLEAR_WORD) throw new UsageError('Stopped. Nothing was changed.');
  }
  const cleared = await clearAllWrongCodeCounts(db);
  print(`Waits cleared: ${String(cleared)}.`);
}

function profileCommand(command: ProfileCommand) {
  return (rest: readonly string[], dependencies: OperatorDependencies) =>
    runProfileCommand(command, rest, dependencies);
}

const run: Record<
  OperatorCommand,
  (rest: readonly string[], dependencies: OperatorDependencies) => Promise<void | number>
> = {
  'invite:create': createInvitationsCommand,
  'invite:revoke': revokeInvitationCommand,
  'account:suspend': suspendCommand,
  'account:restore': restoreCommand,
  'account:end-sessions': endSessionsCommand,
  'account:delete': deleteCommand,
  'data:purge': purgeCommand,
  'members:count': countCommand,
  'members:notify': notifyMembers,
  'profile:hide': profileCommand('profile:hide'),
  'profile:show': profileCommand('profile:show'),
  'profile:remove': profileCommand('profile:remove'),
  'profile:delete': profileCommand('profile:delete'),
  'profiles:clear-agreements': clearAgreementsCommand,
  'waits:clear-all': clearWaitsCommand,
};

/**
 * Runs one operator command: its name, then what it takes. Returns the exit
 * code: 0 when the command did what was asked, 1 when it was asked wrongly
 * or had nothing to act on, and then nothing was changed, or, for
 * `members:notify`, when a member was not reached.
 *
 * What a command prints never includes an email address or anything else
 * it was given: the output may be kept in a terminal's history or a log.
 */
export async function runOperatorCommand(
  args: readonly string[],
  dependencies: OperatorDependencies,
): Promise<number> {
  const [name, ...rest] = args;
  if (!isOperatorCommand(name)) {
    for (const line of unknownCommandComplaint(name)) dependencies.complain(line);
    return 1;
  }
  try {
    return (await run[name](rest, dependencies)) ?? 0;
  } catch (error) {
    if (
      !(error instanceof UsageError) &&
      !(error instanceof NotifyUsageError) &&
      !(error instanceof ProfileUsageError)
    ) {
      throw error;
    }
    dependencies.complain(error.message);
    return 1;
  }
}
