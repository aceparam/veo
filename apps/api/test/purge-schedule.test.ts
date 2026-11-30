import { apiPaths, readinessResponseSchema } from '@app/contract';
import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { recordAccountEvent } from '../src/modules/account-events/index.ts';
import { createMember } from '../src/modules/accounts/index.ts';
import { createLogger } from '../src/modules/logging/index.ts';
import type { PurgeResult, Timers } from '../src/modules/retention/index.ts';
import {
  createPurgeSchedule,
  PURGE_FIRST_RUN_DELAY_MS,
  PURGE_INTERVAL_MS,
  PURGE_RETRY_DELAY_MS,
  purgeStaleData,
  systemTimers,
} from '../src/modules/retention/index.ts';
import { storeCode } from '../src/modules/sign-in/index.ts';
import type { TestClock } from './support/app.ts';
import {
  createTestApp,
  createTestClock,
  TEST_START_TIME,
  UNREACHABLE_DATABASE_URL,
} from './support/app.ts';
import { fileTestDatabase, migrateTestSchema, testDatabaseUrl } from './support/database.ts';
import { serviceEnvironment } from './support/environment.ts';
import { startService } from './support/process.ts';

// Task 2.4 of deploy-invite-only-pilot. Scenarios from specs/service-hosting,
// "Retention periods are enforced every day": "A quiet week", "The purge
// stops working" (what the service reports; the check itself is outside it)
// and "A late purge does not stop the service". And the decision recorded in
// that change's design under "Raised by the developer who built task group
// 2": a failed run is tried again after five minutes.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOTHING: PurgeResult = {
  signInCodes: 0,
  rateLimits: 0,
  sessions: 0,
  invitations: 0,
  accountEvents: 0,
  closedAccounts: 0,
};

const { db } = fileTestDatabase();
beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, session, agreement, invitation, account_event, closed_account, member cascade`,
  ),
);

/**
 * Timers that run when the test moves its clock: nothing here waits for real
 * time to pass.
 */
function createTestTimers(clock: TestClock) {
  const waiting: Array<{ at: number; run: () => void }> = [];
  const timers: Timers = {
    set(run, delayMs) {
      const entry = { at: clock.now().getTime() + delayMs, run };
      waiting.push(entry);
      return entry;
    },
    clear(handle) {
      const index = waiting.indexOf(handle as (typeof waiting)[number]);
      if (index !== -1) waiting.splice(index, 1);
    },
  };
  return {
    timers,
    /** How many waits are outstanding. */
    waiting: () => waiting.length,
    /** When the next wait ends, as milliseconds from now. */
    nextIn: () => Math.min(...waiting.map((entry) => entry.at)) - clock.now().getTime(),
    /** Moves the clock forward, running each wait that ends on the way, at its own time. */
    async advance(milliseconds: number, settle: () => Promise<void>) {
      const target = clock.now().getTime() + milliseconds;
      for (;;) {
        const due = waiting.filter((entry) => entry.at <= target).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        waiting.splice(waiting.indexOf(due), 1);
        clock.set(new Date(due.at));
        due.run();
        await settle();
      }
      clock.set(new Date(target));
    },
  };
}

/** A schedule on a test clock, with a purge the test decides, and what it logged. */
function scheduleWith(purge: (now: Date) => Promise<PurgeResult>) {
  const clock = createTestClock();
  const testTimers = createTestTimers(clock);
  const logLines: string[] = [];
  const runs: Date[] = [];
  const inFlight = new Set<Promise<unknown>>();
  const schedule = createPurgeSchedule({
    purge: (now) => {
      runs.push(now);
      const run = purge(now);
      inFlight.add(run);
      void run.catch(() => undefined).finally(() => inFlight.delete(run));
      return run;
    },
    clock: clock.now,
    logger: createLogger((line) => logLines.push(line)),
    timers: testTimers.timers,
  });
  const settle = async () => {
    await Promise.allSettled([...inFlight]);
    // What the schedule does once the purge has settled.
    await new Promise((resolve) => setImmediate(resolve));
  };
  return {
    schedule,
    clock,
    runs,
    logLines,
    logEntries: () => logLines.map((line) => JSON.parse(line) as Record<string, unknown>),
    waiting: testTimers.waiting,
    nextIn: testTimers.nextIn,
    advance: (milliseconds: number) => testTimers.advance(milliseconds, settle),
  };
}

const after = (milliseconds: number) => new Date(TEST_START_TIME.getTime() + milliseconds);

describe('the purge schedule', () => {
  it('runs first five seconds after the service has started, and not before', async () => {
    expect(PURGE_FIRST_RUN_DELAY_MS).toBe(5 * SECOND);
    const test = scheduleWith(() => Promise.resolve(NOTHING));

    // Creating it starts nothing.
    expect(test.waiting()).toBe(0);
    test.schedule.start();
    expect(test.runs).toEqual([]);
    expect(test.schedule.lastSuccessAt()).toBeNull();

    await test.advance(5 * SECOND - 1);
    expect(test.runs).toEqual([]);

    await test.advance(1);
    expect(test.runs).toEqual([after(5 * SECOND)]);
  });

  it('runs again every six hours for as long as the service runs', async () => {
    expect(PURGE_INTERVAL_MS).toBe(6 * HOUR);
    const test = scheduleWith(() => Promise.resolve(NOTHING));
    test.schedule.start();
    await test.advance(5 * SECOND);

    await test.advance(6 * HOUR - 1);
    expect(test.runs).toHaveLength(1);
    await test.advance(1);
    expect(test.runs).toEqual([after(5 * SECOND), after(5 * SECOND + 6 * HOUR)]);

    // A week in which nothing else happens: four runs a day.
    await test.advance(7 * DAY);
    expect(test.runs).toHaveLength(2 + 28);
    for (let index = 1; index < test.runs.length; index += 1) {
      const gap = (test.runs[index]?.getTime() ?? 0) - (test.runs[index - 1]?.getTime() ?? 0);
      expect(gap).toBe(6 * HOUR);
    }
    // Exactly one wait is ever outstanding.
    expect(test.waiting()).toBe(1);
    expect(test.nextIn()).toBe(6 * HOUR);
  });

  it('reports when it last succeeded: the time the purge worked from', async () => {
    const test = scheduleWith(() => Promise.resolve(NOTHING));
    test.schedule.start();

    await test.advance(5 * SECOND);
    expect(test.schedule.lastSuccessAt()).toEqual(after(5 * SECOND));

    await test.advance(3 * HOUR);
    expect(test.schedule.lastSuccessAt()).toEqual(after(5 * SECOND));

    await test.advance(3 * HOUR);
    expect(test.schedule.lastSuccessAt()).toEqual(after(5 * SECOND + 6 * HOUR));
  });

  it('removes what passed its time in a week in which nobody asked for a code', async () => {
    const test = scheduleWith((now) => purgeStaleData(db, now));
    const count = async (table: string) =>
      Number(
        (
          await db.execute<{ count: string }>(
            sql`select count(*) as count from ${sql.identifier(table)}`,
          )
        ).rows[0]?.count,
      );
    // A code that will be a day old tomorrow, and an account event that will
    // be 90 days old in three days.
    await storeCode(db, {
      email: 'asha@example.com',
      purpose: 'sign_in',
      codeHmac: 'a'.repeat(64),
      now: TEST_START_TIME,
    });
    const created = await createMember(db, {
      email: 'asha@example.com',
      agreements: { age18OrOver: 'v1', emailUse: 'v1', terms: 'v1' },
      now: TEST_START_TIME,
    });
    await recordAccountEvent(db, {
      memberId: created?.id ?? '',
      kind: 'signed_in',
      at: new Date(TEST_START_TIME.getTime() - 87 * DAY),
    });
    test.schedule.start();

    await test.advance(23 * HOUR);
    expect(await count('sign_in_code')).toBe(1);
    // Within six hours of its 24 hours running out, with no request made.
    await test.advance(7 * HOUR);
    expect(await count('sign_in_code')).toBe(0);
    expect(await count('account_event')).toBe(1);

    await test.advance(3 * DAY);
    expect(await count('account_event')).toBe(0);
    expect(await count('member')).toBe(1);

    const finished = test.logEntries().filter((entry) => entry.event === 'purge_finished');
    expect(finished.length).toBe(test.runs.length);
    expect(finished.reduce((sum, entry) => sum + Number(entry.signInCodes), 0)).toBe(1);
    expect(finished.reduce((sum, entry) => sum + Number(entry.accountEvents), 0)).toBe(1);
  });

  it('logs a failed run without what the database said, and the next run still happens', async () => {
    let failing = true;
    const test = scheduleWith(() => {
      if (!failing) return Promise.resolve(NOTHING);
      // The database puts the value of a row in its message.
      return Promise.reject(
        Object.assign(
          new Error('duplicate key value: Key (email)=(asha.purgetest@example.com) already exists'),
          { code: '23505' },
        ),
      );
    });
    test.schedule.start();

    await test.advance(5 * SECOND);
    expect(test.runs).toHaveLength(1);
    expect(test.schedule.lastSuccessAt()).toBeNull();
    expect(test.logEntries()).toEqual([
      expect.objectContaining({
        level: 'error',
        event: 'purge_failed',
        errorName: 'Error',
        reason: '23505',
      }),
    ]);
    expect(Object.keys(test.logEntries()[0] ?? {}).sort()).toEqual([
      'errorName',
      'event',
      'level',
      'reason',
      'time',
    ]);
    for (const line of test.logLines) {
      expect(line).not.toContain('purgetest');
      expect(line).not.toContain('@');
      expect(line).not.toContain('duplicate key');
    }

    // The failed run is tried again five minutes later, and so is the next failure.
    expect(test.waiting()).toBe(1);
    expect(test.nextIn()).toBe(5 * MINUTE);
    await test.advance(5 * MINUTE);
    expect(test.runs).toHaveLength(2);
    expect(test.schedule.lastSuccessAt()).toBeNull();

    failing = false;
    await test.advance(5 * MINUTE);
    expect(test.runs).toHaveLength(3);
    expect(test.schedule.lastSuccessAt()).toEqual(after(5 * SECOND + 10 * MINUTE));

    // A later failure leaves the time of the last success as it was.
    failing = true;
    await test.advance(6 * HOUR);
    expect(test.runs).toHaveLength(4);
    expect(test.schedule.lastSuccessAt()).toEqual(after(5 * SECOND + 10 * MINUTE));
    expect(test.logEntries().map((entry) => entry.event)).toEqual([
      'purge_failed',
      'purge_failed',
      'purge_finished',
      'purge_failed',
    ]);
  });

  it.each([
    ['throws before it has begun', () => Promise.reject(new TypeError('not a function'))],
    [
      'fails with something that is not an error',
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the case under test
      () => Promise.reject('asha@example.com'),
    ],
  ] as const)('carries on when a purge %s', async (_name, purge) => {
    let calls = 0;
    const test = scheduleWith(() => {
      calls += 1;
      return calls === 1 ? purge() : Promise.resolve(NOTHING);
    });
    test.schedule.start();

    await test.advance(5 * SECOND);
    expect(test.logEntries().map((entry) => entry.event)).toEqual(['purge_failed']);
    expect(test.logLines.join('\n')).not.toContain('@');

    // Tried again five minutes later, and then back to every six hours.
    await test.advance(6 * HOUR);
    expect(test.runs).toHaveLength(2);
    expect(test.schedule.lastSuccessAt()).toEqual(after(5 * SECOND + 5 * MINUTE));
  });

  it('logs a successful run with how much it removed, which is six numbers', async () => {
    const test = scheduleWith(() => Promise.resolve({ ...NOTHING, signInCodes: 3, sessions: 1 }));
    test.schedule.start();
    await test.advance(5 * SECOND);

    expect(test.logEntries()).toHaveLength(1);
    const { time: _time, ...entry } = test.logEntries()[0] ?? {};
    expect(entry).toEqual({
      level: 'info',
      event: 'purge_finished',
      signInCodes: 3,
      rateLimits: 0,
      sessions: 1,
      invitations: 0,
      accountEvents: 0,
      closedAccounts: 0,
    });
  });

  it('begins once, however often it is started', async () => {
    const test = scheduleWith(() => Promise.resolve(NOTHING));
    test.schedule.start();
    test.schedule.start();
    test.schedule.start();
    expect(test.waiting()).toBe(1);

    await test.advance(5 * SECOND + 6 * HOUR);
    expect(test.runs).toHaveLength(2);
  });

  it('passes over a turn while an earlier purge is still running, and takes the one after', async () => {
    let release: (result: PurgeResult) => void = () => undefined;
    let held = true;
    const clock = createTestClock();
    const testTimers = createTestTimers(clock);
    const runs: Date[] = [];
    const schedule = createPurgeSchedule({
      purge: (now) => {
        runs.push(now);
        if (!held) return Promise.resolve(NOTHING);
        return new Promise<PurgeResult>((resolve) => {
          release = resolve;
        });
      },
      clock: clock.now,
      logger: createLogger(() => undefined),
      timers: testTimers.timers,
    });
    const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
    schedule.start();

    await testTimers.advance(5 * SECOND, tick);
    await testTimers.advance(6 * HOUR, tick);
    // The first is still running: the second turn began no purge of its own.
    expect(runs).toHaveLength(1);

    held = false;
    release(NOTHING);
    await tick();
    await testTimers.advance(6 * HOUR, tick);
    expect(runs).toHaveLength(2);
    expect(schedule.lastSuccessAt()).toEqual(after(5 * SECOND + 12 * HOUR));
  });
});

describe('a purge that fails', () => {
  const failure = () => Promise.reject(Object.assign(new Error('no database'), { code: '08006' }));
  /** A purge that fails for as long as the test says. */
  function unreliable() {
    const state = { failing: true };
    const test = scheduleWith(() => (state.failing ? failure() : Promise.resolve(NOTHING)));
    return { ...test, state };
  }
  const events = (test: { logEntries: () => Array<Record<string, unknown>> }) =>
    test.logEntries().map((entry) => entry.event);

  it('is tried again five minutes later, not sooner, and then succeeds', async () => {
    expect(PURGE_RETRY_DELAY_MS).toBe(5 * MINUTE);
    const test = unreliable();
    test.schedule.start();
    await test.advance(5 * SECOND + 3 * HOUR);
    // Any state will do to begin with; here the schedule has been failing for hours.
    const failedRuns = test.runs.length;
    const lastFailure = test.runs.at(-1)?.getTime() ?? 0;
    test.state.failing = false;

    // Exactly one wait, which ends five minutes after the last failed run.
    expect(test.waiting()).toBe(1);
    expect(lastFailure + 5 * MINUTE - test.clock.now().getTime()).toBe(test.nextIn());
    await test.advance(test.nextIn() - 1);
    expect(test.runs).toHaveLength(failedRuns);
    await test.advance(1);

    expect(test.runs).toHaveLength(failedRuns + 1);
    expect(test.runs.at(-1)).toEqual(new Date(lastFailure + 5 * MINUTE));
    expect(test.schedule.lastSuccessAt()).toEqual(new Date(lastFailure + 5 * MINUTE));
    expect(events(test).at(-1)).toBe('purge_finished');
  });

  it('on the first run after start is tried again five minutes later, and the time of the last purge is there from then', async () => {
    const test = unreliable();
    test.schedule.start();

    await test.advance(5 * SECOND);
    expect(test.runs).toEqual([after(5 * SECOND)]);
    expect(test.schedule.lastSuccessAt()).toBeNull();
    expect(test.waiting()).toBe(1);
    expect(test.nextIn()).toBe(5 * MINUTE);

    test.state.failing = false;
    await test.advance(5 * MINUTE - 1);
    expect(test.runs).toHaveLength(1);
    await test.advance(1);
    expect(test.runs).toEqual([after(5 * SECOND), after(5 * SECOND + 5 * MINUTE)]);
    expect(test.schedule.lastSuccessAt()).toEqual(after(5 * SECOND + 5 * MINUTE));
    expect(events(test)).toEqual(['purge_failed', 'purge_finished']);
  });

  it('is followed, once one has succeeded, by the next run six hours after that success', async () => {
    const test = unreliable();
    test.schedule.start();
    await test.advance(5 * SECOND);
    test.state.failing = false;
    await test.advance(5 * MINUTE);
    const succeededAt = 5 * SECOND + 5 * MINUTE;
    expect(test.schedule.lastSuccessAt()).toEqual(after(succeededAt));

    // One wait, six hours long: nothing is left of the five-minute one, or
    // of the six-hour one the failed run had set.
    expect(test.waiting()).toBe(1);
    expect(test.nextIn()).toBe(6 * HOUR);
    await test.advance(6 * HOUR - 1);
    expect(test.runs).toHaveLength(2);
    await test.advance(1);
    expect(test.runs).toHaveLength(3);
    expect(test.runs.at(-1)).toEqual(after(succeededAt + 6 * HOUR));

    await test.advance(2 * DAY);
    expect(test.runs).toHaveLength(3 + 8);
    expect(events(test).filter((event) => event === 'purge_failed')).toHaveLength(1);
  });

  it('again and again is tried every five minutes until one succeeds', async () => {
    const test = unreliable();
    test.schedule.start();
    await test.advance(5 * SECOND);

    // An hour without a database: the first run and twelve more.
    await test.advance(HOUR);
    expect(test.runs).toHaveLength(13);
    for (let index = 1; index < test.runs.length; index += 1) {
      const gap = (test.runs[index]?.getTime() ?? 0) - (test.runs[index - 1]?.getTime() ?? 0);
      expect(gap).toBe(5 * MINUTE);
    }
    expect(test.schedule.lastSuccessAt()).toBeNull();
    expect(events(test)).toEqual(Array.from({ length: 13 }, () => 'purge_failed'));
    // Never more than one wait, however many failures there were.
    expect(test.waiting()).toBe(1);
    expect(test.nextIn()).toBe(5 * MINUTE);

    test.state.failing = false;
    await test.advance(5 * MINUTE);
    expect(test.runs).toHaveLength(14);
    expect(test.schedule.lastSuccessAt()).toEqual(after(5 * SECOND + HOUR + 5 * MINUTE));
    // And from the success on, every six hours again.
    expect(test.nextIn()).toBe(6 * HOUR);
    await test.advance(HOUR);
    expect(test.runs).toHaveLength(14);
  });

  it('after hours of successes brings only the next run forward', async () => {
    const test = unreliable();
    test.state.failing = false;
    test.schedule.start();
    await test.advance(5 * SECOND + 6 * HOUR);
    expect(test.runs).toHaveLength(2);

    test.state.failing = true;
    await test.advance(6 * HOUR);
    expect(test.runs).toHaveLength(3);
    expect(test.nextIn()).toBe(5 * MINUTE);
    test.state.failing = false;
    await test.advance(5 * MINUTE);
    expect(test.runs).toHaveLength(4);

    // The time of the last success is the retry's, and the rhythm starts from it.
    expect(test.schedule.lastSuccessAt()).toEqual(after(5 * SECOND + 12 * HOUR + 5 * MINUTE));
    expect(test.nextIn()).toBe(6 * HOUR);
  });

  it('while the service is stopping schedules nothing more', async () => {
    let fail: () => void = () => undefined;
    const test = scheduleWith(
      () =>
        new Promise<PurgeResult>((_resolve, reject) => {
          fail = () => reject(Object.assign(new Error('connection ended'), { code: '57P01' }));
        }),
    );
    test.schedule.start();
    // The purge begins and does not finish.
    const firstTurn = test.advance(5 * SECOND);
    await expect.poll(() => test.runs.length).toBe(1);

    let stopped = false;
    const stopping = test.schedule.stop().then(() => (stopped = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Stopping waits for the run under way, with nothing scheduled meanwhile.
    expect(stopped).toBe(false);
    expect(test.waiting()).toBe(0);

    fail();
    await stopping;
    await firstTurn;

    // The failure is logged, and no retry was set: nothing is waiting, and
    // nothing runs however much time passes.
    expect(test.logEntries().map((entry) => entry.event)).toEqual(['purge_failed']);
    expect(test.waiting()).toBe(0);
    await test.advance(30 * DAY);
    expect(test.runs).toHaveLength(1);
    expect(test.schedule.lastSuccessAt()).toBeNull();
  });

  it('and is stopped while it waits to be tried again is not tried again', async () => {
    const test = unreliable();
    test.schedule.start();
    await test.advance(5 * SECOND + MINUTE);
    expect(test.waiting()).toBe(1);
    expect(test.nextIn()).toBe(4 * MINUTE);

    await test.schedule.stop();

    expect(test.waiting()).toBe(0);
    await test.advance(DAY);
    expect(test.runs).toHaveLength(1);
  });

  it('after running past its own turn is tried again five minutes after it failed', async () => {
    // A purge that takes longer than six hours and then fails: the turn it
    // ran past set the next six-hour wait, which the failure replaces.
    let fail: () => void = () => undefined;
    let held = true;
    const clock = createTestClock();
    const testTimers = createTestTimers(clock);
    const runs: Date[] = [];
    const schedule = createPurgeSchedule({
      purge: (now) => {
        runs.push(now);
        if (!held) return Promise.resolve(NOTHING);
        return new Promise<PurgeResult>((_resolve, reject) => {
          fail = () => reject(new Error('gave up'));
        });
      },
      clock: clock.now,
      logger: createLogger(() => undefined),
      timers: testTimers.timers,
    });
    const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
    schedule.start();
    await testTimers.advance(5 * SECOND, tick);
    await testTimers.advance(6 * HOUR + HOUR, tick);
    expect(runs).toHaveLength(1);
    expect(testTimers.waiting()).toBe(1);
    expect(testTimers.nextIn()).toBe(5 * HOUR);

    held = false;
    fail();
    await tick();

    expect(testTimers.waiting()).toBe(1);
    expect(testTimers.nextIn()).toBe(5 * MINUTE);
    await testTimers.advance(5 * MINUTE, tick);
    expect(runs).toHaveLength(2);
    expect(schedule.lastSuccessAt()).toEqual(after(5 * SECOND + 7 * HOUR + 5 * MINUTE));
    await schedule.stop();
  });
});

describe('stopping the purge schedule', () => {
  it('cancels the wait: no purge begins afterwards, however much time passes', async () => {
    const test = scheduleWith(() => Promise.resolve(NOTHING));
    test.schedule.start();
    await test.advance(5 * SECOND);
    expect(test.waiting()).toBe(1);

    await test.schedule.stop();

    expect(test.waiting()).toBe(0);
    await test.advance(30 * DAY);
    expect(test.runs).toHaveLength(1);
  });

  it('before the first purge means there is none', async () => {
    const test = scheduleWith(() => Promise.resolve(NOTHING));
    test.schedule.start();
    await test.advance(SECOND);

    await test.schedule.stop();

    expect(test.waiting()).toBe(0);
    await test.advance(DAY);
    expect(test.runs).toEqual([]);
    expect(test.logLines).toEqual([]);
  });

  it('waits for a purge that is already running, so the database can be closed after it', async () => {
    let release: () => void = () => undefined;
    const test = scheduleWith(
      () =>
        new Promise<PurgeResult>((resolve) => {
          release = () => resolve(NOTHING);
        }),
    );
    test.schedule.start();
    // The purge begins and does not finish.
    void test.advance(5 * SECOND);
    await expect.poll(() => test.runs.length).toBe(1);

    let stopped = false;
    const stopping = test.schedule.stop().then(() => (stopped = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(stopped).toBe(false);
    // Nothing more is scheduled while it waits.
    expect(test.waiting()).toBe(0);

    release();
    await stopping;
    expect(stopped).toBe(true);
    // The run that was under way counts.
    expect(test.schedule.lastSuccessAt()).toEqual(after(5 * SECOND));
    expect(test.waiting()).toBe(0);
  });

  it('is final: it cannot be started again', async () => {
    const test = scheduleWith(() => Promise.resolve(NOTHING));
    await test.schedule.stop();
    test.schedule.start();
    expect(test.waiting()).toBe(0);
    await test.advance(DAY);
    expect(test.runs).toEqual([]);
  });

  it('may be asked for twice', async () => {
    const test = scheduleWith(() => Promise.resolve(NOTHING));
    test.schedule.start();
    await Promise.all([test.schedule.stop(), test.schedule.stop()]);
    expect(test.waiting()).toBe(0);
  });
});

describe('the timers the service waits with', () => {
  it('never keep the process running, and can be cancelled', async () => {
    let ran = false;
    const handle = systemTimers.set(() => (ran = true), 20) as NodeJS.Timeout;
    expect(handle.hasRef()).toBe(false);
    systemTimers.clear(handle);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(ran).toBe(false);
  });

  it('run what they were given, once, after the wait', async () => {
    let ran = 0;
    systemTimers.set(() => (ran += 1), 10);
    await expect.poll(() => ran).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(ran).toBe(1);
  });
});

describe('readiness and the purge', () => {
  it('reports the time of the last successful purge once there is one, as an ISO time', async () => {
    const test = scheduleWith(() => Promise.resolve(NOTHING));
    const { app } = createTestApp({ lastPurgeAt: test.schedule.lastSuccessAt });
    test.schedule.start();

    const before = await app.request(apiPaths.readiness);
    expect(before.status).toBe(200);
    expect(await before.json()).toEqual({ status: 'ready' });

    await test.advance(5 * SECOND);
    const afterwards = await app.request(apiPaths.readiness);
    expect(afterwards.status).toBe(200);
    const body: unknown = await afterwards.json();
    expect(body).toEqual({ status: 'ready', lastPurgeAt: '2026-12-01T09:00:05.000Z' });
    expect(readinessResponseSchema.safeParse(body).success).toBe(true);
  });

  it('stays ready when the purge is late: the last one was days ago', async () => {
    const test = scheduleWith(() => Promise.resolve(NOTHING));
    const { app } = createTestApp({ lastPurgeAt: test.schedule.lastSuccessAt });
    test.schedule.start();
    await test.advance(5 * SECOND);
    // The schedule is stopped, as if it had broken, and three days pass.
    await test.schedule.stop();
    await test.advance(3 * DAY);

    const response = await app.request(apiPaths.readiness);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: 'ready',
      lastPurgeAt: '2026-12-01T09:00:05.000Z',
    });
  });

  it('stays ready when every purge has failed, and then gives no time', async () => {
    const test = scheduleWith(() => Promise.reject(new Error('the purge failed')));
    const { app } = createTestApp({ lastPurgeAt: test.schedule.lastSuccessAt });
    test.schedule.start();
    await test.advance(2 * DAY);
    expect(test.runs.length).toBeGreaterThan(4);

    const response = await app.request(apiPaths.readiness);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ready' });
  });

  it('keeps the time of the last success while later purges fail', async () => {
    let failing = false;
    const test = scheduleWith(() =>
      failing ? Promise.reject(new Error('the purge failed')) : Promise.resolve(NOTHING),
    );
    const { app } = createTestApp({ lastPurgeAt: test.schedule.lastSuccessAt });
    test.schedule.start();
    await test.advance(5 * SECOND);
    failing = true;
    await test.advance(30 * HOUR);

    const response = await app.request(apiPaths.readiness);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: 'ready',
      lastPurgeAt: '2026-12-01T09:00:05.000Z',
    });
  });

  it('is still not ready without the database, whatever the purge did, and the error gives no purge time', async () => {
    const { app } = createTestApp({
      database: { isReachable: () => Promise.resolve(false) },
      lastPurgeAt: () => new Date('2026-12-01T09:00:05.000Z'),
    });
    const response = await app.request(apiPaths.readiness);
    expect(response.status).toBe(503);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.code).toBe('not_ready');
    expect(body).not.toHaveProperty('lastPurgeAt');
  });
});

describe('the running service', () => {
  const ready = async (baseUrl: string) => {
    const response = await fetch(`${baseUrl}${apiPaths.readiness}`);
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  const logged = (stdout: string) =>
    stdout
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as Record<string, unknown>);

  it('purges by itself shortly after it starts, says so on readiness, and stops at once when told to', async () => {
    // Past its time by the real clock, which the service reads.
    await storeCode(db, {
      email: 'asha@example.com',
      purpose: 'sign_in',
      codeHmac: 'a'.repeat(64),
      now: new Date(Date.now() - 25 * HOUR),
    });
    const startedAt = Date.now();
    const service = await startService({ ...serviceEnvironment, DATABASE_URL: testDatabaseUrl() });
    let finished;
    try {
      // Ready from the start, before any purge.
      expect(await ready(service.baseUrl)).toEqual({ status: 200, body: { status: 'ready' } });

      await expect
        .poll(async () => (await ready(service.baseUrl)).body.lastPurgeAt, {
          timeout: 15_000,
          interval: 250,
        })
        .toBeDefined();
      const { status, body } = await ready(service.baseUrl);
      expect(status).toBe(200);
      expect(body.lastPurgeAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      const purgedAt = new Date(String(body.lastPurgeAt)).getTime();
      expect(purgedAt).toBeGreaterThanOrEqual(startedAt + PURGE_FIRST_RUN_DELAY_MS - 500);
      expect(purgedAt).toBeLessThanOrEqual(Date.now());
      // Nobody asked for a code: the service removed the stale one on its own.
      const left = await db.execute<{ count: string }>(
        sql`select count(*) as count from sign_in_code`,
      );
      expect(Number(left.rows[0]?.count)).toBe(0);
    } finally {
      // The next purge is six hours away. It does not hold the process up.
      const stopAt = Date.now();
      finished = await service.stop();
      expect(Date.now() - stopAt).toBeLessThan(3000);
    }
    expect(finished.exitCode).toBe(0);
    expect(finished.stderr).toBe('');
    const purges = logged(finished.stdout).filter((line) =>
      String(line.event).startsWith('purge_'),
    );
    expect(purges).toEqual([
      expect.objectContaining({ event: 'purge_finished', level: 'info', signInCodes: 1 }),
    ]);
  });

  it('that is stopped before its first purge runs none, and exits cleanly', async () => {
    const service = await startService({ ...serviceEnvironment, DATABASE_URL: testDatabaseUrl() });
    const finished = await service.stop();

    expect(finished.exitCode).toBe(0);
    expect(finished.stderr).toBe('');
    const events = logged(finished.stdout).map((line) => line.event);
    expect(events).toContain('stopping');
    expect(events.filter((event) => String(event).startsWith('purge_'))).toEqual([]);
  });

  it('logs a purge that fails without the database’s address, and goes on serving', async () => {
    const service = await startService({
      ...serviceEnvironment,
      DATABASE_URL: UNREACHABLE_DATABASE_URL,
    });
    let finished;
    try {
      await expect
        .poll(() => service.output().includes('"event":"purge_failed"'), {
          timeout: 15_000,
          interval: 250,
        })
        .toBe(true);
      // The service did not stop over it.
      expect((await fetch(`${service.baseUrl}${apiPaths.health}`)).status).toBe(200);
    } finally {
      finished = await service.stop();
    }
    expect(finished.exitCode).toBe(0);
    const failure = logged(finished.stdout).find((line) => line.event === 'purge_failed');
    expect(failure).toMatchObject({ level: 'error', reason: 'ECONNREFUSED' });
    expect(Object.keys(failure ?? {}).sort()).toEqual([
      'errorName',
      'event',
      'level',
      'reason',
      'time',
    ]);
    expect(finished.stdout).not.toContain('unused');
    expect(finished.stdout).not.toContain('127.0.0.1');
  });
});
