import {
  checkInvitationRequestSchema,
  INVITATION_LIFETIME_DAYS,
  INVITATION_RETENTION_DAYS,
} from '@app/contract';
import { and, count, eq, gt, isNotNull, isNull, lte, or } from 'drizzle-orm';

import type { Clock } from '../clock/index.ts';
import type { Db, Executor } from '../database/index.ts';
import { parseInput, readJsonBody, sendError, sendTooManyRequests } from '../errors/index.ts';
import type { RateLimiter } from '../rate-limits/index.ts';
import type { AppContext } from '../request-context/index.ts';
import { generateSecret, hashSecret } from '../secrets/index.ts';
import { invitation } from './schema.ts';

/** How long an invitation can be used after it was created. */
export const INVITATION_LIFETIME_MS = INVITATION_LIFETIME_DAYS * 24 * 60 * 60 * 1000;

/** How long the record is kept after the invitation was used or expired. */
export const INVITATION_RETENTION_MS = INVITATION_RETENTION_DAYS * 24 * 60 * 60 * 1000;

/** The most invitations one run of the command creates. */
export const INVITATIONS_PER_COMMAND = 50;

/**
 * Whether text may be an invitation's label: 1 to 24 lower-case letters,
 * digits or hyphens. The shape is this narrow so that a label cannot hold a
 * name, an email address or a note about a person who has not been told
 * anything yet.
 */
export function isInvitationLabel(label: string): boolean {
  return /^[a-z0-9-]{1,24}$/.test(label);
}

/**
 * The link to send to an invited person. The code is in the fragment, the
 * part of an address a browser keeps to itself: it is not sent to a server
 * and does not appear in a referrer header.
 */
export function invitationLink(memberAppUrl: string, code: string): string {
  return `${memberAppUrl}/invitation#${code}`;
}

export interface NewInvitations {
  readonly count: number;
  /** Optional. Must pass `isInvitationLabel`. */
  readonly label?: string;
  readonly now: Date;
}

/**
 * Creates invitations and returns their codes, which exist nowhere else:
 * only the hash of each is stored. Called by the operator's command and by
 * nothing a client can reach.
 */
export async function createInvitations(db: Executor, input: NewInvitations): Promise<string[]> {
  if (!Number.isInteger(input.count) || input.count < 1 || input.count > INVITATIONS_PER_COMMAND) {
    throw new Error(`The number of invitations must be from 1 to ${INVITATIONS_PER_COMMAND}.`);
  }
  if (input.label !== undefined && !isInvitationLabel(input.label)) {
    throw new Error('The label must be 1 to 24 lower-case letters, digits or hyphens.');
  }

  const codes = Array.from({ length: input.count }, generateSecret);
  await db.insert(invitation).values(
    codes.map((code) => ({
      codeHash: hashSecret(code),
      label: input.label ?? null,
      createdAt: input.now,
      expiresAt: new Date(input.now.getTime() + INVITATION_LIFETIME_MS),
    })),
  );
  return codes;
}

/** What makes an invitation usable at `now`: not used, not revoked, not expired. */
function usableAt(now: Date) {
  return and(
    isNull(invitation.usedAt),
    isNull(invitation.revokedAt),
    gt(invitation.expiresAt, now),
  );
}

/**
 * The invitation with this code, if it can create an account now. `null` for
 * a code that is used, revoked, expired or unknown: the caller cannot tell
 * which, and so cannot say.
 */
export async function findUsableInvitation(
  db: Executor,
  code: string,
  now: Date,
): Promise<{ readonly id: string } | null> {
  const [found] = await db
    .select({ id: invitation.id })
    .from(invitation)
    .where(and(eq(invitation.codeHash, hashSecret(code)), usableAt(now)))
    .limit(1);
  return found ?? null;
}

/**
 * How many invitations could still create an account at `now`: not used,
 * not revoked, not expired. Each was created less than
 * `INVITATION_LIFETIME_DAYS` ago. A number and nothing else, for the
 * operator's count against the pilot's limit (`members:count`).
 */
export async function countUsableInvitations(db: Executor, now: Date): Promise<number> {
  const [counted] = await db.select({ invitations: count() }).from(invitation).where(usableAt(now));
  return counted?.invitations ?? 0;
}

/**
 * Marks an invitation as used by a member, if it is still usable. One
 * conditional update: of two sign-ups that reach it together, the database
 * lets one through and this returns `false` to the other.
 */
export async function claimInvitation(
  db: Executor,
  invitationId: string,
  memberId: string,
  now: Date,
): Promise<boolean> {
  const claimed = await db
    .update(invitation)
    .set({ usedAt: now, usedByMemberId: memberId })
    .where(and(eq(invitation.id, invitationId), usableAt(now)))
    .returning({ id: invitation.id });
  return claimed.length === 1;
}

/**
 * Revokes an invitation that has not been used. Returns `false` for a code
 * that is unknown, used or already revoked, and changes nothing then.
 */
export async function revokeInvitation(db: Executor, code: string, now: Date): Promise<boolean> {
  const revoked = await db
    .update(invitation)
    .set({ revokedAt: now })
    .where(
      and(
        eq(invitation.codeHash, hashSecret(code)),
        isNull(invitation.usedAt),
        isNull(invitation.revokedAt),
      ),
    )
    .returning({ id: invitation.id });
  return revoked.length === 1;
}

/**
 * Deletes invitations that were used 30 days ago or earlier, and unused ones
 * that expired 30 days ago or earlier. Returns how many. A deleted
 * invitation's code is simply unknown from then on, so it stays refused.
 */
export async function purgeInvitations(db: Executor, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - INVITATION_RETENTION_MS);
  const deleted = await db
    .delete(invitation)
    .where(
      or(
        and(isNotNull(invitation.usedAt), lte(invitation.usedAt, cutoff)),
        and(isNull(invitation.usedAt), lte(invitation.expiresAt, cutoff)),
      ),
    )
    .returning({ id: invitation.id });
  return deleted.length;
}

export interface CheckInvitationOptions {
  readonly db: Db;
  readonly clock: Clock;
  readonly limiter: RateLimiter;
}

/**
 * `POST /v1/invitations/check`: whether an invitation can create an account
 * now. It answers 200 when it can, and `invitation_not_valid` when it is
 * used, revoked, expired or unknown, without saying which.
 *
 * It reads only. Nothing a client can call creates, changes or lists
 * invitations. Guessing a code is hopeless (it is 32 random bytes) and is
 * limited per network origin all the same.
 */
export function createCheckInvitationHandler(options: CheckInvitationOptions) {
  return async (c: AppContext) => {
    const input = parseInput(checkInvitationRequestSchema, await readJsonBody(c));

    const fromOrigin = await options.limiter.countRequest('check_invitation', c.req.raw);
    if (!fromOrigin.allowed) return sendTooManyRequests(c, fromOrigin.retryAfterSeconds);

    const usable = await findUsableInvitation(options.db, input.invitationCode, options.clock());
    if (!usable) return sendError(c, 'invitation_not_valid', 'The invitation is not valid.');
    return c.json({});
  };
}
