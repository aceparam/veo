import { sql } from 'drizzle-orm';
import { check, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { closedAccount, member } from '../accounts/schema.ts';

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
 * account is (the inventory item `account`, `whichNoticesWeEmailedYou`).
 * While the account exists they also show which notices a member was sent,
 * such as a change, which the terms rely on when they say that keeping an
 * account after a change accepts it; that proof lasts only as long as the
 * account, since the closed-account record keeps no notice of a change.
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

/**
 * Each breach notice sent to former members by `members:notify`, and how
 * far it got with each: the founder's decision of 2026-12-01 that a breach
 * notice also goes, one email each, to every address in a closed-account
 * record still kept (the second review of task 3.6 of
 * `add-terms-and-privacy-notice`).
 *
 * As `member_notice`, but keyed to the closed-account record instead of an
 * account, and deleted with that record, 180 days after the account was
 * deleted (`closed_account.purge_after`). It lets a run of the same notice
 * again send only to those a run failed to reach, and never twice to
 * anyone, and shows that a former member was told. `notice` is the name of
 * the former members' wording, which differs from the members'.
 */
export const formerMemberNotice = pgTable(
  'former_member_notice',
  {
    notice: text('notice').notNull(),
    closedAccountId: uuid('closed_account_id')
      .notNull()
      .references(() => closedAccount.id, { onDelete: 'cascade' }),
    /** When the notice was first run. */
    startedAt: time('started_at').notNull(),
    /** As `member_notice.attempted_at`. */
    attemptedAt: time('attempted_at'),
    /** When the delivery service accepted it. */
    sentAt: time('sent_at'),
  },
  (table) => [
    primaryKey({
      name: 'former_member_notice_pkey',
      columns: [table.notice, table.closedAccountId],
    }),
    index('former_member_notice_started_at').on(table.startedAt),
    check('former_member_notice_name_short', sql`length(${table.notice}) between 1 and 200`),
  ],
);
