import { purgeAccountEvents } from '../account-events/index.ts';
import { purgeClosedAccounts } from '../accounts/index.ts';
import type { Executor } from '../database/index.ts';
import { purgeInvitations } from '../invitations/index.ts';
import { purgeRemovedProfiles } from '../profiles/index.ts';
import {
  LIMIT_RETENTION_MS,
  LIMIT_WINDOW_MS,
  LONGEST_WRONG_CODE_WAIT_MS,
  purgeRateLimits,
  purgeWrongCodeCounts,
  WRONG_CODE_WAIT_ROUNDING_MS,
  WRONG_CODE_WINDOW_MS,
} from '../rate-limits/index.ts';
import { purgeSessions } from '../sessions/index.ts';
import { CODE_LIFETIME_MS, CODE_RETENTION_MS, purgeCodes } from '../sign-in/index.ts';
import { PURGE_INTERVAL_MS } from './schedule.ts';

/** How many records of each kind one purge removed. */
export interface PurgeResult {
  readonly signInCodes: number;
  readonly rateLimits: number;
  /** Counts of wrong codes (`code_failure`), deleted with the other limit counts. */
  readonly wrongCodeCounts: number;
  readonly sessions: number;
  readonly invitations: number;
  readonly accountEvents: number;
  readonly closedAccounts: number;
  /** Copies of profiles the operator removed, whose 180 days are over. */
  readonly removedProfiles: number;
}

/**
 * How long before its 24 hours are over an unused code, or a limit count,
 * is deleted: two turns of the schedule.
 *
 * "Gone within 24 hours" is what people are told of these two (the sign-up
 * notice, the privacy notice, the specs), and a purge that runs every six
 * hours cannot keep that by deleting a row only once it is 24 hours old: a
 * row that is a minute short of that when one purge runs is nearly 30 hours
 * old when the next one does. So a purge deletes every such row that would
 * pass its 24 hours before the purge after the next one: every row that is
 * 12 hours old or older. On an ordinary day no row then lives past 18
 * hours. A run that fails is tried again every five minutes, and the
 * purges would have to fail for six hours on end, on a day when nobody
 * asks for a code, before a row reached 24.
 *
 * Nothing is lost by deleting these rows early. A code can be used for ten
 * minutes and a count runs for one hour, after which the next request
 * starts it again from one; neither is read after that. `earlyPurgeProblem`
 * holds the numbers to it.
 *
 * The other five kinds of record are kept for days, are still read until
 * their time is up, and are deleted when it is, as before: six hours late
 * at the most.
 */
export const PURGE_HEADROOM_MS = 2 * PURGE_INTERVAL_MS;

/**
 * What is wrong with deleting codes and counts ahead of time, as one
 * sentence; `null` when nothing is. A row may be deleted early only when it
 * is of no more use: a code after it has stopped working, a count after its
 * hour is over. Were a period shortened, or the schedule slowed, until that
 * was no longer so, a purge would delete codes people are about to type and
 * counts that are still limiting someone.
 */
export function earlyPurgeProblem(
  periods = {
    headroomMs: PURGE_HEADROOM_MS,
    codeRetentionMs: CODE_RETENTION_MS,
    codeLifetimeMs: CODE_LIFETIME_MS,
    limitRetentionMs: LIMIT_RETENTION_MS,
    limitWindowMs: LIMIT_WINDOW_MS,
    wrongCodeWindowMs: WRONG_CODE_WINDOW_MS,
    longestWrongCodeWaitMs: LONGEST_WRONG_CODE_WAIT_MS,
    wrongCodeWaitRoundingMs: WRONG_CODE_WAIT_ROUNDING_MS,
  },
): string | null {
  if (periods.codeRetentionMs - periods.headroomMs <= periods.codeLifetimeMs) {
    return 'An unused code would be deleted while it can still be used: the purge runs too seldom for the time a code may stay stored.';
  }
  if (periods.limitRetentionMs - periods.headroomMs <= periods.limitWindowMs) {
    return 'A limit count would be deleted while it is still counting: the purge runs too seldom for the time a count may stay stored.';
  }
  // A wait begun at the end of the window still holds after it, and its end
  // is rounded up to the whole minute, so the window, the longest wait and
  // that minute must all be over before a row is deleted.
  if (
    periods.wrongCodeWindowMs + periods.longestWrongCodeWaitMs + periods.wrongCodeWaitRoundingMs >
    periods.limitRetentionMs - periods.headroomMs
  ) {
    return 'A count of wrong codes would be deleted while it, or a wait begun in it, still holds: its window, longest wait and the minute a wait is rounded up by do not fit within the time a count may stay stored, less the purge headroom.';
  }
  return null;
}

// Checked once, when the service starts or a command runs: the numbers are
// constants, so this can only fail after one of them has been changed.
const problem = earlyPurgeProblem();
if (problem !== null) throw new Error(problem);

/**
 * Deletes everything that has been kept as long as it may be, with one
 * statement per table:
 *
 * - codes requested 12 hours ago or earlier, and limit counts and counts of
 *   wrong codes that began 12 hours ago or earlier, so that none is ever
 *   stored for 24 hours (`PURGE_HEADROOM_MS`);
 * - sessions that ended or expired 30 days ago or earlier;
 * - invitations used or expired 30 days ago or earlier;
 * - account events from 90 days ago or earlier;
 * - closed-account records whose 180 days are over;
 * - copies of profiles the operator removed whose 180 days are over.
 *
 * It runs on the schedule in `schedule.ts`, whenever a code is requested,
 * and on demand as the `data:purge` command. Each module deletes its own
 * rows; this only calls them in turn.
 */
export async function purgeStaleData(db: Executor, now: Date): Promise<PurgeResult> {
  // What will have passed its 24 hours before the purge after the next one.
  const twoTurnsOn = new Date(now.getTime() + PURGE_HEADROOM_MS);
  // Codes first: a code for sign-up refers to an invitation.
  const signInCodes = await purgeCodes(db, twoTurnsOn);
  const rateLimits = await purgeRateLimits(db, twoTurnsOn);
  const wrongCodeCounts = await purgeWrongCodeCounts(db, twoTurnsOn);
  const sessions = await purgeSessions(db, now);
  const invitations = await purgeInvitations(db, now);
  const accountEvents = await purgeAccountEvents(db, now);
  const closedAccounts = await purgeClosedAccounts(db, now);
  const removedProfiles = await purgeRemovedProfiles(db, now);
  return {
    signInCodes,
    rateLimits,
    wrongCodeCounts,
    sessions,
    invitations,
    accountEvents,
    closedAccounts,
    removedProfiles,
  };
}
