import { INVITATION_LIFETIME_DAYS } from '@app/contract';

import { countMembers } from '../accounts/index.ts';
import type { Clock } from '../clock/index.ts';
import type { Db } from '../database/index.ts';
import { countUsableInvitations } from '../invitations/index.ts';

/**
 * `members:count`: before each invitation, the accounts and the invitations
 * that could still create one, against the pilot's limit (decided by the
 * founder on 2026-12-01, in the design of `add-terms-and-privacy-notice`;
 * the limit is its decision 1).
 *
 * It prints numbers and nothing else: no address, code, label or
 * identifier. It reads only, in one read-only transaction, so that both
 * numbers are of the same moment. It logs nothing.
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
}

export async function countMembersAndInvitations(db: Db, clock: Clock): Promise<MembersCount> {
  const now = clock();
  const { members, openInvitations } = await db.transaction(
    async (tx) => ({
      members: await countMembers(tx),
      openInvitations: await countUsableInvitations(tx, now),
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
  };
}

/** What `members:count` prints: four lines of numbers. */
export function membersCountLines(counted: MembersCount): string[] {
  return [
    `Accounts: ${String(counted.accounts)}, of which suspended: ${String(counted.suspended)}. Suspended accounts and the founder’s own count.`,
    `Open invitations: ${String(counted.openInvitations)}. These were created in the last ${String(INVITATION_LIFETIME_DAYS)} days and are not used, revoked or expired.`,
    `Accounts, plus open invitations, plus the one about to be created: ${String(counted.withTheNext)}. The limit is ${String(PILOT_ACCOUNT_LIMIT)}: ten members besides the founder, and the founder’s own account.`,
    counted.nextFits
      ? 'One more invitation fits the limit.'
      : 'One more invitation does NOT fit the limit. Do not create it.',
  ];
}
