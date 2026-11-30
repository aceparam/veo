import { sql } from 'drizzle-orm';
import { check, integer, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

// Named only as the target of a foreign key. This module never queries it.
import { invitation } from '../invitations/schema.ts';

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const codePurposes = ['sign_in', 'sign_up', 'delete_account'] as const;

/**
 * A code that was sent and not used yet. There is at most one per address
 * and purpose: asking again replaces it. The row is deleted when the code is
 * used, and otherwise within 24 hours.
 *
 * It holds the address the code was sent to and, for sign-up, the invitation
 * and the versions of what the person agreed to, which have nowhere else to
 * live until the address is proved. The code itself is never stored, only
 * its keyed hash.
 */
export const signInCode = pgTable(
  'sign_in_code',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    /** HMAC-SHA-256 over the purpose, the address and the code, keyed with the server secret. */
    codeHmac: text('code_hmac').notNull(),
    purpose: text('purpose', { enum: codePurposes }).notNull(),
    invitationId: uuid('invitation_id').references(() => invitation.id, { onDelete: 'cascade' }),
    age18OrOverVersion: text('age_18_or_over_version'),
    emailUseVersion: text('email_use_version'),
    termsVersion: text('terms_version'),
    expiresAt: time('expires_at').notNull(),
    /** How many times the code has been tried. It stops working at the limit. */
    attempts: integer('attempts').notNull().default(0),
    createdAt: time('created_at').notNull(),
  },
  (table) => [
    unique('sign_in_code_one_per_address_and_purpose').on(table.email, table.purpose),
    check(
      'sign_in_code_purpose_known',
      sql`${table.purpose} in ('sign_in', 'sign_up', 'delete_account')`,
    ),
    check(
      'sign_in_code_sign_up_is_complete',
      sql`(${table.purpose} = 'sign_up') = (${table.invitationId} is not null and ${table.age18OrOverVersion} is not null and ${table.emailUseVersion} is not null and ${table.termsVersion} is not null)`,
    ),
  ],
);
