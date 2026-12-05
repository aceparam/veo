import { errorResponseSchema, REQUEST_ID_HEADER } from '@app/contract';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { recordAccountEvent } from '../src/modules/account-events/index.ts';
import { findMemberByEmail, setMemberStatus } from '../src/modules/accounts/index.ts';
import { createDatabase } from '../src/modules/database/index.ts';
import { signInCodeHmac } from '../src/modules/secrets/index.ts';
import { storeCode } from '../src/modules/sign-in/index.ts';
import type { TestApp, TestAppOptions } from './support/app.ts';
import {
  createTestApp,
  CURRENT_AGREEMENTS,
  TEST_SIGN_IN_CODE_KEY,
  webClient,
} from './support/app.ts';
import { fileTestDatabase, migrateTestSchema, testDatabaseUrl } from './support/database.ts';
import {
  androidApp,
  call,
  codeIn,
  emailsTo,
  invite,
  latestCode,
  newEmail,
  requestCode,
  signUp,
  signUpRequest,
} from './support/flows.ts';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const { db } = fileTestDatabase();

// A second way into the same schema, which reports every statement it sends.
const statements: string[] = [];
const watched = createDatabase({
  url: testDatabaseUrl(),
  onStatement: (text) => statements.push(text),
});

beforeAll(() => migrateTestSchema());
afterAll(() => watched.close());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, code_failure, session, agreement, invitation, account_event, closed_account, member cascade`,
  ),
);

interface StoredCode {
  email: string;
  purpose: string;
  code_hmac: string;
  invitation_id: string | null;
  age_18_or_over_version: string | null;
  email_use_version: string | null;
  terms_version: string | null;
  attempts: number;
}

async function storedCodes(): Promise<StoredCode[]> {
  const result = await db.execute<StoredCode & Record<string, unknown>>(
    sql`select * from sign_in_code order by created_at`,
  );
  return result.rows;
}

async function count(table: string): Promise<number> {
  const result = await db.execute<{ count: string }>(
    sql`select count(*) as count from ${sql.identifier(table)}`,
  );
  return Number(result.rows[0]?.count);
}

/** A member whose account was suspended after they joined. */
async function suspendedMember(testApp: TestApp): Promise<string> {
  const person = await signUp(testApp);
  const member = await findMemberByEmail(db, person.email);
  await setMemberStatus(db, member?.id ?? '', 'suspended');
  return person.email;
}

/** The five kinds of request the route must not tell apart. */
const cases = {
  'a member': async (testApp: TestApp) => ({ email: (await signUp(testApp)).email }),
  'an invited newcomer': async (testApp: TestApp) =>
    signUpRequest(newEmail(), await invite(testApp)),
  'an address nobody knows': () => Promise.resolve({ email: newEmail() }),
  'a suspended member': async (testApp: TestApp) => ({ email: await suspendedMember(testApp) }),
  'a member with an invitation that is not valid': async (testApp: TestApp) =>
    signUpRequest((await signUp(testApp)).email, 'not-a-valid-invitation'),
  'a newcomer with an invitation that is not valid': () =>
    Promise.resolve(signUpRequest(newEmail(), 'not-a-valid-invitation')),
  'a suspended member with an invitation that is valid': async (testApp: TestApp) =>
    signUpRequest(await suspendedMember(testApp), await invite(testApp)),
} as const;
type CaseName = keyof typeof cases;
const caseNames = Object.keys(cases) as CaseName[];

/** Who is sent a code, and who is sent nothing. */
const sentACode: Record<CaseName, boolean> = {
  'a member': true,
  'an invited newcomer': true,
  'an address nobody knows': false,
  'a suspended member': false,
  'a member with an invitation that is not valid': true,
  'a newcomer with an invitation that is not valid': false,
  'a suspended member with an invitation that is valid': false,
};

/** Everything a client can see of an answer, apart from the identifier every request gets. */
async function visible(response: Response) {
  const headers = Object.fromEntries(response.headers);
  delete headers[REQUEST_ID_HEADER.toLowerCase()];
  return { status: response.status, headers, body: await response.text() };
}

describe('asking for a code', () => {
  it('gets the same answer for a member, an invited newcomer, an unknown address, a suspended member and an invalid invitation', async () => {
    const testApp = createTestApp();
    const answers = [];
    for (const name of caseNames) {
      const body = await cases[name](testApp);
      answers.push(await visible(await requestCode(testApp, body)));
    }

    expect(answers[0]).toEqual({
      status: 202,
      headers: expect.objectContaining({ 'cache-control': 'no-store' }) as unknown,
      body: '{}',
    });
    for (const answer of answers) expect(answer).toEqual(answers[0]);
  });

  it.each(caseNames)('is answered before anything is stored or sent, for %s', async (name) => {
    const testApp = createTestApp();
    const body = await cases[name](testApp);
    await db.execute(sql`truncate table sign_in_code`);
    const sentBefore = testApp.emails.sent.length;
    const membersBefore = await count('member');

    testApp.background.hold();
    const response = await call(testApp, 'requestSignInCode', { body });
    expect(response.status).toBe(202);

    // The answer is here, and the code is neither stored nor sent.
    expect(await storedCodes()).toEqual([]);
    expect(testApp.emails.sent).toHaveLength(sentBefore);

    testApp.background.release();
    await testApp.settle();

    expect(testApp.emails.sent).toHaveLength(sentBefore + (sentACode[name] ? 1 : 0));
    expect(await storedCodes()).toHaveLength(sentACode[name] ? 1 : 0);
    // Asking for a code never creates an account.
    expect(await count('member')).toBe(membersBefore);
  });

  it.each([
    'an address nobody knows',
    'a suspended member',
    'a newcomer with an invitation that is not valid',
    'a suspended member with an invitation that is valid',
  ] as const)('stores nothing and sends nothing for %s', async (name) => {
    const testApp = createTestApp();
    const body = await cases[name](testApp);
    await db.execute(sql`truncate table sign_in_code`);
    const sentBefore = testApp.emails.sent.length;

    expect((await requestCode(testApp, body)).status).toBe(202);

    expect(testApp.emails.sent).toHaveLength(sentBefore);
    const suspended = name.startsWith('a suspended member');
    // A suspended member has the one email that signed them up, from before.
    expect(emailsTo(testApp, body.email).length).toBe(suspended ? 1 : 0);
    expect(await storedCodes()).toEqual([]);
    // Nothing went wrong on the way: sending nothing is the decision, not a failure.
    expect(testApp.logEntries().map((entry) => entry.event)).not.toContain(
      'background_task_failed',
    );
    if (!suspended) {
      // No record of the address anywhere, beyond the keyed count of the limit.
      const everything = await db.execute<{ row: string }>(sql`
        select member::text as row from member
        union all select sign_in_code::text from sign_in_code
        union all select rate_limit::text from rate_limit
        union all select account_event::text from account_event`);
      expect(JSON.stringify(everything.rows)).not.toContain(body.email);
      expect(await count('rate_limit')).toBeGreaterThan(0);
    }
    expect(testApp.logLines.join('\n')).not.toContain(body.email);
  });

  it('does the same work before answering, whoever the address belongs to', async () => {
    async function statementsFor(name: CaseName): Promise<string[]> {
      const testApp = createTestApp({ db: watched.db });
      const body = await cases[name](testApp);
      testApp.background.hold();
      statements.length = 0;
      const response = await call(testApp, 'requestSignInCode', { body });
      const during = [...statements];
      expect(response.status).toBe(202);
      testApp.background.release();
      await testApp.settle();
      return during;
    }

    // Requests of the same shape: an address alone.
    const member = await statementsFor('a member');
    expect(await statementsFor('an address nobody knows')).toEqual(member);
    expect(await statementsFor('a suspended member')).toEqual(member);

    // Requests of the same shape: an address, an invitation and the agreements.
    const newcomer = await statementsFor('an invited newcomer');
    expect(await statementsFor('a member with an invitation that is not valid')).toEqual(newcomer);
    expect(await statementsFor('a newcomer with an invitation that is not valid')).toEqual(
      newcomer,
    );
    expect(await statementsFor('a suspended member with an invitation that is valid')).toEqual(
      newcomer,
    );

    // And that work is what the design says: two counts, the purge, the
    // member, and the invitation when one was sent. Nothing is written about
    // the code.
    const tables = (texts: string[]) =>
      texts.map((text) => {
        const verb = text.trim().split(/\s+/)[0]?.toLowerCase();
        const table = /(?:into|from|update)\s+"([a-z_]+)"/i.exec(text)?.[1];
        return `${verb} ${table}`;
      });
    expect(tables(member)).toEqual([
      'insert rate_limit',
      'insert rate_limit',
      'delete sign_in_code',
      'delete rate_limit',
      'delete code_failure',
      'delete session',
      'delete invitation',
      'delete account_event',
      'delete closed_account',
      'delete removed_profile',
      'select member',
    ]);
    expect(tables(newcomer)).toEqual([...tables(member), 'select invitation']);
  });

  it('stores the code only in a keyed form, under the purpose it was issued for', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await requestCode(testApp, { email: member.email });

    const code = latestCode(testApp, member.email);
    const [stored] = await storedCodes();
    expect(stored).toMatchObject({
      email: member.email,
      purpose: 'sign_in',
      invitation_id: null,
      age_18_or_over_version: null,
      email_use_version: null,
      terms_version: null,
      attempts: 0,
    });
    expect(stored?.code_hmac).toBe(
      signInCodeHmac(TEST_SIGN_IN_CODE_KEY, { purpose: 'sign_in', email: member.email, code }),
    );
    expect(JSON.stringify(stored)).not.toContain(code);
  });

  it('keeps the invitation and the agreements with a sign-up code, until the address is proved', async () => {
    const testApp = createTestApp();
    const email = newEmail();
    await requestCode(testApp, signUpRequest(email, await invite(testApp)));

    const [stored] = await storedCodes();
    expect(stored).toMatchObject({
      email,
      purpose: 'sign_up',
      age_18_or_over_version: CURRENT_AGREEMENTS.age18OrOver,
      email_use_version: CURRENT_AGREEMENTS.emailUse,
      terms_version: CURRENT_AGREEMENTS.terms,
    });
    expect(stored?.invitation_id).toMatch(/^[0-9a-f-]{36}$/);
    // Not an account yet, and the invitation is not used yet.
    expect(await count('member')).toBe(0);
    expect(await count('agreement')).toBe(0);
    const invitations = await db.execute(sql`select used_at from invitation`);
    expect(invitations.rows).toEqual([{ used_at: null }]);
  });

  it('sends a member who presents an invitation a code to sign in, and leaves the invitation unused', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const invitationCode = await invite(testApp);
    await requestCode(testApp, signUpRequest(member.email, invitationCode));

    expect((await storedCodes()).map((code) => code.purpose)).toEqual(['sign_in']);
    expect((await call(testApp, 'checkInvitation', { body: { invitationCode } })).status).toBe(200);
  });

  it('sends the one sign-in email for signing in and for signing up', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await requestCode(testApp, { email: member.email });
    const [signUpEmail, signInEmail] = emailsTo(testApp, member.email);

    expect(signUpEmail?.subject).toBe('Your sign-in code');
    expect(signInEmail?.subject).toBe('Your sign-in code');
    expect(signInEmail?.text.replace(codeIn(signInEmail), '')).toBe(
      signUpEmail?.text.replace(codeIn(signUpEmail), ''),
    );
  });

  it('treats an address typed with other capitals or spaces around it as the same address', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp, { email: 'asha.rao@example.com' });
    await db.execute(sql`truncate table sign_in_code`);

    const response = await requestCode(testApp, { email: '  Asha.Rao@Example.COM ' });
    expect(response.status).toBe(202);
    expect(emailsTo(testApp, member.email)).toHaveLength(2);
    expect((await storedCodes()).map((code) => code.email)).toEqual(['asha.rao@example.com']);
  });

  it('replaces the earlier code when it is asked again, so there is one per address', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await requestCode(testApp, { email: member.email });
    const [first] = await storedCodes();
    testApp.clock.advance(MINUTE);
    await requestCode(testApp, { email: member.email });

    const codes = await storedCodes();
    expect(codes).toHaveLength(1);
    expect(codes[0]?.code_hmac).not.toBe(first?.code_hmac);
  });

  it('works the same from an app that is not a browser', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp, { client: androidApp });
    const response = await requestCode(testApp, { email: member.email }, { client: androidApp });
    expect(response.status).toBe(202);
    expect(emailsTo(testApp, member.email)).toHaveLength(2);
  });
});

describe('a request for a code that has the wrong shape', () => {
  async function refused(body: unknown, options: TestAppOptions = {}) {
    const testApp = createTestApp({ db: watched.db, ...options });
    statements.length = 0;
    const response = await call(testApp, 'requestSignInCode', { body });
    await testApp.settle();
    const text = await response.clone().text();
    const error = errorResponseSchema.parse(await response.json());
    return { response, error, text, statements: [...statements], testApp };
  }

  it.each([
    ['text that is not an email address', { email: 'asha at example' }],
    ['an address with no domain', { email: 'asha@' }],
    ['an address with a space in it', { email: 'asha rao@example.com' }],
    ['an address with a control character', { email: 'asha\u0000@example.com' }],
    ['an address with what separates recipients in an email', { email: 'a<b>,c;d@x.test' }],
    ['two addresses in one', { email: 'asha@x.com,asha.bar' }],
    ['an address with an accented letter', { email: 'ash\u00e1@example.com' }],
    ['an address in another script', { email: '\u0906\u0936\u093e@example.com' }],
    ['an address with half a character in it', { email: 'asha\ud800@x.test' }],
    ['an address whose domain ends in a digit', { email: 'asha@example.c0m' }],
    ['an address of more than 254 characters', { email: `${'a'.repeat(250)}@example.com` }],
    ['no address', {}],
    ['a field the contract does not define', { email: 'asha@example.com', name: 'Asha' }],
    ['a phone number as well', { email: 'asha@example.com', phone: '+91 98765 43210' }],
  ])(
    'is refused as invalid_request for %s, before anything is looked up or counted',
    async (_name, body) => {
      const { response, error, text, statements: during, testApp } = await refused(body);

      expect(response.status).toBe(400);
      expect(error.code).toBe('invalid_request');
      expect(error.fields?.length).toBeGreaterThan(0);
      expect(during).toEqual([]);
      expect(testApp.emails.sent).toEqual([]);
      // What was typed is not repeated back, nor logged.
      expect(text).not.toContain('asha');
      expect(text).not.toContain('98765');
      expect(testApp.logLines.join('\n')).not.toContain('asha');
    },
  );

  it.each([
    ['the age declaration', { age18OrOver: '2026-01-01' }],
    ['the consent to the use of the email address', { emailUse: '2026-01-01' }],
    ['the terms', { terms: '2026-01-01' }],
  ])('is refused when the version sent for %s is not the current one', async (_name, change) => {
    const invitationCode = await invite(createTestApp());
    const {
      response,
      error,
      statements: during,
      testApp,
    } = await refused({
      email: newEmail(),
      signUp: { invitationCode, agreements: { ...CURRENT_AGREEMENTS, ...change } },
    });

    expect(response.status).toBe(400);
    expect(error.code).toBe('invalid_request');
    expect(error.fields?.map(({ field }) => field)).toEqual([
      `signUp.agreements.${Object.keys(change)[0]}`,
    ]);
    // Decided from the request alone: nothing was looked up.
    expect(during).toEqual([]);
    expect(testApp.emails.sent).toEqual([]);
  });

  it.each([
    ['the age declaration', 'age18OrOver'],
    ['the consent to the use of the email address', 'emailUse'],
    ['the terms', 'terms'],
  ] as const)('is refused when %s is missing from a sign-up', async (_name, missing) => {
    const { [missing]: _removed, ...agreements } = CURRENT_AGREEMENTS;
    const { response, error, testApp } = await refused({
      email: newEmail(),
      signUp: { invitationCode: await invite(createTestApp()), agreements },
    });

    expect(response.status).toBe(400);
    expect(error.code).toBe('invalid_request');
    expect(error.fields?.map(({ field }) => field)).toEqual([`signUp.agreements.${missing}`]);
    expect(testApp.emails.sent).toEqual([]);
    expect(await count('sign_in_code')).toBe(0);
  });

  it('is refused when a sign-up carries no agreements at all, or no invitation', async () => {
    const invitationCode = await invite(createTestApp());
    for (const signUpPart of [
      { invitationCode },
      { agreements: CURRENT_AGREEMENTS },
      { invitationCode, agreements: {} },
      { invitationCode, agreements: { ...CURRENT_AGREEMENTS, marketing: '2026-12-01' } },
      { invitationCode: '', agreements: CURRENT_AGREEMENTS },
    ]) {
      const { response, error } = await refused({ email: newEmail(), signUp: signUpPart });
      expect(response.status).toBe(400);
      expect(error.code).toBe('invalid_request');
    }
  });

  it('is refused when the versions are swapped between the three agreements', async () => {
    const { response, error } = await refused({
      email: newEmail(),
      signUp: {
        invitationCode: await invite(createTestApp()),
        agreements: {
          age18OrOver: CURRENT_AGREEMENTS.terms,
          emailUse: CURRENT_AGREEMENTS.age18OrOver,
          terms: CURRENT_AGREEMENTS.emailUse,
        },
      },
    });
    expect(response.status).toBe(400);
    expect(error.fields).toHaveLength(3);
  });

  it('is refused for any sign-up when the service has no documents configured', async () => {
    const invitationCode = await invite(createTestApp());
    const { response, error, testApp } = await refused(signUpRequest(newEmail(), invitationCode), {
      configuration: { documents: null },
    });

    expect(response.status).toBe(400);
    expect(error.code).toBe('invalid_request');
    expect(testApp.emails.sent).toEqual([]);

    // Signing in does not need the documents.
    const member = await signUp(createTestApp());
    const signIn = createTestApp({ configuration: { documents: null } });
    expect((await requestCode(signIn, { email: member.email })).status).toBe(202);
    expect(emailsTo(signIn, member.email)).toHaveLength(1);
  });

  it('gets the same refusal for a member as for anyone, since only the shape was looked at', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const outdated = { ...CURRENT_AGREEMENTS, terms: 'old' };
    const forMember = await call(testApp, 'requestSignInCode', {
      body: { email: member.email, signUp: { invitationCode: 'x', agreements: outdated } },
    });
    const forStranger = await call(testApp, 'requestSignInCode', {
      body: { email: newEmail(), signUp: { invitationCode: 'x', agreements: outdated } },
    });

    const strip = async (response: Response) => {
      const { requestId: _requestId, ...rest } = errorResponseSchema.parse(await response.json());
      return { status: response.status, ...rest };
    };
    expect(await strip(forMember)).toEqual(await strip(forStranger));
  });
});

describe('the limit on codes for one address', () => {
  it('allows five in an hour, then answers 429 with the time to wait', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    testApp.clock.advance(2 * HOUR);

    for (let asked = 0; asked < 5; asked += 1) {
      expect((await requestCode(testApp, { email: member.email })).status).toBe(202);
    }
    testApp.clock.advance(20 * MINUTE);
    const limited = await requestCode(testApp, { email: member.email });

    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe(String(40 * 60));
    expect(limited.headers.get('Cache-Control')).toBe('no-store');
    expect(errorResponseSchema.parse(await limited.json())).toMatchObject({
      code: 'too_many_requests',
      retryAfterSeconds: 40 * 60,
    });
    // Six were asked for; five were sent, besides the one that signed the member up.
    expect(emailsTo(testApp, member.email)).toHaveLength(1 + 5);

    testApp.clock.advance(40 * MINUTE);
    expect((await requestCode(testApp, { email: member.email })).status).toBe(202);
  });

  it('answers an address that has no account exactly as it answers a member', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const stranger = newEmail();
    testApp.clock.advance(2 * HOUR);

    const answers: Record<string, unknown[]> = { member: [], stranger: [] };
    for (let asked = 0; asked < 6; asked += 1) {
      for (const [who, email] of [
        ['member', member.email],
        ['stranger', stranger],
      ] as const) {
        const response = await requestCode(testApp, { email });
        const body = (await response.json()) as Record<string, unknown>;
        delete body.requestId;
        answers[who]?.push({
          status: response.status,
          retryAfter: response.headers.get('Retry-After'),
          body,
        });
      }
    }
    expect(answers.stranger).toEqual(answers.member);
    expect(answers.member?.[5]).toMatchObject({ status: 429 });
    expect(emailsTo(testApp, stranger)).toEqual([]);
  });

  it('counts an address however it is typed, and counts sign-in and sign-up together', async () => {
    const testApp = createTestApp({ limits: { codesPerAddress: 3 } });
    const invitationCode = await invite(testApp);
    const responses = [
      await requestCode(testApp, { email: 'ravi@example.com' }),
      await requestCode(testApp, { email: ' RAVI@example.com ' }),
      await requestCode(testApp, signUpRequest('Ravi@Example.com', invitationCode)),
      await requestCode(testApp, { email: 'ravi@example.com' }),
    ];
    expect(responses.map((response) => response.status)).toEqual([202, 202, 202, 429]);
  });

  it('is counted for each address on its own', async () => {
    const testApp = createTestApp({ limits: { codesPerAddress: 1 } });
    expect((await requestCode(testApp, { email: 'ravi@example.com' })).status).toBe(202);
    expect((await requestCode(testApp, { email: 'ravi@example.com' })).status).toBe(429);
    expect((await requestCode(testApp, { email: 'meera@example.com' })).status).toBe(202);
  });

  it('does not end the session of the member whose address was used up by someone else', async () => {
    const testApp = createTestApp({ limits: { codesPerAddress: 2 } });
    const member = await signUp(testApp);
    testApp.clock.advance(2 * HOUR);
    for (let asked = 0; asked < 3; asked += 1) await requestCode(testApp, { email: member.email });

    expect((await call(testApp, 'account', { client: member.client })).status).toBe(200);
  });
});

describe('the limit on requests for a code from one network origin', () => {
  it('allows twenty in an hour whatever the addresses, then answers 429', async () => {
    const testApp = createTestApp();
    const from = { network: '203.0.113.7' };
    for (let asked = 0; asked < 20; asked += 1) {
      expect((await requestCode(testApp, { email: newEmail() }, from)).status).toBe(202);
    }
    const limited = await requestCode(testApp, { email: newEmail() }, from);
    expect(limited.status).toBe(429);
    expect(errorResponseSchema.parse(await limited.json())).toMatchObject({
      code: 'too_many_requests',
      retryAfterSeconds: 3600,
    });

    expect(
      (await requestCode(testApp, { email: newEmail() }, { network: '198.51.100.24' })).status,
    ).toBe(202);
    testApp.clock.advance(HOUR);
    expect((await requestCode(testApp, { email: newEmail() }, from)).status).toBe(202);
  });

  it('puts callers whose origin is not known in one count together', async () => {
    const testApp = createTestApp({ limits: { requestsPerNetworkOrigin: 2 } });
    const unknown = { network: null };
    expect((await requestCode(testApp, { email: newEmail() }, unknown)).status).toBe(202);
    expect((await requestCode(testApp, { email: newEmail() }, unknown)).status).toBe(202);
    expect((await requestCode(testApp, { email: newEmail() }, unknown)).status).toBe(429);
  });

  it('does not use up the address of a member when the origin is already over its limit', async () => {
    const testApp = createTestApp({ limits: { requestsPerNetworkOrigin: 1, codesPerAddress: 1 } });
    const from = { network: '203.0.113.7' };
    await requestCode(testApp, { email: newEmail() }, from);
    expect((await requestCode(testApp, { email: 'ravi@example.com' }, from)).status).toBe(429);
    // The address was not counted: its one code is still to be had from elsewhere.
    expect((await requestCode(testApp, { email: 'ravi@example.com' })).status).toBe(202);
  });
});

describe('every request for a code', () => {
  it('first deletes what has been kept as long as it may be', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const record = await findMemberByEmail(db, member.email);
    const now = testApp.clock.now();
    await storeCode(db, {
      email: 'gone@example.com',
      purpose: 'sign_in',
      codeHmac: 'a'.repeat(64),
      now: new Date(now.getTime() - DAY),
    });
    await recordAccountEvent(db, {
      memberId: record?.id ?? '',
      kind: 'signed_in',
      at: new Date(now.getTime() - 90 * DAY),
    });
    await db.execute(
      sql`insert into rate_limit (key, window_start, count) values ('stale', ${new Date(now.getTime() - DAY).toISOString()}::timestamptz, 3)`,
    );
    const eventsBefore = await count('account_event');

    // Any request will do: this one is for an address that is sent nothing.
    expect((await requestCode(testApp, { email: newEmail() })).status).toBe(202);

    expect((await storedCodes()).map((code) => code.email)).not.toContain('gone@example.com');
    expect(await count('account_event')).toBe(eventsBefore - 1);
    const stale = await db.execute(sql`select 1 from rate_limit where key = 'stale'`);
    expect(stale.rows).toEqual([]);
    // What is in use is untouched.
    expect((await call(testApp, 'account', { client: member.client })).status).toBe(200);
  });

  it('removes the address of a person who asked for a sign-up code and never used it, within 24 hours', async () => {
    const testApp = createTestApp();
    const email = newEmail();
    await requestCode(testApp, signUpRequest(email, await invite(testApp)));
    expect((await storedCodes()).map((code) => code.email)).toEqual([email]);

    // The purge that runs with every request takes an unused code once it
    // is 12 hours old: two turns of the schedule before its 24 hours are
    // over, so that it is never stored for 24 (retention.test.ts).
    testApp.clock.advance(12 * HOUR - 1);
    await requestCode(testApp, { email: newEmail() });
    expect(await storedCodes()).toHaveLength(1);

    testApp.clock.advance(1);
    await requestCode(testApp, { email: newEmail() });
    expect(await storedCodes()).toEqual([]);
    expect(12 * HOUR).toBeLessThan(DAY);
    const everything = await db.execute<{ row: string }>(sql`
      select member::text as row from member union all select sign_in_code::text from sign_in_code
      union all select rate_limit::text from rate_limit`);
    expect(JSON.stringify(everything.rows)).not.toContain(email);
  });

  it('must identify the client, like every route that changes something', async () => {
    const testApp = createTestApp();
    const { 'X-Client-Platform': _platform, ...unidentified } = webClient;
    const response = await call(testApp, 'requestSignInCode', {
      client: unidentified,
      body: { email: newEmail() },
    });
    expect(response.status).toBe(400);
    expect(errorResponseSchema.parse(await response.json()).code).toBe(
      'client_identification_required',
    );
    expect(await count('rate_limit')).toBe(0);
  });
});
