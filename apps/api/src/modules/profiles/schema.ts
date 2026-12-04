import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { member } from '../accounts/schema.ts';

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/**
 * The database's ceilings on the size of each field, in bytes: 16 for every
 * character the API allows (four code points of up to four bytes each). The
 * API enforces the real limits in characters as people see them
 * (`profileInputSchema` in `@app/contract`); these only stop a row of
 * unbounded size, and are loose enough never to refuse what the API
 * accepted, so a member never meets a database error for text the app let
 * through.
 */
const BYTES_PER_CHARACTER = 16;
const NAME_BYTES = 60 * BYTES_PER_CHARACTER;
const TEXT_BYTES = 80 * BYTES_PER_CHARACTER;
const EARLIEST_YEAR = 1960;

/**
 * A member's profile: what other signed-in members see, to recognise them
 * (decision 2 of `add-member-profiles`). One per member at most, deleted
 * with the member. An optional field left empty is `NULL`.
 *
 * `id` is what members see and use in addresses; `member_id` never leaves
 * the API. `hidden_at` is set while the operator hides the profile; a
 * hidden profile is shown to nobody but its member. No earlier values are
 * kept, and nothing records who viewed a profile.
 *
 * The index on the lower-cased name and the id is the order of the members
 * list.
 */
export const profile = pgTable(
  'profile',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    memberId: uuid('member_id')
      .notNull()
      .unique('profile_one_per_member')
      .references(() => member.id, { onDelete: 'cascade' }),
    displayName: text('display_name').notNull(),
    formerEmployer: text('former_employer'),
    role: text('role'),
    yearLeft: integer('year_left'),
    hiddenAt: time('hidden_at'),
    createdAt: time('created_at').notNull(),
    updatedAt: time('updated_at').notNull(),
  },
  (table) => [
    index('profile_list_order').on(sql`lower(${table.displayName})`, table.id),
    check(
      'profile_display_name_size',
      sql`octet_length(${table.displayName}) between 1 and ${sql.raw(String(NAME_BYTES))}`,
    ),
    check(
      'profile_former_employer_size',
      sql`octet_length(${table.formerEmployer}) between 1 and ${sql.raw(String(TEXT_BYTES))}`,
    ),
    check(
      'profile_role_size',
      sql`octet_length(${table.role}) between 1 and ${sql.raw(String(TEXT_BYTES))}`,
    ),
    check('profile_year_left_known', sql`${table.yearLeft} >= ${sql.raw(String(EARLIEST_YEAR))}`),
  ],
);

/**
 * Why the operator removed a profile: the fixed list the email to the
 * member is chosen from (decision 9, as the review of task 4.2 settled it).
 * Each is a rule of the terms' "Profiles" section, in the order the terms
 * give them, and then a court's or an authority's order: a copy is kept
 * only of a profile removed for one of these. A member's own request is a
 * deletion, with no copy (`profile:delete`), and a complaint still being
 * looked into is what hiding is for, so neither is a reason here. The
 * wording of each is in the notices' catalogue (`notice.profile.rule.*`).
 */
export const removalReasons = [
  'about_someone_else',
  'presents_as_someone_else',
  'false_or_misleading',
  'accuses_or_insults',
  'contact_details_link_or_another_person',
  'former_employer_agreement',
  'abusive_threatening_or_unlawful',
  'prohibited_content',
  'court_or_authority_order',
] as const;
export type RemovalReason = (typeof removalReasons)[number];

/**
 * A profile the operator removed for breaking a rule of the terms, or on a
 * court's or an authority's order: the four fields, the reason and when,
 * kept for 180 days for the operator alone and then deleted by the purge,
 * unless a court or an authority lawfully asks for it to be kept longer. It is not linked to the member or to the profile it
 * was, so deleting the account does not reach it, as the privacy notice
 * that describes profiles says. A profile the member deletes is never
 * copied here.
 */
export const removedProfile = pgTable(
  'removed_profile',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    displayName: text('display_name').notNull(),
    formerEmployer: text('former_employer'),
    role: text('role'),
    yearLeft: integer('year_left'),
    reason: text('reason', { enum: removalReasons }).notNull(),
    removedAt: time('removed_at').notNull(),
    /** When this copy is deleted in its turn. */
    purgeAfter: time('purge_after').notNull(),
  },
  (table) => [
    index('removed_profile_purge_after').on(table.purgeAfter),
    check(
      'removed_profile_reason_known',
      sql.raw(`"reason" in (${removalReasons.map((reason) => `'${reason}'`).join(', ')})`),
    ),
  ],
);

/**
 * Why the operator hid a member's profile: a rule of the terms, a court's
 * or an authority's order (`removalReasons` above), or `under_review`, a
 * report still being looked into, which names no rule.
 */
export const holdReasons = ['under_review', ...removalReasons] as const;
export type HoldReason = (typeof holdReasons)[number];

/**
 * A hold the operator put on a member's profile with `profile:hide`: while
 * it exists, no profile of that member is shown to anyone else (the
 * security review of task 2.7 of `add-member-profiles`). It is on the
 * member, not the profile, so that a member cannot undo it by deleting
 * their profile and making a new one: a profile made while the hold exists
 * is hidden too. The member can still delete theirs. Cleared by
 * `profile:show`, `profile:remove` and `profile:delete`, and deleted with
 * the member.
 */
export const profileHold = pgTable(
  'profile_hold',
  {
    memberId: uuid('member_id')
      .primaryKey()
      .references(() => member.id, { onDelete: 'cascade' }),
    reason: text('reason', { enum: holdReasons }).notNull(),
    createdAt: time('created_at').notNull(),
  },
  () => [
    check(
      'profile_hold_reason_known',
      sql.raw(`"reason" in (${holdReasons.map((reason) => `'${reason}'`).join(', ')})`),
    ),
  ],
);
