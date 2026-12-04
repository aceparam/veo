import { INVITATION_LIFETIME_DAYS } from '@app/contract';
import { sql } from 'drizzle-orm';

import { countMembers } from '../accounts/index.ts';
import type { Clock } from '../clock/index.ts';
import type { Db, Executor } from '../database/index.ts';
import { countUsableInvitations } from '../invitations/index.ts';
import { countProfiles } from '../profiles/index.ts';

/**
 * `members:count`: before each invitation, the accounts and the invitations
 * that could still create one, against the pilot's limit (decided by the
 * founder on 2026-12-01, in the design of `add-terms-and-privacy-notice`;
 * the limit is its decision 1).
 *
 * It prints numbers and nothing else: no address, code, label or
 * identifier. It reads only, in one read-only transaction, so that every
 * number is of the same moment. It logs nothing. The last line counts the
 * profiles, and the hidden ones (add-member-profiles, task 2.6).
 *
 * `invite:create` holds itself to the same limit (`withinThePilotLimit`):
 * it refuses, and creates nothing, when the invitations it is asked for
 * would take the accounts and the open invitations past it.
 */

/** The pilot is for at most ten members besides the founder (decision 1 of add-terms-and-privacy-notice). */
export const PILOT_MEMBERS_BESIDES_THE_FOUNDER = 10;

/** So at most eleven accounts in all: the ten, and the founder's own. */
export const PILOT_ACCOUNT_LIMIT = PILOT_MEMBERS_BESIDES_THE_FOUNDER + 1;

export interface MembersCount {
  readonly accounts: number;
  readonly suspended: number;
  readonly openInvitations: number;
  /** Accounts, plus open invitations, plus the one about to be created. */
  readonly withTheNext: number;
  /** Whether `withTheNext` is within `PILOT_ACCOUNT_LIMIT`. */
  readonly nextFits: boolean;
  /** How many profiles there are, and how many of them the operator has hidden. */
  readonly profiles: number;
  readonly hiddenProfiles: number;
}

export async function countMembersAndInvitations(db: Db, clock: Clock): Promise<MembersCount> {
  const now = clock();
  const { members, openInvitations, profiles } = await db.transaction(
    async (tx) => ({
      members: await countMembers(tx),
      openInvitations: await countUsableInvitations(tx, now),
      profiles: await countProfiles(tx),
    }),
    { accessMode: 'read only', isolationLevel: 'repeatable read' },
  );
  const withTheNext = members.accounts + openInvitations + 1;
  return {
    accounts: members.accounts,
    suspended: members.suspended,
    openInvitations,
    withTheNext,
    nextFits: withTheNext <= PILOT_ACCOUNT_LIMIT,
    profiles: profiles.profiles,
    hiddenProfiles: profiles.hidden,
  };
}

/** What `members:count` prints: five lines of numbers. */
export function membersCountLines(counted: MembersCount): string[] {
  return [
    `Accounts: ${String(counted.accounts)}, of which suspended: ${String(counted.suspended)}. Suspended accounts and the founder’s own count.`,
    `Open invitations: ${String(counted.openInvitations)}. These were created in the last ${String(INVITATION_LIFETIME_DAYS)} days and are not used, revoked or expired.`,
    `Accounts, plus open invitations, plus the one about to be created: ${String(counted.withTheNext)}. The limit is ${String(PILOT_ACCOUNT_LIMIT)}: ten members besides the founder, and the founder’s own account.`,
    counted.nextFits
      ? 'One more invitation fits the limit.'
      : 'One more invitation does NOT fit the limit. Do not create it.',
    `Profiles: ${String(counted.profiles)}, of which hidden: ${String(counted.hiddenProfiles)}.`,
  ];
}

/**
 * Held by `invite:create` from its count until its invitations are
 * committed, so that two runs that overlap count one after the other and
 * cannot both pass. Above 2^31, so it cannot be a `hashtext` value, which
 * the members' notices lock on; not the migrations' key either.
 */
export const INVITATION_LIMIT_LOCK_KEY = 6_022_140_761;

/** What `invite:create` counted against the limit, when it refused. Numbers only. */
export interface OverTheLimit {
  readonly accounts: number;
  readonly openInvitations: number;
  readonly asked: number;
  /** Accounts, plus open invitations, plus the ones asked for. */
  readonly total: number;
  /** How many more invitations fit the limit now: 0 or more. */
  readonly room: number;
}

function overTheLimit(
  accounts: number,
  openInvitations: number,
  asked: number,
): OverTheLimit | null {
  const total = accounts + openInvitations + asked;
  if (total <= PILOT_ACCOUNT_LIMIT) return null;
  return {
    accounts,
    openInvitations,
    asked,
    total,
    room: Math.max(0, PILOT_ACCOUNT_LIMIT - accounts - openInvitations),
  };
}

/**
 * Whether `asked` more invitations would take the pilot past its limit,
 * by a read-only count of one moment. `null` when they fit. `invite:create`
 * asks this before it asks the founder anything; `withinThePilotLimit`
 * counts again, under the lock, before it creates.
 */
export async function checkThePilotLimit(
  db: Db,
  clock: Clock,
  asked: number,
): Promise<OverTheLimit | null> {
  const counted = await countMembersAndInvitations(db, clock);
  return overTheLimit(counted.accounts, counted.openInvitations, asked);
}

/**
 * Counts the accounts and the open invitations and, only when `asked`
 * more fit the limit, runs `create` in the same transaction. Returns what
 * `create` returned, or what was counted when they do not fit, and then
 * nothing was created.
 *
 * The transaction first takes `INVITATION_LIMIT_LOCK_KEY`, until it ends,
 * so a second run waits for the first to commit, then counts what it
 * created. It is READ COMMITTED on purpose: each count then sees what was
 * committed before the lock was taken (a repeatable-read snapshot would be
 * taken by the lock's own statement, before the wait). The two counts are
 * two statements, so the invitations are counted first: a sign-up, which
 * uses an invitation and creates an account in one transaction, that
 * commits between them is then counted twice, never not at all. The count
 * can be one too high for that instant, never too low.
 */
export async function withinThePilotLimit<T>(
  db: Db,
  now: Date,
  asked: number,
  create: (tx: Executor) => Promise<T>,
): Promise<{ readonly created: T } | { readonly refused: OverTheLimit }> {
  return db.transaction(
    async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(${sql.raw(String(INVITATION_LIMIT_LOCK_KEY))})`,
      );
      const openInvitations = await countUsableInvitations(tx, now);
      const { accounts } = await countMembers(tx);
      const refused = overTheLimit(accounts, openInvitations, asked);
      if (refused) return { refused };
      return { created: await create(tx) };
    },
    { isolationLevel: 'read committed' },
  );
}

/** The one line `invite:create` refuses with: numbers only. */
export function overTheLimitLine(counted: OverTheLimit): string {
  const room =
    counted.room === 0
      ? 'No more invitations fit.'
      : `${String(counted.room)} more ${counted.room === 1 ? 'invitation fits' : 'invitations fit'}.`;
  return `Nothing was created: it would pass the pilot’s limit. Accounts: ${String(counted.accounts)}, open invitations: ${String(counted.openInvitations)}, asked for: ${String(counted.asked)}, in all: ${String(counted.total)}. The limit is ${String(PILOT_ACCOUNT_LIMIT)}. ${room}`;
}
