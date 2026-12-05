import type { Held, InventoryItem } from '@app/i18n/facts';
import { inventory } from '@app/i18n/facts';

// What every column of the database is, in the words of the privacy
// notice's inventory (`@app/i18n/facts`): task 2.3 of
// add-terms-and-privacy-notice. `test/stored-data.test.ts` walks the real
// database and fails for a column that is not here.
//
// WHEN A MIGRATION ADDS A COLUMN OR A TABLE, add it below:
//
// - if it holds anything about a person, map it to the inventory item it
//   belongs to and to the one thing that item holds. If nothing there fits,
//   the service is about to store something the notice does not describe:
//   add it to the inventory first (packages/i18n/src/facts/inventory.ts, and
//   the README beside it), which changes the notice and its version;
// - if it holds nothing about a person, say so with `notPersonalData` and
//   the reason. "It is only a number" is not a reason when the number says
//   something about a person.

/** A column that holds nothing about a person, and why. */
export interface NotPersonalData {
  readonly notPersonalData: string;
}

/** What one column is: something an inventory item holds, or nothing about a person. */
export type ColumnUse = Held | NotPersonalData;

/** Every table of the database, and for each of its columns what it is. */
export type StoredColumns = Readonly<Record<string, Readonly<Record<string, ColumnUse>>>>;

const rowIdentifier: NotPersonalData = {
  notPersonalData:
    'A random identifier that tells one row from another. The database makes it, and it says nothing about the person.',
};

export const storedColumns = {
  member: {
    id: { item: 'account', holds: 'accountIdentifier' },
    email: { item: 'account', holds: 'emailAddress' },
    status: { item: 'account', holds: 'whetherSuspended' },
    created_at: { item: 'account', holds: 'dateJoined' },
  },
  agreement: {
    id: rowIdentifier,
    member_id: { item: 'account', holds: 'accountIdentifier' },
    kind: { item: 'agreements', holds: 'whichAgreement' },
    version: { item: 'agreements', holds: 'versionShown' },
    accepted_at: { item: 'agreements', holds: 'timeAgreed' },
  },
  closed_account: {
    id: rowIdentifier,
    email: { item: 'closedAccountRecord', holds: 'emailAddress' },
    joined_at: { item: 'closedAccountRecord', holds: 'dateJoined' },
    deleted_at: { item: 'closedAccountRecord', holds: 'dateDeleted' },
    age_18_or_over_version: { item: 'closedAccountRecord', holds: 'versionsAndTimesAgreed' },
    age_18_or_over_accepted_at: { item: 'closedAccountRecord', holds: 'versionsAndTimesAgreed' },
    email_use_version: { item: 'closedAccountRecord', holds: 'versionsAndTimesAgreed' },
    email_use_accepted_at: { item: 'closedAccountRecord', holds: 'versionsAndTimesAgreed' },
    terms_version: { item: 'closedAccountRecord', holds: 'versionsAndTimesAgreed' },
    terms_accepted_at: { item: 'closedAccountRecord', holds: 'versionsAndTimesAgreed' },
    purge_after: { item: 'closedAccountRecord', holds: 'dateTheRecordIsDeleted' },
  },
  session: {
    id: rowIdentifier,
    member_id: { item: 'account', holds: 'accountIdentifier' },
    secret_hash: { item: 'sessions', holds: 'hashOfSessionSecret' },
    // Cookie or bearer, and Android, iOS or web: both say which kind of client it is.
    channel: { item: 'sessions', holds: 'kindOfClient' },
    client_platform: { item: 'sessions', holds: 'kindOfClient' },
    created_at: { item: 'sessions', holds: 'timeStarted' },
    last_used_at: { item: 'sessions', holds: 'timeLastUsed' },
    expires_at: { item: 'sessions', holds: 'timeItEnds' },
    absolute_expires_at: { item: 'sessions', holds: 'timeItEnds' },
    ended_at: { item: 'sessions', holds: 'timeItEnds' },
  },
  sign_in_code: {
    id: rowIdentifier,
    email: { item: 'pendingCodes', holds: 'emailAddress' },
    code_hmac: { item: 'pendingCodes', holds: 'keyedHashOfCode' },
    purpose: { item: 'pendingCodes', holds: 'whatTheCodeIsFor' },
    invitation_id: { item: 'pendingCodes', holds: 'invitationBeingUsed' },
    age_18_or_over_version: { item: 'pendingCodes', holds: 'versionsAgreedTo' },
    email_use_version: { item: 'pendingCodes', holds: 'versionsAgreedTo' },
    terms_version: { item: 'pendingCodes', holds: 'versionsAgreedTo' },
    expires_at: { item: 'pendingCodes', holds: 'timeItStopsWorking' },
    attempts: { item: 'pendingCodes', holds: 'numberOfTries' },
    created_at: { item: 'pendingCodes', holds: 'timeRequested' },
  },
  invitation: {
    id: rowIdentifier,
    code_hash: { item: 'invitations', holds: 'hashOfInvitationCode' },
    label: { item: 'invitations', holds: 'label' },
    created_at: { item: 'invitations', holds: 'itsDates' },
    expires_at: { item: 'invitations', holds: 'itsDates' },
    revoked_at: { item: 'invitations', holds: 'itsDates' },
    used_at: { item: 'invitations', holds: 'itsDates' },
    used_by_member_id: { item: 'invitations', holds: 'accountItCreated' },
  },
  rate_limit: {
    key: { item: 'limitCounts', holds: 'keyedHashOfEmailAddressOrNetworkAddress' },
    window_start: { item: 'limitCounts', holds: 'hourTheCountBegan' },
    count: { item: 'limitCounts', holds: 'count' },
  },
  // Decision 2 of harden-sign-in: the count of wrong codes for one address.
  code_failure: {
    key: { item: 'limitCounts', holds: 'keyedHashOfEmailAddressOrNetworkAddress' },
    started_at: { item: 'limitCounts', holds: 'timeTheCountBegan' },
    failures: { item: 'limitCounts', holds: 'count' },
    next_try_at: { item: 'limitCounts', holds: 'whenTheNextTryIsAllowed' },
  },
  account_event: {
    id: rowIdentifier,
    member_id: { item: 'accountEvents', holds: 'accountIdentifier' },
    kind: { item: 'accountEvents', holds: 'kindOfEvent' },
    at: { item: 'accountEvents', holds: 'timeOfEvent' },
  },
  member_notice: {
    // Which notice: its kind, its dates and a fingerprint of its words, the
    // same for every member. With the member's identifier, and the times, it
    // says what that member was emailed and whether it was handed over.
    notice: { item: 'account', holds: 'whichNoticesWeEmailedYou' },
    member_id: { item: 'account', holds: 'accountIdentifier' },
    started_at: { item: 'account', holds: 'whichNoticesWeEmailedYou' },
    attempted_at: { item: 'account', holds: 'whichNoticesWeEmailedYou' },
    sent_at: { item: 'account', holds: 'whichNoticesWeEmailedYou' },
  },
  former_member_notice: {
    // A breach notice sent to former members (decided by the founder on
    // 2026-12-01): which notice, and whether it was handed over, kept with
    // the closed-account record and deleted with it. NEW PERSONAL DATA: the
    // inventory's closedAccountRecord must hold whichNoticesWeEmailedYou,
    // which changes the privacy notice, before this map fits it.
    notice: { item: 'closedAccountRecord', holds: 'whichNoticesWeEmailedYou' },
    closed_account_id: {
      notPersonalData:
        'The random identifier of the closed-account record the row belongs to (closed_account.id). It says nothing about the person; the record it points to is mapped above.',
    },
    started_at: { item: 'closedAccountRecord', holds: 'whichNoticesWeEmailedYou' },
    attempted_at: { item: 'closedAccountRecord', holds: 'whichNoticesWeEmailedYou' },
    sent_at: { item: 'closedAccountRecord', holds: 'whichNoticesWeEmailedYou' },
  },
  // A member's profile and the copy of one the operator removed
  // (add-member-profiles, decisions 2 and 7). Both items name the notice
  // version that will describe them, so the notice in force is unchanged
  // while profiles are off and these tables are empty.
  profile: {
    // What members see and use in a profile's address: it identifies the
    // person to everyone who can see the profile.
    id: { item: 'profile', holds: 'profileIdentifier' },
    member_id: { item: 'account', holds: 'accountIdentifier' },
    display_name: { item: 'profile', holds: 'displayName' },
    former_employer: { item: 'profile', holds: 'formerEmployer' },
    role: { item: 'profile', holds: 'role' },
    year_left: { item: 'profile', holds: 'yearLeft' },
    hidden_at: { item: 'profile', holds: 'whetherHidden' },
    created_at: { item: 'profile', holds: 'timeCreatedAndChanged' },
    updated_at: { item: 'profile', holds: 'timeCreatedAndChanged' },
  },
  // The hold the operator puts on a member's profile by hiding it, which a
  // profile made after deleting the hidden one inherits (the security
  // review of task 2.7).
  profile_hold: {
    member_id: { item: 'account', holds: 'accountIdentifier' },
    reason: { item: 'profileHold', holds: 'reasonHidden' },
    created_at: { item: 'profileHold', holds: 'timeHidden' },
  },
  removed_profile: {
    // Made for the copy, not the profile's own id, so it links to nothing.
    id: rowIdentifier,
    display_name: { item: 'removedProfile', holds: 'displayName' },
    former_employer: { item: 'removedProfile', holds: 'formerEmployer' },
    role: { item: 'removedProfile', holds: 'role' },
    year_left: { item: 'removedProfile', holds: 'yearLeft' },
    reason: { item: 'removedProfile', holds: 'reasonRemoved' },
    removed_at: { item: 'removedProfile', holds: 'timeRemoved' },
    purge_after: { item: 'removedProfile', holds: 'dateTheCopyIsDeleted' },
  },
  // The migration tool's own record. The service keeps it in a schema called
  // `drizzle`; a test file keeps it in its own schema, which is where the
  // walk finds it.
  __drizzle_migrations: {
    id: { notPersonalData: 'The number of an applied migration, counted from one.' },
    hash: {
      notPersonalData: 'A hash of the text of a migration file in this repository.',
    },
    created_at: {
      notPersonalData:
        'When the migration file was generated, as its journal in this repository says.',
    },
  },
} as const satisfies StoredColumns;

/** One column the database has. */
export interface StoredColumn {
  readonly table: string;
  readonly column: string;
}

const isNotPersonal = (use: ColumnUse): use is NotPersonalData => 'notPersonalData' in use;

/**
 * What is wrong between the columns the database has, the map above and the
 * inventory; empty when nothing is. One sentence for each problem, naming
 * the column.
 *
 * - every column the database has is in the map;
 * - the map names no column the database does not have;
 * - a mapped column names an inventory item that is kept in the database,
 *   and something that item holds; a column marked as not personal data
 *   gives its reason;
 * - everything the inventory says the database holds is held by at least
 *   one column, so the notice describes nothing that is not stored.
 */
export function storedDataProblems(
  columns: readonly StoredColumn[],
  map: StoredColumns = storedColumns,
  items: Readonly<Record<string, InventoryItem>> = inventory,
): string[] {
  const problems: string[] = [];
  const has = (table: string, column: string) =>
    Object.hasOwn(map, table) && Object.hasOwn(map[table] ?? {}, column);

  for (const { table, column } of columns) {
    if (!has(table, column)) {
      problems.push(
        `${table}.${column} is stored, and is neither mapped to an inventory item nor marked as not personal data (apps/api/test/support/stored-data.ts)`,
      );
    }
  }

  const found = new Set(columns.map(({ table, column }) => `${table}.${column}`));
  const held = new Set<string>();
  for (const [table, uses] of Object.entries(map)) {
    for (const [column, use] of Object.entries(uses)) {
      const name = `${table}.${column}`;
      if (!found.has(name)) {
        problems.push(`${name} is in the map, and the database has no such column`);
      }
      if (isNotPersonal(use)) {
        if (use.notPersonalData.trim().length < 20) {
          problems.push(`${name} is marked as not personal data without a reason`);
        }
        continue;
      }
      const item = Object.hasOwn(items, use.item) ? items[use.item] : undefined;
      if (!item) {
        problems.push(`${name} is mapped to ${use.item}, which is not an inventory item`);
      } else if (item.where !== 'database') {
        problems.push(`${name} is mapped to ${use.item}, which is not kept in the database`);
      } else if (!item.holds.includes(use.holds)) {
        problems.push(`${name} is mapped to "${use.holds}", which ${use.item} does not hold`);
      }
      held.add(`${use.item}.${use.holds}`);
    }
  }

  for (const [name, item] of Object.entries(items)) {
    if (item.where !== 'database') continue;
    for (const holds of item.holds) {
      if (!held.has(`${name}.${holds}`)) {
        problems.push(
          `the inventory says ${name} holds "${holds}", and no column of the database is mapped to it`,
        );
      }
    }
  }
  return problems;
}
