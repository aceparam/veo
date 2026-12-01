import { ACCOUNT_EVENT_RETENTION_DAYS } from '@app/contract';
import { eq, lte } from 'drizzle-orm';

import type { Executor } from '../database/index.ts';
import type { AccountEventKind } from './schema.ts';
import { accountEvent } from './schema.ts';

export type { AccountEventKind } from './schema.ts';
export { accountEventKinds } from './schema.ts';

/** How long the record of an event is kept. */
export const ACCOUNT_EVENT_RETENTION_MS = ACCOUNT_EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface AccountEvent {
  /** The identifier of the account the event happened to. */
  readonly memberId: string;
  readonly kind: AccountEventKind;
  readonly at: Date;
}

/**
 * Records that something happened to an account: which account, what, and
 * when. That is all the record holds, and all this function accepts: there
 * is nowhere to put a network address, a client or a detail.
 *
 * Give it the transaction the event belongs to, so the record exists exactly
 * when the change does.
 */
export async function recordAccountEvent(db: Executor, event: AccountEvent): Promise<void> {
  await db
    .insert(accountEvent)
    .values({ memberId: event.memberId, kind: event.kind, at: event.at });
}

/**
 * Deletes every event recorded for an account. Returns how many.
 *
 * It is called when the account is deleted, inside that transaction and
 * before the deletion itself is recorded: the times a person signed in go
 * with their account, and the record of the deletion is the only one left.
 */
export async function deleteAccountEventsOf(db: Executor, memberId: string): Promise<number> {
  const deleted = await db
    .delete(accountEvent)
    .where(eq(accountEvent.memberId, memberId))
    .returning({ id: accountEvent.id });
  return deleted.length;
}

/** Deletes events that happened 90 days ago or earlier. Returns how many. */
export async function purgeAccountEvents(db: Executor, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - ACCOUNT_EVENT_RETENTION_MS);
  const deleted = await db
    .delete(accountEvent)
    .where(lte(accountEvent.at, cutoff))
    .returning({ id: accountEvent.id });
  return deleted.length;
}
