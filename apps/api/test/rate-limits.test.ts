import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { LimitDecision, RateLimiter } from '../src/modules/rate-limits/index.ts';
import {
  createRateLimiter,
  defaultLimitSizes,
  networkOriginSubject,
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

describe('requests from IPv6 addresses', () => {
  const one = { ...defaultLimitSizes, requestsPerNetworkOrigin: 1 };
  const count = (limiter: RateLimiter, origin: string) =>
    limiter.countRequest('verify_code', requestFrom(origin));

  it('are counted by network, the first 64 bits: another address in the same /64 is the same caller', async () => {
    const limiter = limiterAt(createTestClock(), {
      ...defaultLimitSizes,
      requestsPerNetworkOrigin: 3,
    });
    const sameNetwork = [
      '2001:db8:aaaa:bbbb::1',
      '2001:db8:aaaa:bbbb:1234:5678:9abc:def0',
      '2001:db8:aaaa:bbbb:ffff:ffff:ffff:ffff',
      '2001:db8:aaaa:bbbb::2',
    ];
    const decisions: LimitDecision[] = [];
    for (const address of sameNetwork) decisions.push(await count(limiter, address));

    expect(decisions.map((decision) => decision.allowed)).toEqual([true, true, true, false]);
    expect(await storedRows()).toEqual([expect.objectContaining({ count: 4 })]);
  });

  it('are counted apart when the networks differ, even by one bit of the 64', async () => {
    const limiter = limiterAt(createTestClock(), one);
    expect((await count(limiter, '2001:db8:aaaa:bbbb::1')).allowed).toBe(true);
    expect((await count(limiter, '2001:db8:aaaa:bbbb::1')).allowed).toBe(false);
    expect((await count(limiter, '2001:db8:aaaa:bbba::1')).allowed).toBe(true);
    expect((await count(limiter, '2001:db8:aaab:bbbb::1')).allowed).toBe(true);
    expect((await count(limiter, '2001:db9:aaaa:bbbb::1')).allowed).toBe(true);
    expect(await storedRows()).toHaveLength(4);
  });

  it('are the same network however the address is written', async () => {
    const limiter = limiterAt(createTestClock(), one);
    expect((await count(limiter, '2001:db8:0:1::7')).allowed).toBe(true);
    for (const written of [
      '2001:0DB8:0000:0001:0000:0000:0000:0007',
      '2001:DB8:0:1:0:0:0:99',
      '2001:db8:0:1::',
      '[2001:db8:0:1::7]',
      '[2001:db8:0:1::7]:44321',
      '2001:db8:0:1::7%eth0',
      '2001:db8:0:1::203.0.113.7',
    ]) {
      expect((await count(limiter, written)).allowed, written).toBe(false);
    }
    expect(await storedRows()).toHaveLength(1);
  });

  it('count an IPv4 address written as IPv6 as that IPv4 address', async () => {
    const limiter = limiterAt(createTestClock(), {
      ...defaultLimitSizes,
      requestsPerNetworkOrigin: 2,
    });
    expect((await count(limiter, '203.0.113.7')).allowed).toBe(true);
    expect((await count(limiter, '::ffff:203.0.113.7')).allowed).toBe(true);
    for (const written of ['::FFFF:203.0.113.7', '::ffff:cb00:7107', '0:0:0:0:0:ffff:cb00:7107']) {
      expect((await count(limiter, written)).allowed, written).toBe(false);
    }
    expect((await count(limiter, '203.0.113.7')).allowed).toBe(false);
    expect(await storedRows()).toHaveLength(1);

    // Another IPv4 address written that way is another caller, not "the same /64".
    expect((await count(limiter, '::ffff:203.0.113.8')).allowed).toBe(true);
    expect((await count(limiter, '203.0.113.8')).allowed).toBe(true);
    expect((await count(limiter, '203.0.113.8')).allowed).toBe(false);
  });

  it('leave IPv4 addresses as they were: each address is its own caller', async () => {
    const limiter = limiterAt(createTestClock(), one);
    expect((await count(limiter, '203.0.113.7')).allowed).toBe(true);
    expect((await count(limiter, '203.0.113.8')).allowed).toBe(true);
    expect((await count(limiter, '203.0.114.7')).allowed).toBe(true);
    expect((await count(limiter, '203.0.113.7')).allowed).toBe(false);
  });

  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['2001:db8::7', '2001:db8:0:0::/64'],
    ['2001:DB8:AAAA:BBBB:CCCC:DDDD:EEEE:FFFF', '2001:db8:aaaa:bbbb::/64'],
    ['::1', '0:0:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['[2001:db8::7]:443', '2001:db8:0:0::/64'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['::ffff:cb00:7107', '203.0.113.7'],
    ['64:ff9b::203.0.113.7', '64:ff9b:0:0::/64'],
    // Not addresses: counted as they are, as before.
    ['test-caller', 'test-caller'],
    ['unknown', 'unknown'],
    ['', ''],
    ['2001:db8::1::2', '2001:db8::1::2'],
    ['12345::1', '12345::1'],
    // The running service never asks about this one: its header reader has
    // already counted an address with a port in the shared bucket (below).
    ['203.0.113.7:44321', '203.0.113.7:44321'],
  ])('counts %j under %j', (address, subject) => {
    expect(networkOriginSubject(address)).toBe(subject);
  });

  it('still store no address: the key of an IPv6 caller is a hash like any other', async () => {
    const limiter = limiterAt(createTestClock());
    await count(limiter, '2001:db8:aaaa:bbbb::1');
    const rows = await storedRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.key).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toMatch(/2001|db8|aaaa|bbbb|\/64/);
  });
});

describe('the table of counts', () => {
  it('has an index on the start of the hour, which the purge on every request for a code deletes by', async () => {
    const indexes = await db.execute<{ indexname: string; indexdef: string }>(
      sql`select indexname, indexdef from pg_indexes
           where schemaname = current_schema() and tablename = 'rate_limit' order by indexname`,
    );
    expect(indexes.rows.map((row) => row.indexname)).toEqual([
      'rate_limit_pkey',
      'rate_limit_window_start',
    ]);
    expect(indexes.rows[1]?.indexdef).toMatch(/USING btree \(window_start\)$/);
  });

  it('is purged through that index once it has grown, without reading every row', async () => {
    // Many counts from the last hour and a few that are past their day.
    await db.execute(
      sql`insert into rate_limit (key, window_start, count)
          select 'recent-' || n, now() - interval '10 minutes', 1 from generate_series(1, 20000) n`,
    );
    await db.execute(
      sql`insert into rate_limit (key, window_start, count)
          select 'old-' || n, now() - interval '2 days', 1 from generate_series(1, 20) n`,
    );
    await db.execute(sql`analyze rate_limit`);

    const plan = await db.execute<{ 'QUERY PLAN': string }>(
      sql`explain delete from rate_limit where window_start <= now() - interval '1 day'`,
    );
    const text = plan.rows.map((row) => row['QUERY PLAN']).join('\n');
    expect(text).toContain('rate_limit_window_start');
    expect(text).not.toMatch(/Seq Scan/);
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

// Task 2.3 of deploy-invite-only-pilot. Scenario "Address missing or
// malformed" in specs/service-hosting.
describe('a caller’s-address header that does not hold a network address', () => {
  const HEADER = 'X-Caller-Address';
  const two = { ...defaultLimitSizes, requestsPerNetworkOrigin: 2 };

  function request(value?: string): Request {
    return new Request('http://api.example.test/v1/invitations/check', {
      method: 'POST',
      headers: value === undefined ? {} : { [HEADER]: value },
    });
  }

  /** The reader the service uses, keeping what it reports. */
  function reader() {
    const reported: string[] = [];
    return { reported, resolve: trustedHeaderOrigin(HEADER, (reason) => reported.push(reason)) };
  }

  const notAddresses = [
    '1.2.3.4:5678',
    '203.0.113.7:44321',
    '[2001:db8::7]:443',
    '[2001:db8::7]',
    'text',
    'unknown',
    'localhost',
    'app.example.test',
    '1.2.3',
    '1.2.3.4.5',
    '256.1.1.1',
    '1.2.3.4/32',
    '2001:db8::1::2',
    '12345::1',
    '203.0.113.7 198.51.100.24',
    '203.0.113.7;198.51.100.24',
    '198.51.100.24, 203.0.113.7:44321',
    '198.51.100.24, text',
    '1'.repeat(101),
  ];

  it.each(notAddresses)(
    'has no known origin for %j, and reports it once as not an address',
    (value) => {
      const { reported, resolve } = reader();
      expect(resolve(request(value))).toBeNull();
      expect(reported).toEqual(['not_an_address']);
    },
  );

  it.each([undefined, '', '   ', '203.0.113.7,', '203.0.113.7,  '])(
    'has no known origin for a missing or empty value (%j), and reports it once as missing',
    (value) => {
      const { reported, resolve } = reader();
      expect(resolve(request(value))).toBeNull();
      expect(reported).toEqual(['missing']);
    },
  );

  it.each([
    ['203.0.113.7', '203.0.113.7'],
    [' 203.0.113.7 ', '203.0.113.7'],
    ['2001:DB8::7', '2001:db8::7'],
    ['::ffff:203.0.113.7', '::ffff:203.0.113.7'],
    ['::1', '::1'],
    ['198.51.100.24, 203.0.113.7', '203.0.113.7'],
  ])('still reads %j as %j, and reports nothing', (value, address) => {
    const { reported, resolve } = reader();
    expect(resolve(request(value))).toBe(address);
    expect(reported).toEqual([]);
  });

  it('is never told the value: the report is one of two fixed words', () => {
    const reports: unknown[][] = [];
    const resolve = trustedHeaderOrigin(HEADER, (...told) => reports.push(told));
    for (const value of [...notAddresses, undefined, '']) resolve(request(value));

    expect(reports).toHaveLength(notAddresses.length + 2);
    for (const told of reports) {
      expect(told).toHaveLength(1);
      expect(['missing', 'not_an_address']).toContain(told[0]);
    }
  });

  it('is counted in the one shared bucket: an IPv4 address with a port is not a caller of its own', async () => {
    const { reported, resolve } = reader();
    const limiter = createRateLimiter({
      db,
      clock: createTestClock().now,
      sizes: two,
      networkOrigin: resolve,
      key: TEST_SIGN_IN_CODE_KEY,
    });
    const from = (value?: string) => limiter.countRequest('check_invitation', request(value));

    // The same address on a new connection each time, as a proxy that passes
    // the port would report it.
    expect((await from('203.0.113.7:50001')).allowed).toBe(true);
    expect((await from('203.0.113.7:50002')).allowed).toBe(true);
    expect((await from('203.0.113.7:50003')).allowed).toBe(false);
    // Text, an empty value and no header at all are in that same bucket.
    expect((await from('text')).allowed).toBe(false);
    expect((await from('')).allowed).toBe(false);
    expect((await from()).allowed).toBe(false);
    expect((await from('198.51.100.24:50001')).allowed).toBe(false);
    // One report for each of those requests.
    expect(reported).toEqual([
      'not_an_address',
      'not_an_address',
      'not_an_address',
      'not_an_address',
      'missing',
      'missing',
      'not_an_address',
    ]);

    // A caller whose address arrives as an address is counted on its own.
    expect((await from('203.0.113.7')).allowed).toBe(true);
    expect((await from('198.51.100.24')).allowed).toBe(true);
    expect(reported).toHaveLength(7);

    // One row for the shared bucket and one for each real caller.
    expect(await storedRows()).toHaveLength(3);
  });

  it('shares its bucket with requests that have no known origin for any other reason', async () => {
    const clock = createTestClock();
    const withHeader = createRateLimiter({
      db,
      clock: clock.now,
      sizes: two,
      networkOrigin: reader().resolve,
      key: TEST_SIGN_IN_CODE_KEY,
    });
    const withoutHeader = createRateLimiter({
      db,
      clock: clock.now,
      sizes: two,
      networkOrigin: unknownNetworkOrigin,
      key: TEST_SIGN_IN_CODE_KEY,
    });

    expect((await withHeader.countRequest('verify_code', request('1.2.3.4:5678'))).allowed).toBe(
      true,
    );
    expect((await withoutHeader.countRequest('verify_code', request())).allowed).toBe(true);
    expect((await withHeader.countRequest('verify_code', request('text'))).allowed).toBe(false);
    expect(await storedRows()).toHaveLength(1);
  });
});
