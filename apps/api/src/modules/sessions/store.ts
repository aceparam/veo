import type { ClientPlatform } from '@app/contract';
import {
  ENDED_SESSION_RETENTION_DAYS,
  SESSION_IDLE_DAYS,
  SESSION_MAX_DAYS,
} from '@app/contract';
import { and, eq, isNull, lte, or } from 'drizzle-orm';

import type { Executor } from '../database/index.ts';
import { constantTimeEqual, generateSecret, hashSecret } from '../secrets/index.ts';
import type { SessionChannel } from './schema.ts';
import { session } from './schema.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** A session ends when it has not been used for this long. */
export const SESSION_IDLE_MS = SESSION_IDLE_DAYS * DAY_MS;

/** A session ends this long after it began, however recently it was used. */
export const SESSION_ABSOLUTE_MS = SESSION_MAX_DAYS * DAY_MS;

/** The time of last use is written at most this often. */
export const LAST_USED_INTERVAL_MS = 60 * 60 * 1000;

/** How long the record of a session is kept after it ended or expired. */
export const SESSION_RETENTION_MS = ENDED_SESSION_RETENTION_DAYS * DAY_MS;

/** What a session secret looks like: 32 random bytes as URL-safe text. */
const SECRET_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export interface NewSession {
  readonly memberId: string;
  /** How the secret will be carried. It is fixed here and never changes. */
  readonly channel: SessionChannel;
  readonly platform: ClientPlatform;
  readonly now: Date;
}

export interface StartedSession {
  readonly id: string;
  /** The secret, returned once. Only its hash is stored. */
  readonly secret: string;
}

/** Starts a session for a member and returns its secret, which exists nowhere else. */
export async function startSession(db: Executor, input: NewSession): Promise<StartedSession> {
  const secret = generateSecret();
  const [created] = await db
    .insert(session)
    .values({
      memberId: input.memberId,
      secretHash: hashSecret(secret),
      channel: input.channel,
      clientPlatform: input.platform,
      createdAt: input.now,
      lastUsedAt: input.now,
      expiresAt: new Date(input.now.getTime() + SESSION_IDLE_MS),
      absoluteExpiresAt: new Date(input.now.getTime() + SESSION_ABSOLUTE_MS),
    })
    .returning({ id: session.id });
  if (!created) throw new Error('The session was not stored.');
  return { id: created.id, secret };
}

export interface PresentedSecret {
  /** The secret as the request carried it. */
  readonly secret: string;
  /** How the request carried it. A session is accepted only the way it was issued. */
  readonly channel: SessionChannel;
  readonly now: Date;
}

export interface LiveSession {
  readonly id: string;
  readonly memberId: string;
  readonly channel: SessionChannel;
}

/**
 * The session a presented secret belongs to, if it is still alive and was
 * presented the way it was issued. `null` for a secret that is unknown, for
 * a session that has ended, has not been used for 90 days or began 180 days
 * ago, and for a session presented through the other channel. The caller
 * cannot tell which.
 *
 * Using a session moves its 90 days forward. To keep that from being a write
 * on every request, the time of last use is recorded at most once an hour.
 */
export async function findLiveSession(
  db: Executor,
  presented: PresentedSecret,
): Promise<LiveSession | null> {
  if (!SECRET_SHAPE.test(presented.secret)) return null;
  const { now } = presented;

  const secretHash = hashSecret(presented.secret);
  const [found] = await db
    .select()
    .from(session)
    .where(eq(session.secretHash, secretHash))
    .limit(1);
  if (!found || !constantTimeEqual(found.secretHash, secretHash)) return null;
  if (found.channel !== presented.channel) return null;
  if (found.endedAt !== null) return null;
  if (found.expiresAt.getTime() <= now.getTime()) return null;
  if (found.absoluteExpiresAt.getTime() <= now.getTime()) return null;

  const lastWrite = new Date(now.getTime() - LAST_USED_INTERVAL_MS);
  if (found.lastUsedAt.getTime() <= lastWrite.getTime()) {
    await db
      .update(session)
      .set({ lastUsedAt: now, expiresAt: new Date(now.getTime() + SESSION_IDLE_MS) })
      .where(
        and(eq(session.id, found.id), isNull(session.endedAt), lte(session.lastUsedAt, lastWrite)),
      );
  }
  return { id: found.id, memberId: found.memberId, channel: found.channel };
}

/** Ends one session. From then on its secret is refused. */
export async function endSession(db: Executor, sessionId: string, now: Date): Promise<void> {
  await db
    .update(session)
    .set({ endedAt: now })
    .where(and(eq(session.id, sessionId), isNull(session.endedAt)));
}

/** Ends every session of a member. Returns how many were still running. */
export async function endAllSessions(db: Executor, memberId: string, now: Date): Promise<number> {
  const ended = await db
    .update(session)
    .set({ endedAt: now })
    .where(and(eq(session.memberId, memberId), isNull(session.endedAt)))
    .returning({ id: session.id });
  return ended.length;
}

/**
 * Deletes the records of sessions that ended, or expired either way, 30 days
 * ago or earlier. Returns how many.
 */
export async function purgeSessions(db: Executor, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - SESSION_RETENTION_MS);
  const deleted = await db
    .delete(session)
    .where(
      or(
        lte(session.endedAt, cutoff),
        lte(session.expiresAt, cutoff),
        lte(session.absoluteExpiresAt, cutoff),
      ),
    )
    .returning({ id: session.id });
  return deleted.length;
}
