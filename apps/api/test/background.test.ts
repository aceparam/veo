import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createBackgroundTasks } from '../src/modules/background/index.ts';
import { createLogger } from '../src/modules/logging/index.ts';
import { createShutdown } from '../src/modules/shutdown/index.ts';
import type { LogEntry } from './support/app.ts';
import { createTestApp } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema, testDatabaseUrl } from './support/database.ts';
import { serviceEnvironment } from './support/environment.ts';
import {
  call,
  invite,
  latestCode,
  newEmail,
  requestCode,
  signUp,
  signUpRequest,
} from './support/flows.ts';
import { startService } from './support/process.ts';

const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, code_failure, session, invitation, member cascade`,
  ),
);

function helper() {
  const lines: string[] = [];
  const tasks = createBackgroundTasks({ logger: createLogger((line) => lines.push(line)) });
  return { tasks, logged: () => lines.map((line) => JSON.parse(line) as LogEntry) };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

async function storedCodes(): Promise<number> {
  const result = await db.execute<{ count: string }>(
    sql`select count(*) as count from sign_in_code`,
  );
  return Number(result.rows[0]?.count);
}

describe('work handed over to run after the response', () => {
  it('has not begun when the caller carries on, and has finished once drained', async () => {
    const { tasks } = helper();
    const order: string[] = [];
    tasks.run({
      name: 'example',
      requestId: 'request-1',
      work: () => {
        order.push('work');
        return Promise.resolve();
      },
    });
    order.push('caller returned');

    await tasks.drain();
    expect(order).toEqual(['caller returned', 'work']);
  });

  it('cannot fail the caller: a failure is caught and logged', async () => {
    const { tasks, logged } = helper();
    class DeliveryError extends Error {
      readonly code = 'EENVELOPE';
      constructor() {
        super('550 mailbox asha@example.com unavailable');
        this.name = 'DeliveryError';
      }
    }
    tasks.run({
      name: 'send_sign_in_code',
      requestId: 'request-7',
      work: () => Promise.reject(new DeliveryError()),
    });
    await tasks.drain();

    expect(logged()).toEqual([
      expect.objectContaining({
        level: 'error',
        event: 'background_task_failed',
        task: 'send_sign_in_code',
        requestId: 'request-7',
        errorName: 'DeliveryError',
        reason: 'EENVELOPE',
      }),
    ]);
  });

  it('logs a failure without its message, which may hold an address', async () => {
    const { tasks, logged } = helper();
    tasks.run({
      name: 'send_sign_in_code',
      requestId: 'request-8',
      work: () =>
        Promise.reject(new Error('550 mailbox asha@example.com unavailable, code 482913')),
    });
    await tasks.drain();

    const text = JSON.stringify(logged());
    expect(text).not.toContain('asha');
    expect(text).not.toContain('482913');
    expect(text).not.toContain('mailbox');
    expect(Object.keys(logged()[0] ?? {}).sort()).toEqual([
      'errorName',
      'event',
      'level',
      'reason',
      'requestId',
      'task',
      'time',
    ]);
  });

  it('catches work that throws before it ever waits, and a thrown value that is not an error', async () => {
    const { tasks, logged } = helper();
    tasks.run({
      name: 'throws_at_once',
      requestId: 'request-9',
      work: () => {
        throw new TypeError('not a function');
      },
    });
    tasks.run({
      name: 'throws_text',
      requestId: 'request-10',
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- work that rejects with a non-error must still be handled
      work: () => Promise.reject('text'),
    });
    await tasks.drain();

    expect(logged().map((entry) => [entry.task, entry.errorName])).toEqual([
      ['throws_at_once', 'TypeError'],
      ['throws_text', 'thrown string'],
    ]);
  });

  it('is waited for by drain, including work that was started while waiting', async () => {
    const { tasks } = helper();
    const done: string[] = [];
    let releaseFirst: () => void = () => undefined;
    const firstHeld = new Promise<void>((resolve) => (releaseFirst = resolve));

    tasks.run({
      name: 'first',
      requestId: 'request-1',
      work: async () => {
        await firstHeld;
        done.push('first');
        tasks.run({
          name: 'second',
          requestId: 'request-2',
          work: async () => {
            await tick();
            done.push('second');
          },
        });
      },
    });

    let drained = false;
    const draining = tasks.drain().then(() => (drained = true));
    await tick();
    expect(drained).toBe(false);

    releaseFirst();
    await draining;
    expect(done).toEqual(['first', 'second']);
  });

  it('drains at once when nothing is running', async () => {
    await expect(helper().tasks.drain()).resolves.toBeUndefined();
  });
});

describe('an email that cannot be delivered', () => {
  it('leaves no usable code, is recorded for the operator, and shows the person nothing different', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const delivered = await requestCode(testApp, { email: member.email });

    testApp.emails.failWith(new Error(`550 mailbox ${member.email} unavailable`));
    const sentBefore = testApp.emails.sent.length;
    const failed = await call(testApp, 'requestSignInCode', { body: { email: member.email } });
    const failedBody = await failed.text();
    await testApp.settle();

    // The same answer as when the email went out.
    expect(failed.status).toBe(delivered.status);
    expect(failedBody).toBe(await delivered.text());
    expect(testApp.emails.sent).toHaveLength(sentBefore);

    // Nothing is left that a code could be checked against: the earlier code
    // was replaced, and the new one was removed when it could not be sent.
    expect(await storedCodes()).toBe(0);
    const earlier = latestCode(testApp, member.email);
    const attempt = await call(testApp, 'verifySignInCode', {
      body: { email: member.email, code: earlier },
    });
    expect(attempt.status).toBe(400);

    const failures = testApp
      .logEntries()
      .filter((entry) => entry.event === 'background_task_failed');
    expect(failures).toEqual([
      expect.objectContaining({ level: 'error', task: 'send_sign_in_code', errorName: 'Error' }),
    ]);
    expect(failures[0]?.requestId).toBe(failed.headers.get('X-Request-Id'));
    expect(testApp.logLines.join('\n')).not.toContain(member.email);
  });

  it('can simply be asked for again, which is the retry', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);

    testApp.emails.failWith(new Error('temporarily unavailable'));
    await requestCode(testApp, { email: member.email });
    testApp.emails.failWith(null);
    await requestCode(testApp, { email: member.email });

    expect(await storedCodes()).toBe(1);
    const again = await call(testApp, 'verifySignInCode', {
      body: { email: member.email, code: latestCode(testApp, member.email) },
    });
    expect(again.status).toBe(200);
  });

  it('leaves no record of a newcomer who was never sent their code', async () => {
    const testApp = createTestApp();
    const email = newEmail();
    testApp.emails.failWith(new Error('refused'));
    const response = await requestCode(testApp, signUpRequest(email, await invite(testApp)));

    expect(response.status).toBe(202);
    expect(await storedCodes()).toBe(0);
    const everything = await db.execute<{ row: string }>(
      sql`select sign_in_code::text as row from sign_in_code union all select member::text from member`,
    );
    expect(JSON.stringify(everything.rows)).not.toContain(email);
  });

  it('counts as failed when the email service does not answer in time', async () => {
    const testApp = createTestApp({ emailSendTimeoutMs: 20 });
    const member = await signUp(testApp);

    const release = testApp.emails.hold();
    const sentBefore = testApp.emails.sent.length;
    const response = await requestCode(testApp, { email: member.email });

    expect(response.status).toBe(202);
    expect(await storedCodes()).toBe(0);
    expect(
      testApp.logEntries().filter((entry) => entry.event === 'background_task_failed'),
    ).toEqual([expect.objectContaining({ errorName: 'EmailTimeoutError' })]);

    // The message that arrives late carries a code that no longer works.
    release();
    await expect.poll(() => testApp.emails.sent.length).toBe(sentBefore + 1);
    const late = await call(testApp, 'verifySignInCode', {
      body: { email: member.email, code: latestCode(testApp, member.email) },
    });
    expect(late.status).toBe(400);
  });
});

describe('stopping the service', () => {
  it('waits for an email that is being sent before it closes the database', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const order: string[] = [];
    const shutDown = createShutdown({
      logger: testApp.dependencies.logger,
      stopSchedule: () => Promise.resolve(),
      stopListening: () => {
        order.push('stopped listening');
        return Promise.resolve();
      },
      background: testApp.background,
      closeDatabase: () => {
        order.push('closed the database');
        return Promise.resolve();
      },
    });

    const release = testApp.emails.hold();
    const sentBefore = testApp.emails.sent.length;
    const response = await call(testApp, 'requestSignInCode', { body: { email: member.email } });
    expect(response.status).toBe(202);

    let stopped = false;
    const stopping = shutDown('SIGTERM').then(() => (stopped = true));
    await expect.poll(() => order).toEqual(['stopped listening']);
    await tick();
    // The send is still in progress: the database is still open.
    expect(stopped).toBe(false);
    expect(order).toEqual(['stopped listening']);

    release();
    await stopping;
    expect(order).toEqual(['stopped listening', 'closed the database']);
    expect(testApp.emails.sent).toHaveLength(sentBefore + 1);
    // The code that was sent was stored, and works.
    expect(await storedCodes()).toBe(1);
  });

  it('runs its steps once, however many signals arrive', async () => {
    const steps: string[] = [];
    const shutDown = createShutdown({
      logger: createLogger(() => undefined),
      stopSchedule: () => Promise.resolve(void steps.push('schedule')),
      stopListening: () => Promise.resolve(void steps.push('listen')),
      background: { drain: () => Promise.resolve(void steps.push('drain')) },
      closeDatabase: () => Promise.resolve(void steps.push('database')),
    });
    await Promise.all([shutDown('SIGTERM'), shutDown('SIGINT'), shutDown('SIGTERM')]);
    // The schedule first, so that nothing scheduled begins while the rest stops.
    expect(steps).toEqual(['schedule', 'listen', 'drain', 'database']);
  });

  it('still closes the database when an earlier step fails, and says which step did', async () => {
    const lines: string[] = [];
    const steps: string[] = [];
    const shutDown = createShutdown({
      logger: createLogger((line) => lines.push(line)),
      stopSchedule: () => Promise.resolve(void steps.push('schedule')),
      stopListening: () => Promise.reject(new Error('not listening')),
      background: { drain: () => Promise.resolve(void steps.push('drain')) },
      closeDatabase: () => Promise.resolve(void steps.push('database')),
    });
    await shutDown('SIGTERM');
    expect(steps).toEqual(['schedule', 'drain', 'database']);
    expect(lines.join('\n')).toContain('"step":"stop_listening"');
  });

  it('still stops listening and closes the database when the schedule cannot be stopped', async () => {
    const lines: string[] = [];
    const steps: string[] = [];
    const shutDown = createShutdown({
      logger: createLogger((line) => lines.push(line)),
      stopSchedule: () => Promise.reject(new Error('still purging')),
      stopListening: () => Promise.resolve(void steps.push('listen')),
      background: { drain: () => Promise.resolve(void steps.push('drain')) },
      closeDatabase: () => Promise.resolve(void steps.push('database')),
    });
    await shutDown('SIGTERM');
    expect(steps).toEqual(['listen', 'drain', 'database']);
    expect(lines.join('\n')).toContain('"step":"stop_schedule"');
    expect(lines.join('\n')).not.toContain('still purging');
  });

  it('on SIGTERM lets the real service finish sending a code it has answered for, and exits cleanly', async () => {
    const testApp = createTestApp();
    testApp.clock.set(new Date());
    const member = await signUp(testApp);

    const service = await startService({ ...serviceEnvironment, DATABASE_URL: testDatabaseUrl() });
    const response = await fetch(`${service.baseUrl}/v1/sign-in/codes`, {
      method: 'POST',
      headers: {
        'X-Client-Platform': 'web',
        'X-Client-Version': '1.0.0',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: member.email }),
    });
    expect(response.status).toBe(202);
    await response.arrayBuffer();

    const finished = await service.stop();
    expect(finished.exitCode).toBe(0);
    expect(finished.stderr).toBe('');
    // The email was "sent" (printed) before the process ended, and its code is stored.
    const emails = finished.stdout
      .split('\n')
      .filter((line) => line.includes('"development_email"'));
    expect(emails).toHaveLength(1);
    expect(emails[0]).toContain(member.email);
    expect(await storedCodes()).toBe(1);
    expect(finished.stdout).toContain('"event":"stopping"');
  });
});
