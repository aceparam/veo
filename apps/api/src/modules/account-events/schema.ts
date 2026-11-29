import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const accountEventKinds = [
  'account_created',
  'signed_in',
  'suspended',
  'restored',
  'sessions_ended',
  'account_deleted',
] as const;
export type AccountEventKind = (typeof accountEventKinds)[number];

/**
 * Something that happened to an account: which account, what, and when.
 * Nothing else is recorded: no network address, no client, no detail.
 *
 * `member_id` is the account's identifier and deliberately not a foreign
 * key, so the record of a deletion outlives the member. Rows are deleted
 * after 90 days, or when the account is deleted: then only the record of
 * the deletion itself stays, for its 90 days.
 */
export const accountEvent = pgTable(
  'account_event',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    memberId: uuid('member_id').notNull(),
    kind: text('kind', { enum: accountEventKinds }).notNull(),
    at: timestamp('at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (table) => [
    index('account_event_at').on(table.at),
    index('account_event_member').on(table.memberId),
    check(
      'account_event_kind_known',
      sql`${table.kind} in ('account_created', 'signed_in', 'suspended', 'restored', 'sessions_ended', 'account_deleted')`,
    ),
  ],
);
