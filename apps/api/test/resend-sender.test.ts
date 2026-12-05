import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';

import { en, PRODUCT_NAME_MAX_LENGTH, productNameProblem } from '@app/i18n';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfiguration } from '../src/modules/configuration/index.ts';
import type { EmailMessage } from '../src/modules/sign-in/index.ts';
import {
  createConfiguredEmailSender,
  createEmailWording,
  createResendEmailSender,
  EMAIL_SEND_TIMEOUT_MS,
  EmailDeliveryError,
  emailAnswerClasses,
  emailFailureKinds,
  EmailRecipientError,
  EmailSenderLineError,
  RESEND_SEND_URL,
  senderLine,
} from '../src/modules/sign-in/index.ts';
import { createTestApp, TEST_CONTACT } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema } from './support/database.ts';
import { serviceEnvironment } from './support/environment.ts';
import { call, invite, newEmail, requestCode, signUpRequest } from './support/flows.ts';
import { freePort, runNode, startService } from './support/process.ts';
import type { ResendStub } from './support/resend-stub.ts';
import {
  codeHandedOver,
  startResendStub,
  TEST_FROM_ADDRESS,
  TEST_FROM_NAME,
  TEST_SENDING_CREDENTIAL,
  VENDOR_ANSWER_MARKER,
} from './support/resend-stub.ts';

// The sender that hands email to the delivery service, against a stubbed
// server: a real HTTP server on this machine. Scenarios from
// specs/email-delivery: "Code handed over", "One recipient only", "Delivery
// service down", "Allowance used up" and "Trying again". And design decision
// 11 of deploy-invite-only-pilot: the name the deployment gives in
// PRODUCT_NAME is the sender's name and the name in the text.

const TO = 'asha.sendertest@example.com';
const CODE = '048213';
const settings = {
  apiKey: TEST_SENDING_CREDENTIAL,
  fromName: TEST_FROM_NAME,
  from: TEST_FROM_ADDRESS,
  replyTo: TEST_CONTACT.email,
};
/** The "from" line a sender built from `settings` gives. */
const TEST_FROM_LINE = 'Example Name <signin@example.com>';
/**
 * The "from" line of the running service: the name its deployment gives in
 * `PRODUCT_NAME`, then `EMAIL_FROM`. The tests give it `TEST_FROM_NAME`.
 */
const SERVICE_FROM_LINE = `${TEST_FROM_NAME} <${TEST_FROM_ADDRESS}>`;
const message: EmailMessage = createEmailWording(TEST_FROM_NAME).signInEmail(
  TO,
  CODE,
  TEST_CONTACT,
);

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

  it('carries an idempotency key only when the message has one: a notice, never a code', async () => {
    await createResendEmailSender(settings, stub.transport).send(message);
    expect(stub.requests[0]?.headers['idempotency-key']).toBeUndefined();

    const key = 'a'.repeat(64);
    await createResendEmailSender(settings, stub.transport).send({
      ...message,
      idempotencyKey: key,
    });
    expect(stub.requests[1]?.headers['idempotency-key']).toBe(key);
    // Not in the body: the delivery service reads it from the header alone.
    expect(JSON.stringify(stub.requests[1]?.json)).not.toContain(key);
  });

  it('gives the recipient as a list of exactly one address: the one the code was requested for', async () => {
    await createResendEmailSender(settings, stub.transport).send(message);

    const body = stub.requests[0]?.json as { to: unknown };
    expect(body.to).toEqual([TO]);
    expect(Array.isArray(body.to)).toBe(true);
  });

  it('is plain text from the sender’s name and address, with replies directed to the contact address, and nothing more', async () => {
    await createResendEmailSender(settings, stub.transport).send(message);

    expect(stub.requests[0]?.json).toEqual({
      from: TEST_FROM_LINE,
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
  // The kind is what sign-in acts on and logs, and stays as it was for every
  // answer. The class of the answer is what a notice acts on: after a 409 or
  // a 5xx the email may have been accepted all the same (a 409 is what the
  // service answers to a key it is still working on or has seen), so a
  // notice counts it as not known, where a 4xx it counts as not sent.
  it.each([
    [400, 'validation_error', 'refused', 'client_error'],
    [401, 'missing_api_key', 'refused', 'client_error'],
    [403, 'validation_error', 'refused', 'client_error'],
    [422, 'missing_required_field', 'refused', 'client_error'],
    [409, 'invalid_idempotent_request', 'refused', 'conflict'],
    [409, 'concurrent_idempotent_requests', 'refused', 'conflict'],
    [500, 'application_error', 'refused', 'server_error'],
    [503, 'service_unavailable', 'refused', 'server_error'],
    [429, 'daily_quota_exceeded', 'quota_exhausted', 'rate_limited'],
    [429, 'monthly_quota_exceeded', 'quota_exhausted', 'rate_limited'],
    [429, 'rate_limit_exceeded', 'quota_exhausted', 'rate_limited'],
  ] as const)(
    'when the service answers %i %s, fails as "%s" with an answer of class "%s", and is not tried again',
    async (status, name, kind, answered) => {
      stub.answer({ kind: 'refuse', status, name });
      const error = await failureOf(
        createResendEmailSender(settings, stub.transport).send(message),
      );

      expect(error).toBeInstanceOf(EmailDeliveryError);
      expect(error).toMatchObject({
        name: 'EmailDeliveryError',
        kind,
        code: `email_${kind}`,
        answered,
      });
      expect(stub.requests).toHaveLength(1);
    },
  );

  it('names every class of answer, and none where there was no answer', async () => {
    expect([...emailAnswerClasses].sort()).toEqual([
      'client_error',
      'conflict',
      'rate_limited',
      'server_error',
    ]);
    stub.answer({ kind: 'hang' });
    const error = await failureOf(
      createResendEmailSender(settings, stub.transport).send(message, AbortSignal.timeout(50)),
    );
    expect(error).toMatchObject({ kind: 'timeout', answered: null });
  });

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

  it('carries the kind and the class of the answer and nothing else: not the answer, the address, the code or the credential', async () => {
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
      // The class of the status answered, when there was one: never the answer itself.
      expect(Object.keys(failure as object).sort()).toEqual(['answered', 'code', 'kind', 'name']);
      expect([null, ...emailAnswerClasses]).toContain((failure as EmailDeliveryError).answered);
    }
  });
});

describe('where the real sender sends', () => {
  afterEach(() => vi.unstubAllGlobals());

  const resendEnvironment = {
    ...serviceEnvironment,
    DATABASE_URL: 'postgres://app:not-a-real-password@db.example.test:5432/app?sslmode=verify-full',
    EMAIL_SENDER: 'resend',
    RESEND_API_KEY: TEST_SENDING_CREDENTIAL,
    EMAIL_FROM: TEST_FROM_ADDRESS,
    PRODUCT_NAME: TEST_FROM_NAME,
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
      from: SERVICE_FROM_LINE,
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

describe('the name email is sent under', () => {
  afterEach(() => vi.unstubAllGlobals());

  const resendEnvironment = {
    ...serviceEnvironment,
    DATABASE_URL: 'postgres://app:not-a-real-password@db.example.test:5432/app?sslmode=verify-full',
    EMAIL_SENDER: 'resend',
    RESEND_API_KEY: TEST_SENDING_CREDENTIAL,
    EMAIL_FROM: TEST_FROM_ADDRESS,
    PRODUCT_NAME: TEST_FROM_NAME,
    TRUSTED_PROXY_HEADER: 'X-Caller-Address',
  };
  const ADDRESS = TEST_FROM_ADDRESS;

  /** The "from" value of the one request a sender makes. */
  async function fromSentBy(sender: { send: (email: EmailMessage) => Promise<void> }) {
    await sender.send(message);
    expect(stub.requests).toHaveLength(1);
    return (stub.requests[0]?.json as { from: unknown }).from;
  }

  it('is the name the deployment gives in PRODUCT_NAME, followed by the sending address in angle brackets', async () => {
    const bodies: string[] = [];
    vi.stubGlobal('fetch', (_input: unknown, init?: RequestInit) => {
      bodies.push(init?.body as string);
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    const configuration = loadConfiguration(resendEnvironment);
    await createConfiguredEmailSender(configuration).send(message);

    const { from } = JSON.parse(bodies[0] ?? '{}') as { from: string };
    expect(from).toBe('Example Name <signin@example.com>');
    expect(from).toBe(SERVICE_FROM_LINE);
    // The name is the one the emails use in their text, by the same lookup,
    // from the same value of the configuration.
    expect(configuration.productName).toBe('Example Name');
    const wording = createEmailWording(configuration.productName);
    expect(wording.senderName).toBe('Example Name');
    const text = wording.signInEmail(TO, CODE, TEST_CONTACT).text;
    expect(text).toContain(' Example Name ');
    // The catalogue's own name, a codename, is in neither.
    expect(`${from} ${text}`.toLowerCase()).not.toContain(en['product.name'].toLowerCase());
    // EMAIL_FROM itself is still the bare address.
    expect(configuration.resend?.from).toBe('signin@example.com');
  });

  it('can be written there as it is: the catalogue’s current name needs no quoting', () => {
    expect(en['product.name']).toMatch(/^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/);
    expect(() => senderLine(en['product.name'], ADDRESS)).not.toThrow();
  });

  it('is that one setting: no other variable changes it, and a name around EMAIL_FROM is still refused', async () => {
    const bodies: string[] = [];
    vi.stubGlobal('fetch', (_input: unknown, init?: RequestInit) => {
      bodies.push(init?.body as string);
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    const decoys = Object.fromEntries(
      [
        'EMAIL_FROM_NAME',
        'EMAIL_SENDER_NAME',
        'RESEND_FROM_NAME',
        'SENDER_NAME',
        'APP_NAME',
        'EXPO_PUBLIC_PRODUCT_NAME',
      ].map((name) => [name, 'Someone Else']),
    );
    await createConfiguredEmailSender(loadConfiguration({ ...resendEnvironment, ...decoys })).send(
      message,
    );
    expect((JSON.parse(bodies[0] ?? '{}') as { from: string }).from).toBe(SERVICE_FROM_LINE);

    expect(() =>
      loadConfiguration({ ...resendEnvironment, EMAIL_FROM: 'Someone Else <signin@example.com>' }),
    ).toThrow(/EMAIL_FROM/);
  });

  it('is the message catalogue’s own name where no deployment gave one: with the development sender, which has no "from" line', () => {
    const configuration = loadConfiguration({
      ...serviceEnvironment,
      DATABASE_URL: resendEnvironment.DATABASE_URL,
    });
    expect(configuration.productName).toBeNull();
    expect(createEmailWording(configuration.productName).senderName).toBe(en['product.name']);
  });

  it.each([
    'Example',
    'Example Name',
    'EXAMPLE',
    'Example 2',
    'A',
    '7',
    'One Two Three',
    'Example-Name',
    'One-Two Three',
  ])(
    'is written before the address without quoting when it is letters and digits in words joined by single spaces or single hyphens: %j',
    async (name) => {
      expect(senderLine(name, ADDRESS)).toBe(`${name} <signin@example.com>`);
      const sender = createResendEmailSender({ ...settings, fromName: name }, stub.transport);
      expect(await fromSentBy(sender)).toBe(`${name} <signin@example.com>`);
    },
  );

  // Anything else is refused, not quoted: the delivery service takes the
  // line apart again, and how it reads a quoted name cannot be checked here.
  const refusedNames: ReadonlyArray<readonly [string, string]> = [
    ['a comma', 'Example, Name'],
    ['a comma and a second address', 'Example, mallory@example.net'],
    ['a quotation mark', 'Example "Name"'],
    ['a quotation mark that closes one', 'Example" <mallory@example.net>'],
    ['a line feed', 'Example\nName'],
    ['a line break and a header', 'Example\r\nBcc: mallory@example.net'],
    ['a carriage return', 'Example\rName'],
    ['an opening angle bracket', 'Example <mallory@example.net'],
    ['an address of its own in angle brackets', 'Example <mallory@example.net>'],
    ['a closing angle bracket', 'Example> Name'],
    ['a backslash', 'Example\\Name'],
    ['a semicolon', 'Example; Name'],
    ['a colon', 'Example: Name'],
    ['brackets', 'Example (Name)'],
    ['square brackets', 'Example [Name]'],
    ['an at sign', 'Example@Name'],
    ['a full stop', 'Example.Name'],
    ['two hyphens together', 'Example--Name'],
    ['a hyphen in front', '-Example'],
    ['a hyphen at the end', 'Example-'],
    ['a space beside a hyphen', 'Example - Name'],
    ['an apostrophe', 'Example’s'],
    ['a plain apostrophe', "Example's"],
    ['an ampersand', 'Example & Name'],
    ['an underscore', 'Example_Name'],
    ['a tab', 'Example\tName'],
    ['a zero byte', 'Example\u0000Name'],
    ['a line separator', 'Example\u2028Name'],
    ['a no-break space', 'Example\u00a0Name'],
    ['two spaces together', 'Example  Name'],
    ['a space in front', ' Example'],
    ['a space at the end', 'Example '],
    ['an accented letter', 'Exämple'],
    ['letters of another script', 'उदाहरण'],
    ['an encoded word', '=?UTF-8?B?RXhhbXBsZQ==?='],
    ['nothing in it', ''],
    ['only a space', ' '],
  ];

  it.each(refusedNames)(
    'is refused with %s, and then there is no sender and no request',
    async (_what, name) => {
      let thrown: unknown;
      try {
        senderLine(name, ADDRESS);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(EmailSenderLineError);
      expect(thrown).toMatchObject({ name: 'EmailSenderLineError', part: 'name' });

      // The sender is not built at all, so nothing can be sent under such a name.
      let sender: unknown;
      expect(() => {
        sender = createResendEmailSender({ ...settings, fromName: name }, stub.transport);
      }).toThrow(EmailSenderLineError);
      expect(sender).toBeUndefined();
      await new Promise((resolve) => setImmediate(resolve));
      expect(stub.requests).toHaveLength(0);

      // The error repeats neither the name nor the address.
      const text = everythingIn(thrown);
      if (name.trim() !== '') expect(text).not.toContain(name);
      for (const part of ['mallory', 'Exämple', 'उदाहरण', ADDRESS, 'signin@']) {
        expect(text, `the error holds ${part}`).not.toContain(part);
      }
      expect(Object.keys(thrown as object).sort()).toEqual(['name', 'part']);
    },
  );

  // The build of a deployment and the configuration of the service judge a
  // name by the wording package's rule. Whatever that rule lets through, the
  // "from" line must be able to carry, or a deployment would be built and
  // then refuse to start.
  it('accepts every name the rule for PRODUCT_NAME accepts, and nothing that rule refuses for its characters', () => {
    const tried = [
      ...refusedNames.map(([, name]) => name),
      'Example',
      'Example Name',
      'Example-Name',
      'A-1 B-2',
      'A'.repeat(PRODUCT_NAME_MAX_LENGTH),
      en['product.name'],
    ];
    for (const name of tried) {
      const accepted = (() => {
        try {
          senderLine(name, ADDRESS);
          return true;
        } catch {
          return false;
        }
      })();
      expect(accepted, JSON.stringify(name)).toBe(productNameProblem(name) !== 'characters');
    }
  });

  it('covers the four the design names: a comma, a quotation mark, a line break and an angle bracket', () => {
    const tried = refusedNames.map(([, name]) => name).join('|');
    for (const character of [',', '"', '\n', '\r', '<', '>']) expect(tried).toContain(character);
  });

  it.each([
    ['a name around it', 'Example Name <signin@example.com>'],
    ['two addresses', 'signin@example.com,mallory@example.net'],
    ['a closing angle bracket', 'signin@example.com>'],
    ['angle brackets of its own', '<signin@example.com>'],
    ['a line break and a header', 'signin@example.com\r\nBcc: mallory@example.net'],
    ['a space in front', ' signin@example.com'],
    ['capital letters, which is not how the configuration hands it over', 'SignIn@Example.com'],
    ['no domain', 'signin'],
    ['nothing in it', ''],
  ])('is not put before an address that is not one plain address: %s', (_what, address) => {
    let thrown: unknown;
    try {
      createResendEmailSender({ ...settings, from: address }, stub.transport);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(EmailSenderLineError);
    expect(thrown).toMatchObject({ part: 'address' });
    const text = everythingIn(thrown);
    if (address !== '') expect(text).not.toContain(address);
    for (const part of ['mallory', 'signin', 'SignIn', 'example.com', 'Example.com', 'Bcc']) {
      expect(text, `the error holds ${part}`).not.toContain(part);
    }
  });

  it('gives a line with one address in it, which is the sending address, whatever name is accepted', () => {
    for (const name of ['Example', 'Example Name', 'A 1 B 2', 'A-1 B-2', en['product.name']]) {
      const line = senderLine(name, ADDRESS);
      expect(line.match(/[<>]/g)).toEqual(['<', '>']);
      expect(line.match(/@/g)).toHaveLength(1);
      expect(line).not.toMatch(/[",;:\\\r\n\t]/);
      expect(/^([^<]*) <([^<>]*)>$/.exec(line)?.slice(1)).toEqual([name, ADDRESS]);
    }
  });

  describe('in the running service', () => {
    const withName = (name: string | undefined, port: number) => {
      const { PRODUCT_NAME: _given, ...rest } = resendEnvironment;
      return {
        ...rest,
        // Nothing listens there: the name is judged before the database is used.
        DATABASE_URL: 'postgres://app:unused@127.0.0.1:9/unused?sslmode=verify-full',
        ...(name === undefined ? {} : { PRODUCT_NAME: name }),
        HOST: '127.0.0.1',
        PORT: String(port),
      };
    };

    /** Starts the real service, which must stop before it listens, and returns all it printed. */
    async function refusedStart(name: string | undefined) {
      const port = await freePort();
      const finished = await runNode('src/main.ts', withName(name, port), [], {
        killAfterMs: 20_000,
      });
      expect(finished.exitCode).toBe(1);
      expect(finished.stdout).not.toContain('listening');
      expect(finished.stderr).toContain('The API cannot start.');
      await expect(fetch(`http://127.0.0.1:${port}/v1/health`)).rejects.toThrow();
      return finished.stdout + finished.stderr;
    }

    it('without a name, with a real sender, stops the service before it listens, naming the setting', async () => {
      const printed = await refusedStart(undefined);
      expect(printed).toContain(
        '- PRODUCT_NAME is required when EMAIL_SENDER is not "development"',
      );
      expect(printed).toContain('the name in the message catalogue is a codename');
      for (const part of [TEST_FROM_ADDRESS, TEST_SENDING_CREDENTIAL]) {
        expect(printed, `the output holds ${part}`).not.toContain(part);
      }
      expect(printed).not.toMatch(new RegExp(`\\b${en['product.name']}\\b`, 'i'));
    });

    it.each([
      ['as it is written there', en['product.name']],
      ['in small letters', en['product.name'].toLowerCase()],
      ['in capital letters', en['product.name'].toUpperCase()],
      ['as one of the words', `${en['product.name']} Club`],
    ])(
      'with the catalogue’s own name, a codename, %s, stops the service before it listens, naming the setting and not the name',
      async (_how, name) => {
        const printed = await refusedStart(name);
        expect(printed).toContain('- PRODUCT_NAME must not be, or contain as a word, the name');
        // Looked for as a word of its own.
        expect(printed).not.toMatch(new RegExp(`\\b${en['product.name']}\\b`, 'i'));
        expect(printed).not.toContain('Club');
      },
    );

    it.each([
      ['a comma', 'Example, Name'],
      ['a quotation mark', 'Example "Name"'],
      ['a line break and a header', 'Example\r\nBcc: mallory@example.net'],
      ['an angle bracket', 'Example <mallory@example.net>'],
      ['more than 30 characters', 'Example Name That Goes On And On'],
    ])(
      'with a name that could not be written before an address, with %s, stops the service before it listens, without repeating the name or the address',
      async (_what, name) => {
        const printed = await refusedStart(name);
        expect(printed).toContain(
          '- PRODUCT_NAME may hold only unaccented letters and digits, in words joined by single spaces or single hyphens, and at most 30 characters',
        );
        for (const part of [
          name,
          'mallory',
          'Example',
          TEST_FROM_ADDRESS,
          TEST_SENDING_CREDENTIAL,
        ]) {
          expect(printed, `the output holds ${part}`).not.toContain(part);
        }
      },
    );

    it.each(['Example Name', 'Example-Name 2'])(
      'with a plain name, %j, starts, so it is the name and nothing else that stops it',
      async (name) => {
        const { PORT: _port, HOST: _host, ...environment } = withName(name, 0);
        const service = await startService(environment);
        let finished;
        try {
          expect((await fetch(`${service.baseUrl}/v1/health`)).status).toBe(200);
        } finally {
          finished = await service.stop();
        }
        expect(finished.exitCode).toBe(0);
        const printed = finished.stdout + finished.stderr;
        expect(printed).not.toContain(TEST_FROM_ADDRESS);
        // The name is a setting like the others: the service never prints it.
        expect(printed).not.toContain(name);
      },
    );
  });

  it('has a default, the catalogue’s own name, that is written out nowhere in the service, its tests or its settings: only the catalogue holds it', () => {
    const apiRoot = new URL('../', import.meta.url);
    const files = ['src', 'test', 'scripts']
      .flatMap((folder) =>
        readdirSync(new URL(`${folder}/`, apiRoot), { recursive: true, encoding: 'utf8' }).map(
          (file) => `${folder}/${file}`,
        ),
      )
      .filter((file) => /\.(ts|mts|js|mjs|json)$/.test(file));
    files.push('README.md', '.env.example', 'package.json');
    expect(files.length).toBeGreaterThan(50);
    expect(files).toContain('src/modules/sign-in/sender.ts');

    // Looked for as code would hold it, so that a name which is also an
    // everyday word does not trip over a sentence: as a piece of text of its
    // own in quotation marks, and as the start of a "from" line.
    const name = en['product.name'];
    const asText = new RegExp(`(['"\`])${name}\\1`);
    const asSender = new RegExp(`${name} ?<[^<>\\s]*@`);
    expect(asText.test(`const name = '${name}';`)).toBe(true);
    expect(asSender.test(`${name} <signin@example.com>`)).toBe(true);
    for (const file of files) {
      const text = readFileSync(new URL(file, apiRoot), 'utf8');
      expect(asText.test(text), file).toBe(false);
      expect(asSender.test(text), file).toBe(false);
    }
  });
});

describe('the service sending through the real sender', () => {
  const { db } = fileTestDatabase();
  beforeAll(() => migrateTestSchema());
  beforeEach(() =>
    db.execute(
      sql`truncate table sign_in_code, rate_limit, code_failure, session, agreement, invitation, account_event, closed_account, member cascade`,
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
      from: TEST_FROM_LINE,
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
    [
      'answers that it is still working on the same email',
      { kind: 'refuse', status: 409, name: 'concurrent_idempotent_requests' },
      'email_refused',
    ],
    [
      'fails on its side',
      { kind: 'refuse', status: 503, name: 'service_unavailable' },
      'email_refused',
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
