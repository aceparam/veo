import type { AcceptedAgreements, AccountResponse, AgreementKind } from '@app/contract';
import { agreementKinds, CLOSED_ACCOUNT_RETENTION_DAYS } from '@app/contract';
import { and, count, eq, inArray, lte, sql } from 'drizzle-orm';

import type { Db, Executor } from '../database/index.ts';
import type { AppContext } from '../request-context/index.ts';
import type { MemberStatus, StoredAgreementKind } from './schema.ts';
import { agreement, closedAccount, member } from './schema.ts';

export type { MemberStatus } from './schema.ts';

/** How long the closed-account record is kept after an account is deleted. */
export const CLOSED_ACCOUNT_RETENTION_MS = CLOSED_ACCOUNT_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface Member {
  readonly id: string;
  /** Trimmed and in lower case. */
  readonly email: string;
  readonly status: MemberStatus;
  readonly createdAt: Date;
}

/** The name each agreement has in the contract, and the name it is stored under. */
const storedKind = {
  age18OrOver: 'age_18_or_over',
  emailUse: 'email_use',
  terms: 'terms',
} as const satisfies Record<AgreementKind, StoredAgreementKind>;

/** The member with this address, whatever its status. The address must be the normalised one. */
export async function findMemberByEmail(db: Executor, email: string): Promise<Member | null> {
  const [found] = await db.select().from(member).where(eq(member.email, email)).limit(1);
  return found ?? null;
}

/** The member with this identifier, whatever its status. */
export async function findMemberById(db: Executor, id: string): Promise<Member | null> {
  const [found] = await db.select().from(member).where(eq(member.id, id)).limit(1);
  return found ?? null;
}

/**
 * The member with this address, with the member's row locked until the
 * transaction ends. Call it inside a transaction, before anything else the
 * transaction does to the member, their sessions or their codes.
 *
 * Everything that decides or changes whether a member may be signed in takes
 * this lock first: signing in, suspending, restoring, ending sessions and
 * deleting the account. So they happen one after another for one member,
 * never at the same moment. A sign-in either finishes before a suspension
 * begins, and its session is ended with the others, or begins after the
 * suspension is done, and is refused. The row that comes back is the row as
 * it is once the lock is held, after whatever the holder before did to it.
 *
 * Taking the member's row first, everywhere, is also what keeps two of these
 * from waiting on each other for ever.
 */
export async function lockMemberByEmail(db: Executor, email: string): Promise<Member | null> {
  const [found] = await db
    .select()
    .from(member)
    .where(eq(member.email, email))
    .limit(1)
    .for('update');
  return found ?? null;
}

/** The same lock, for a member known by identifier. `null` when the member is gone. */
export async function lockMemberById(db: Executor, id: string): Promise<Member | null> {
  const [found] = await db.select().from(member).where(eq(member.id, id)).limit(1).for('update');
  return found ?? null;
}

export interface NewMember {
  /** The normalised address, proved by the code sent to it. */
  readonly email: string;
  /** The version of what the person was shown for each of the three agreements. */
  readonly agreements: AcceptedAgreements;
  readonly now: Date;
}

/**
 * Creates a member with its three agreements, or returns `null` when the
 * address already has an account. Call it inside a transaction: the member
 * and the agreements are two statements and belong together.
 */
export async function createMember(db: Executor, input: NewMember): Promise<Member | null> {
  const [created] = await db
    .insert(member)
    .values({ email: input.email, status: 'active', createdAt: input.now })
    .onConflictDoNothing({ target: member.email })
    .returning();
  if (!created) return null;

  await db.insert(agreement).values(
    agreementKinds.map((kind) => ({
      memberId: created.id,
      kind: storedKind[kind],
      version: input.agreements[kind],
      acceptedAt: input.now,
    })),
  );
  return created;
}

interface StoredAccount {
  readonly member: Member;
  readonly agreements: Record<
    AgreementKind,
    { readonly version: string; readonly acceptedAt: Date }
  >;
  /** The agreement to show a profile, while there is one. Never part of the closed-account record. */
  readonly profileAgreement: (ProfileAgreementVersions & { readonly acceptedAt: Date }) | null;
}

async function readStoredAccount(db: Executor, memberId: string): Promise<StoredAccount | null> {
  const found = await findMemberById(db, memberId);
  if (!found) return null;

  const rows = await db.select().from(agreement).where(eq(agreement.memberId, memberId));
  const agreed = (kind: AgreementKind) => {
    const row = rows.find((candidate) => candidate.kind === storedKind[kind]);
    // Every member is created with all three, in one transaction.
    if (!row) throw new Error(`A member has no record of the ${kind} agreement.`);
    return { version: row.version, acceptedAt: row.acceptedAt };
  };
  const profileRow = rows.find((candidate) => candidate.kind === 'profile_shown_to_members');
  const profileVersions = profileRow ? readProfileAgreementVersion(profileRow.version) : null;
  return {
    member: found,
    agreements: {
      age18OrOver: agreed('age18OrOver'),
      emailUse: agreed('emailUse'),
      terms: agreed('terms'),
    },
    profileAgreement:
      profileRow && profileVersions
        ? { ...profileVersions, acceptedAt: profileRow.acceptedAt }
        : null,
  };
}

/**
 * What a member may see of their own account: the address, the date of
 * joining, the three agreements and, while they have one, the agreement to
 * show their profile. `null` when there is no such member.
 */
export async function readAccount(db: Executor, memberId: string): Promise<AccountResponse | null> {
  const stored = await readStoredAccount(db, memberId);
  if (!stored) return null;

  const shown = (kind: AgreementKind) => ({
    version: stored.agreements[kind].version,
    acceptedAt: stored.agreements[kind].acceptedAt.toISOString(),
  });
  const profileAgreement = stored.profileAgreement;
  return {
    email: stored.member.email,
    joinedAt: stored.member.createdAt.toISOString(),
    agreements: {
      age18OrOver: shown('age18OrOver'),
      emailUse: shown('emailUse'),
      terms: shown('terms'),
      ...(profileAgreement
        ? {
            profileShownToMembers: {
              terms: profileAgreement.terms,
              privacyNotice: profileAgreement.privacyNotice,
              acceptedAt: profileAgreement.acceptedAt.toISOString(),
            },
          }
        : {}),
    },
  };
}

/** Suspends a member or lifts the suspension. Returns whether there is such a member. */
export async function setMemberStatus(
  db: Executor,
  memberId: string,
  status: MemberStatus,
): Promise<boolean> {
  const updated = await db
    .update(member)
    .set({ status })
    .where(eq(member.id, memberId))
    .returning({ id: member.id });
  return updated.length === 1;
}

/**
 * How many accounts there are, and how many of them are suspended: numbers
 * and nothing else, for the operator's count against the pilot's limit
 * (`members:count`). A closed account is not an account.
 */
export async function countMembers(
  db: Executor,
): Promise<{ readonly accounts: number; readonly suspended: number }> {
  const [counted] = await db
    .select({
      accounts: count(),
      suspended: count(sql`case when ${member.status} = 'suspended' then 1 end`),
    })
    .from(member);
  return { accounts: counted?.accounts ?? 0, suspended: counted?.suspended ?? 0 };
}

/**
 * The identifiers of the active members, as a sub-query for another
 * module's own tables: `inArray(table.memberId, activeMemberIds(db))`. So
 * the `profiles` module shows only the profiles of members who are not
 * suspended, without reading the `member` table itself.
 */
export function activeMemberIds(db: Executor) {
  return db.select({ id: member.id }).from(member).where(eq(member.status, 'active'));
}

/** The versions of the terms and the privacy notice a member was shown when they agreed to show a profile. */
export interface ProfileAgreementVersions {
  readonly terms: string;
  readonly privacyNotice: string;
}

/**
 * The profile agreement stores both versions in the one `version` column,
 * as JSON with its names in a fixed order, so that it reads back exactly.
 */
function storedProfileAgreementVersion(versions: ProfileAgreementVersions): string {
  return JSON.stringify({ terms: versions.terms, privacyNotice: versions.privacyNotice });
}

function readProfileAgreementVersion(stored: string): ProfileAgreementVersions | null {
  try {
    const parsed = JSON.parse(stored) as Partial<Record<string, unknown>>;
    return typeof parsed.terms === 'string' && typeof parsed.privacyNotice === 'string'
      ? { terms: parsed.terms, privacyNotice: parsed.privacyNotice }
      : null;
  } catch {
    return null;
  }
}

/**
 * The member's agreement that their profile may be shown to every signed-in
 * member, or `null` when they have not given it (decision 5 of
 * `add-member-profiles`).
 */
export async function readProfileAgreement(
  db: Executor,
  memberId: string,
): Promise<(ProfileAgreementVersions & { readonly acceptedAt: Date }) | null> {
  const [row] = await db
    .select()
    .from(agreement)
    .where(and(eq(agreement.memberId, memberId), eq(agreement.kind, 'profile_shown_to_members')))
    .limit(1);
  const versions = row ? readProfileAgreementVersion(row.version) : null;
  return row && versions ? { ...versions, acceptedAt: row.acceptedAt } : null;
}

/**
 * Records the profile agreement at the versions shown, replacing an earlier
 * one. Call it inside the transaction that saves the profile, after the
 * member's row is locked.
 */
export async function recordProfileAgreement(
  db: Executor,
  memberId: string,
  versions: ProfileAgreementVersions,
  now: Date,
): Promise<void> {
  const version = storedProfileAgreementVersion(versions);
  await db
    .insert(agreement)
    .values({ memberId, kind: 'profile_shown_to_members', version, acceptedAt: now })
    .onConflictDoUpdate({
      target: [agreement.memberId, agreement.kind],
      set: { version, acceptedAt: now },
    });
}

/**
 * The identifiers of the members whose profile agreement was given at one
 * of these pairs of versions, as a sub-query for another module's own
 * tables: `inArray(profile.memberId, membersWithProfileAgreement(db, current))`.
 * So the `profiles` module shows a profile only while its member's
 * agreement is on record and current (the privacy review of task 4.2 of
 * `add-member-profiles`), without reading the `agreement` table itself. An
 * empty list matches nobody.
 */
export function membersWithProfileAgreement(
  db: Executor,
  versions: readonly ProfileAgreementVersions[],
) {
  return db
    .select({ id: agreement.memberId })
    .from(agreement)
    .where(
      and(
        eq(agreement.kind, 'profile_shown_to_members'),
        inArray(agreement.version, versions.map(storedProfileAgreementVersion)),
      ),
    );
}

/**
 * Deletes every member's profile agreement, and returns how many there
 * were. The restore procedure runs it (`profiles:clear-agreements`) before
 * the service reopens, so that after a database restore no profile is shown
 * until its member checks it and agrees again. The profiles stay.
 */
export async function clearProfileAgreements(db: Executor): Promise<number> {
  const deleted = await db
    .delete(agreement)
    .where(eq(agreement.kind, 'profile_shown_to_members'))
    .returning({ memberId: agreement.memberId });
  return deleted.length;
}

/** Withdraws the profile agreement: deleting a profile deletes it. */
export async function deleteProfileAgreement(db: Executor, memberId: string): Promise<void> {
  await db
    .delete(agreement)
    .where(and(eq(agreement.memberId, memberId), eq(agreement.kind, 'profile_shown_to_members')));
}

/**
 * Deletes a member, leaving the closed-account record: the address, the
 * dates of joining and deletion, and the agreements, to be deleted in its
 * turn 180 days later. The record does not carry the member's identifier.
 * Returns `false` when there is no such member.
 *
 * Deleting the member row takes with it, through the database's own rules,
 * the member's sessions and agreements, and unlinks the invitation the
 * member used, which stays used. Call it inside a transaction.
 */
export async function closeAccount(db: Executor, memberId: string, now: Date): Promise<boolean> {
  const stored = await readStoredAccount(db, memberId);
  if (!stored) return false;

  const { agreements } = stored;
  await db.insert(closedAccount).values({
    email: stored.member.email,
    joinedAt: stored.member.createdAt,
    deletedAt: now,
    age18OrOverVersion: agreements.age18OrOver.version,
    age18OrOverAcceptedAt: agreements.age18OrOver.acceptedAt,
    emailUseVersion: agreements.emailUse.version,
    emailUseAcceptedAt: agreements.emailUse.acceptedAt,
    termsVersion: agreements.terms.version,
    termsAcceptedAt: agreements.terms.acceptedAt,
    purgeAfter: new Date(now.getTime() + CLOSED_ACCOUNT_RETENTION_MS),
  });
  const deleted = await db
    .delete(member)
    .where(eq(member.id, memberId))
    .returning({ id: member.id });
  return deleted.length === 1;
}

/**
 * Deletes closed-account records whose 180 days are over. Returns how many.
 * This and `closeAccount` are the only code that writes those records; only
 * `member-notices` reads them, for a breach notice to former members.
 */
export async function purgeClosedAccounts(db: Executor, now: Date): Promise<number> {
  const deleted = await db
    .delete(closedAccount)
    .where(lte(closedAccount.purgeAfter, now))
    .returning({ id: closedAccount.id });
  return deleted.length;
}

/**
 * `GET /v1/account`: the signed-in member's email address, date of joining
 * and agreements. It is given the member the session belongs to and reads
 * that member's account, never one named by the request.
 */
export function createAccountHandler(options: { readonly db: Db }) {
  return async (c: AppContext, signedIn: { readonly member: Pick<Member, 'id'> }) => {
    const account = await readAccount(options.db, signedIn.member.id);
    // The member was there a moment ago, when the session was accepted.
    if (!account) throw new Error('The account of the signed-in member cannot be read.');
    return c.json(account);
  };
}
