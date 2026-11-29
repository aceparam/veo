import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';

import { en } from '@app/i18n';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfiguration } from '../src/modules/configuration/index.ts';
import type { EmailMessage } from '../src/modules/sign-in/index.ts';
import {
  createConfiguredEmailSender,
  createResendEmailSender,
  EMAIL_SEND_TIMEOUT_MS,
  EmailDeliveryError,
  emailFailureKinds,
  EmailRecipientError,
  RESEND_SEND_URL,
  signInEmail,
} from '../src/modules/sign-in/index.ts';
import { createTestApp, TEST_CONTACT } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema } from './support/database.ts';
import { serviceEnvironment } from './support/environment.ts';
import { call, invite, newEmail, requestCode, signUpRequest } from './support/flows.ts';
import type { ResendStub } from './support/resend-stub.ts';
import {
  codeHandedOver,
  startResendStub,
  TEST_FROM_ADDRESS,
  TEST_SENDING_CREDENTIAL,
  VENDOR_ANSWER_MARKER,
} from './support/resend-stub.ts';

// The sender that hands email to the delivery service, against a stubbed
// server: a real HTTP server on this machine. Scenarios from
// specs/email-delivery: "Code handed over", "One recipient only", "Delivery
// service down", "Allowance used up" and "Trying again".

const TO = 'asha.sendertest@example.com';
const CODE = '048213';
const settings = {
  apiKey: TEST_SENDING_CREDENTIAL,
  from: TEST_FROM_ADDRESS,
  replyTo: TEST_CONTACT.email,
};
const message: EmailMessage = signInEmail(TO, CODE, TEST_CONTACT);

let stub: ResendStub;
beforeAll(async () => {
  stub = await startResendStub();
});
afterAll(() => stub.close());
beforeEach(() => {
  stub.requests.length = 0;
  stub.answer({ kind: 'accept' });
});

/** The failure a send ends in. Fails the test when the send succeeds. */
async function failureOf(sending: Promise<void>): Promise<unknown> {
  try {
    await sending;
  } catch (error) {
    return error;
  }
  throw new Error('expected the send to fail');
}

/** Everything about an error that could be written out somewhere. */
function everythingIn(error: unknown): string {
  const seen = error as Error & { cause?: unknown };
  return [
    String(seen),
    seen.message,
    seen.stack ?? '',
    JSON.stringify(seen),
    JSON.stringify(
      Object.getOwnPropertyNames(seen).map((name): unknown => Reflect.get(seen, name)),
    ),
    String(seen.cause),
  ].join('\n');
}

describe('the request the real sender makes', () => {
  it('is one POST to the delivery service’s send address, and to no other', async () => {
    const asked: unknown[] = [];
    const sender = createResendEmailSender(settings, (input, init) => {
      asked.push(input);
      return stub.transport(input, init);
    });
    await sender.send(message);

    expect(RESEND_SEND_URL).toBe('https://api.resend.com/emails');
    expect(asked).toEqual([RESEND_SEND_URL]);
    expect(stub.requests).toHaveLength(1);
    expect(stub.requests[0]).toMatchObject({ method: 'POST', path: '/emails' });
  });

  it('carries the credential as a bearer token, says it is JSON and names its client', async () => {
    await createResendEmailSender(settings, stub.transport).send(message);

    const headers = stub.requests[0]?.headers ?? {};
    expect(headers.authorization).toBe(`Bearer ${TEST_SENDING_CREDENTIAL}`);
    expect(headers['content-type']).toBe('application/json');
    // The delivery service refuses a request without one. It does not name the product.
    expect(headers['user-agent']).toMatch(/^[a-z-]+\/\d/);
    expect(headers['user-agent']?.toLowerCase()).not.toContain(en['product.name'].toLowerCase());
  });

  it('gives the recipient as a list of exactly one address: the one the code was requested for', async () => {
    await createResendEmailSender(settings, stub.transport).send(message);

    const body = stub.requests[0]?.json as { to: unknown };
    expect(body.to).toEqual([TO]);
    expect(Array.isArray(body.to)).toBe(true);
  });

  it('is plain text from the sending address, with replies directed to the contact address, and nothing more', async () => {
    await createResendEmailSender(settings, stub.transport).send(message);

    expect(stub.requests[0]?.json).toEqual({
      from: TEST_FROM_ADDRESS,
      to: [TO],
      subject: message.subject,
      text: message.text,
      reply_to: TEST_CONTACT.email,
    });
    // No HTML part, no second recipient of any kind, no tracking and nothing scheduled.
    expect(Object.keys(stub.requests[0]?.json as object).sort()).toEqual([
      'from',
      'reply_to',
      'subject',
      'text',
      'to',
    ]);
    expect((stub.requests[0]?.json as { text: string }).text).toContain(CODE);
  });

  it.each([
    'asha@example.com,ravi@example.com',
    'asha@example.com;ravi@example.com',
    'Asha Rao <asha@example.com>',
    'asha@example.com\r\nBcc: ravi@example.com',
    ' asha@example.com',
    'Asha@Example.com',
    'nothing like one',
    '',
  ])('is not made at all for a recipient that is not one normalised address: %j', async (to) => {
    const sender = createResendEmailSender(settings, stub.transport);
    const error = await failureOf(sender.send({ ...message, to }));

    expect(error).toBeInstanceOf(EmailRecipientError);
    expect(stub.requests).toHaveLength(0);
    // The error does not repeat what it refused.
    if (to !== '') expect(everythingIn(error)).not.toContain(to);
    expect(everythingIn(error)).not.toContain('ravi');
  });
});

describe('a send that the delivery service accepts', () => {
  it('resolves, after one request', async () => {
    await expect(
      createResendEmailSender(settings, stub.transport).send(message),
    ).resolves.toBeUndefined();
    expect(stub.requests).toHaveLength(1);
  });
});

describe('a send that fails', () => {
  it.each([
    [400, 'validation_error', 'refused'],
    [401, 'missing_api_key', 'refused'],
    [403, 'validation_error', 'refused'],
    [422, 'missing_required_field', 'refused'],
    [500, 'application_error', 'refused'],
    [503, 'service_unavailable', 'refused'],
    [429, 'daily_quota_exceeded', 'quota_exhausted'],
    [429, 'monthly_quota_exceeded', 'quota_exhausted'],
    [429, 'rate_limit_exceeded', 'quota_exhausted'],
  ] as const)(
    'when the service answers %i %s, fails as "%s", and is not tried again',
    async (status, name, kind) => {
      stub.answer({ kind: 'refuse', status, name });
      const error = await failureOf(
        createResendEmailSender(settings, stub.transport).send(message),
      );

      expect(error).toBeInstanceOf(EmailDeliveryError);
      expect(error).toMatchObject({ name: 'EmailDeliveryError', kind, code: `email_${kind}` });
      expect(stub.requests).toHaveLength(1);
    },
  );

  it('when the service does not answer in the time allowed, fails as "timeout" and gives up the connection', async () => {
    stub.answer({ kind: 'hang' });
    const abandonedBefore = stub.abandoned();
    const limit = AbortSignal.timeout(100);
    const startedAt = performance.now();
    const error = await failureOf(
      createResendEmailSender(settings, stub.transport).send(message, limit),
    );

    expect(error).toMatchObject({ name: 'EmailDeliveryError', kind: 'timeout' });
    expect(performance.now() - startedAt).toBeLessThan(5000);
    expect(stub.requests).toHaveLength(1);
    await expect.poll(() => stub.abandoned()).toBe(abandonedBefore + 1);
  });

  it('allows 20 seconds when it is given no limit of its own', () => {
    expect(EMAIL_SEND_TIMEOUT_MS).toBe(20_000);
  });

  it('when the service cannot be reached, fails as "network"', async () => {
    // A port where nothing listens.
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const { port } = closed.address() as AddressInfo;
    await new Promise<void>((resolve) => closed.close(() => resolve()));

    const sender = createResendEmailSender(settings, (_input, init) =>
      fetch(`http://127.0.0.1:${port}/emails`, init),
    );
    expect(await failureOf(sender.send(message))).toMatchObject({
      name: 'EmailDeliveryError',
      kind: 'network',
    });
  });

  it('when the service answers with a redirect, does not follow it: the credential and the email go nowhere else', async () => {
    const elsewhere = await startResendStub();
    try {
      stub.answer({ kind: 'redirect', location: `${elsewhere.url}/emails` });
      const error = await failureOf(
        createResendEmailSender(settings, stub.transport).send(message),
      );

      expect(error).toMatchObject({ name: 'EmailDeliveryError', kind: 'network' });
      expect(stub.requests).toHaveLength(1);
      expect(elsewhere.requests).toHaveLength(0);
    } finally {
      await elsewhere.close();
    }
  });

  it('names every kind of failure the design lists, and no other', () => {
    expect([...emailFailureKinds].sort()).toEqual([
      'network',
      'quota_exhausted',
      'refused',
      'timeout',
    ]);
  });

  it('carries the kind and nothing else: not the answer, the address, the code or the credential', async () => {
    const failures: unknown[] = [];
    const sender = createResendEmailSender(settings, stub.transport);
    stub.answer({ kind: 'refuse', status: 422, name: 'validation_error' });
    failures.push(await failureOf(sender.send(message)));
    stub.answer({ kind: 'refuse', status: 429, name: 'daily_quota_exceeded' });
    failures.push(await failureOf(sender.send(message)));
    stub.answer({ kind: 'hang' });
    failures.push(await failureOf(sender.send(message, AbortSignal.timeout(50))));
    stub.answer({ kind: 'redirect', location: 'http://127.0.0.1:1/emails' });
    failures.push(await failureOf(sender.send(message)));

    expect(failures.map((failure) => (failure as EmailDeliveryError).kind)).toEqual([
      'refused',
      'quota_exhausted',
      'timeout',
      'network',
    ]);
    for (const failure of failures) {
      const text = everythingIn(failure);
      for (const secret of [
        VENDOR_ANSWER_MARKER,
        TO,
        'sendertest',
        CODE,
        TEST_SENDING_CREDENTIAL,
        'daily_quota_exceeded',
        'validation_error',
      ]) {
        expect(text, `the error holds ${secret}`).not.toContain(secret);
      }
      expect((failure as Error).cause).toBeUndefined();
      expect(Object.keys(failure as object).sort()).toEqual(['code', 'kind', 'name']);
    }
  });
});

describe('where the real sender sends', () => {
  afterEach(() => vi.unstubAllGlobals());

  const resendEnvironment = {
    ...serviceEnvironment,
    DATABASE_URL: 'postgres://app:not-a-real-password@db.example.test:5432/app',
    EMAIL_SENDER: 'resend',
    RESEND_API_KEY: TEST_SENDING_CREDENTIAL,
    EMAIL_FROM: TEST_FROM_ADDRESS,
    TRUSTED_PROXY_HEADER: 'X-Caller-Address',
  };

  it('cannot be changed by any setting: the sender the service builds from its configuration asks for the one address', async () => {
    const asked: Array<{ input: unknown; init: RequestInit | undefined }> = [];
    vi.stubGlobal('fetch', (input: unknown, init?: RequestInit) => {
      asked.push({ input, init });
      return Promise.resolve(new Response('{}', { status: 200 }));
    });

    // Every name a person might try, pointing at the stub.
    const decoys = Object.fromEntries(
      [
        'RESEND_API_URL',
        'RESEND_BASE_URL',
        'RESEND_URL',
        'RESEND_HOST',
        'RESEND_ENDPOINT',
        'EMAIL_API_URL',
        'EMAIL_BASE_URL',
        'EMAIL_SENDER_URL',
        'EMAIL_HOST',
        'EMAIL_ENDPOINT',
        'SMTP_HOST',
      ].map((name) => [name, `${stub.url}/emails`]),
    );
    const configuration = loadConfiguration({ ...resendEnvironment, ...decoys });
    await createConfiguredEmailSender(configuration).send(message);

    expect(asked).toHaveLength(1);
    expect(asked[0]?.input).toBe('https://api.resend.com/emails');
    expect(asked[0]?.init).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(stub.requests).toHaveLength(0);
  });

  it('is fixed in the configuration too: the real sender has a credential and a sending address, and no address to send to', () => {
    const configuration = loadConfiguration(resendEnvironment);
    expect(configuration.emailSender).toBe('resend');
    expect(configuration.resend).toEqual({
      apiKey: TEST_SENDING_CREDENTIAL,
      from: TEST_FROM_ADDRESS,
    });
    // Nothing in the whole configuration is an address of the delivery service.
    expect(JSON.stringify(configuration)).not.toMatch(/resend\.com/);
  });

  it('takes replies to the contact address of the configuration', async () => {
    const bodies: string[] = [];
    vi.stubGlobal('fetch', (_input: unknown, init?: RequestInit) => {
      bodies.push(init?.body as string);
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    await createConfiguredEmailSender(loadConfiguration(resendEnvironment)).send(message);

    expect(JSON.parse(bodies[0] ?? '{}')).toMatchObject({
      from: TEST_FROM_ADDRESS,
      reply_to: serviceEnvironment.CONTACT_EMAIL,
      to: [TO],
    });
  });

  it('is nowhere with the development sender, which makes no request', async () => {
    const asked: unknown[] = [];
    vi.stubGlobal('fetch', (input: unknown) => {
      asked.push(input);
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    const written: unknown[] = [];
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      written.push(chunk);
      return true;
    });
    try {
      const configuration = loadConfiguration({
        ...serviceEnvironment,
        DATABASE_URL: resendEnvironment.DATABASE_URL,
      });
      expect(configuration.resend).toBeNull();
      await createConfiguredEmailSender(configuration).send(message);
    } finally {
      write.mockRestore();
    }
    expect(asked).toEqual([]);
    expect(written.join('')).toContain('"event":"development_email"');
  });
});

describe('the service sending through the real sender', () => {
  const { db } = fileTestDatabase();
  beforeAll(() => migrateTestSchema());
  beforeEach(() =>
    db.execute(
      sql`truncate table sign_in_code, rate_limit, session, agreement, invitation, account_event, closed_account, member cascade`,
    ),
  );

  const storedCodes = async () =>
    Number(
      (await db.execute<{ count: string }>(sql`select count(*) as count from sign_in_code`)).rows[0]
        ?.count,
    );

  function appWithRealSender(emailSendTimeoutMs?: number) {
    return createTestApp({
      emailSender: createResendEmailSender(settings, stub.transport),
      ...(emailSendTimeoutMs === undefined ? {} : { emailSendTimeoutMs }),
    });
  }

  it('hands a requested code to the delivery service for that address, and the code works', async () => {
    const testApp = appWithRealSender();
    const email = newEmail();
    const response = await requestCode(testApp, signUpRequest(email, await invite(testApp)));

    expect(response.status).toBe(202);
    expect(stub.requests).toHaveLength(1);
    expect(stub.requests[0]?.json).toMatchObject({
      from: TEST_FROM_ADDRESS,
      to: [email],
      reply_to: TEST_CONTACT.email,
    });
    const signedIn = await call(testApp, 'verifySignInCode', {
      body: { email, code: codeHandedOver(stub, email) },
    });
    expect(signedIn.status).toBe(200);
  });

  it.each([
    [
      'refuses the email',
      { kind: 'refuse', status: 403, name: 'validation_error' },
      'email_refused',
    ],
    [
      'has no allowance left',
      { kind: 'refuse', status: 429, name: 'daily_quota_exceeded' },
      'email_quota_exhausted',
    ],
    ['does not answer in time', { kind: 'hang' }, 'email_timeout'],
  ] as const)(
    'when the delivery service %s: the same answer, no usable code, and a log line with the kind of failure and nothing about the person',
    async (_name, answer, reason) => {
      const testApp = appWithRealSender(150);
      const email = `asha.sendertest.${reason.replace(/_/g, '-')}@example.com`;
      const invitation = await invite(testApp);
      stub.answer({ kind: 'accept' });
      const accepted = await requestCode(testApp, signUpRequest(email, invitation));
      const acceptedText = await accepted.text();
      const sentCode = codeHandedOver(stub, email);
      testApp.logLines.length = 0;

      stub.answer(answer);
      const response = await requestCode(testApp, signUpRequest(email, invitation));

      // The person sees what they always see.
      expect(response.status).toBe(accepted.status);
      expect(await response.text()).toBe(acceptedText);
      // No usable code exists: the new one was removed, and it had replaced the old one.
      expect(await storedCodes()).toBe(0);
      const refused = await call(testApp, 'verifySignInCode', { body: { email, code: sentCode } });
      expect(refused.status).toBe(400);
      // Tried once.
      expect(stub.requests).toHaveLength(2);

      const failures = testApp
        .logEntries()
        .filter((entry) => entry.event === 'background_task_failed');
      expect(failures).toHaveLength(1);
      expect(failures[0]).toMatchObject({ task: 'send_sign_in_code', reason });
      expect(Object.keys(failures[0] ?? {}).sort()).toEqual([
        'errorName',
        'event',
        'level',
        'reason',
        'requestId',
        'task',
        'time',
      ]);
      for (const line of testApp.logLines) {
        for (const secret of [
          email,
          'sendertest',
          '@',
          TEST_SENDING_CREDENTIAL,
          VENDOR_ANSWER_MARKER,
          'daily_quota_exceeded',
          'validation_error',
          sentCode,
        ]) {
          expect(line, `a log line holds ${secret}`).not.toContain(secret);
        }
      }

      // Once the delivery service is back, a new code is handed over and works.
      stub.answer({ kind: 'accept' });
      expect((await requestCode(testApp, signUpRequest(email, invitation))).status).toBe(202);
      const signedIn = await call(testApp, 'verifySignInCode', {
        body: { email, code: codeHandedOver(stub, email) },
      });
      expect(signedIn.status).toBe(200);
    },
  );

  it('gives up the connection when the time allowed is over, so nothing arrives late', async () => {
    const testApp = appWithRealSender(100);
    stub.answer({ kind: 'hang' });
    const abandonedBefore = stub.abandoned();
    const email = newEmail();

    await requestCode(testApp, signUpRequest(email, await invite(testApp)));

    await expect.poll(() => stub.abandoned()).toBe(abandonedBefore + 1);
    expect(await storedCodes()).toBe(0);
  });

  it('leaves members who are already signed in untouched while no email can be sent', async () => {
    const testApp = appWithRealSender();
    const email = newEmail();
    await requestCode(testApp, signUpRequest(email, await invite(testApp)));
    const signedIn = await call(testApp, 'verifySignInCode', {
      body: { email, code: codeHandedOver(stub, email) },
    });
    const cookie = /^__Host-session=([^;]*)/.exec(signedIn.headers.getSetCookie()[0] ?? '')?.[1];
    const asMember = { client: { Cookie: `__Host-session=${cookie ?? ''}` } };

    stub.answer({ kind: 'refuse', status: 429, name: 'daily_quota_exceeded' });
    await requestCode(testApp, { email });

    const account = await call(testApp, 'account', {
      client: {
        'X-Client-Platform': 'web',
        'X-Client-Version': '1.0.0',
        Origin: 'https://member.example.test',
        ...asMember.client,
      },
    });
    expect(account.status).toBe(200);
  });
});
