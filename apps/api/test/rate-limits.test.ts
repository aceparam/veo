import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { LimitDecision, RateLimiter } from '../src/modules/rate-limits/index.ts';
import {
  createRateLimiter,
  defaultLimitSizes,
  trustedHeaderOrigin,
  unknownNetworkOrigin,
} from '../src/modules/rate-limits/index.ts';
import type { TestClock } from './support/app.ts';
import { createTestClock, TEST_NETWORK_ORIGIN_HEADER, testNetworkOrigin } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema } from './support/database.ts';
import { TEST_SIGN_IN_CODE_KEY } from './support/environment.ts';

const HOUR = 60 * 60 * 1000;
const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() => db.execute(sql`truncate table rate_limit`));

function limiterAt(clock: TestClock, sizes = defaultLimitSizes): RateLimiter {
  return createRateLimiter({
    db,
    clock: clock.now,
    sizes,
    networkOrigin: testNetworkOrigin,
    key: TEST_SIGN_IN_CODE_KEY,
  });
}

function requestFrom(origin?: string): Request {
  return new Request('http://api.example.test/v1/sign-in/codes', {
    method: 'POST',
    headers: origin === undefined ? {} : { [TEST_NETWORK_ORIGIN_HEADER]: origin },
  });
}

async function times(count: number, act: () => Promise<LimitDecision>): Promise<LimitDecision[]> {
  const decisions: LimitDecision[] = [];
  for (let index = 0; index < count; index += 1) decisions.push(await act());
  return decisions;
}

const allowed = (decisions: readonly LimitDecision[]) =>
  decisions.filter((decision) => decision.allowed).length;

async function storedRows(): Promise<Array<{ key: string; window_start: Date; count: number }>> {
  const result = await db.execute<{ key: string; window_start: Date; count: number }>(
    sql`select key, window_start, count from rate_limit order by key`,
  );
  return result.rows;
}

describe('codes requested for one email address', () => {
  it('are allowed five times in an hour and refused after that, with the time to wait', async () => {
    const clock = createTestClock();
    const limiter = limiterAt(clock);

    const first = await times(5, () => limiter.countCode('sign_in', 'asha@example.com'));
    expect(first).toEqual(Array.from({ length: 5 }, () => ({ allowed: true })));

    clock.advance(10 * 60 * 1000);
    expect(await limiter.countCode('sign_in', 'asha@example.com')).toEqual({
      allowed: false,
      retryAfterSeconds: 50 * 60,
    });
    clock.advance(49 * 60 * 1000 + 59_500);
    expect(await limiter.countCode('sign_in', 'asha@example.com')).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it('are allowed again once the hour is over, and counted from then', async () => {
    const clock = createTestClock();
    const limiter = limiterAt(clock);
    await times(6, () => limiter.countCode('sign_in', 'asha@example.com'));

    clock.advance(HOUR - 1);
    expect((await limiter.countCode('sign_in', 'asha@example.com')).allowed).toBe(false);
    clock.advance(1);
    const next = await times(6, () => limiter.countCode('sign_in', 'asha@example.com'));
    expect(allowed(next)).toBe(5);
    expect(next[5]).toEqual({ allowed: false, retryAfterSeconds: 60 * 60 });
  });

  it('are counted for each address on its own', async () => {
    const limiter = limiterAt(createTestClock());
    await times(5, () => limiter.countCode('sign_in', 'asha@example.com'));
    expect((await limiter.countCode('sign_in', 'asha@example.com')).allowed).toBe(false);
    expect((await limiter.countCode('sign_in', 'ravi@example.com')).allowed).toBe(true);
  });

  it('are counted separately for signing in and for deleting an account', async () => {
    const limiter = limiterAt(createTestClock());
    await times(5, () => limiter.countCode('sign_in', 'asha@example.com'));
    expect((await limiter.countCode('sign_in', 'asha@example.com')).allowed).toBe(false);

    // Reaching the sign-in limit leaves all five deletion codes.
    const deletion = await times(6, () => limiter.countCode('delete_account', 'asha@example.com'));
    expect(allowed(deletion)).toBe(5);
    expect(deletion[5]?.allowed).toBe(false);
  });

  it('cannot be exceeded by requests that arrive at the same moment', async () => {
    const limiter = limiterAt(createTestClock());
    const decisions = await Promise.all(
      Array.from({ length: 30 }, () => limiter.countCode('sign_in', 'asha@example.com')),
    );
    expect(allowed(decisions)).toBe(5);
    expect(await storedRows()).toEqual([expect.objectContaining({ count: 30 })]);
  });

  it('follow the size the service was given', async () => {
    const limiter = limiterAt(createTestClock(), { ...defaultLimitSizes, codesPerAddress: 2 });
    const decisions = await times(3, () => limiter.countCode('sign_in', 'asha@example.com'));
    expect(decisions.map((decision) => decision.allowed)).toEqual([true, true, false]);
  });
});

describe('requests from one network origin', () => {
  it('are allowed twenty times an hour to a route and refused after that', async () => {
    const limiter = limiterAt(createTestClock());
    const decisions = await times(21, () =>
      limiter.countRequest('request_code', requestFrom('203.0.113.7')),
    );
    expect(allowed(decisions)).toBe(20);
    expect(decisions[20]).toEqual({ allowed: false, retryAfterSeconds: 60 * 60 });
  });

  it('are counted for each of the four routes on its own', async () => {
    const limiter = limiterAt(createTestClock(), {
      ...defaultLimitSizes,
      requestsPerNetworkOrigin: 1,
    });
    const from = () => requestFrom('203.0.113.7');
    for (const limit of [
      'request_code',
      'verify_code',
      'check_invitation',
      'request_deletion_code',
    ] as const) {
      expect((await limiter.countRequest(limit, from())).allowed).toBe(true);
      expect((await limiter.countRequest(limit, from())).allowed).toBe(false);
    }
  });

  it('are counted for each origin on its own', async () => {
    const limiter = limiterAt(createTestClock(), {
      ...defaultLimitSizes,
      requestsPerNetworkOrigin: 1,
    });
    expect((await limiter.countRequest('verify_code', requestFrom('203.0.113.7'))).allowed).toBe(
      true,
    );
    expect((await limiter.countRequest('verify_code', requestFrom('203.0.113.7'))).allowed).toBe(
      false,
    );
    expect((await limiter.countRequest('verify_code', requestFrom('198.51.100.24'))).allowed).toBe(
      true,
    );
  });

  it('share one count when the origin is not known', async () => {
    const limiter = limiterAt(createTestClock(), {
      ...defaultLimitSizes,
      requestsPerNetworkOrigin: 2,
    });
    expect((await limiter.countRequest('verify_code', requestFrom())).allowed).toBe(true);
    expect((await limiter.countRequest('verify_code', requestFrom())).allowed).toBe(true);
    expect((await limiter.countRequest('verify_code', requestFrom())).allowed).toBe(false);
    // A caller whose origin is known is not in that count.
    expect((await limiter.countRequest('verify_code', requestFrom('203.0.113.7'))).allowed).toBe(
      true,
    );
    expect(await storedRows()).toHaveLength(2);
  });

  it('cannot join or empty the shared count by naming itself "unknown" or nothing', async () => {
    const limiter = limiterAt(createTestClock(), {
      ...defaultLimitSizes,
      requestsPerNetworkOrigin: 1,
    });
    expect((await limiter.countRequest('verify_code', requestFrom())).allowed).toBe(true);
    expect((await limiter.countRequest('verify_code', requestFrom('unknown'))).allowed).toBe(true);
    expect((await limiter.countRequest('verify_code', requestFrom(''))).allowed).toBe(true);
    expect((await limiter.countRequest('verify_code', requestFrom())).allowed).toBe(false);
  });
});

describe('what the limits store', () => {
  it('is a keyed hash, a time and a number: no email address and no network address', async () => {
    const limiter = limiterAt(createTestClock());
    await limiter.countCode('sign_in', 'asha@example.com');
    await limiter.countCode('delete_account', 'asha@example.com');
    await limiter.countRequest('request_code', requestFrom('203.0.113.7'));
    await limiter.countRequest('verify_code', requestFrom('2001:db8::7'));
    await limiter.countRequest('verify_code', requestFrom());

    const rows = await storedRows();
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(['count', 'key', 'window_start']);
      expect(row.key).toMatch(/^[0-9a-f]{64}$/);
    }
    const everything = (
      await db.execute<{ row: string }>(sql`select rate_limit::text as row from rate_limit`)
    ).rows
      .map(({ row }) => row)
      .join('\n');
    for (const secret of ['asha', 'example.com', '203.0.113.7', '2001:db8', 'sign_in', 'verify']) {
      expect(everything).not.toContain(secret);
    }
  });

  it('is stored under a different key the next day, so counts cannot be matched across days', async () => {
    const clock = createTestClock(new Date('2026-12-01T23:30:00.000Z'));
    const limiter = limiterAt(clock);
    await limiter.countCode('sign_in', 'asha@example.com');
    const [before] = await storedRows();

    clock.set(new Date('2026-12-02T00:00:01.000Z'));
    await limiter.countCode('sign_in', 'asha@example.com');
    const keys = (await storedRows()).map((row) => row.key);
    expect(keys).toHaveLength(2);
    expect(keys).toContain(before?.key);
  });

  it('is stored under a key that needs the server secret', async () => {
    const clock = createTestClock();
    await limiterAt(clock).countCode('sign_in', 'asha@example.com');
    const other = createRateLimiter({
      db,
      clock: clock.now,
      sizes: defaultLimitSizes,
      networkOrigin: testNetworkOrigin,
      key: 'another-test-only-key-0123456789-abcdefghijklmno',
    });
    await other.countCode('sign_in', 'asha@example.com');
    expect(new Set((await storedRows()).map((row) => row.key)).size).toBe(2);
  });
});

describe('the network origin of a request to the running service', () => {
  const resolve = trustedHeaderOrigin('Fly-Client-IP');

  function request(headers: Record<string, string>): Request {
    return new Request('http://api.example.test/v1/sign-in/codes', { method: 'POST', headers });
  }

  it('is read from the one header the host is configured to set', () => {
    expect(resolve(request({ 'Fly-Client-IP': '203.0.113.7' }))).toBe('203.0.113.7');
    expect(resolve(request({ 'fly-client-ip': ' 2001:DB8::7 ' }))).toBe('2001:db8::7');
  });

  it('is never read from a header a client can send itself', () => {
    const spoofed = request({
      'X-Forwarded-For': '198.51.100.24',
      'X-Real-IP': '198.51.100.24',
      Forwarded: 'for=198.51.100.24',
      [TEST_NETWORK_ORIGIN_HEADER]: '198.51.100.24',
    });
    expect(resolve(spoofed)).toBeNull();
    expect(
      resolve(request({ ...Object.fromEntries(spoofed.headers), 'Fly-Client-IP': '203.0.113.7' })),
    ).toBe('203.0.113.7');
  });

  it('is the last entry where the header holds a list, which is the one the proxy wrote', () => {
    const forwarded = trustedHeaderOrigin('X-Forwarded-For');
    expect(forwarded(request({ 'X-Forwarded-For': '10.0.0.1, 198.51.100.24, 203.0.113.7' }))).toBe(
      '203.0.113.7',
    );
  });

  it('is unknown without the header, with an empty one or with one too long to be an address', () => {
    expect(resolve(request({}))).toBeNull();
    expect(resolve(request({ 'Fly-Client-IP': '  ' }))).toBeNull();
    expect(resolve(request({ 'Fly-Client-IP': '1'.repeat(101) }))).toBeNull();
  });

  it('is unknown for every request when no header is configured', () => {
    expect(unknownNetworkOrigin(request({ 'X-Forwarded-For': '203.0.113.7' }))).toBeNull();
  });
});
