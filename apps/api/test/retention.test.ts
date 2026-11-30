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
import { createRateLimiter, defaultLimitSizes } from '../src/modules/rate-limits/index.ts';
import { purgeStaleData } from '../src/modules/retention/index.ts';
import { endSession, startSession } from '../src/modules/sessions/index.ts';
import { storeCode } from '../src/modules/sign-in/index.ts';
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
  sessions: 0,
  invitations: 0,
  accountEvents: 0,
  closedAccounts: 0,
};

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, session, agreement, invitation, account_event, closed_account, member cascade`,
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

describe('a code that was never used', () => {
  it('is removed 24 hours after it was requested, and not before', async () => {
    await storeCode(db, {
      email: 'asha@example.com',
      purpose: 'sign_in',
      codeHmac: 'a'.repeat(64),
      now: T0,
    });

    expect(await purgeStaleData(db, after(24 * HOUR - 1))).toEqual(NOTHING);
    expect(await count('sign_in_code')).toBe(1);

    expect(await purgeStaleData(db, after(24 * HOUR))).toEqual({ ...NOTHING, signInCodes: 1 });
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

    await purgeStaleData(db, after(24 * HOUR));
    expect(await count('sign_in_code')).toBe(1);
    await purgeStaleData(db, after(25 * HOUR));
    expect(await count('sign_in_code')).toBe(0);
  });
});

describe('a limit count', () => {
  it('is removed 24 hours after it began, and not before', async () => {
    const clock = createTestClock(T0);
    const limiter = createRateLimiter({
      db,
      clock: clock.now,
      sizes: defaultLimitSizes,
      networkOrigin: testNetworkOrigin,
      key: TEST_SIGN_IN_CODE_KEY,
    });
    await limiter.countCode('sign_in', 'someone-who-is-not-a-member@example.com');

    expect(await purgeStaleData(db, after(24 * HOUR - 1))).toEqual(NOTHING);
    expect(await count('rate_limit')).toBe(1);
    expect(await purgeStaleData(db, after(24 * HOUR))).toEqual({ ...NOTHING, rateLimits: 1 });
    expect(await count('rate_limit')).toBe(0);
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
