import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { recordAccountEvent } from '../src/modules/account-events/index.ts';
import { closeAccount, createMember } from '../src/modules/accounts/index.ts';
import {
  claimInvitation,
  createInvitations,
  findUsableInvitation,
  revokeInvitation,
} from '../src/modules/invitations/index.ts';
import { runOperatorCommand } from '../src/modules/operator/index.ts';
import {
  createRateLimiter,
  defaultLimitSizes,
  LIMIT_RETENTION_MS,
  LIMIT_WINDOW_MS,
  LONGEST_WRONG_CODE_WAIT_MS,
  WRONG_CODE_WAIT_ROUNDING_MS,
  WRONG_CODE_WINDOW_MS,
} from '../src/modules/rate-limits/index.ts';
import {
  earlyPurgeProblem,
  PURGE_HEADROOM_MS,
  PURGE_INTERVAL_MS,
  purgeStaleData,
} from '../src/modules/retention/index.ts';
import { signInCodeHmac } from '../src/modules/secrets/index.ts';
import { endSession, startSession } from '../src/modules/sessions/index.ts';
import {
  CODE_LIFETIME_MS,
  CODE_RETENTION_MS,
  storeCode,
  tryCode,
} from '../src/modules/sign-in/index.ts';
import { createTestClock, TEST_START_TIME, testNetworkOrigin } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema, testDatabaseUrl } from './support/database.ts';
import { serviceEnvironment, TEST_SIGN_IN_CODE_KEY } from './support/environment.ts';
import { runNode } from './support/process.ts';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const T0 = TEST_START_TIME;
const after = (milliseconds: number) => new Date(T0.getTime() + milliseconds);

const { db } = fileTestDatabase();
const AGREEMENTS = { age18OrOver: 'v1', emailUse: 'v1', terms: 'v1' };
const NOTHING = {
  signInCodes: 0,
  rateLimits: 0,
  wrongCodeCounts: 0,
  sessions: 0,
  invitations: 0,
  accountEvents: 0,
  closedAccounts: 0,
  removedProfiles: 0,
};

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, code_failure, session, agreement, invitation, account_event, closed_account, member cascade`,
  ),
);

async function count(table: string): Promise<number> {
  const result = await db.execute<{ count: string }>(
    sql`select count(*) as count from ${sql.identifier(table)}`,
  );
  return Number(result.rows[0]?.count);
}

async function member(email = 'asha@example.com', now = T0) {
  const created = await createMember(db, { email, agreements: AGREEMENTS, now });
  if (!created) throw new Error('the member was not created');
  return created;
}

// "Gone within 24 hours" is what people are told of an unused code and of a
// limit count (the sign-in spec, "Counts expire" and "Sign-up never
// finished"; the sign-up notice; the privacy notice). A purge that runs
// every six hours keeps that by deleting each one two turns of the schedule
// before its 24 hours are over: once it is 12 hours old. How that holds over
// a quiet day, with a purge that fails, is in purge-schedule.test.ts.
describe('how far ahead of its 24 hours a code or a count is deleted', () => {
  it('is two turns of the schedule: 12 hours, so the first purge after that finds it', () => {
    expect(PURGE_INTERVAL_MS).toBe(6 * HOUR);
    expect(PURGE_HEADROOM_MS).toBe(12 * HOUR);
    expect(CODE_RETENTION_MS - PURGE_HEADROOM_MS).toBe(12 * HOUR);
    expect(LIMIT_RETENTION_MS - PURGE_HEADROOM_MS).toBe(12 * HOUR);
    // The oldest a row can be when a purge that is on time removes it.
    expect(CODE_RETENTION_MS - PURGE_HEADROOM_MS + PURGE_INTERVAL_MS).toBe(18 * HOUR);
  });

  it('is never so far ahead that a code that still works, or a count that is still running, would go', () => {
    expect(CODE_LIFETIME_MS).toBe(10 * MINUTE);
    expect(LIMIT_WINDOW_MS).toBe(HOUR);
    expect(earlyPurgeProblem()).toBeNull();
    const periods = {
      headroomMs: PURGE_HEADROOM_MS,
      codeRetentionMs: CODE_RETENTION_MS,
      codeLifetimeMs: CODE_LIFETIME_MS,
      limitRetentionMs: LIMIT_RETENTION_MS,
      limitWindowMs: LIMIT_WINDOW_MS,
      wrongCodeWindowMs: WRONG_CODE_WINDOW_MS,
      longestWrongCodeWaitMs: LONGEST_WRONG_CODE_WAIT_MS,
      wrongCodeWaitRoundingMs: WRONG_CODE_WAIT_ROUNDING_MS,
    };
    // Were a code to be kept for a shorter time than the purge looks ahead,
    // or to work for longer than what is left, the service would not start.
    expect(earlyPurgeProblem({ ...periods, codeRetentionMs: 12 * HOUR })).toContain(
      'An unused code would be deleted while it can still be used',
    );
    expect(earlyPurgeProblem({ ...periods, codeLifetimeMs: 12 * HOUR })).toContain(
      'An unused code would be deleted while it can still be used',
    );
    expect(earlyPurgeProblem({ ...periods, codeLifetimeMs: 12 * HOUR - 1 })).toBeNull();
    // The same for a count and the hour it runs for.
    expect(earlyPurgeProblem({ ...periods, limitWindowMs: 12 * HOUR })).toContain(
      'A limit count would be deleted while it is still counting',
    );
    expect(earlyPurgeProblem({ ...periods, headroomMs: 23 * HOUR })).toContain(
      'A limit count would be deleted while it is still counting',
    );
    expect(earlyPurgeProblem({ ...periods, headroomMs: 23 * HOUR - 1 })).toContain(
      'A count of wrong codes would be deleted',
    );
  });

  it('is never so far ahead that a count of wrong codes, or a wait begun in it, would go', () => {
    // Decision 2 of harden-sign-in: a window of 11 hours less a minute, a
    // longest wait of one hour, and the minute a wait's end is rounded up
    // by, which together just fit in the 12 hours before the purge.
    expect(WRONG_CODE_WINDOW_MS).toBe(11 * HOUR - MINUTE);
    expect(LONGEST_WRONG_CODE_WAIT_MS).toBe(HOUR);
    expect(WRONG_CODE_WAIT_ROUNDING_MS).toBe(MINUTE);
    expect(
      WRONG_CODE_WINDOW_MS + LONGEST_WRONG_CODE_WAIT_MS + WRONG_CODE_WAIT_ROUNDING_MS,
    ).toBeLessThanOrEqual(LIMIT_RETENTION_MS - PURGE_HEADROOM_MS);
    const periods = {
      headroomMs: PURGE_HEADROOM_MS,
      codeRetentionMs: CODE_RETENTION_MS,
      codeLifetimeMs: CODE_LIFETIME_MS,
      limitRetentionMs: LIMIT_RETENTION_MS,
      limitWindowMs: LIMIT_WINDOW_MS,
      wrongCodeWindowMs: WRONG_CODE_WINDOW_MS,
      longestWrongCodeWaitMs: LONGEST_WRONG_CODE_WAIT_MS,
      wrongCodeWaitRoundingMs: WRONG_CODE_WAIT_ROUNDING_MS,
    };
    expect(earlyPurgeProblem(periods)).toBeNull();
    expect(earlyPurgeProblem({ ...periods, wrongCodeWindowMs: 11 * HOUR - MINUTE + 1 })).toContain(
      'A count of wrong codes would be deleted',
    );
    // A window of a whole 11 hours leaves no room for the minute of rounding.
    expect(earlyPurgeProblem({ ...periods, wrongCodeWindowMs: 11 * HOUR })).toContain(
      'A count of wrong codes would be deleted',
    );
    expect(earlyPurgeProblem({ ...periods, wrongCodeWaitRoundingMs: MINUTE + 1 })).toContain(
      'A count of wrong codes would be deleted',
    );
    expect(earlyPurgeProblem({ ...periods, longestWrongCodeWaitMs: HOUR + 1 })).toContain(
      'A count of wrong codes would be deleted',
    );
    expect(earlyPurgeProblem({ ...periods, headroomMs: 12 * HOUR + 1 })).toContain(
      'A count of wrong codes would be deleted',
    );
    // A window of 24 hours, as first planned, would be cut by the purge.
    expect(earlyPurgeProblem({ ...periods, wrongCodeWindowMs: DAY })).not.toBeNull();
  });
});

describe('a count of wrong codes', () => {
  async function storeCount(startedAt: Date, nextTryAt: Date | null = null) {
    await db.execute(
      sql`insert into code_failure (key, started_at, failures, next_try_at) values (${'k'.repeat(64)}, ${startedAt.toISOString()}::timestamptz, 3, ${nextTryAt?.toISOString() ?? null}::timestamptz)`,
    );
  }

  it('is removed 12 hours after it began, by when it began, which is well within its 24, and not before', async () => {
    await storeCount(T0, after(WRONG_CODE_WINDOW_MS + LONGEST_WRONG_CODE_WAIT_MS));
    expect(await purgeStaleData(db, after(12 * HOUR - 1))).toEqual(NOTHING);
    expect(await count('code_failure')).toBe(1);
    expect(await purgeStaleData(db, after(12 * HOUR))).toEqual({ ...NOTHING, wrongCodeCounts: 1 });
    expect(await count('code_failure')).toBe(0);
  });

  it('outlives the longest wait set at the last moment of its window, rounded up, and no more', async () => {
    // The worst case: the count begins 2 ms past a whole minute, so the
    // last moment of its window is 1 ms past one, and a wait set then is
    // rounded up by all but a millisecond of a minute.
    const start = after(2);
    const clock = createTestClock(start);
    const limiter = createRateLimiter({
      db,
      clock: clock.now,
      sizes: defaultLimitSizes,
      networkOrigin: testNetworkOrigin,
      key: TEST_SIGN_IN_CODE_KEY,
    });
    const email = 'someone-trying-codes@example.com';
    // Eight wrong codes at the start of the window, each wait cut short.
    for (let attempt = 0; attempt < 8; attempt += 1) {
      expect(await limiter.countWrongCode('sign_in', email)).toMatchObject({ allowed: true });
      await db.execute(sql`update code_failure set next_try_at = null`);
    }
    // The ninth, a millisecond before the window is over, sets the longest wait.
    clock.set(new Date(start.getTime() + WRONG_CODE_WINDOW_MS - 1));
    expect(await limiter.countWrongCode('sign_in', email)).toEqual({
      allowed: true,
      waitSet: true,
    });
    const rows = await db.execute<{ next_try_at: string }>(
      sql`select next_try_at from code_failure`,
    );
    const nextTryAt = new Date(String(rows.rows[0]?.next_try_at));
    expect(nextTryAt.getTime() - clock.now().getTime()).toBe(
      LONGEST_WRONG_CODE_WAIT_MS + WRONG_CODE_WAIT_ROUNDING_MS - 1,
    );
    // It ends 2 ms before the purge may first remove the row, which is 12
    // hours after the count began. With a window of a whole 11 hours it
    // would end a minute after.
    const removable = new Date(start.getTime() + 12 * HOUR);
    expect(nextTryAt.toISOString()).toBe(after(12 * HOUR).toISOString());
    expect(nextTryAt.getTime()).toBeLessThanOrEqual(removable.getTime());

    // While the wait holds, the row stays.
    clock.set(new Date(nextTryAt.getTime() - 1));
    expect(await purgeStaleData(db, clock.now())).toEqual(NOTHING);
    expect(await limiter.countWrongCode('sign_in', email)).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
    // It is still there a moment before it may be removed, after the wait.
    expect(await purgeStaleData(db, new Date(removable.getTime() - 1))).toEqual(NOTHING);
    expect(await purgeStaleData(db, removable)).toEqual({ ...NOTHING, wrongCodeCounts: 1 });
  });

  it('is removed by data:purge too, which says how many', async () => {
    await storeCount(T0);
    const printed: string[] = [];
    const exitCode = await runOperatorCommand(['data:purge'], {
      db,
      clock: () => after(12 * HOUR),
      memberAppUrl: null,
      ask: () => Promise.resolve(null),
      interactive: false,
      invitationsForTheFounderOnly: false,
      notices: null,
      print: (line) => printed.push(line),
      complain: (line) => printed.push(`error: ${line}`),
    });
    expect(exitCode).toBe(0);
    expect(printed).toContain('  counts of wrong codes: 1');
  });
});

describe('a code that was never used', () => {
  it('is removed 12 hours after it was requested, which is well within its 24, and not before', async () => {
    await storeCode(db, {
      email: 'asha@example.com',
      purpose: 'sign_in',
      codeHmac: 'a'.repeat(64),
      now: T0,
    });

    expect(await purgeStaleData(db, after(12 * HOUR - 1))).toEqual(NOTHING);
    expect(await count('sign_in_code')).toBe(1);

    expect(await purgeStaleData(db, after(12 * HOUR))).toEqual({ ...NOTHING, signInCodes: 1 });
    expect(await count('sign_in_code')).toBe(0);
  });

  it('is counted from the latest request for the address, which replaced the earlier code', async () => {
    const code = {
      email: 'asha@example.com',
      purpose: 'sign_in',
      codeHmac: 'a'.repeat(64),
    } as const;
    await storeCode(db, { ...code, now: T0 });
    await storeCode(db, { ...code, codeHmac: 'b'.repeat(64), now: after(HOUR) });
    expect(await count('sign_in_code')).toBe(1);

    await purgeStaleData(db, after(12 * HOUR));
    expect(await count('sign_in_code')).toBe(1);
    await purgeStaleData(db, after(13 * HOUR));
    expect(await count('sign_in_code')).toBe(0);
  });

  it('works for its ten minutes whatever a purge does in them, as it always did', async () => {
    const code = '012345';
    const attempt = {
      email: 'asha@example.com',
      purposes: ['sign_in'],
      code,
      key: TEST_SIGN_IN_CODE_KEY,
      maxAttempts: defaultLimitSizes.wrongAttemptsPerCode,
    } as const;
    await storeCode(db, {
      email: attempt.email,
      purpose: 'sign_in',
      codeHmac: signInCodeHmac(TEST_SIGN_IN_CODE_KEY, {
        purpose: 'sign_in',
        email: attempt.email,
        code,
      }),
      now: T0,
    });

    // A purge in its last second removes nothing, and the code is accepted.
    expect(await purgeStaleData(db, after(10 * MINUTE - 1000))).toEqual(NOTHING);
    expect(await tryCode(db, { ...attempt, now: after(10 * MINUTE - 1) })).toMatchObject({
      email: attempt.email,
      purpose: 'sign_in',
    });
    // After its ten minutes it is refused, and still stored until the purge takes it.
    expect(await tryCode(db, { ...attempt, now: after(10 * MINUTE) })).toBeNull();
    expect(await count('sign_in_code')).toBe(1);
  });
});

describe('a limit count', () => {
  const limiterAt = (clock: ReturnType<typeof createTestClock>) =>
    createRateLimiter({
      db,
      clock: clock.now,
      sizes: defaultLimitSizes,
      networkOrigin: testNetworkOrigin,
      key: TEST_SIGN_IN_CODE_KEY,
    });

  it('is removed 12 hours after it began, which is well within its 24, and not before', async () => {
    const clock = createTestClock(T0);
    await limiterAt(clock).countCode('sign_in', 'someone-who-is-not-a-member@example.com');

    expect(await purgeStaleData(db, after(12 * HOUR - 1))).toEqual(NOTHING);
    expect(await count('rate_limit')).toBe(1);
    expect(await purgeStaleData(db, after(12 * HOUR))).toEqual({ ...NOTHING, rateLimits: 1 });
    expect(await count('rate_limit')).toBe(0);
  });

  it('limits exactly as before, with a purge run in the middle of its hour and at its end', async () => {
    const clock = createTestClock(T0);
    const limiter = limiterAt(clock);
    const address = 'asha@example.com';
    const ask = () => limiter.countCode('sign_in', address);

    // Five codes an hour for one address; the sixth is refused.
    for (let request = 0; request < defaultLimitSizes.codesPerAddress; request += 1) {
      expect(await ask()).toEqual({ allowed: true });
    }
    expect(await ask()).toMatchObject({ allowed: false });

    // A purge half an hour in removes nothing: the count is still running,
    // and the address is still refused, for the half hour that is left.
    clock.set(after(30 * MINUTE));
    expect(await purgeStaleData(db, clock.now())).toEqual(NOTHING);
    expect(await ask()).toEqual({ allowed: false, retryAfterSeconds: 30 * 60 });

    // A second before the hour is over, the same; a purge then still removes nothing.
    clock.set(after(HOUR - 1000));
    expect(await purgeStaleData(db, clock.now())).toEqual(NOTHING);
    expect(await ask()).toEqual({ allowed: false, retryAfterSeconds: 1 });

    // When the hour is over the count starts again from one, on the row
    // that is still there: nothing depended on a purge.
    clock.set(after(HOUR));
    expect(await ask()).toEqual({ allowed: true });
    expect(await count('rate_limit')).toBe(1);
  });

  it('starts again from one after its hour whether the old row was purged or not: the limit has no longer memory', async () => {
    const address = 'asha@example.com';
    const usedUp = async (clock: ReturnType<typeof createTestClock>) => {
      const limiter = limiterAt(clock);
      for (let request = 0; request <= defaultLimitSizes.codesPerAddress; request += 1) {
        await limiter.countCode('sign_in', address);
      }
      return limiter;
    };
    // Both moments are on the day the count began: the key the counts are
    // stored under changes at midnight (UTC), which starts every count again.
    expect(
      after(13 * HOUR)
        .toISOString()
        .slice(0, 10),
    ).toBe(T0.toISOString().slice(0, 10));

    // Left in place: 13 hours later the same row is found, and counted from one.
    const kept = createTestClock(T0);
    const keptLimiter = await usedUp(kept);
    kept.set(after(13 * HOUR));
    const withTheOldRow = [];
    for (let request = 0; request <= defaultLimitSizes.codesPerAddress; request += 1) {
      withTheOldRow.push(await keptLimiter.countCode('sign_in', address));
    }

    // Purged at 12 hours: 13 hours later a new row is made, and counted from one.
    await db.execute(sql`truncate table rate_limit`);
    const purged = createTestClock(T0);
    const purgedLimiter = await usedUp(purged);
    expect(await purgeStaleData(db, after(12 * HOUR))).toEqual({ ...NOTHING, rateLimits: 1 });
    purged.set(after(13 * HOUR));
    const withoutIt = [];
    for (let request = 0; request <= defaultLimitSizes.codesPerAddress; request += 1) {
      withoutIt.push(await purgedLimiter.countCode('sign_in', address));
    }

    // The same answers, request for request: five allowed, the sixth refused for an hour.
    expect(withoutIt).toEqual(withTheOldRow);
    expect(withoutIt.slice(0, 5)).toEqual(Array(5).fill({ allowed: true }));
    expect(withoutIt[5]).toEqual({ allowed: false, retryAfterSeconds: 60 * 60 });
  });
});

describe('a session', () => {
  it('is removed 30 days after it was ended, and not before', async () => {
    const { id: memberId } = await member();
    const started = await startSession(db, {
      memberId,
      channel: 'cookie',
      platform: 'web',
      now: T0,
    });
    await endSession(db, started.id, after(DAY));

    expect(await purgeStaleData(db, after(31 * DAY - 1))).toEqual(NOTHING);
    expect(await purgeStaleData(db, after(31 * DAY))).toEqual({ ...NOTHING, sessions: 1 });
    expect(await count('session')).toBe(0);
  });

  it('is removed 30 days after its 90 days without use ran out, and not before', async () => {
    const { id: memberId } = await member();
    await startSession(db, { memberId, channel: 'bearer', platform: 'android', now: T0 });

    // Still alive: never removed.
    expect(await purgeStaleData(db, after(90 * DAY - 1))).toEqual(NOTHING);
    // Expired, but not yet for 30 days.
    expect(await purgeStaleData(db, after(120 * DAY - 1))).toEqual(NOTHING);
    expect(await purgeStaleData(db, after(120 * DAY))).toEqual({ ...NOTHING, sessions: 1 });
  });

  it('is removed 30 days after its 180 days ran out, however recently it was used', async () => {
    const { id: memberId } = await member();
    const started = await startSession(db, {
      memberId,
      channel: 'cookie',
      platform: 'web',
      now: T0,
    });
    // Used on day 179: its 90 days would run to day 269.
    await db.execute(
      sql`update session set last_used_at = ${after(179 * DAY).toISOString()}::timestamptz, expires_at = ${after(269 * DAY).toISOString()}::timestamptz where id = ${started.id}`,
    );

    expect(await purgeStaleData(db, after(210 * DAY - 1))).toEqual(NOTHING);
    expect(await purgeStaleData(db, after(210 * DAY))).toEqual({ ...NOTHING, sessions: 1 });
  });
});

describe('an invitation', () => {
  it('is removed 30 days after it was used, and not before', async () => {
    const [code] = await createInvitations(db, { count: 1, now: T0 });
    const invitation = await findUsableInvitation(db, code ?? '', T0);
    const { id: memberId } = await member('asha@example.com', after(2 * DAY));
    expect(await claimInvitation(db, invitation?.id ?? '', memberId, after(2 * DAY))).toBe(true);

    expect(await purgeStaleData(db, after(32 * DAY - 1))).toEqual(NOTHING);
    expect(await purgeStaleData(db, after(32 * DAY))).toEqual({ ...NOTHING, invitations: 1 });
    // The account it created is untouched.
    expect(await count('member')).toBe(1);
  });

  it('is removed 30 days after it expired unused, which is 44 days after it was created', async () => {
    await createInvitations(db, { count: 2, label: 'pilot-1', now: T0 });

    expect(await purgeStaleData(db, after(44 * DAY - 1))).toEqual(NOTHING);
    expect(await purgeStaleData(db, after(44 * DAY))).toEqual({ ...NOTHING, invitations: 2 });
  });

  it('that was revoked is removed on the same day as one that expired', async () => {
    const [code] = await createInvitations(db, { count: 1, now: T0 });
    expect(await revokeInvitation(db, code ?? '', after(DAY))).toBe(true);

    expect(await purgeStaleData(db, after(44 * DAY - 1))).toEqual(NOTHING);
    expect(await purgeStaleData(db, after(44 * DAY))).toEqual({ ...NOTHING, invitations: 1 });
  });
});

describe('the record of an account event', () => {
  it('is removed after 90 days, and not before', async () => {
    const { id: memberId } = await member();
    await recordAccountEvent(db, { memberId, kind: 'signed_in', at: T0 });
    await recordAccountEvent(db, { memberId, kind: 'signed_in', at: after(DAY) });

    expect(await purgeStaleData(db, after(90 * DAY - 1))).toEqual(NOTHING);
    expect(await purgeStaleData(db, after(90 * DAY))).toEqual({ ...NOTHING, accountEvents: 1 });
    expect(await purgeStaleData(db, after(91 * DAY))).toEqual({ ...NOTHING, accountEvents: 1 });
    expect(await count('account_event')).toBe(0);
  });
});

describe('a closed-account record', () => {
  it('is removed 180 days after the account was deleted, and not before', async () => {
    const { id: memberId } = await member('asha@example.com', T0);
    expect(await closeAccount(db, memberId, after(10 * DAY))).toBe(true);
    expect(await count('member')).toBe(0);
    expect(await count('closed_account')).toBe(1);

    expect(await purgeStaleData(db, after(190 * DAY - 1))).toEqual(NOTHING);
    expect(await count('closed_account')).toBe(1);
    expect(await purgeStaleData(db, after(190 * DAY))).toEqual({ ...NOTHING, closedAccounts: 1 });
    expect(await count('closed_account')).toBe(0);
  });
});

describe('what is still in use', () => {
  it('is never removed: a member, a live session, a usable invitation, a fresh code', async () => {
    const { id: memberId } = await member();
    await startSession(db, { memberId, channel: 'cookie', platform: 'web', now: T0 });
    await createInvitations(db, { count: 1, now: T0 });
    await storeCode(db, {
      email: 'asha@example.com',
      purpose: 'delete_account',
      codeHmac: 'c'.repeat(64),
      now: T0,
    });
    await recordAccountEvent(db, { memberId, kind: 'account_created', at: T0 });

    expect(await purgeStaleData(db, after(5 * MINUTE))).toEqual(NOTHING);
    for (const table of ['member', 'agreement', 'session', 'invitation', 'sign_in_code']) {
      expect(await count(table)).toBeGreaterThan(0);
    }
  });
});

describe('the data:purge command', () => {
  /** One code and one event that are past their time at `now`. */
  async function staleRows(now: Date) {
    const before = (milliseconds: number) => new Date(now.getTime() - milliseconds);
    const { id: memberId } = await member('asha@example.com', before(100 * DAY));
    await recordAccountEvent(db, { memberId, kind: 'signed_in', at: before(91 * DAY) });
    await storeCode(db, {
      email: 'asha@example.com',
      purpose: 'sign_in',
      codeHmac: 'a'.repeat(64),
      now: before(25 * HOUR),
    });
  }

  it('does the same on demand and says how much it removed', async () => {
    await staleRows(T0);
    const printed: string[] = [];
    const exitCode = await runOperatorCommand(['data:purge'], {
      db,
      clock: () => T0,
      memberAppUrl: null,
      ask: () => Promise.resolve(null),
      interactive: false,
      invitationsForTheFounderOnly: false,
      notices: null,
      print: (line) => printed.push(line),
      complain: (line) => printed.push(`error: ${line}`),
    });

    expect(exitCode).toBe(0);
    expect(printed).toContain('  sign-in codes: 1');
    expect(printed).toContain('  account events: 1');
    expect(printed).toContain('  sessions: 0');
    expect(printed.join('\n')).not.toContain('asha');
    expect(await count('sign_in_code')).toBe(0);
    expect(await count('account_event')).toBe(0);
  });

  it('runs as the operator runs it, given the database address and nothing else', async () => {
    // The command reads the real time, so the rows are stale by the real time.
    await staleRows(new Date());
    const finished = await runNode('src/operator.ts', { DATABASE_URL: testDatabaseUrl() }, [
      'data:purge',
    ]);

    expect(finished.stderr).toBe('');
    expect(finished.exitCode).toBe(0);
    expect(finished.stdout).toContain('sign-in codes: 1');
    expect(finished.stdout).toContain('account events: 1');
    expect(await count('sign_in_code')).toBe(0);
  });

  it('refuses to run without the database address, naming it and nothing else', async () => {
    const { DATABASE_URL: _removed, ...rest } = {
      ...serviceEnvironment,
      DATABASE_URL: testDatabaseUrl(),
    };
    const finished = await runNode('src/operator.ts', rest, ['data:purge']);
    expect(finished.exitCode).toBe(1);
    expect(finished.stdout).toBe('');
    expect(finished.stderr).toContain('The command was not run.');
    expect(finished.stderr).toContain('DATABASE_URL is required but is not set');
    expect(finished.stderr).not.toContain('SIGN_IN_CODE_KEY');
  });

  it('takes nothing after its name and nothing from standard input', async () => {
    await staleRows(new Date());
    const finished = await runNode(
      'src/operator.ts',
      { DATABASE_URL: testDatabaseUrl() },
      ['data:purge', 'everything'],
      { input: 'asha@example.com\n' },
    );
    expect(finished.exitCode).toBe(1);
    expect(finished.stderr).toContain('data:purge takes nothing after its name.');
    expect(await count('sign_in_code')).toBe(1);
  });
});
