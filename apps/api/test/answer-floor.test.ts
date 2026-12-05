import { performance } from 'node:perf_hooks';

import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  answerNoSoonerThan,
  DEFAULT_SIGN_IN_ANSWER_FLOOR_MS,
  LATE_ANSWER_EVENT,
} from '../src/modules/answer-floor/index.ts';
import { InvalidRequestError, sendTooManyRequests } from '../src/modules/errors/index.ts';
import { createLogger } from '../src/modules/logging/index.ts';
import type { AppEnv } from '../src/modules/request-context/index.ts';
import type { TestApp } from './support/app.ts';
import { createTestApp, NO_WRONG_CODE_WAITS } from './support/app.ts';
import { codeOtherThan, UNISSUED_CODE } from './support/codes.ts';
import { fileTestDatabase, migrateTestSchema } from './support/database.ts';
import type { CallOptions } from './support/flows.ts';
import {
  call,
  deletionCode,
  latestCode,
  newEmail,
  requestCode,
  signUp,
  signUpRequest,
} from './support/flows.ts';

// Decision 3 of harden-sign-in: the routes that request or verify a code, or
// confirm a deletion, give no answer sooner than a fixed time after the
// request arrived, other than a refusal of its shape or a reached limit, so
// that how long an answer takes does not depend on what it means.

const FLOOR = DEFAULT_SIGN_IN_ANSWER_FLOOR_MS;
const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, code_failure, session, agreement, invitation, account_event, closed_account, member cascade`,
  ),
);

/** A clock and a sleep that a test moves by hand. */
function fakeTime() {
  let now = 0;
  const slept: number[] = [];
  return {
    now: () => now,
    advance: (milliseconds: number) => (now += milliseconds),
    slept,
    sleep: (milliseconds: number) => {
      slept.push(milliseconds);
      now += milliseconds;
      return Promise.resolve();
    },
  };
}

/** One route, wrapped, on an app of its own, with the log kept. */
function wrapped(
  handler: Parameters<typeof answerNoSoonerThan>[1],
  time: ReturnType<typeof fakeTime>,
  floorMs = 500,
) {
  const lines: string[] = [];
  const app = new Hono<AppEnv>();
  app.use('*', async (c, next) => {
    c.set('requestId', 'request-1');
    await next();
  });
  app.onError((error, c) =>
    c.json({ thrown: error.name }, error instanceof InvalidRequestError ? 400 : 500),
  );
  app.post(
    '/route',
    answerNoSoonerThan(
      {
        floorMs,
        route: 'POST /route',
        logger: createLogger((line) => lines.push(line)),
        sleep: time.sleep,
        now: time.now,
      },
      handler,
    ),
  );
  return { request: () => app.request('/route', { method: 'POST' }), lines };
}

describe('answering no sooner than the floor', () => {
  it('holds a success answer until the floor has passed since the request arrived', async () => {
    const time = fakeTime();
    const route = wrapped((c) => {
      time.advance(120);
      return c.json({});
    }, time);
    expect((await route.request()).status).toBe(200);
    expect(time.slept).toEqual([380]);
    expect(route.lines).toEqual([]);
  });

  it('waits again when the timer fired early, until the whole floor has passed', async () => {
    const time = fakeTime();
    const early = {
      ...time,
      // The first wait ends 0.6 ms short of what was asked.
      sleep: (milliseconds: number) =>
        time.sleep(time.slept.length === 0 ? milliseconds - 0.6 : milliseconds),
    };
    const route = wrapped((c) => {
      time.advance(100.2);
      return c.json({});
    }, early);
    expect((await route.request()).status).toBe(200);
    // 400 asked, 399.4 slept; then the 0.4 left, rounded up to a whole millisecond.
    expect(time.slept).toHaveLength(2);
    expect(time.slept[0]).toBeCloseTo(399.4);
    expect(time.slept[1]).toBe(1);
    expect(time.now()).toBeGreaterThanOrEqual(500);
    expect(route.lines).toEqual([]);
  });

  it('holds a refusal of the code and a thrown error the same way', async () => {
    const time = fakeTime();
    const refused = wrapped((c) => c.json({ code: 'code_not_accepted' }, 400), time);
    expect((await refused.request()).status).toBe(400);
    const failing = wrapped(() => {
      time.advance(40);
      throw new Error('the database is not there');
    }, time);
    expect((await failing.request()).status).toBe(500);
    expect(time.slept).toEqual([500, 460]);
  });

  it('sends a refusal of the request’s shape and a reached limit at once', async () => {
    const time = fakeTime();
    const shape = wrapped(() => {
      throw new InvalidRequestError([{ field: 'code', message: 'Not valid.' }]);
    }, time);
    expect((await shape.request()).status).toBe(400);
    const limited = wrapped((c) => sendTooManyRequests(c, 60), time);
    expect((await limited.request()).status).toBe(429);
    expect(time.slept).toEqual([]);
  });

  it('sends an answer whose work took longer at once, and logs a line naming the route and nothing else', async () => {
    const time = fakeTime();
    const slow = wrapped((c) => {
      time.advance(650);
      return c.json({ code: 'code_not_accepted' }, 400);
    }, time);
    expect((await slow.request()).status).toBe(400);
    expect(time.slept).toEqual([]);
    const entries = slow.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(entries.map(({ time: _time, ...rest }) => rest)).toEqual([
      { level: 'info', event: LATE_ANSWER_EVENT, route: 'POST /route' },
    ]);
  });

  it('answers at once with a floor of 0, as the test app does unless asked', async () => {
    const time = fakeTime();
    const route = wrapped((c) => c.json({}), time, 0);
    expect((await route.request()).status).toBe(200);
    expect(time.slept).toEqual([]);
    expect(route.lines).toEqual([]);
  });
});

/** How long a call takes, from the caller's side, in milliseconds. */
async function timed(testApp: TestApp, name: Parameters<typeof call>[1], options: CallOptions) {
  const started = performance.now();
  const response = await call(testApp, name, options);
  await response.arrayBuffer();
  return { status: response.status, ms: performance.now() - started };
}

describe('the three routes, with the real floor', () => {
  it('give no answer sooner than the floor, on any outcome', async () => {
    const testApp = createTestApp({
      answerFloor: { floorMs: FLOOR },
      limits: { ...NO_WRONG_CODE_WAITS, codesPerAddress: 100 },
    });
    const member = await signUp(testApp);
    const stranger = newEmail();
    const answers = [];

    // Asking for a code: a member, a stranger, a sign-up.
    answers.push(await timed(testApp, 'requestSignInCode', { body: { email: member.email } }));
    answers.push(await timed(testApp, 'requestSignInCode', { body: { email: stranger } }));
    answers.push(
      await timed(testApp, 'requestSignInCode', { body: signUpRequest(newEmail(), 'unknown') }),
    );
    await testApp.settle();
    const code = latestCode(testApp, member.email);

    // Trying a code: wrong, for a stranger, then right.
    answers.push(
      await timed(testApp, 'verifySignInCode', {
        body: { email: member.email, code: codeOtherThan(code) },
      }),
    );
    answers.push(
      await timed(testApp, 'verifySignInCode', { body: { email: stranger, code: UNISSUED_CODE } }),
    );
    answers.push(await timed(testApp, 'verifySignInCode', { body: { email: member.email, code } }));

    // Confirming a deletion: wrong, then right.
    const deletion = await deletionCode(testApp, member);
    answers.push(
      await timed(testApp, 'deleteAccount', {
        client: member.client,
        body: { code: codeOtherThan(deletion) },
      }),
    );
    answers.push(
      await timed(testApp, 'deleteAccount', { client: member.client, body: { code: deletion } }),
    );

    expect(answers.map(({ status }) => status)).toEqual([202, 202, 202, 400, 400, 200, 400, 200]);
    for (const { ms } of answers) expect(ms).toBeGreaterThanOrEqual(FLOOR);
    expect(testApp.logEntries().filter((entry) => entry.event === LATE_ANSWER_EVENT)).toEqual([]);
  });

  it('give a refusal of the request’s shape and a reached limit at once', async () => {
    const testApp = createTestApp({
      answerFloor: { floorMs: FLOOR },
      limits: { requestsPerNetworkOrigin: 0 },
    });
    const shape = await timed(testApp, 'verifySignInCode', {
      body: { email: newEmail(), code: 'not a code' },
    });
    expect(shape.status).toBe(400);
    expect(shape.ms).toBeLessThan(FLOOR / 2);
    const limited = await timed(testApp, 'verifySignInCode', {
      body: { email: newEmail(), code: UNISSUED_CODE },
    });
    expect(limited.status).toBe(429);
    expect(limited.ms).toBeLessThan(FLOOR / 2);
  });

  it('log the late-answer line, naming the route, for work that took longer than the floor', async () => {
    // A floor shorter than any real request stands for a path that is slow.
    const testApp = createTestApp({ answerFloor: { floorMs: 1 } });
    const member = await signUp(testApp);
    const late = testApp
      .logEntries()
      .filter((entry) => entry.event === LATE_ANSWER_EVENT)
      .map(({ event, route, ...rest }) => ({
        event,
        route,
        other: Object.keys(rest).sort(),
      }));
    expect(late).toEqual([
      { event: LATE_ANSWER_EVENT, route: 'POST /v1/sign-in/codes', other: ['level', 'time'] },
      { event: LATE_ANSWER_EVENT, route: 'POST /v1/sign-in/sessions', other: ['level', 'time'] },
    ]);
    for (const line of testApp.logLines) expect(line).not.toContain(member.email);
  });
});

describe('how long a refusal takes', () => {
  /** The value below which a share of the times fall. */
  const percentile = (times: number[], share: number) => {
    const sorted = [...times].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)] ?? NaN;
  };

  it('does not tell an address with a code waiting from one without: minimums and 90th percentiles agree', async () => {
    const testApp = createTestApp({
      answerFloor: { floorMs: FLOOR },
      limits: {
        ...NO_WRONG_CODE_WAITS,
        requestsPerNetworkOrigin: 1000,
        wrongAttemptsPerCode: 1000,
      },
    });
    const member = await signUp(testApp);
    await requestCode(testApp, { email: member.email });
    const code = latestCode(testApp, member.email);
    const stranger = newEmail();

    const withCode: number[] = [];
    const withoutCode: number[] = [];
    // Twenty-four of each, interleaved, eight at a time.
    for (let batch = 0; batch < 6; batch += 1) {
      const results = await Promise.all(
        Array.from({ length: 8 }, (_unused, index) => {
          const waiting = index % 2 === 0;
          return timed(testApp, 'verifySignInCode', {
            body: waiting
              ? { email: member.email, code: codeOtherThan(code) }
              : { email: stranger, code: UNISSUED_CODE },
          }).then((result) => ({ waiting, ...result }));
        }),
      );
      for (const result of results) {
        expect(result.status).toBe(400);
        (result.waiting ? withCode : withoutCode).push(result.ms);
      }
    }

    // None is shorter than the floor.
    expect(Math.min(...withCode, ...withoutCode)).toBeGreaterThanOrEqual(FLOOR);
    // The fastest and the 90th percentile of each set are within a margin of
    // the other's: what is left is noise, not what the database found. The
    // work itself takes about 5 to 15 ms, so without the floor the two sets
    // would differ by far less than this; the margin is wide so that a busy
    // runner's pauses do not fail the test, while the floor above stays
    // strict. What the margin catches is a floor that stopped holding one
    // kind of answer.
    const MARGIN_MS = 150;
    expect(Math.abs(Math.min(...withCode) - Math.min(...withoutCode))).toBeLessThan(MARGIN_MS);
    expect(Math.abs(percentile(withCode, 0.9) - percentile(withoutCode, 0.9))).toBeLessThan(
      MARGIN_MS,
    );
  });
});
