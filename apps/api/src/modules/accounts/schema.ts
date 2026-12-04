import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const memberStatuses = ['active', 'suspended'] as const;
export type MemberStatus = (typeof memberStatuses)[number];

/**
 * A person with an account. It holds what sign-in needs and nothing else:
 * the email address, whether the account is suspended, and when it was
 * created.
 */
export const member = pgTable(
  'member',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Trimmed and in lower case, so one address is one member however it is typed. */
    email: text('email').notNull().unique(),
    status: text('status', { enum: memberStatuses }).notNull().default('active'),
    createdAt: time('created_at').notNull(),
  },
  (table) => [
    check('member_status_known', sql`${table.status} in ('active', 'suspended')`),
    check('member_email_normalised', sql`${table.email} = lower(btrim(${table.email}))`),
  ],
);

/**
 * The kinds of agreement. The first three are given at sign-up and kept
 * while the account exists. The fourth, that a profile may be shown to
 * every signed-in member, is given before a member's first profile is saved
 * and deleted with the profile (decision 5 of `add-member-profiles`).
 */
export const agreementKinds = [
  'age_18_or_over',
  'email_use',
  'terms',
  'profile_shown_to_members',
] as const;
export type StoredAgreementKind = (typeof agreementKinds)[number];

/**
 * One thing a person agreed to: which, the version of the wording or
 * document they were shown, and when. The sign-up agreements are written
 * when the account is created; the profile agreement when the first profile
 * is saved, and its `version` names both documents shown (the terms and the
 * privacy notice). Deleted with the member.
 */
export const agreement = pgTable(
  'agreement',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    memberId: uuid('member_id')
      .notNull()
      .references(() => member.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: agreementKinds }).notNull(),
    version: text('version').notNull(),
    acceptedAt: time('accepted_at').notNull(),
  },
  (table) => [
    unique('agreement_one_of_each_kind').on(table.memberId, table.kind),
    check(
      'agreement_kind_known',
      sql`${table.kind} in ('age_18_or_over', 'email_use', 'terms', 'profile_shown_to_members')`,
    ),
  ],
);

/**
 * What is kept after an account is deleted, for 180 days: the address, the
 * dates of joining and deletion, and the agreements. It is not linked to
 * anything and does not hold the identifier the deleted member had, so
 * nothing ties it to another record but the address itself.
 *
 * No route reads this table. Besides this module, only `member-notices`
 * reads it, and only to email a breach notice to former members while their
 * record is kept (the privacy notice says so).
 */
export const closedAccount = pgTable(
  'closed_account',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    joinedAt: time('joined_at').notNull(),
    deletedAt: time('deleted_at').notNull(),
    age18OrOverVersion: text('age_18_or_over_version').notNull(),
    age18OrOverAcceptedAt: time('age_18_or_over_accepted_at').notNull(),
    emailUseVersion: text('email_use_version').notNull(),
    emailUseAcceptedAt: time('email_use_accepted_at').notNull(),
    termsVersion: text('terms_version').notNull(),
    termsAcceptedAt: time('terms_accepted_at').notNull(),
    /** When this record is deleted in its turn. */
    purgeAfter: time('purge_after').notNull(),
  },
  (table) => [index('closed_account_purge_after').on(table.purgeAfter)],
);
