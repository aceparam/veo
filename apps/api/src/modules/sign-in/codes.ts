import { randomUUID } from 'node:crypto';

import type { AcceptedAgreements } from '@app/contract';
import { PENDING_CODE_RETENTION_HOURS, SIGN_IN_CODE_LIFETIME_MINUTES } from '@app/contract';
import { and, eq, gt, inArray, lt, lte, sql } from 'drizzle-orm';

import type { Executor } from '../database/index.ts';
import type { CodePurpose } from '../secrets/index.ts';
import { constantTimeEqual, signInCodeHmac } from '../secrets/index.ts';
import { signInCode } from './schema.ts';

/** How long a code can be used after it was requested. */
export const CODE_LIFETIME_MS = SIGN_IN_CODE_LIFETIME_MINUTES * 60 * 1000;

/**
 * How long a code that was never used may stay stored, at the most. The
 * purge deletes one well before that, so that none is ever stored this long
 * (`PURGE_HEADROOM_MS` in the retention module).
 */
export const CODE_RETENTION_MS = PENDING_CODE_RETENTION_HOURS * 60 * 60 * 1000;

/** What a sign-up code carries until the address is proved: the invitation and what was agreed to. */
export interface SignUpDetails {
  readonly invitationId: string;
  readonly agreements: AcceptedAgreements;
}

export interface NewCode {
  /** The normalised address the code is sent to. */
  readonly email: string;
  readonly purpose: CodePurpose;
  /** The keyed hash of the code, from `signInCodeHmac`. The code itself never reaches this module. */
  readonly codeHmac: string;
  /** Present exactly when the purpose is `sign_up`. */
  readonly signUp?: SignUpDetails;
  readonly now: Date;
}

/**
 * Stores a code that is about to be sent, replacing any earlier one for the
 * same address and purpose, which stops working at that moment. Returns the
 * new record's identifier.
 *
 * The replacement is a new record with a new identifier, so nothing that was
 * found for the earlier code can be mistaken for the new one.
 */
export async function storeCode(db: Executor, input: NewCode): Promise<string> {
  const id = randomUUID();
  const values = {
    id,
    email: input.email,
    purpose: input.purpose,
    codeHmac: input.codeHmac,
    invitationId: input.signUp?.invitationId ?? null,
    age18OrOverVersion: input.signUp?.agreements.age18OrOver ?? null,
    emailUseVersion: input.signUp?.agreements.emailUse ?? null,
    termsVersion: input.signUp?.agreements.terms ?? null,
    expiresAt: new Date(input.now.getTime() + CODE_LIFETIME_MS),
    attempts: 0,
    createdAt: input.now,
  };
  await db
    .insert(signInCode)
    .values(values)
    .onConflictDoUpdate({ target: [signInCode.email, signInCode.purpose], set: values });
  return id;
}

export interface CodeAttempt {
  /** The normalised address the code was sent to. */
  readonly email: string;
  /** The purposes the route accepts. A code issued for any other purpose is never looked at. */
  readonly purposes: readonly CodePurpose[];
  /** The code as it was typed. */
  readonly code: string;
  /** The server secret the stored form is keyed with. */
  readonly key: string;
  /** Attempts a code allows before it stops working. */
  readonly maxAttempts: number;
  readonly now: Date;
}

/** A stored code that a presented code matched. */
export interface MatchedCode {
  readonly id: string;
  readonly codeHmac: string;
  readonly email: string;
  readonly purpose: CodePurpose;
  /** Present exactly when the purpose is `sign_up`. */
  readonly signUp?: SignUpDetails;
}

/**
 * Tries a code. Returns the stored code it matches, or `null` when it is
 * wrong, expired, replaced by a newer one, already used, tried too often, or
 * was issued for another address or purpose. The caller cannot tell which.
 *
 * The attempt is counted first, by one conditional update that commits on
 * its own: it adds one to the count only while the count is below the limit
 * and the code has not expired, and only then is the stored form handed
 * back to be compared. The database applies such updates to one row one
 * after another, so however many guesses arrive together, no more than the
 * limit are ever compared.
 *
 * The same statement runs, and the same hashes are computed, whether or not
 * the address has a code waiting.
 */
export async function tryCode(db: Executor, attempt: CodeAttempt): Promise<MatchedCode | null> {
  const expected = new Map<CodePurpose, string>(
    attempt.purposes.map((purpose) => [
      purpose,
      signInCodeHmac(attempt.key, { purpose, email: attempt.email, code: attempt.code }),
    ]),
  );

  const counted = await db
    .update(signInCode)
    .set({ attempts: sql`${signInCode.attempts} + 1` })
    .where(
      and(
        eq(signInCode.email, attempt.email),
        inArray(signInCode.purpose, [...attempt.purposes]),
        lt(signInCode.attempts, attempt.maxAttempts),
        gt(signInCode.expiresAt, attempt.now),
      ),
    )
    .returning();

  let matched: MatchedCode | null = null;
  // Every candidate is compared, in constant time each, with no early exit.
  for (const row of counted) {
    const same = constantTimeEqual(row.codeHmac, expected.get(row.purpose) ?? '');
    if (!same) continue;
    const signUp =
      row.purpose === 'sign_up' &&
      row.invitationId !== null &&
      row.age18OrOverVersion !== null &&
      row.emailUseVersion !== null &&
      row.termsVersion !== null
        ? {
            invitationId: row.invitationId,
            agreements: {
              age18OrOver: row.age18OrOverVersion,
              emailUse: row.emailUseVersion,
              terms: row.termsVersion,
            },
          }
        : undefined;
    matched = {
      id: row.id,
      codeHmac: row.codeHmac,
      email: row.email,
      purpose: row.purpose,
      ...(signUp ? { signUp } : {}),
    };
  }
  return matched;
}

/**
 * Uses up a matched code by deleting it. Returns `false` when it is no
 * longer there, because another request used it first or a newer code
 * replaced it: then the caller must not go on. Call it inside the
 * transaction of whatever the code allows, so the two happen together or
 * not at all.
 */
export async function consumeCode(db: Executor, matched: MatchedCode): Promise<boolean> {
  const deleted = await db
    .delete(signInCode)
    .where(and(eq(signInCode.id, matched.id), eq(signInCode.codeHmac, matched.codeHmac)))
    .returning({ id: signInCode.id });
  return deleted.length === 1;
}

/** Makes one stored code unusable, for example when its email could not be sent. */
export async function discardCode(db: Executor, id: string): Promise<void> {
  await db.delete(signInCode).where(eq(signInCode.id, id));
}

/** Removes every code waiting for an address, whatever it was for. */
export async function discardCodesFor(db: Executor, email: string): Promise<void> {
  await db.delete(signInCode).where(eq(signInCode.email, email));
}

/**
 * Deletes codes that, at the moment given, were requested 24 hours ago or
 * earlier. Returns how many. The purge gives a moment that is still to
 * come, so that a code is gone before its 24 hours are over.
 */
export async function purgeCodes(db: Executor, asOf: Date): Promise<number> {
  const cutoff = new Date(asOf.getTime() - CODE_RETENTION_MS);
  const deleted = await db
    .delete(signInCode)
    .where(lte(signInCode.createdAt, cutoff))
    .returning({ id: signInCode.id });
  return deleted.length;
}
