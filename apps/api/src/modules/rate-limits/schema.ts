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
