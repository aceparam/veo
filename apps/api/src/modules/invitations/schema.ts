import { sql } from 'drizzle-orm';
import { check, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Named only as the target of a foreign key. This module never queries it.
import { member } from '../accounts/schema.ts';

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/**
 * A single-use invitation. It holds nothing about the invited person: only
 * the hash of its code, an optional label of the operator's, and its dates.
 * Once used it is linked to the account it created, until that account is
 * deleted; it stays used either way.
 */
export const invitation = pgTable(
  'invitation',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** SHA-256 of the code. The code itself is never stored. */
    codeHash: text('code_hash').notNull().unique(),
    label: text('label'),
    createdAt: time('created_at').notNull(),
    expiresAt: time('expires_at').notNull(),
    revokedAt: time('revoked_at'),
    usedAt: time('used_at'),
    usedByMemberId: uuid('used_by_member_id').references(() => member.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [check('invitation_label_shape', sql`${table.label} ~ '^[a-z0-9-]{1,24}$'`)],
);
