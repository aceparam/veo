import { isIP, isIPv6 } from 'node:net';

import { LIMIT_COUNT_RETENTION_HOURS } from '@app/contract';
import { lte, sql } from 'drizzle-orm';

import type { Clock } from '../clock/index.ts';
import type { Executor } from '../database/index.ts';
import { dailyLimitKey, limitHash } from '../secrets/index.ts';
import { codeFailure, rateLimit } from './schema.ts';

/**
 * How much each limit allows within one hour. The service runs with
 * `defaultLimitSizes`; a test passes smaller numbers so that it reaches a
 * limit in a few requests.
 */
export interface LimitSizes {
  /**
   * Codes that may be requested for one email address, counted separately for
   * signing in and for deleting an account.
   */
  readonly codesPerAddress: number;
  /** Requests one network origin may make to each limited route. */
  readonly requestsPerNetworkOrigin: number;
  /** Wrong attempts after which a code stops working. */
  readonly wrongAttemptsPerCode: number;
  /** Times one member may save their profile (decision 8 of `add-member-profiles`). */
  readonly profileSavesPerMember: number;
  /** Times one member may read profiles: their own, the members list or one profile. */
  readonly profileReadsPerMember: number;
}

export const defaultLimitSizes: LimitSizes = {
  codesPerAddress: 5,
  requestsPerNetworkOrigin: 20,
  wrongAttemptsPerCode: 5,
  profileSavesPerMember: 20,
  profileReadsPerMember: 300,
};

/** How long a count runs before it starts again. */
export const LIMIT_WINDOW_MS = 60 * 60 * 1000;

/**
 * How long a count may be kept, at the most. The purge deletes one well
 * before that, so that none is ever stored this long (`PURGE_HEADROOM_MS`
 * in the retention module). A count is read for one hour only
 * (`LIMIT_WINDOW_MS`): once its hour is over, the next request starts it
 * again from one, whether the old row is still there or not.
 */
export const LIMIT_RETENTION_MS = LIMIT_COUNT_RETENTION_HOURS * 60 * 60 * 1000;

/**
 * How long a count of wrong codes runs (decision 2 of `harden-sign-in`).
 * Eleven hours, so that the window and the longest wait together are over
 * before the purge, which removes a row once it is 12 hours old, can reach
 * it (`earlyPurgeProblem` in the retention module holds this).
 */
export const WRONG_CODE_WINDOW_MS = 11 * 60 * 60 * 1000;

/** How many wrong codes within the window are free: the next one starts a wait. */
export const WRONG_CODES_BEFORE_WAIT = 3;

/** The first wait, after the third wrong code. Each further wrong code doubles it. */
export const FIRST_WRONG_CODE_WAIT_MS = 60 * 1000;

/** The longest wait. */
export const LONGEST_WRONG_CODE_WAIT_MS = 60 * 60 * 1000;

/**
 * Finds the network origin of a request: the client address as the host
 * reports it, or `null` when it cannot be determined. Requests with no known
 * origin are counted together in one shared bucket.
 *
 * It is passed in, not read from the socket, because the address a server
 * sees is its proxy's, and so that a test can choose it.
 */
export type NetworkOriginResolver = (request: Request) => string | null;

/** Knows no origin, so every request falls into the shared bucket. */
export const unknownNetworkOrigin: NetworkOriginResolver = () => null;

/** The longest value of the trusted header that is looked at. */
const ADDRESS_MAX_LENGTH = 100;

/**
 * Why a request has no usable caller's address although the service is told
 * which header carries it:
 *
 * - `missing`: the request did not have the header, or it was empty;
 * - `not_an_address`: the header held something that is neither an IPv4 nor
 *   an IPv6 address, for example an address with a port.
 *
 * Either means the host in front of the service is not set up as the service
 * was told, so it is worth a warning. The value itself is never passed on.
 */
export type UnusableCallerAddress = 'missing' | 'not_an_address';

/**
 * Reads the network origin from the one request header the host is known to
 * set (`TRUSTED_PROXY_HEADER`), and from nothing else: a header such as
 * `X-Forwarded-For` that a client can send itself is ignored unless it is the
 * configured one.
 *
 * Where the header holds a list, the last entry is used. That is the one
 * written by the proxy nearest to the service; earlier entries are whatever
 * the client claimed.
 *
 * The entry must be an IPv4 or an IPv6 address and nothing more. Anything
 * else has no known origin and is counted in the one shared bucket: text, an
 * empty value, and an address with its port (`203.0.113.7:44321`), which
 * would otherwise give every new connection a count of its own and so no
 * limit at all. `onUnusable` is told each time, with the reason and without
 * the value.
 */
export function trustedHeaderOrigin(
  header: string,
  onUnusable: (reason: UnusableCallerAddress) => void = () => undefined,
): NetworkOriginResolver {
  return (request) => {
    const address = request.headers.get(header)?.split(',').at(-1)?.trim().toLowerCase() ?? '';
    if (address === '') {
      onUnusable('missing');
      return null;
    }
    if (address.length > ADDRESS_MAX_LENGTH || isIP(address) === 0) {
      onUnusable('not_an_address');
      return null;
    }
    return address;
  };
}

/** The eight 16-bit groups of an IPv6 address, or `null` for anything else. */
function ipv6Groups(address: string): number[] | null {
  if (!isIPv6(address)) return null;
  // The last 32 bits may be written as an IPv4 address: `::ffff:203.0.113.7`.
  let text = address;
  const lastColon = text.lastIndexOf(':');
  const tail = text.slice(lastColon + 1);
  if (tail.includes('.')) {
    const bytes = tail.split('.').map(Number);
    if (bytes.length !== 4 || bytes.some((byte) => !Number.isInteger(byte))) return null;
    const [a = 0, b = 0, c = 0, d = 0] = bytes;
    text = `${text.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = '', rest] = text.split('::');
  const groupsOf = (part: string) => (part === '' ? [] : part.split(':'));
  const before = groupsOf(head);
  const after = rest === undefined ? [] : groupsOf(rest);
  const missing = 8 - before.length - after.length;
  if (missing < 0 || (rest === undefined && missing !== 0)) return null;
  const groups = [...before, ...Array.from({ length: missing }, () => '0'), ...after].map((group) =>
    Number.parseInt(group, 16),
  );
  return groups.length === 8 && groups.every((group) => group >= 0 && group <= 0xffff)
    ? groups
    : null;
}

/**
 * What a network address is counted under.
 *
 * - An IPv6 address is counted under its first 64 bits, its network. One
 *   subscriber is normally given a whole such network and can use any of its
 *   addresses, so counting each address on its own would count nothing.
 *   However it is written (capitals, leading zeros, `::`, a zone, square
 *   brackets), the same network gives the same text.
 * - An IPv4 address written as IPv6 (`::ffff:203.0.113.7`) is counted as
 *   that IPv4 address, so a caller is one caller whichever way the host
 *   reports it.
 * - Anything else, an IPv4 address included, is counted as it is. The
 *   running service never gets that far with something that is not an
 *   address: `trustedHeaderOrigin` has already put it in the shared bucket.
 */
export function networkOriginSubject(origin: string): string {
  let address = origin.trim().toLowerCase();
  // `[2001:db8::7]` and `[2001:db8::7]:443`.
  const bracketed = /^\[([^\]]*)\](?::\d+)?$/.exec(address);
  if (bracketed?.[1] !== undefined) address = bracketed[1];
  // A zone, as in `fe80::1%eth0`, names an interface and not a network.
  const zone = address.indexOf('%');
  if (zone !== -1) address = address.slice(0, zone);

  const groups = ipv6Groups(address);
  if (!groups) return origin;
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return `${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`;
  }
  return `${[g0, g1, g2, g3].map((group) => group.toString(16)).join(':')}::/64`;
}

/** The routes whose requests are counted per network origin, each on its own. */
export type RequestLimit =
  'request_code' | 'verify_code' | 'check_invitation' | 'request_deletion_code';

/**
 * What codes are counted for, per email address. Signing in and signing up
 * are one count; deleting an account is another, so that reaching the first
 * never stops a member from deleting their account.
 */
export type CodeLimit = 'sign_in' | 'delete_account';

/** What is counted per member: saving a profile, and reading profiles. */
export type MemberLimit = 'profile_save' | 'profile_read';

export type LimitDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      /** Whole seconds until the count starts again. At least 1. */
      readonly retryAfterSeconds: number;
    };

export interface RateLimiter {
  /**
   * Counts one request to a limited route against the network origin it came
   * from. It asks for the origin once, so whatever the resolver reports about
   * a request is reported once.
   */
  countRequest(limit: RequestLimit, request: Request): Promise<LimitDecision>;
  /** Counts one code requested for an email address. The address must be the normalised one. */
  countCode(limit: CodeLimit, email: string): Promise<LimitDecision>;
  /**
   * Counts one request of a signed-in member. What is stored is the keyed
   * hash of the limit's name and the account identifier, as for an address:
   * never the identifier itself.
   */
  countMember(limit: MemberLimit, memberId: string): Promise<LimitDecision>;
}

export interface RateLimiterOptions {
  readonly db: Executor;
  readonly clock: Clock;
  readonly sizes: LimitSizes;
  readonly networkOrigin: NetworkOriginResolver;
  /** The server secret. The key the counts are stored under is derived from it and the date. */
  readonly key: string;
}

/**
 * Counts in Postgres, so the limits hold across restarts and across
 * instances.
 *
 * A count is one row. Its key is a keyed hash of the limit's name and of the
 * email address, network address or account identifier it counts for, so
 * none of them is ever stored. A network address is counted as `networkOriginSubject` gives it:
 * an IPv6 address by its /64. The hash key changes every day (UTC), which also starts every
 * count again at midnight.
 */
export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const { db, clock, sizes } = options;

  /**
   * Adds one to a count and says whether the limit still allows it. One
   * statement, so requests that arrive together are each counted.
   */
  async function count(name: string, subject: string, size: number): Promise<LimitDecision> {
    const now = clock();
    const key = limitHash(dailyLimitKey(options.key, now), name, subject);
    const windowOver = new Date(now.getTime() - LIMIT_WINDOW_MS).toISOString();
    const [row] = await db
      .insert(rateLimit)
      .values({ key, windowStart: now, count: 1 })
      .onConflictDoUpdate({
        target: rateLimit.key,
        // Both expressions see the row as it was. A count whose hour is over
        // starts again at one, from now.
        set: {
          count: sql`case when ${rateLimit.windowStart} <= ${windowOver}::timestamptz then 1 else ${rateLimit.count} + 1 end`,
          windowStart: sql`case when ${rateLimit.windowStart} <= ${windowOver}::timestamptz then ${now.toISOString()}::timestamptz else ${rateLimit.windowStart} end`,
        },
      })
      .returning({ count: rateLimit.count, windowStart: rateLimit.windowStart });
    if (!row) throw new Error('The limit count returned no row.');
    if (row.count <= size) return { allowed: true };

    const remainingMs = row.windowStart.getTime() + LIMIT_WINDOW_MS - now.getTime();
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)) };
  }

  return {
    countRequest(limit, request) {
      const origin = options.networkOrigin(request);
      // An origin that is not known has a name of its own, which no address
      // can collide with: all such requests share one count.
      return origin === null
        ? count(`origin-unknown:${limit}`, '', sizes.requestsPerNetworkOrigin)
        : count(`origin:${limit}`, networkOriginSubject(origin), sizes.requestsPerNetworkOrigin);
    },
    countCode(limit, email) {
      return count(`address:${limit}`, email, sizes.codesPerAddress);
    },
    countMember(limit, memberId) {
      const size =
        limit === 'profile_save' ? sizes.profileSavesPerMember : sizes.profileReadsPerMember;
      return count(`member:${limit}`, memberId, size);
    },
  };
}

/**
 * Deletes counts that, at the moment given, began 24 hours ago or earlier.
 * Returns how many. The purge gives a moment that is still to come, so that
 * a count is gone before its 24 hours are over.
 */
export async function purgeRateLimits(db: Executor, asOf: Date): Promise<number> {
  const cutoff = new Date(asOf.getTime() - LIMIT_RETENTION_MS);
  const deleted = await db
    .delete(rateLimit)
    .where(lte(rateLimit.windowStart, cutoff))
    .returning({ key: rateLimit.key });
  return deleted.length;
}

/**
 * Deletes counts of wrong codes that, at the moment given, began 24 hours
 * ago or earlier, by `started_at`. Returns how many. As for the other
 * counts, the purge gives a moment 12 hours on, so a row is deleted once it
 * is 12 hours old: after its 11-hour window and any wait begun in it.
 */
export async function purgeWrongCodeCounts(db: Executor, asOf: Date): Promise<number> {
  const cutoff = new Date(asOf.getTime() - LIMIT_RETENTION_MS);
  const deleted = await db
    .delete(codeFailure)
    .where(lte(codeFailure.startedAt, cutoff))
    .returning({ key: codeFailure.key });
  return deleted.length;
}
