import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

import { SIGN_IN_CODE_LENGTH } from '@app/contract';

// Everything the service does with a secret value is here: making one,
// turning it into the form that is stored, and comparing two of them. Nothing
// in this module reads or writes the database, and nothing here is logged.
//
// Three kinds of value, and how each is kept (design decision 5):
//
// - An invitation code or a session secret is 32 random bytes. Only its
//   SHA-256 hash is stored. A plain hash is enough because the value is long
//   and random: there is nothing to guess.
// - A sign-in code is eight digits, so a plain hash could be reversed by
//   trying all hundred million codes. It is stored as an HMAC keyed with the server secret,
//   over the purpose, the address and the code, so a stored value is useless
//   without the key and a code cannot be replayed for another address or
//   another purpose.
// - What the limits count by (an email address, a network address) is stored
//   as an HMAC under a key that is derived from the server secret and the
//   date, so it changes every day.

/** The fewest characters `SIGN_IN_CODE_KEY` may have. */
export const SIGN_IN_CODE_KEY_MIN_LENGTH = 32;

/**
 * The value `.env.example` gives `SIGN_IN_CODE_KEY`. It is public, so the
 * service refuses it unless it listens on this machine alone.
 */
export const PLACEHOLDER_SIGN_IN_CODE_KEY =
  'placeholder-sign-in-code-key-for-local-development-only';

/** How many random bytes an invitation code or a session secret is made of. */
export const SECRET_BYTES = 32;

/**
 * A new invitation code or session secret: 32 bytes from the system's secure
 * generator, as URL-safe text (43 characters of `A-Z a-z 0-9 - _`).
 */
export function generateSecret(): string {
  return randomBytes(SECRET_BYTES).toString('base64url');
}

/** The stored form of an invitation code or a session secret: its SHA-256 hash, in hexadecimal. */
export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

/**
 * A new sign-in code: `SIGN_IN_CODE_LENGTH` (eight) decimal digits, every
 * code from 00000000 to 99999999 equally likely. `randomInt` draws from the secure generator and discards
 * the values that would favour some results, so there is no bias from a
 * remainder.
 */
export function generateSignInCode(): string {
  return randomInt(0, 10 ** SIGN_IN_CODE_LENGTH)
    .toString()
    .padStart(SIGN_IN_CODE_LENGTH, '0');
}

/** What a sign-in code is for. A code works for the purpose it was issued for and no other. */
export type CodePurpose = 'sign_in' | 'sign_up' | 'delete_account';

/**
 * HMAC-SHA-256 over several parts. Each part is written with its length in
 * front of it, so two different lists of parts never give the same input,
 * whatever characters the parts hold.
 */
function keyed(key: string | Buffer, parts: readonly string[]): Buffer {
  const hmac = createHmac('sha256', key);
  for (const part of parts) {
    const bytes = Buffer.from(part, 'utf8');
    hmac.update(`${bytes.length}:`, 'utf8').update(bytes);
  }
  return hmac.digest();
}

/**
 * The stored form of a sign-in code: HMAC-SHA-256, keyed with the server
 * secret, over the purpose, the email address and the code. The address must
 * be the normalised one (trimmed, lower case), as the contract's schema
 * gives it.
 */
export function signInCodeHmac(
  key: string,
  parts: { readonly purpose: CodePurpose; readonly email: string; readonly code: string },
): string {
  return keyed(key, ['sign-in-code', parts.purpose, parts.email, parts.code]).toString('hex');
}

/** The UTC date of a moment, as `2026-12-01`. */
function utcDate(time: Date): string {
  return time.toISOString().slice(0, 10);
}

/**
 * The key the limits hash with on the day of `time` (UTC). It is derived
 * from the server secret, never the secret itself, and differs every day.
 * The hourly limits use only the day's key, so what they counted yesterday
 * is not matched to what they count today. A count of wrong codes
 * (`code_failure`) deliberately looks up yesterday's key as well, so that a
 * count begun before midnight (UTC) goes on after it; the purge deletes it
 * once it is 12 hours old, so no count outlives the next day.
 */
export function dailyLimitKey(key: string, time: Date): Buffer {
  return keyed(key, ['rate-limit-key', utcDate(time)]);
}

/**
 * The stored form of what a limit counts by: an HMAC, under the day's key,
 * of the name of the limit and the address it counts. Neither can be read
 * back from it.
 */
export function limitHash(dailyKey: Buffer, limit: string, subject: string): string {
  return keyed(dailyKey, ['rate-limit', limit, subject]).toString('hex');
}

/**
 * Whether two stored forms (hexadecimal hashes) are the same, in time that
 * does not depend on where they differ. Values of different length are
 * different; their lengths are not secret.
 */
export function constantTimeEqual(first: string, second: string): boolean {
  const a = Buffer.from(first, 'utf8');
  const b = Buffer.from(second, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
