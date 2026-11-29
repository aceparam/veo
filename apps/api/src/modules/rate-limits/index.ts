import { isIPv6 } from 'node:net';

import { lte, sql } from 'drizzle-orm';

import type { Clock } from '../clock/index.ts';
import type { Executor } from '../database/index.ts';
import { dailyLimitKey, limitHash } from '../secrets/index.ts';
import { rateLimit } from './schema.ts';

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
}

export const defaultLimitSizes: LimitSizes = {
  codesPerAddress: 5,
  requestsPerNetworkOrigin: 20,
  wrongAttemptsPerCode: 5,
};

/** How long a count runs before it starts again. */
export const LIMIT_WINDOW_MS = 60 * 60 * 1000;

/** How long a count may be kept. Older rows are deleted. */
export const LIMIT_RETENTION_MS = 24 * 60 * 60 * 1000;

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

/** The longest value of the trusted header that is taken as an address. */
const ADDRESS_MAX_LENGTH = 100;

/**
 * Reads the network origin from the one request header the host is known to
 * set (`TRUSTED_PROXY_HEADER`), and from nothing else: a header such as
 * `X-Forwarded-For` that a client can send itself is ignored unless it is the
 * configured one.
 *
 * Where the header holds a list, the last entry is used. That is the one
 * written by the proxy nearest to the service; earlier entries are whatever
 * the client claimed. A request without the header has no known origin.
 */
export function trustedHeaderOrigin(header: string): NetworkOriginResolver {
  return (request) => {
    const value = request.headers.get(header);
    if (value === null) return null;
    const address = value.split(',').at(-1)?.trim().toLowerCase() ?? '';
    return address === '' || address.length > ADDRESS_MAX_LENGTH ? null : address;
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
 * - Anything else, an IPv4 address included, is counted as it is.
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

export type LimitDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      /** Whole seconds until the count starts again. At least 1. */
      readonly retryAfterSeconds: number;
    };

export interface RateLimiter {
  /** Counts one request to a limited route against the network origin it came from. */
  countRequest(limit: RequestLimit, request: Request): Promise<LimitDecision>;
  /** Counts one code requested for an email address. The address must be the normalised one. */
  countCode(limit: CodeLimit, email: string): Promise<LimitDecision>;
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
 * email address or network address it counts for, so neither address is ever
 * stored. A network address is counted as `networkOriginSubject` gives it:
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
  };
}

/** Deletes counts that began 24 hours ago or earlier. Returns how many. */
export async function purgeRateLimits(db: Executor, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - LIMIT_RETENTION_MS);
  const deleted = await db
    .delete(rateLimit)
    .where(lte(rateLimit.windowStart, cutoff))
    .returning({ key: rateLimit.key });
  return deleted.length;
}
