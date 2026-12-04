import type {
  Documents,
  GraphemeCounter,
  MemberListEntry,
  MembersResponse,
  OwnProfileResponse,
  Profile,
} from '@app/contract';
import {
  currentYearInIndia,
  MEMBERS_LIST_MAX,
  profileInputSchema,
  REMOVED_PROFILE_RETENTION_DAYS,
} from '@app/contract';
import type { DocumentHistory } from '@app/i18n/documents';
import {
  currentVersion,
  dateInIndia,
  documentHistory,
  profileAgreementNeedsRenewal,
  profilesSwitchProblems,
} from '@app/i18n/documents';
import { and, asc, count, eq, inArray, isNull, lte, notInArray, or, sql } from 'drizzle-orm';

import type { Member, ProfileAgreementVersions } from '../accounts/index.ts';
import {
  activeMemberIds,
  deleteProfileAgreement,
  lockMemberByEmail,
  lockMemberById,
  membersWithProfileAgreement,
  readProfileAgreement,
  recordProfileAgreement,
} from '../accounts/index.ts';
import type { Clock } from '../clock/index.ts';
import type { Db, Executor } from '../database/index.ts';
import { InvalidRequestError, parseInput, readJsonBody, sendError } from '../errors/index.ts';
import type { SignedInHandler } from '../signed-in/index.ts';
import type { HoldReason, RemovalReason } from './schema.ts';
import { profile, profileHold, removedProfile } from './schema.ts';

export type { HoldReason, RemovalReason } from './schema.ts';
export { holdReasons, removalReasons } from './schema.ts';

/**
 * How long a profile the operator removed is kept, for the operator alone,
 * before the purge deletes it. The privacy notice that describes profiles
 * states the contract's number.
 */
export const REMOVED_PROFILE_RETENTION_MS = REMOVED_PROFILE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

/**
 * A profile's id as the database makes it: a UUID. The contract keeps ids
 * opaque, so this is the API's own business: an id of any other form names
 * no profile, and is answered without asking the database.
 */
const PROFILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Whether text is in the form of a profile's id. Nothing else is asked of the database. */
export function isProfileId(text: string): boolean {
  return PROFILE_ID.test(text);
}

export interface ProfilesOptions {
  readonly db: Db;
  readonly clock: Clock;
  /** Counts characters as people see them. */
  readonly countGraphemes: GraphemeCounter;
  /** The name the product runs under, which no display name may be. */
  readonly productName: string;
  /**
   * The documents the service serves, whose versions a member agrees to
   * when they agree to show a profile. `null` when none is configured; no
   * profile can then be created.
   */
  readonly documents: Documents | null;
  /** The versions of the documents, to know when a version asks for fresh agreement. */
  readonly history?: DocumentHistory;
}

/**
 * What stops the service starting with profiles on, one sentence each and
 * empty when nothing does, or when they are off (decision 6): the terms or
 * the privacy notice in force is a draft, has not taken effect today in
 * India or does not describe profiles; or the service is configured with no
 * documents, or with versions other than those in force, which are the ones
 * a member agrees to when they create a profile. The build of a deployment
 * applies the first three as well.
 */
export function profilesStartProblems(input: {
  readonly on: boolean;
  readonly now: Date;
  readonly documents: Documents | null;
  readonly history?: DocumentHistory;
}): string[] {
  if (!input.on) return [];
  const history = input.history ?? documentHistory;
  const problems = profilesSwitchProblems(dateInIndia(input.now), history);
  if (input.documents === null) {
    problems.push('the service is configured with no documents (the DOCUMENT_ variables)');
  } else {
    if (input.documents.terms.version !== currentVersion('terms', history).version) {
      problems.push('DOCUMENT_TERMS_VERSION is not the version of the terms in force');
    }
    if (
      input.documents.privacyNotice.version !== currentVersion('privacyNotice', history).version
    ) {
      problems.push(
        'DOCUMENT_PRIVACY_NOTICE_VERSION is not the version of the privacy notice in force',
      );
    }
  }
  return problems;
}

type ProfileRow = typeof profile.$inferSelect;

/** What members see of a profile: exactly these fields, and an empty one left out. */
function shownProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    displayName: row.displayName,
    ...(row.formerEmployer === null ? {} : { formerEmployer: row.formerEmployer }),
    ...(row.role === null ? {} : { role: row.role }),
    ...(row.yearLeft === null ? {} : { yearLeft: row.yearLeft }),
  };
}

/** The member's own profile, hidden or not. */
async function ownProfile(db: Executor, memberId: string): Promise<ProfileRow | null> {
  const [row] = await db.select().from(profile).where(eq(profile.memberId, memberId)).limit(1);
  return row ?? null;
}

/**
 * Every pair of versions of the terms and the privacy notice at which a
 * profile agreement still covers the documents in force: those of the
 * service's documents, and any earlier pair no later version asks members
 * with a profile to agree to again (`profileAgreementNeedsRenewal`). The
 * same rule decides when a save needs the agreement again
 * (`agreementIsStale`).
 */
export function currentProfileAgreements(
  documents: Documents | null,
  history: DocumentHistory = documentHistory,
): ProfileAgreementVersions[] {
  const current: ProfileAgreementVersions[] = [];
  for (const terms of history.terms) {
    for (const privacyNotice of history.privacyNotice) {
      const pair = { terms: terms.version, privacyNotice: privacyNotice.version };
      if (!profileAgreementNeedsRenewal(pair, history)) current.push(pair);
    }
  }
  if (documents !== null) {
    const inForce = {
      terms: documents.terms.version,
      privacyNotice: documents.privacyNotice.version,
    };
    if (
      !current.some(
        (pair) => pair.terms === inForce.terms && pair.privacyNotice === inForce.privacyNotice,
      )
    ) {
      current.push(inForce);
    }
  }
  return current;
}

/** The members the operator has put a hold on (`profile:hide`): a sub-query. */
function heldMemberIds(db: Executor) {
  return db.select({ memberId: profileHold.memberId }).from(profileHold);
}

/** Whether the operator has put a hold on a member's profile. */
async function isHeld(db: Executor, memberId: string): Promise<boolean> {
  const [row] = await db
    .select({ memberId: profileHold.memberId })
    .from(profileHold)
    .where(eq(profileHold.memberId, memberId))
    .limit(1);
  return row !== undefined;
}

/**
 * A condition every profile shown to other members meets: not hidden, no
 * hold on its member, its member active, and its member's agreement to
 * show it on record and current. A profile whose agreement is missing, for example after a
 * restored backup's agreements were cleared, or was given at versions that
 * since need fresh agreement, is shown to nobody else until its member
 * checks it and agrees again (the privacy review of task 4.2).
 */
function shownToMembers(db: Executor, agreements: readonly ProfileAgreementVersions[]) {
  return and(
    isNull(profile.hiddenAt),
    notInArray(profile.memberId, heldMemberIds(db)),
    inArray(profile.memberId, activeMemberIds(db)),
    inArray(profile.memberId, membersWithProfileAgreement(db, agreements)),
  );
}

/**
 * A condition the profiles one member sees meet: those shown to members,
 * and their own whatever its state (task 2.8). A member whose profile is
 * hidden, held or without a current agreement sees it in the list and at
 * its address as before, so that nothing they are shown tells them it is
 * hidden; no answer carries its state.
 */
function seenBy(db: Executor, memberId: string, agreements: readonly ProfileAgreementVersions[]) {
  return or(eq(profile.memberId, memberId), shownToMembers(db, agreements));
}

const SIGN_IN_AGAIN = 'Sign in to use this route.';

/**
 * `GET /v1/profile`: the signed-in member's own profile, or `null`. Read
 * whether or not profiles are on, and whether or not it is hidden, so that
 * a member can always see what they saved.
 */
export function createOwnProfileHandler(options: Pick<ProfilesOptions, 'db'>): SignedInHandler {
  return async (c, signedIn) => {
    const row = await ownProfile(options.db, signedIn.member.id);
    const body: OwnProfileResponse = { profile: row ? shownProfile(row) : null };
    return c.json(body);
  };
}

/**
 * `PUT /v1/profile`: creates or changes the signed-in member's profile.
 *
 * The request is strict: a field left out keeps its stored value, `null`
 * clears an optional one, and the name is required when the profile is
 * created. The text rules are the contract's, with the year in India now.
 *
 * In one transaction that begins by locking the member's row, as
 * everything that changes a member does: the member must still be active;
 * the profile agreement must be on record for the documents in force, or
 * be given now at their versions; then the profile is written, created or
 * updated on the member's id, so its id stays the same across edits and two
 * first saves at once make one profile.
 *
 * A profile created while the operator holds the member's profile hidden
 * (`profile:hide`, then the member deleted theirs) is created hidden: the
 * hold is on the member, so deleting and saving again does not undo it.
 * The save is not refused, so the answer does not tell the member of a
 * report the law may forbid telling them about, and they can still
 * correct or delete what they wrote (the security review of task 2.7).
 */
export function createSaveProfileHandler(options: ProfilesOptions): SignedInHandler {
  const history = options.history ?? documentHistory;
  return async (c, signedIn) => {
    const now = options.clock();
    const input = parseInput(
      profileInputSchema({
        currentYear: currentYearInIndia(now),
        countGraphemes: options.countGraphemes,
        productName: options.productName,
      }),
      await readJsonBody(c),
    );

    const saved = await options.db.transaction(async (tx) => {
      const member = await lockMemberById(tx, signedIn.member.id);
      if (!member || member.status !== 'active') return null;

      const existing = await ownProfile(tx, member.id);
      const inForce = options.documents
        ? {
            terms: options.documents.terms.version,
            privacyNotice: options.documents.privacyNotice.version,
          }
        : null;
      const agreed = await readProfileAgreement(tx, member.id);
      const problems: { field: string; message: string }[] = [];

      if (input.agreement !== undefined) {
        if (
          inForce === null ||
          input.agreement.terms !== inForce.terms ||
          input.agreement.privacyNotice !== inForce.privacyNotice
        ) {
          problems.push({
            field: 'agreement',
            message: 'Not the current versions of the terms and the privacy notice.',
          });
        }
      } else if (
        inForce === null ||
        existing === null ||
        agreed === null ||
        agreementIsStale(agreed, inForce, history)
      ) {
        problems.push({
          field: 'agreement',
          message: 'Agree that the profile may be shown to every signed-in member.',
        });
      }
      if (existing === null && input.displayName === undefined) {
        problems.push({ field: 'displayName', message: 'Required when the profile is created.' });
      }
      if (problems.length > 0) throw new InvalidRequestError(problems);
      // Read under the member's lock, which `profile:hide` also takes.
      const held = existing === null && (await isHeld(tx, member.id));

      const changes = {
        ...(input.displayName === undefined ? {} : { displayName: input.displayName }),
        ...(input.formerEmployer === undefined ? {} : { formerEmployer: input.formerEmployer }),
        ...(input.role === undefined ? {} : { role: input.role }),
        ...(input.yearLeft === undefined ? {} : { yearLeft: input.yearLeft }),
        updatedAt: now,
      };
      const [row] = await tx
        .insert(profile)
        .values({
          memberId: member.id,
          // Checked above: a profile is created only with a name.
          displayName: input.displayName ?? existing?.displayName ?? '',
          formerEmployer: input.formerEmployer ?? null,
          role: input.role ?? null,
          yearLeft: input.yearLeft ?? null,
          hiddenAt: held ? now : null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({ target: profile.memberId, set: changes })
        .returning();
      if (!row) throw new Error('Saving a profile returned no row.');
      if (input.agreement !== undefined) {
        await recordProfileAgreement(tx, member.id, input.agreement, now);
      }
      return row;
    });

    if (!saved) return sendError(c, 'sign_in_required', SIGN_IN_AGAIN);
    return c.json(shownProfile(saved));
  };
}

/**
 * Whether an agreement on record no longer covers the documents in force:
 * it was given at other versions, and a version since asks for fresh
 * agreement (or is no longer in the list).
 */
function agreementIsStale(
  agreed: ProfileAgreementVersions,
  inForce: ProfileAgreementVersions,
  history: DocumentHistory,
): boolean {
  if (agreed.terms === inForce.terms && agreed.privacyNotice === inForce.privacyNotice) {
    return false;
  }
  return profileAgreementNeedsRenewal(agreed, history);
}

/**
 * `DELETE /v1/profile`: deletes the signed-in member's profile and the
 * agreement to show it, after locking the member's row. The account stays.
 * Answered `{}` also when there was no profile, whether or not profiles are
 * on, and never limited.
 */
export function createDeleteProfileHandler(options: Pick<ProfilesOptions, 'db'>): SignedInHandler {
  return async (c, signedIn) => {
    const done = await options.db.transaction(async (tx) => {
      const member = await lockMemberById(tx, signedIn.member.id);
      if (!member) return false;
      await tx.delete(profile).where(eq(profile.memberId, member.id));
      await deleteProfileAgreement(tx, member.id);
      return true;
    });
    if (!done) return sendError(c, 'sign_in_required', SIGN_IN_AGAIN);
    return c.json({});
  };
}

/**
 * `GET /v1/members`: every profile shown to members, and the signed-in
 * member's own whatever its state, by lower-cased display name and then id,
 * which is the order of the list index. At most `MEMBERS_LIST_MAX`. No
 * role, no account, no times, and nothing that says an entry is hidden.
 */
export function createMembersHandler(
  options: Pick<ProfilesOptions, 'db' | 'documents' | 'history'>,
): SignedInHandler {
  const agreements = currentProfileAgreements(options.documents, options.history);
  return async (c, signedIn) => {
    const rows = await options.db
      .select({
        id: profile.id,
        displayName: profile.displayName,
        formerEmployer: profile.formerEmployer,
        yearLeft: profile.yearLeft,
      })
      .from(profile)
      .where(seenBy(options.db, signedIn.member.id, agreements))
      .orderBy(asc(sql`lower(${profile.displayName})`), asc(profile.id))
      .limit(MEMBERS_LIST_MAX);
    const members: MemberListEntry[] = rows.map((row) => ({
      id: row.id,
      displayName: row.displayName,
      ...(row.formerEmployer === null ? {} : { formerEmployer: row.formerEmployer }),
      ...(row.yearLeft === null ? {} : { yearLeft: row.yearLeft }),
    }));
    const body: MembersResponse = { members };
    return c.json(body);
  };
}

/** The one answer for a profile that cannot be shown, whatever the reason. */
const NO_SUCH_PROFILE = 'There is no such profile.';

/**
 * `GET /v1/members/{profileId}`: one profile shown to members, or the
 * signed-in member's own whatever its state. An id that is not a UUID is
 * answered before any query; an unknown, deleted or hidden profile, or one
 * whose member is suspended, gets the same `not_found`, so the answer does
 * not say which.
 */
export function createMemberHandler(
  options: Pick<ProfilesOptions, 'db' | 'documents' | 'history'>,
): SignedInHandler {
  const agreements = currentProfileAgreements(options.documents, options.history);
  return async (c, signedIn) => {
    const profileId = c.req.param('profileId') ?? '';
    if (!PROFILE_ID.test(profileId)) return sendError(c, 'not_found', NO_SUCH_PROFILE);
    const [row] = await options.db
      .select()
      .from(profile)
      .where(and(eq(profile.id, profileId), seenBy(options.db, signedIn.member.id, agreements)))
      .limit(1);
    if (!row) return sendError(c, 'not_found', NO_SUCH_PROFILE);
    return c.json(shownProfile(row));
  };
}

// ── The operator's commands (decision 9 and the review of task 4.2) ────────
//
// What `profile:hide`, `profile:show`, `profile:remove` and `profile:delete`
// do, each inside the command's transaction after the member's row is
// locked, as everything that changes a member does. None of these returns
// or writes anything the profile says: the commands print nothing of it.

/** Which profile an operator's command is about: by its member's email address, or by its id. */
export type ProfileTarget =
  { readonly by: 'email'; readonly email: string } | { readonly by: 'id'; readonly id: string };

/** A profile an operator's command acts on, with its member's row locked. */
export interface ProfileForOperator {
  readonly member: Member;
  readonly profileId: string;
  readonly hidden: boolean;
}

/**
 * Finds the profile a command is about and locks its member's row until
 * the transaction ends; `null` when there is no such member or profile.
 * Call it inside the command's transaction, before anything else.
 */
export async function lockProfileForOperator(
  tx: Executor,
  target: ProfileTarget,
): Promise<ProfileForOperator | null> {
  let member: Member | null;
  if (target.by === 'email') {
    member = await lockMemberByEmail(tx, target.email);
  } else {
    if (!PROFILE_ID.test(target.id)) return null;
    const [owner] = await tx
      .select({ memberId: profile.memberId })
      .from(profile)
      .where(eq(profile.id, target.id))
      .limit(1);
    if (!owner) return null;
    member = await lockMemberById(tx, owner.memberId);
  }
  if (!member) return null;
  // Read again once the member's row is locked: the profile may have gone.
  const [row] = await tx
    .select({ id: profile.id, hiddenAt: profile.hiddenAt })
    .from(profile)
    .where(eq(profile.memberId, member.id))
    .limit(1);
  if (!row || (target.by === 'id' && row.id !== target.id)) return null;
  return { member, profileId: row.id, hidden: row.hiddenAt !== null };
}

/**
 * Hides a profile from every other member from the next request, and puts
 * a hold on its member, so that a profile they make after deleting this
 * one is hidden too. Its member still sees theirs.
 */
export async function hideProfile(
  tx: Executor,
  found: ProfileForOperator,
  reason: HoldReason,
  now: Date,
): Promise<void> {
  await tx
    .insert(profileHold)
    .values({ memberId: found.member.id, reason, createdAt: now })
    .onConflictDoUpdate({ target: profileHold.memberId, set: { reason, createdAt: now } });
  await tx.update(profile).set({ hiddenAt: now }).where(eq(profile.id, found.profileId));
}

/** Lifts the hold on a member's profile, if there is one. */
async function clearHold(tx: Executor, memberId: string): Promise<void> {
  await tx.delete(profileHold).where(eq(profileHold.memberId, memberId));
}

/**
 * Lifts the hold on the account with this email address when the account
 * has no profile: its member deleted the hidden one. Without this, a
 * profile they make later would be hidden for a matter already settled.
 * Locks the member's row; `false` when there is no such account or no hold.
 * The member's address is never returned.
 */
export async function liftHoldWithoutProfile(tx: Executor, email: string): Promise<boolean> {
  const member = await lockMemberByEmail(tx, email);
  if (!member) return false;
  const [own] = await tx
    .select({ id: profile.id })
    .from(profile)
    .where(eq(profile.memberId, member.id))
    .limit(1);
  if (own || !(await isHeld(tx, member.id))) return false;
  await clearHold(tx, member.id);
  return true;
}

/** Shows a hidden profile again, unchanged, and lifts the hold on its member. */
export async function showProfile(tx: Executor, found: ProfileForOperator): Promise<void> {
  await clearHold(tx, found.member.id);
  await tx.update(profile).set({ hiddenAt: null }).where(eq(profile.id, found.profileId));
}

/**
 * Removes a profile for breaking a rule of the terms, or on an order: a
 * copy of its four fields goes to `removed_profile` with the reason and
 * `purge_after` 180 days on, tied to nothing; the profile and its member's
 * agreement to show it are deleted. Returns when the copy is deleted.
 */
export async function removeProfile(
  tx: Executor,
  found: ProfileForOperator,
  reason: RemovalReason,
  now: Date,
): Promise<Date> {
  const purgeAfter = new Date(now.getTime() + REMOVED_PROFILE_RETENTION_MS);
  const [row] = await tx.select().from(profile).where(eq(profile.id, found.profileId)).limit(1);
  if (!row) throw new Error('A locked profile could not be read.');
  await tx.insert(removedProfile).values({
    displayName: row.displayName,
    formerEmployer: row.formerEmployer,
    role: row.role,
    yearLeft: row.yearLeft,
    reason,
    removedAt: now,
    purgeAfter,
  });
  await tx.delete(profile).where(eq(profile.id, found.profileId));
  await deleteProfileAgreement(tx, found.member.id);
  await clearHold(tx, found.member.id);
  return purgeAfter;
}

/**
 * Deletes a profile because its member asked: as the app's own delete does,
 * the profile and the agreement go, and no copy is kept. Any hold on the
 * member is lifted with it: the matter it was for is settled.
 */
export async function deleteProfileOnRequest(
  tx: Executor,
  found: ProfileForOperator,
): Promise<void> {
  await tx.delete(profile).where(eq(profile.id, found.profileId));
  await deleteProfileAgreement(tx, found.member.id);
  await clearHold(tx, found.member.id);
}

/** How many profiles there are, and how many of them are hidden: numbers only, for `members:count`. */
export async function countProfiles(
  db: Executor,
): Promise<{ readonly profiles: number; readonly hidden: number }> {
  const [counted] = await db
    .select({ profiles: count(), hidden: count(profile.hiddenAt) })
    .from(profile);
  return { profiles: counted?.profiles ?? 0, hidden: counted?.hidden ?? 0 };
}

/** Deletes the copies of removed profiles whose 180 days are over. Returns how many. */
export async function purgeRemovedProfiles(db: Executor, now: Date): Promise<number> {
  const deleted = await db
    .delete(removedProfile)
    .where(lte(removedProfile.purgeAfter, now))
    .returning({ id: removedProfile.id });
  return deleted.length;
}
