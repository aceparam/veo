import { index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * One count: how many times something was done within the hour that began at
 * `window_start`. `key` is a keyed hash of what is being counted (which
 * limit, and the email address or network address it counts for). The
 * address itself is never stored and cannot be read back from the key. Rows
 * are deleted within 24 hours: the purge removes one once it is 12 hours
 * old, long after its hour is over.
 *
 * The index on `window_start` is for that deletion, which runs on every
 * request for a code: anyone can add rows to this table by asking for codes,
 * and without the index each purge would read all of them.
 */
export const rateLimit = pgTable(
  'rate_limit',
  {
    key: text('key').primaryKey(),
    windowStart: timestamp('window_start', { withTimezone: true, mode: 'date' }).notNull(),
    count: integer('count').notNull(),
  },
  (table) => [index('rate_limit_window_start').on(table.windowStart)],
);

/**
 * One count of wrong codes for one email address and one purpose group
 * (`sign_in`, which covers signing in and signing up, or `delete_account`),
 * behind the growing waits of decision 2 of `harden-sign-in`.
 *
 * - `key` is a keyed hash of the group and the address, under the daily key
 *   of the day the count began. The address itself is never stored.
 * - `started_at` is when the count began. It runs for 11 hours less a
 *   minute, and the row is deleted by it within 24 hours: the purge removes
 *   one once it is 12 hours old, after its window, the longest wait and the
 *   minute a wait is rounded up by are over.
 * - `failures` is how many codes were tried and not cleared.
 * - `next_try_at` is when the next try is allowed, rounded up to the whole
 *   minute; empty until the third wrong code.
 *
 * The index on `started_at` is for the purge, which runs on every request
 * for a code.
 */
export const codeFailure = pgTable(
  'code_failure',
  {
    key: text('key').primaryKey(),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }).notNull(),
    failures: integer('failures').notNull(),
    nextTryAt: timestamp('next_try_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [index('code_failure_started_at').on(table.startedAt)],
);
