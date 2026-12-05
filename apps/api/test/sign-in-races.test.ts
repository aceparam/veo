import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { TestApp } from './support/app.ts';
import { createTestApp } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema, testDatabaseUrl } from './support/database.ts';
import type { Person } from './support/flows.ts';
import {
  androidApp,
  browser,
  call,
  deletionCode,
  latestCode,
  requestCode,
  sessionCookieOf,
  SESSION_COOKIE_NAME,
  signIn,
  signUp,
} from './support/flows.ts';
import { runCommand } from './support/operator.ts';

// A sign-in that is under way while the operator suspends the account or ends
// its sessions, or while the member deletes the account. The specification
// says a suspended account's sessions end at once; a session that was being
// started at that moment must not be the exception.
//
// Two kinds of test. The first holds a sign-in open at a known point, after
// its session has been written and before it is committed, and runs the
// command then: the overlap is certain. The second lets the two run into
// each other many times with a little random delay, as they would in use.

const { db } = fileTestDatabase();

/** A second connection, for holding locks and for looking at what waits on what. */
let observer: Client;

beforeAll(async () => {
  await migrateTestSchema();
  observer = new Client({ connectionString: testDatabaseUrl() });
  await observer.connect();

  // The order in which sessions were written and commands recorded what they
  // did, across transactions, for the tests below. A sequence counts whether
  // or not the transaction that drew from it has committed, so the numbers
  // give the true order of the two statements. It exists only in this test
  // file's schema; the service knows nothing of it.
  await observer.query(`
    create sequence race_order;
    alter table session add column written_order bigint;
    alter table account_event add column written_order bigint;
    create function note_written_order() returns trigger language plpgsql as $$
      begin
        new.written_order := nextval('race_order');
        return new;
      end
    $$;
    create trigger session_written_order before insert on session
      for each row execute function note_written_order();
    create trigger account_event_written_order before insert on account_event
      for each row execute function note_written_order();
  `);
});

afterAll(() => observer.end());

beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, code_failure, session, agreement, invitation, account_event, closed_account, member cascade`,
  ),
);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<Value>(
  what: string,
  look: () => Promise<Value | null | undefined | false>,
  timeoutMs = 10_000,
): Promise<Value> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const seen = await look();
    if (seen !== null && seen !== undefined && seen !== false) return seen;
    if (Date.now() > deadline) throw new Error(`waited too long for ${what}`);
    await sleep(5);
  }
}

interface SessionRow {
  id: string;
  member_id: string;
  ended_at: string | null;
  written_order: string;
}

async function sessionsOf(email: string): Promise<SessionRow[]> {
  const result = await db.execute<SessionRow & Record<string, unknown>>(
    sql`select s.id, s.member_id, s.ended_at, s.written_order
          from session s join member m on m.id = s.member_id where m.email = ${email}`,
  );
  return result.rows;
}

const account = (testApp: TestApp, client: Readonly<Record<string, string>>) =>
  call(testApp, 'account', { client });

/** The headers of a browser that holds the session a sign-in answered with, or `null`. */
function browserWith(response: Response): Readonly<Record<string, string>> | null {
  const secret = sessionCookieOf(response);
  return secret ? { ...browser, Cookie: `${SESSION_COOKIE_NAME}=${secret}` } : null;
}

/** A member, signed in once already, with a fresh code to sign in again. */
async function memberWithCode(testApp: TestApp) {
  const member = await signUp(testApp);
  await requestCode(testApp, { email: member.email });
  return { member, code: latestCode(testApp, member.email) };
}

/**
 * Starts a sign-in and holds it open at the point where its session has been
 * written but its transaction has not finished: the last thing it does is
 * read the account back, agreements included, and the test holds that table
 * locked. Returns the sign-in, the database connection it is waiting on, and
 * how to let it finish.
 */
async function signInHeldOpen(testApp: TestApp, email: string, code: string) {
  await observer.query('begin');
  await observer.query('lock table agreement in access exclusive mode');
  let released = false;
  const release = async () => {
    if (released) return;
    released = true;
    await observer.query('rollback');
  };

  try {
    const answer = call(testApp, 'verifySignInCode', { body: { email, code } });
    // Waiting for the agreements, and already holding a write on `session`:
    // the session row is written and not yet committed.
    const pid = await waitFor('the sign-in to be held after writing its session', async () => {
      const found = await observer.query<{ pid: number }>(
        `select waiting.pid
           from pg_locks waiting
           join pg_locks held on held.pid = waiting.pid
          where waiting.relation = 'agreement'::regclass and not waiting.granted
            and held.relation = 'session'::regclass and held.granted
            and held.mode = 'RowExclusiveLock'`,
      );
      return found.rows[0]?.pid;
    });
    return { answer, pid, release };
  } catch (error) {
    await release();
    throw error;
  }
}

/**
 * Whether some other connection is waiting for a lock this one holds. Asked
 * through the pool and not through `observer`: inside a transaction, which
 * the observer is in while it holds a sign-in open, Postgres answers
 * questions about other connections from one remembered picture.
 */
async function isWaitedForBy(pid: number): Promise<boolean> {
  const waiting = await db.execute(
    sql`select 1 from pg_stat_activity where ${pid} = any(pg_blocking_pids(pid))`,
  );
  return waiting.rows.length > 0;
}

/**
 * Runs a command while a sign-in is held open, then lets the sign-in finish.
 * The command is given time: it either finishes, or is seen waiting for the
 * sign-in. Returns whether it finished while the sign-in was still open.
 */
async function overlap(testApp: TestApp, email: string, code: string, command: string) {
  const held = await signInHeldOpen(testApp, email, code);
  try {
    let finished = false;
    // The command is given the address on standard input, as the operator gives it.
    const ran = runCommand(testApp, [command], email).finally(() => {
      finished = true;
    });
    await waitFor(
      'the command to finish or to wait for the sign-in',
      async () => finished || (await isWaitedForBy(held.pid)),
    );
    const finishedWhileSignInWasOpen = finished;
    await held.release();
    const [answer, result] = await Promise.all([held.answer, ran]);
    return { answer, result, finishedWhileSignInWasOpen };
  } finally {
    await held.release();
  }
}

describe('a sign-in that is held open after writing its session', () => {
  it('does not survive account:suspend followed by account:restore', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);

    const { answer, result } = await overlap(testApp, member.email, code, 'account:suspend');

    // The sign-in was there first, so it was answered, and the command ended
    // its session along with the one from signing up.
    expect(answer.status).toBe(200);
    expect(result).toMatchObject({ exitCode: 0, complaints: [] });
    expect(result.printed).toEqual(['The account is suspended. Sessions ended: 2.']);
    const fresh = browserWith(answer);
    expect(fresh).not.toBeNull();
    expect((await account(testApp, fresh ?? browser)).status).toBe(401);

    expect((await runCommand(testApp, ['account:restore'], member.email)).exitCode).toBe(0);

    // Restored, and still signed out everywhere: no session came back to life.
    const sessions = await sessionsOf(member.email);
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((session) => session.ended_at === null)).toEqual([]);
    expect((await account(testApp, fresh ?? browser)).status).toBe(401);
    expect((await account(testApp, member.client)).status).toBe(401);
    // The person can sign in again, with a new code.
    const again = await signIn(testApp, member.email);
    expect((await account(testApp, again.client)).status).toBe(200);
  });

  it('does not survive account:end-sessions', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);

    const { answer, result } = await overlap(testApp, member.email, code, 'account:end-sessions');

    expect(answer.status).toBe(200);
    expect(result).toMatchObject({ exitCode: 0, complaints: [] });
    expect(result.printed[0]).toContain('Sessions ended: 2.');
    const sessions = await sessionsOf(member.email);
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((session) => session.ended_at === null)).toEqual([]);
    const fresh = browserWith(answer);
    expect(fresh).not.toBeNull();
    expect((await account(testApp, fresh ?? browser)).status).toBe(401);
    expect((await account(testApp, member.client)).status).toBe(401);
  });

  it('makes the command wait: it does not finish while the sign-in is open', async () => {
    const testApp = createTestApp();
    for (const command of [
      'account:suspend',
      'account:restore',
      'account:end-sessions',
      'account:delete',
    ]) {
      // Restoring an account that is not suspended changes nothing, and
      // still has to take its turn.
      const { member, code } = await memberWithCode(testApp);
      const { finishedWhileSignInWasOpen, result } = await overlap(
        testApp,
        member.email,
        code,
        command,
      );
      expect(finishedWhileSignInWasOpen, command).toBe(false);
      expect(result.exitCode, command).toBe(0);
    }
  });
});

const ROUNDS = 64;

/**
 * Starts two things so that they run into each other, at a different point
 * in each round: one of them begins a few statements late. The lateness is
 * measured in round trips to the database, which is what both are made of,
 * so the rounds meet at the same points on a fast machine and a slow one.
 * Over sixteen rounds the second begins from four round trips before the
 * first to eleven after it.
 */
async function meeting<First, Second>(
  round: number,
  first: () => Promise<First>,
  second: () => Promise<Second>,
): Promise<[First, Second]> {
  const lead = (round % 16) - 4;
  const late = async <Result>(roundTrips: number, act: () => Promise<Result>) => {
    for (let trip = 0; trip < roundTrips; trip += 1) await db.execute(sql`select 1`);
    return act();
  };
  return Promise.all([late(Math.max(0, -lead), first), late(Math.max(0, lead), second)]);
}

describe('a sign-in that runs into a command, many times over', () => {
  it(`never leaves a session running after account:suspend and account:restore (${ROUNDS} rounds)`, async () => {
    const testApp = createTestApp();
    let signedIn = 0;
    const survivors: string[] = [];

    for (let round = 0; round < ROUNDS; round += 1) {
      const { member, code } = await memberWithCode(testApp);
      const [answer, suspended] = await meeting(
        round,
        () => call(testApp, 'verifySignInCode', { body: { email: member.email, code } }),
        async () => {
          const result = await runCommand(testApp, ['account:suspend'], member.email);
          await runCommand(testApp, ['account:restore'], member.email);
          return result;
        },
      );
      expect(suspended.exitCode).toBe(0);
      expect([200, 400]).toContain(answer.status);
      if (answer.status === 200) signedIn += 1;

      // The code was sent before the suspension. Whichever came first, no
      // session started with it is running now that the account is restored.
      const running = (await sessionsOf(member.email)).filter((s) => s.ended_at === null);
      const fresh = browserWith(answer);
      const stillOpens = fresh ? (await account(testApp, fresh)).status === 200 : false;
      if (running.length > 0 || stillOpens) survivors.push(`round ${round}`);
    }

    expect(survivors).toEqual([]);
    // The rounds did meet both ways round, or nearly: some sign-ins were
    // answered. (How many depends on the machine; none at all would mean the
    // test no longer overlaps anything.)
    expect(signedIn).toBeGreaterThan(0);
  });

  it(`never leaves running a session that was written before account:end-sessions finished (${ROUNDS} rounds)`, async () => {
    const testApp = createTestApp();
    let signedIn = 0;
    const survivors: string[] = [];

    for (let round = 0; round < ROUNDS; round += 1) {
      const { member, code } = await memberWithCode(testApp);
      const [answer, ended] = await meeting(
        round,
        () => call(testApp, 'verifySignInCode', { body: { email: member.email, code } }),
        () => runCommand(testApp, ['account:end-sessions'], member.email),
      );
      expect(ended.exitCode).toBe(0);
      // Ending sessions leaves codes alone, so the sign-in is always answered.
      expect(answer.status).toBe(200);
      signedIn += 1;

      // When the command recorded what it did, which is the last thing it
      // does before it finishes.
      const recorded = await db.execute<{ written_order: string }>(
        sql`select e.written_order from account_event e join member m on m.id = e.member_id
             where m.email = ${member.email} and e.kind = 'sessions_ended'`,
      );
      const commandFinished = Number(recorded.rows[0]?.written_order);
      expect(Number.isFinite(commandFinished)).toBe(true);

      // A session written before that must have been ended by the command.
      // One written after it belongs to a sign-in that came later, and runs.
      const sessions = await sessionsOf(member.email);
      expect(sessions).toHaveLength(2);
      for (const session of sessions) {
        const writtenBefore = Number(session.written_order) < commandFinished;
        if (writtenBefore && session.ended_at === null) survivors.push(`round ${round}`);
        if (!writtenBefore) expect(session.ended_at).toBeNull();
      }
    }

    expect(survivors).toEqual([]);
    expect(signedIn).toBe(ROUNDS);
  });
});

describe('a sign-in that runs into the deletion of the account', () => {
  /** A member on two devices, with a code to sign in a third time and a code to delete the account. */
  async function memberAboutToDelete(testApp: TestApp) {
    const onLaptop = await signUp(testApp);
    const onPhone: Person = await signIn(testApp, onLaptop.email, androidApp);
    const forDeletion = await deletionCode(testApp, onLaptop);
    await requestCode(testApp, { email: onLaptop.email });
    // Both codes went to the same address; the later email is the sign-in one.
    const forSignIn = latestCode(testApp, onLaptop.email);
    return { onLaptop, onPhone, forDeletion, forSignIn };
  }

  it('waits for a sign-in that is held open, deletes the account, and leaves no session behind', async () => {
    const testApp = createTestApp();
    const { onLaptop, onPhone, forDeletion, forSignIn } = await memberAboutToDelete(testApp);

    const held = await signInHeldOpen(testApp, onLaptop.email, forSignIn);
    let deletion: Response;
    let answer: Response;
    try {
      const deleting = call(testApp, 'deleteAccount', {
        client: onLaptop.client,
        body: { code: forDeletion },
      });
      await waitFor('the deletion to wait for the sign-in', () => isWaitedForBy(held.pid));
      await held.release();
      [answer, deletion] = await Promise.all([held.answer, deleting]);
    } finally {
      await held.release();
    }

    expect(answer.status).toBe(200);
    expect(deletion.status).toBe(200);
    expect((await db.execute(sql`select 1 from member`)).rows).toEqual([]);
    expect((await db.execute(sql`select 1 from session`)).rows).toEqual([]);
    const fresh = browserWith(answer);
    for (const client of [fresh ?? browser, onLaptop.client, onPhone.client]) {
      expect((await account(testApp, client)).status).toBe(401);
    }
    // The sign-in that was under way went with the rest of the history.
    const events = await db.execute<{ kind: string }>(sql`select kind from account_event`);
    expect(events.rows.map((event) => event.kind)).toEqual(['account_deleted']);
  });

  it(`never waits for ever and never leaves a session, whichever comes first (${ROUNDS} rounds)`, async () => {
    const testApp = createTestApp();
    const outcomes = new Set<string>();

    for (let round = 0; round < ROUNDS; round += 1) {
      const { onLaptop, forDeletion, forSignIn } = await memberAboutToDelete(testApp);
      const [answer, deletion] = await meeting(
        round,
        () =>
          call(testApp, 'verifySignInCode', { body: { email: onLaptop.email, code: forSignIn } }),
        () =>
          call(testApp, 'deleteAccount', { client: onLaptop.client, body: { code: forDeletion } }),
      );

      // Two transactions that waited on each other would be noticed by the
      // database after a second, and one of them would be answered 500.
      expect([200, 400], `sign-in, round ${round}`).toContain(answer.status);
      expect(deletion.status, `deletion, round ${round}`).toBe(200);
      outcomes.add(`sign-in ${answer.status}`);

      const left = await db.execute(
        sql`select 1 from member where email = ${onLaptop.email}
            union all select 1 from session`,
      );
      expect(left.rows, `round ${round}`).toEqual([]);
      const fresh = browserWith(answer);
      if (fresh) expect((await account(testApp, fresh)).status).toBe(401);
    }
    expect(testApp.logEntries().filter((entry) => entry.event === 'unhandled_error')).toEqual([]);
    expect(outcomes.size).toBeGreaterThan(0);
  });
});
