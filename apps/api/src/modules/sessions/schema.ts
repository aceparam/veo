import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Named only as the target of a foreign key. This module never queries it.
import { member } from '../accounts/schema.ts';

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const sessionChannels = ['cookie', 'bearer'] as const;
export type SessionChannel = (typeof sessionChannels)[number];

/**
 * One signed-in client. The secret that proves it is never stored, only its
 * hash. The record says when the session started and was last used and which
 * kind of client it is, and nothing about where the client is or what device
 * it runs on. Deleted with the member.
 */
export const session = pgTable(
  'session',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    memberId: uuid('member_id')
      .notNull()
      .references(() => member.id, { onDelete: 'cascade' }),
    /** SHA-256 of the session secret. */
    secretHash: text('secret_hash').notNull().unique(),
    /** How the secret is carried, fixed when the session starts: it is accepted no other way. */
    channel: text('channel', { enum: sessionChannels }).notNull(),
    clientPlatform: text('client_platform').notNull(),
    createdAt: time('created_at').notNull(),
    /** Updated at most once an hour. */
    lastUsedAt: time('last_used_at').notNull(),
    /** 90 days after the last recorded use. */
    expiresAt: time('expires_at').notNull(),
    /** 180 days after the session started, however recently it was used. */
    absoluteExpiresAt: time('absolute_expires_at').notNull(),
    /** Set when the person signs out or the operator ends the session. */
    endedAt: time('ended_at'),
  },
  (table) => [
    index('session_member').on(table.memberId),
    check('session_channel_known', sql`${table.channel} in ('cookie', 'bearer')`),
    check(
      'session_client_platform_known',
      sql`${table.clientPlatform} in ('android', 'ios', 'web')`,
    ),
  ],
);
