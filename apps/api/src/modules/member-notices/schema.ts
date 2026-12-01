import { sql } from 'drizzle-orm';
import { check, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { member } from '../accounts/schema.ts';

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/**
 * Each notice sent to every member by the operator's `members:notify`
 * command, and how far it got with each member: task 5.1 of
 * `add-terms-and-privacy-notice`.
 *
 * A row is written for every member when a notice is first run, and says
 * whether the email to that member was handed over. It is what lets the
 * same command, run again, send only to those a run failed to reach, and
 * never twice to anyone.
 *
 * `notice` names the notice: its kind, its dates and a fingerprint of the
 * words sent, the same for every member and holding nothing about anyone.
 * Rows are kept while the account exists and deleted with it, as the
 * account is (the inventory item `account`, `whichNoticesWeEmailedYou`):
 * they also show that a member was told of a change, which the terms rely
 * on when they say that keeping an account after a change accepts it.
 */
export const memberNotice = pgTable(
  'member_notice',
  {
    notice: text('notice').notNull(),
    memberId: uuid('member_id')
      .notNull()
      .references(() => member.id, { onDelete: 'cascade' }),
    /** When the notice was first run. */
    startedAt: time('started_at').notNull(),
    /**
     * When the email was last handed to the delivery service. Cleared again
     * when the service refused it, so that it is sent again; left when what
     * became of it is not known.
     */
    attemptedAt: time('attempted_at'),
    /** When the delivery service accepted it. */
    sentAt: time('sent_at'),
  },
  (table) => [
    primaryKey({ name: 'member_notice_pkey', columns: [table.notice, table.memberId] }),
    index('member_notice_started_at').on(table.startedAt),
    check('member_notice_name_short', sql`length(${table.notice}) between 1 and 200`),
  ],
);
