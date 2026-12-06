import { errorResponseSchema } from '@app/contract';
import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { setMemberStatus, findMemberByEmail } from '../src/modules/accounts/index.ts';
import { waitAfter, WRONG_CODE_WINDOW_MS } from '../src/modules/rate-limits/index.ts';
import type { TestApp } from './support/app.ts';
import { createTestApp, TEST_START_TIME } from './support/app.ts';
import { codeOtherThan } from './support/codes.ts';
import { fileTestDatabase, migrateTestSchema } from './support/database.ts';
import type { Person } from './support/flows.ts';
import { call, deletionCode, latestCode, newEmail, requestCode, signUp } from './support/flows.ts';
import { runCommand } from './support/operator.ts';

// Decision 2 of harden-sign-in: after three wrong codes for one address
// within 11 hours less a minute, each further attempt waits one minute, then twice as long
// after each further wrong code, at most an hour. Codes to sign in and codes
// to delete an account are counted apart, and in the same way whether or not
// the address has an account or a code waiting.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const T0 = TEST_START_TIME;
const at = (milliseconds: number) => new Date(T0.getTime() + milliseconds);

const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, code_failure, session, agreement, invitation, account_event, closed_account, member cascade`,
  ),
);

/** A code of the right shape that no test issued. */
const NEVER_SENT = '13572468';

async function answer(response: Response) {
  const json: unknown = await response.json();
  if (response.status === 200) return { status: 200 };
  const { code, retryAfterSeconds } = errorResponseSchema.parse(json);
  return {
    status: response.status,
    code,
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    ...(response.headers.get('Retry-After') === null
      ? {}
      : { header: response.headers.get('Retry-After') }),
  };
}

const verify = (testApp: TestApp, email: string, code: string) =>
  call(testApp, 'verifySignInCode', { body: { email, code } });

const NOT_ACCEPTED = { status: 400, code: 'code_not_accepted' };
const waitOf = (seconds: number) => ({
  status: 429,
  code: 'too_many_requests',
  retryAfterSeconds: seconds,
  header: String(seconds),
});

async function storedCounts() {
  const result = await db.execute<Record<string, unknown>>(sql`select * from code_failure`);
  return result.rows;
}

/** A member with a sign-in code waiting, and that code. */
async function memberWithCode(testApp: TestApp): Promise<{ member: Person; code: string }> {
  const member = await signUp(testApp);
  await requestCode(testApp, { email: member.email });
  return { member, code: latestCode(testApp, member.email) };
}

describe('the waits after wrong codes', () => {
  it('start with one minute after the third wrong code, and double after each further one, up to an hour', async () => {
    const testApp = createTestApp();
    const email = newEmail();
    const clock = testApp.clock;

    // Three wrong codes are answered as wrong codes.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await answer(await verify(testApp, email, NEVER_SENT))).toEqual(NOT_ACCEPTED);
    }
    // The next, within the minute, waits: one minute from the third.
    expect(await answer(await verify(testApp, email, NEVER_SENT))).toEqual(waitOf(60));
    clock.set(at(30 * SECOND));
    expect(await answer(await verify(testApp, email, NEVER_SENT))).toEqual(waitOf(30));

    // After each wait, one more wrong code, and a wait twice as long: 2, 4,
    // 8, 16 and 32 minutes, then an hour, and an hour from then on.
    let now = MINUTE;
    for (const minutes of [2, 4, 8, 16, 32, 60, 60]) {
      clock.set(at(now));
      expect(await answer(await verify(testApp, email, NEVER_SENT))).toEqual(NOT_ACCEPTED);
      expect(await answer(await verify(testApp, email, NEVER_SENT))).toEqual(waitOf(minutes * 60));
      now += minutes * MINUTE;
    }
  });

  it('round the time of the next try up to the whole minute', () => {
    expect(waitAfter(2, 3, T0)).toBeNull();
    expect(waitAfter(3, 3, at(10 * SECOND))).toEqual(at(2 * MINUTE));
    expect(waitAfter(4, 3, T0)).toEqual(at(2 * MINUTE));
    expect(waitAfter(9, 3, T0)).toEqual(at(HOUR));
    expect(waitAfter(500, 3, T0)).toEqual(at(HOUR));
  });

  it('do not compare or count an attempt made during the wait, even with the right code', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await verify(testApp, member.email, codeOtherThan(code));
    }
    const triesBefore = await db.execute<{ attempts: number }>(
      sql`select attempts from sign_in_code where purpose = 'sign_in'`,
    );

    // The right code, during the wait: refused, and not tried.
    expect(await answer(await verify(testApp, member.email, code))).toEqual(waitOf(60));
    const triesAfter = await db.execute<{ attempts: number }>(
      sql`select attempts from sign_in_code where purpose = 'sign_in'`,
    );
    expect(triesAfter.rows).toEqual(triesBefore.rows);
    expect((await storedCounts())[0]).toMatchObject({ failures: 3 });

    // Once the wait is over, the right code signs the member in.
    testApp.clock.set(at(MINUTE));
    expect(await answer(await verify(testApp, member.email, code))).toEqual({ status: 200 });
  });

  it('cannot be got round by sending many attempts at once: three are compared, the rest wait', async () => {
    const testApp = createTestApp({ limits: { requestsPerNetworkOrigin: 1000 } });
    const { member, code } = await memberWithCode(testApp);
    const answers = await Promise.all(
      Array.from({ length: 20 }, (_unused, index) =>
        verify(
          testApp,
          member.email,
          codeOtherThan(String(Number(code) + index).padStart(8, '0')),
        ).then(answer),
      ),
    );
    expect(answers.filter((one) => one.status === 400)).toHaveLength(3);
    expect(answers.filter((one) => one.status === 429)).toHaveLength(17);
    expect(await storedCounts()).toHaveLength(1);
    expect((await storedCounts())[0]).toMatchObject({ failures: 3 });
  });

  it('are cleared by a correct code: the next wrong code starts the count again', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect(await answer(await verify(testApp, member.email, codeOtherThan(code)))).toEqual(
        NOT_ACCEPTED,
      );
    }
    expect(await answer(await verify(testApp, member.email, code))).toEqual({ status: 200 });
    expect(await storedCounts()).toEqual([]);

    // Three more wrong codes are free again before a wait.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await answer(await verify(testApp, member.email, NEVER_SENT))).toEqual(NOT_ACCEPTED);
    }
    expect(await answer(await verify(testApp, member.email, NEVER_SENT))).toEqual(waitOf(60));
  });

  it('count a code that matched but was refused, for a suspended member, and do not clear', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);
    await verify(testApp, member.email, codeOtherThan(code));
    await verify(testApp, member.email, codeOtherThan(code));
    const found = await findMemberByEmail(db, member.email);
    if (!found) throw new Error('no member');
    await setMemberStatus(db, found.id, 'suspended');

    // The right code, but the account is suspended: the third wrong code.
    expect(await answer(await verify(testApp, member.email, code))).toEqual(NOT_ACCEPTED);
    expect((await storedCounts())[0]).toMatchObject({ failures: 3 });
    expect(await answer(await verify(testApp, member.email, NEVER_SENT))).toEqual(waitOf(60));
  });

  it('are the same for an address with no account and no code as for a member with a code waiting', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);
    const stranger = newEmail();
    const run = async (email: string, wrong: string) => {
      const seen = [];
      for (let attempt = 0; attempt < 5; attempt += 1) {
        seen.push(await answer(await verify(testApp, email, wrong)));
      }
      return seen;
    };
    const forMember = await run(member.email, codeOtherThan(code));
    const forStranger = await run(stranger, NEVER_SENT);
    expect(forStranger).toEqual(forMember);
    expect(forMember).toEqual([NOT_ACCEPTED, NOT_ACCEPTED, NOT_ACCEPTED, waitOf(60), waitOf(60)]);
    expect(await storedCounts()).toHaveLength(2);
  });

  it('count within 11 hours less a minute: a count that began that long ago starts again', async () => {
    expect(WRONG_CODE_WINDOW_MS).toBe(11 * HOUR - MINUTE);
    const testApp = createTestApp();
    const email = newEmail();
    await verify(testApp, email, NEVER_SENT);
    await verify(testApp, email, NEVER_SENT);

    // A moment before the window is over, the third wrong code starts a wait.
    testApp.clock.set(at(WRONG_CODE_WINDOW_MS - SECOND));
    expect(await answer(await verify(testApp, email, NEVER_SENT))).toEqual(NOT_ACCEPTED);
    expect(await answer(await verify(testApp, email, NEVER_SENT))).toMatchObject({
      status: 429,
    });

    // Another address: two wrong codes, then the window: the count starts again.
    const other = newEmail();
    testApp.clock.set(at(0));
    await verify(testApp, other, NEVER_SENT);
    await verify(testApp, other, NEVER_SENT);
    testApp.clock.set(at(WRONG_CODE_WINDOW_MS));
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await answer(await verify(testApp, other, NEVER_SENT))).toEqual(NOT_ACCEPTED);
    }
    expect(await answer(await verify(testApp, other, NEVER_SENT))).toEqual(waitOf(60));
  });

  it('go on across midnight (UTC), although the key the counts are stored under changes', async () => {
    const beforeMidnight = new Date('2026-12-01T23:59:00.000Z');
    const testApp = createTestApp();
    testApp.clock.set(beforeMidnight);
    const email = newEmail();
    await verify(testApp, email, NEVER_SENT);
    await verify(testApp, email, NEVER_SENT);
    const [stored] = await storedCounts();

    // After midnight, the third wrong code is the third, under the same row.
    testApp.clock.set(new Date('2026-12-02T00:00:30.000Z'));
    expect(await answer(await verify(testApp, email, NEVER_SENT))).toEqual(NOT_ACCEPTED);
    expect(await answer(await verify(testApp, email, NEVER_SENT))).toEqual(waitOf(90));
    const rows = await storedCounts();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: stored?.key, failures: 3 });

    // And a wait that began yesterday still holds today.
    testApp.clock.set(new Date('2026-12-02T00:01:00.000Z'));
    expect(await answer(await verify(testApp, email, NEVER_SENT))).toEqual(waitOf(60));
  });

  it('for signing in do not stop a signed-in member from deleting their account, and the reverse', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await verify(testApp, member.email, NEVER_SENT);
    }
    expect(await answer(await verify(testApp, member.email, NEVER_SENT))).toMatchObject({
      status: 429,
    });

    // Deletion is counted on its own: three wrong deletion codes, then a wait.
    const code = await deletionCode(testApp, member);
    const remove = (body: { code: string }) =>
      call(testApp, 'deleteAccount', { client: member.client, body });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await answer(await remove({ code: codeOtherThan(code) }))).toEqual(NOT_ACCEPTED);
    }
    expect(await answer(await remove({ code }))).toEqual(waitOf(60));
    // The account was not deleted.
    expect((await call(testApp, 'account', { client: member.client })).status).toBe(200);

    // After the wait the right code deletes it, and clears the count of deletion codes.
    testApp.clock.set(at(MINUTE));
    expect(await answer(await remove({ code }))).toEqual({ status: 200 });
    const groups = await storedCounts();
    expect(groups).toHaveLength(1);
  });

  it('let a member delete their account with the right deletion code while a sign-in wait is under way', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await verify(testApp, member.email, NEVER_SENT);
    }
    const code = await deletionCode(testApp, member);
    expect(
      await answer(await call(testApp, 'deleteAccount', { client: member.client, body: { code } })),
    ).toEqual({ status: 200 });
  });
});

describe('what the waits store and log', () => {
  it('stores a keyed form of the address, never the address, with the count and its times', async () => {
    const testApp = createTestApp();
    const email = 'asha.waitstest@example.com';
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await verify(testApp, email, NEVER_SENT);
    }
    const rows = await storedCounts();
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(Object.keys(row ?? {}).sort()).toEqual(['failures', 'key', 'next_try_at', 'started_at']);
    expect(row?.key).toMatch(/^[0-9a-f]{64}$/);
    const text = JSON.stringify(rows);
    expect(text).not.toContain('asha');
    expect(text).not.toContain('waitstest');
    expect(text).not.toContain('example.com');
    expect(row?.failures).toBe(3);
    expect(new Date(String(row?.started_at)).toISOString()).toBe(T0.toISOString());
    expect(new Date(String(row?.next_try_at)).toISOString()).toBe(at(MINUTE).toISOString());
  });

  it('log a line when a wrong code sets a wait, naming the route and the group and nothing about the address or the code', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const email = member.email;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await verify(testApp, email, NEVER_SENT);
    }
    const code = await deletionCode(testApp, member);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await call(testApp, 'deleteAccount', {
        client: member.client,
        body: { code: codeOtherThan(code) },
      });
    }
    const waits = testApp.logEntries().filter((entry) => entry.event === 'wrong_code_wait_set');
    expect(waits.map(({ level, event, route, group }) => ({ level, event, route, group }))).toEqual(
      [
        {
          level: 'info',
          event: 'wrong_code_wait_set',
          route: 'POST /v1/sign-in/sessions',
          group: 'sign_in',
        },
        {
          level: 'info',
          event: 'wrong_code_wait_set',
          route: 'DELETE /v1/account',
          group: 'delete_account',
        },
      ],
    );
    for (const line of testApp.logLines) {
      expect(line).not.toContain(email);
      expect(line).not.toContain(email.split('@')[0] ?? email);
      expect(line).not.toContain(NEVER_SENT);
      expect(line).not.toContain(code);
    }
  });

  it('log a line for each wrong code that sets a wait, the first and each longer one after it', async () => {
    const testApp = createTestApp();
    const email = newEmail();
    const lines = () =>
      testApp.logEntries().filter((entry) => entry.event === 'wrong_code_wait_set').length;
    await verify(testApp, email, NEVER_SENT);
    await verify(testApp, email, NEVER_SENT);
    expect(lines()).toBe(0);
    await verify(testApp, email, NEVER_SENT);
    expect(lines()).toBe(1);
    // A try during the wait is refused and sets nothing.
    expect(await answer(await verify(testApp, email, NEVER_SENT))).toMatchObject({ status: 429 });
    expect(lines()).toBe(1);
    // Once it is over, the fourth wrong code sets a wait of two minutes, and a line.
    testApp.clock.set(at(MINUTE));
    expect(await answer(await verify(testApp, email, NEVER_SENT))).toEqual(NOT_ACCEPTED);
    expect(lines()).toBe(2);
    expect(await answer(await verify(testApp, email, NEVER_SENT))).toEqual(waitOf(120));
  });

  it('log no wait when the third code is the right one', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);
    await verify(testApp, member.email, codeOtherThan(code));
    await verify(testApp, member.email, codeOtherThan(code));
    expect(await answer(await verify(testApp, member.email, code))).toEqual({ status: 200 });
    expect(testApp.logEntries().some((entry) => entry.event === 'wrong_code_wait_set')).toBe(false);
  });
});

describe('waits:clear-all', () => {
  const clearAll = (testApp: TestApp, args: readonly string[], input?: string) =>
    runCommand(testApp, ['waits:clear-all', ...args], input, { interactive: input !== undefined });

  it('ends every wait, for every address and both groups, deletes nothing else, and prints only the count', async () => {
    const testApp = createTestApp();
    const { member } = await memberWithCode(testApp);
    const stranger = newEmail();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await verify(testApp, member.email, NEVER_SENT);
      await verify(testApp, stranger, NEVER_SENT);
    }
    expect(await answer(await verify(testApp, stranger, NEVER_SENT))).toEqual(waitOf(60));
    const signedIn = await signUp(testApp);
    const deletion = await deletionCode(testApp, signedIn);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await call(testApp, 'deleteAccount', {
        client: signedIn.client,
        body: { code: codeOtherThan(deletion) },
      });
    }
    expect(await storedCounts()).toHaveLength(3);
    const other = async () =>
      (
        await db.execute(
          sql`select (select count(*) from sign_in_code) as codes, (select count(*) from rate_limit) as counts, (select count(*) from session) as sessions`,
        )
      ).rows;
    const before = await other();

    const cleared = await clearAll(testApp, ['--confirmed']);

    expect(cleared).toMatchObject({ exitCode: 0, complaints: [], printed: ['Waits cleared: 3.'] });
    expect(await storedCounts()).toEqual([]);
    expect(await other()).toEqual(before);
    for (const line of [...cleared.printed, ...cleared.asked]) {
      expect(line).not.toContain(member.email);
      expect(line).not.toContain(stranger);
    }
    // The waits are over: each address's next code is compared again.
    expect(await answer(await verify(testApp, stranger, NEVER_SENT))).toEqual(NOT_ACCEPTED);
    expect(
      await answer(
        await call(testApp, 'deleteAccount', { client: signedIn.client, body: { code: deletion } }),
      ),
    ).toEqual({ status: 200 });

    const again = await clearAll(testApp, ['--confirmed']);
    expect(again.printed).toEqual(['Waits cleared: 1.']);
  });

  it('asks for the word, or needs --confirmed, takes nothing else, and changes nothing otherwise', async () => {
    const testApp = createTestApp();
    const email = newEmail();
    await verify(testApp, email, NEVER_SENT);
    const refused = [
      await clearAll(testApp, []),
      await clearAll(testApp, [], 'clear'),
      await clearAll(testApp, ['--all']),
      await clearAll(testApp, [email]),
      await clearAll(testApp, [email, '--confirmed']),
    ];
    expect(refused.map((result) => result.exitCode)).toEqual([1, 1, 1, 1, 1]);
    for (const result of refused) {
      expect(result.printed).toEqual([]);
      expect([...result.complaints, ...result.asked].join('\n')).not.toContain(email);
    }
    expect(refused[1]?.asked[0]).toMatch(/Type CLEAR in capital letters/);
    expect(await storedCounts()).toHaveLength(1);

    const asked = await clearAll(testApp, [], 'CLEAR');
    expect(asked.printed).toEqual(['Waits cleared: 1.']);
  });
});
