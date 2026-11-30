import { purgeAccountEvents } from '../account-events/index.ts';
import { purgeClosedAccounts } from '../accounts/index.ts';
import type { Executor } from '../database/index.ts';
import { purgeInvitations } from '../invitations/index.ts';
import { purgeRateLimits } from '../rate-limits/index.ts';
import { purgeSessions } from '../sessions/index.ts';
import { purgeCodes } from '../sign-in/index.ts';

/** How many records of each kind one purge removed. */
export interface PurgeResult {
  readonly signInCodes: number;
  readonly rateLimits: number;
  readonly sessions: number;
  readonly invitations: number;
  readonly accountEvents: number;
  readonly closedAccounts: number;
}

/**
 * Deletes everything that has been kept as long as it may be, with one
 * statement per table:
 *
 * - codes requested 24 hours ago or earlier;
 * - limit counts that began 24 hours ago or earlier;
 * - sessions that ended or expired 30 days ago or earlier;
 * - invitations used or expired 30 days ago or earlier;
 * - account events from 90 days ago or earlier;
 * - closed-account records whose 180 days are over.
 *
 * It runs on the schedule in `schedule.ts`, whenever a code is requested,
 * and on demand as the `data:purge` command. Each module deletes its own
 * rows; this only calls them in turn.
 */
export async function purgeStaleData(db: Executor, now: Date): Promise<PurgeResult> {
  // Codes first: a code for sign-up refers to an invitation.
  const signInCodes = await purgeCodes(db, now);
  const rateLimits = await purgeRateLimits(db, now);
  const sessions = await purgeSessions(db, now);
  const invitations = await purgeInvitations(db, now);
  const accountEvents = await purgeAccountEvents(db, now);
  const closedAccounts = await purgeClosedAccounts(db, now);
  return { signInCodes, rateLimits, sessions, invitations, accountEvents, closedAccounts };
}
