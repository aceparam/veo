import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { RouteName } from '@app/contract';
import { accountResponseSchema, errorResponseSchema, routes } from '@app/contract';
import { en } from '@app/i18n';
import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { hashSecret } from '../src/modules/secrets/index.ts';
import type { TestApp } from './support/app.ts';
import { createTestApp, NO_WRONG_CODE_WAITS, CURRENT_AGREEMENTS } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema } from './support/database.ts';
import type { Person } from './support/flows.ts';
import {
  androidApp,
  browser,
  call,
  deletionCode,
  emailsTo,
  invite,
  latestCode,
  newEmail,
  requestCode,
  sessionCookieOf,
  signIn,
  signUp,
  signUpRequest,
  verify,
} from './support/flows.ts';
import { runCommand } from './support/operator.ts';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** A profile id of the right form that names no profile. */
const UNKNOWN_PROFILE_ID = '00000000-0000-4000-8000-000000000000';
const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, code_failure, session, agreement, invitation, account_event, closed_account, member cascade`,
  ),
);

async function rows<Row = Record<string, unknown>>(table: string): Promise<Row[]> {
  const result = await db.execute(sql`select * from ${sql.identifier(table)}`);
  return result.rows as Row[];
}

const account = (testApp: TestApp, person: Person) =>
  call(testApp, 'account', { client: person.client });

function deleteWith(testApp: TestApp, person: Person, code: string) {
  return call(testApp, 'deleteAccount', { client: person.client, body: { code } });
}

async function refusal(response: Response) {
  const { requestId: _requestId, ...rest } = errorResponseSchema.parse(await response.json());
  return { status: response.status, ...rest };
}

const NOT_ACCEPTED = {
  status: 400,
  code: 'code_not_accepted',
  message: 'The code was not accepted.',
};

function wrongCode(right: string, offset = 1): string {
  return String((Number(right) + offset) % 1_000_000).padStart(6, '0');
}

interface ClosedAccount {
  id: string;
  email: string;
  joined_at: string;
  deleted_at: string;
  age_18_or_over_version: string;
  age_18_or_over_accepted_at: string;
  email_use_version: string;
  email_use_accepted_at: string;
  terms_version: string;
  terms_accepted_at: string;
  purge_after: string;
}

describe('GET /v1/account', () => {
  it.each([
    ['a browser', browser],
    ['the Android app', androidApp],
  ])(
    'gives a member signed in from %s their address, the date they joined and what they agreed to',
    async (_name, client) => {
      const testApp = createTestApp();
      const joined = testApp.clock.now().toISOString();
      const member = await signUp(testApp, { client });
      testApp.clock.advance(3 * DAY);

      const response = await account(testApp, member);
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      const json: unknown = await response.json();
      expect(json).toEqual(accountResponseSchema.parse(json));
      expect(json).toEqual({
        email: member.email,
        joinedAt: joined,
        agreements: {
          age18OrOver: { version: CURRENT_AGREEMENTS.age18OrOver, acceptedAt: joined },
          emailUse: { version: CURRENT_AGREEMENTS.emailUse, acceptedAt: joined },
          terms: { version: CURRENT_AGREEMENTS.terms, acceptedAt: joined },
        },
      });
    },
  );

  it('shows nothing the person did not give: no identifier, no status, no session', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const [stored] = await rows<{ id: string }>('member');

    const text = await (await account(testApp, member)).text();
    expect(Object.keys(JSON.parse(text) as object).sort()).toEqual([
      'agreements',
      'email',
      'joinedAt',
    ]);
    expect(text).not.toContain(stored?.id ?? 'no member');
    expect(text).not.toContain('active');
    expect(text).not.toContain(member.secret);
  });

  it('gives each member their own account and never another’s', async () => {
    const testApp = createTestApp();
    const asha = await signUp(testApp);
    testApp.clock.advance(DAY);
    const ravi = await signUp(testApp, { client: androidApp });

    const forAsha = (await (await account(testApp, asha)).json()) as { email: string };
    const forRavi = await (await account(testApp, ravi)).text();
    expect(forAsha.email).toBe(asha.email);
    expect(forRavi).toContain(ravi.email);
    expect(forRavi).not.toContain(asha.email);
  });

  it('keeps showing the versions the person agreed to when the documents have moved on', async () => {
    const before = createTestApp();
    const member = await signUp(before);
    const after = createTestApp({
      configuration: {
        documents: {
          terms: { version: 'terms-2', url: 'https://site.example.test/terms/2' },
          privacyNotice: { version: 'privacy-2', url: 'https://site.example.test/privacy/2' },
          ageDeclaration: { version: 'age-2' },
        },
      },
    });

    const shown = accountResponseSchema.parse(await (await account(after, member)).json());
    expect(shown.agreements.terms.version).toBe(CURRENT_AGREEMENTS.terms);
    expect(shown.agreements.emailUse.version).toBe(CURRENT_AGREEMENTS.emailUse);
    expect(shown.agreements.age18OrOver.version).toBe(CURRENT_AGREEMENTS.age18OrOver);
  });

  it('answers 401 sign_in_required without a session, and says nothing about any account', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    for (const client of [browser, androidApp]) {
      const response = await call(testApp, 'account', { client });
      const text = await response.clone().text();
      expect(await refusal(response)).toMatchObject({ status: 401, code: 'sign_in_required' });
      expect(text).not.toContain(member.email);
    }
  });

  it('cannot be asked for someone else’s account: the request names nobody', async () => {
    const testApp = createTestApp();
    const asha = await signUp(testApp);
    const ravi = await signUp(testApp);

    const response = await testApp.app.request(
      `${routes.account.path}?email=${encodeURIComponent(asha.email)}`,
      { headers: { ...ravi.client, 'X-Member-Email': asha.email } },
    );
    expect(await response.json()).toMatchObject({ email: ravi.email });
  });
});

describe('POST /v1/account/deletion-codes', () => {
  it('words both emails under the name the service was given, and never under the catalogue\u2019s', async () => {
    // Made up. A deployment is given its name in PRODUCT_NAME.
    const testApp = createTestApp({ configuration: { productName: 'Example Name' } });
    const member = await signUp(testApp);
    await deletionCode(testApp, member);

    const [toSignIn, toDelete] = emailsTo(testApp, member.email);
    expect(emailsTo(testApp, member.email)).toHaveLength(2);
    expect(toSignIn?.text).toContain('Your code for signing in to Example Name is ');
    expect(toDelete?.text).toContain('Your code for deleting your Example Name account is ');
    for (const email of [toSignIn, toDelete]) {
      expect(`${email?.subject}\n${email?.text}`.toLowerCase()).not.toContain(
        en['product.name'].toLowerCase(),
      );
    }
  });

  it('sends the signed-in member a fresh code in the email worded for deletion, after answering 202', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const sentBefore = testApp.emails.sent.length;

    testApp.background.hold();
    const response = await call(testApp, 'requestAccountDeletionCode', { client: member.client });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({});
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    // Answered first: nothing is stored or sent yet.
    expect(await rows('sign_in_code')).toEqual([]);
    expect(testApp.emails.sent).toHaveLength(sentBefore);

    testApp.background.release();
    await testApp.settle();
    const email = testApp.emails.sent.at(-1);
    expect(email?.to).toBe(member.email);
    expect(email?.subject).toBe('Your confirmation code');
    expect(email?.text).toContain('deleting your');
    expect(await rows('sign_in_code')).toEqual([
      expect.objectContaining({ email: member.email, purpose: 'delete_account', attempts: 0 }),
    ]);
  });

  it('sends the code to the address of the account and nowhere a request could name', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const response = await call(testApp, 'requestAccountDeletionCode', {
      client: member.client,
      body: { email: 'attacker@example.com' },
    });
    await testApp.settle();

    expect(response.status).toBe(202);
    expect(emailsTo(testApp, 'attacker@example.com')).toEqual([]);
    expect(emailsTo(testApp, member.email)).toHaveLength(2);
  });

  it('answers 401 without a session and sends nothing', async () => {
    const testApp = createTestApp();
    await signUp(testApp);
    const sentBefore = testApp.emails.sent.length;

    const response = await call(testApp, 'requestAccountDeletionCode');
    await testApp.settle();
    expect(await refusal(response)).toMatchObject({ status: 401, code: 'sign_in_required' });
    expect(testApp.emails.sent).toHaveLength(sentBefore);
  });

  it('has a limit of its own: five codes an hour for the address, then 429 with the time to wait', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    testApp.clock.advance(2 * HOUR);

    for (let asked = 0; asked < 5; asked += 1) {
      expect(
        (await call(testApp, 'requestAccountDeletionCode', { client: member.client })).status,
      ).toBe(202);
    }
    testApp.clock.advance(30 * MINUTE);
    const limited = await call(testApp, 'requestAccountDeletionCode', { client: member.client });
    await testApp.settle();

    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe(String(30 * 60));
    expect(errorResponseSchema.parse(await limited.json())).toMatchObject({
      code: 'too_many_requests',
      retryAfterSeconds: 30 * 60,
    });
    expect(
      emailsTo(testApp, member.email).filter((email) => email.subject === 'Your confirmation code'),
    ).toHaveLength(5);

    testApp.clock.advance(30 * MINUTE);
    expect(
      (await call(testApp, 'requestAccountDeletionCode', { client: member.client })).status,
    ).toBe(202);
  });

  it('is not blocked when the sign-in limit for the address has been reached', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    testApp.clock.advance(2 * HOUR);
    for (let asked = 0; asked < 5; asked += 1) await requestCode(testApp, { email: member.email });
    expect((await requestCode(testApp, { email: member.email })).status).toBe(429);

    // The member is still signed in and can still delete their account.
    const code = await deletionCode(testApp, member);
    expect((await deleteWith(testApp, member, code)).status).toBe(200);
  });

  it('does not use up the codes for signing in', async () => {
    const testApp = createTestApp({ limits: { codesPerAddress: 2 } });
    const member = await signUp(testApp);
    testApp.clock.advance(2 * HOUR);
    for (let asked = 0; asked < 3; asked += 1) {
      await call(testApp, 'requestAccountDeletionCode', { client: member.client });
    }
    await testApp.settle();
    expect((await requestCode(testApp, { email: member.email })).status).toBe(202);
  });

  it('allows twenty requests an hour from one network origin', async () => {
    const testApp = createTestApp({ limits: { codesPerAddress: 1000 } });
    const member = await signUp(testApp);
    const from = { client: member.client, network: '203.0.113.7' };
    for (let asked = 0; asked < 20; asked += 1) {
      expect((await call(testApp, 'requestAccountDeletionCode', from)).status).toBe(202);
    }
    expect((await call(testApp, 'requestAccountDeletionCode', from)).status).toBe(429);
    await testApp.settle();
  });

  it('replaces the earlier deletion code and leaves a sign-in code alone', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await requestCode(testApp, { email: member.email });
    const first = await deletionCode(testApp, member);
    const second = await deletionCode(testApp, member);

    expect(
      (await rows<{ purpose: string }>('sign_in_code')).map((code) => code.purpose).sort(),
    ).toEqual(['delete_account', 'sign_in']);
    if (first !== second) {
      expect(await refusal(await deleteWith(testApp, member, first))).toEqual(NOT_ACCEPTED);
    }
    expect((await deleteWith(testApp, member, second)).status).toBe(200);
  });
});

describe('DELETE /v1/account with the fresh code', () => {
  it('removes the account, ends every session, and leaves one closed-account record and the used invitation', async () => {
    const testApp = createTestApp();
    const invitationCode = await invite(testApp);
    const email = newEmail();
    const joinedAt = testApp.clock.now();
    await requestCode(testApp, signUpRequest(email, invitationCode));
    const onLaptop = await verify(testApp, email, latestCode(testApp, email), browser);
    const onPhone = await signIn(testApp, email, androidApp);
    const [stored] = await rows<{ id: string }>('member');
    const formerId = stored?.id ?? 'no member';
    // A code to sign in is waiting too.
    await requestCode(testApp, { email });
    const bystander = await signUp(testApp);
    // Until the deletion, the account has a history: created, and signed in to twice.
    expect(
      (await rows<{ member_id: string; kind: string }>('account_event'))
        .filter((event) => event.member_id === formerId)
        .map((event) => event.kind)
        .sort(),
    ).toEqual(['account_created', 'signed_in', 'signed_in']);

    testApp.clock.advance(5 * DAY);
    const code = await deletionCode(testApp, onLaptop);
    testApp.clock.advance(MINUTE);
    const deletedAt = testApp.clock.now();
    const response = await deleteWith(testApp, onLaptop, code);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    // The browser is told to forget its session.
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^__Host-session=; Max-Age=0; /),
    ]);

    // Signed out everywhere, at once.
    for (const session of [onLaptop, onPhone]) {
      expect(await refusal(await account(testApp, session))).toMatchObject({
        status: 401,
        code: 'sign_in_required',
      });
    }

    // The member, the sessions, the agreements and every code of the address are gone.
    const remaining = await rows<{ email: string }>('member');
    expect(remaining.map((member) => member.email)).toEqual([bystander.email]);
    expect((await rows<{ member_id: string }>('session')).map((s) => s.member_id)).not.toContain(
      formerId,
    );
    expect((await rows<{ member_id: string }>('agreement')).map((a) => a.member_id)).not.toContain(
      formerId,
    );
    expect((await rows<{ email: string }>('sign_in_code')).map((c) => c.email)).not.toContain(
      email,
    );

    // One closed-account record, with what the specification says and its purge date.
    const closed = await rows<ClosedAccount>('closed_account');
    expect(closed).toHaveLength(1);
    expect(Object.keys(closed[0] ?? {}).sort()).toEqual([
      'age_18_or_over_accepted_at',
      'age_18_or_over_version',
      'deleted_at',
      'email',
      'email_use_accepted_at',
      'email_use_version',
      'id',
      'joined_at',
      'purge_after',
      'terms_accepted_at',
      'terms_version',
    ]);
    // It does not hold the identifier the account had.
    expect(JSON.stringify(closed)).not.toContain(formerId);
    expect(closed[0]).toMatchObject({
      email,
      age_18_or_over_version: CURRENT_AGREEMENTS.age18OrOver,
      email_use_version: CURRENT_AGREEMENTS.emailUse,
      terms_version: CURRENT_AGREEMENTS.terms,
    });
    const at = (value: string | undefined) => new Date(value ?? '').getTime();
    expect(at(closed[0]?.joined_at)).toBe(joinedAt.getTime());
    expect(at(closed[0]?.deleted_at)).toBe(deletedAt.getTime());
    expect(at(closed[0]?.age_18_or_over_accepted_at)).toBe(joinedAt.getTime());
    expect(at(closed[0]?.email_use_accepted_at)).toBe(joinedAt.getTime());
    expect(at(closed[0]?.terms_accepted_at)).toBe(joinedAt.getTime());
    expect(at(closed[0]?.purge_after)).toBe(deletedAt.getTime() + 180 * DAY);

    // The invitation stays used, and is no longer linked to anyone.
    const invitations = await rows<{
      code_hash: string;
      used_at: string | null;
      used_by_member_id: string | null;
    }>('invitation');
    const used = invitations.find(
      (invitation) => invitation.code_hash === hashSecret(invitationCode),
    );
    expect(used?.used_at).not.toBeNull();
    expect(used?.used_by_member_id).toBeNull();
    expect(
      await refusal(await call(testApp, 'checkInvitation', { body: { invitationCode } })),
    ).toMatchObject({
      code: 'invitation_not_valid',
    });

    // The deletion is recorded, and outlives the member. It is the only
    // event left for the account: being created and each sign-in are gone.
    const events = await rows<{ member_id: string; kind: string; at: string }>('account_event');
    const deletion = events.filter((event) => event.member_id === formerId);
    expect(deletion.map((event) => event.kind)).toEqual(['account_deleted']);
    expect(at(deletion[0]?.at)).toBe(deletedAt.getTime());
    // The bystander's history is theirs and stays.
    expect(
      events
        .filter((event) => event.member_id !== formerId)
        .map((event) => event.kind)
        .sort(),
    ).toEqual(['account_created', 'signed_in']);

    // Nobody else is affected.
    expect((await account(testApp, bystander)).status).toBe(200);
  });

  it('works from the Android app as well, with nothing to clear in a browser', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp, { client: androidApp });
    const response = await deleteWith(testApp, member, await deletionCode(testApp, member));

    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await rows('member')).toEqual([]);
    expect((await account(testApp, member)).status).toBe(401);
  });

  it('means the address is no longer a member: it is sent no code to sign in', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await deleteWith(testApp, member, await deletionCode(testApp, member));
    const sentBefore = emailsTo(testApp, member.email).length;

    expect((await requestCode(testApp, { email: member.email })).status).toBe(202);
    expect(emailsTo(testApp, member.email)).toHaveLength(sentBefore);
    expect(await rows('sign_in_code')).toEqual([]);
  });

  it('happens once, even when the request arrives several times at the same moment', async () => {
    const testApp = createTestApp({ limits: NO_WRONG_CODE_WAITS });
    const member = await signUp(testApp);
    const code = await deletionCode(testApp, member);

    const responses = await Promise.all(
      Array.from({ length: 8 }, () => deleteWith(testApp, member, code)),
    );

    expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
    for (const response of responses.filter((candidate) => candidate.status !== 200)) {
      // Refused as a code that no longer works, or as a session that has ended.
      expect([400, 401]).toContain(response.status);
    }
    expect(await rows('closed_account')).toHaveLength(1);
    expect(await rows('member')).toEqual([]);
    // One record of the deletion, and no other event.
    expect((await rows<{ kind: string }>('account_event')).map((event) => event.kind)).toEqual([
      'account_deleted',
    ]);
  });
});

describe('what deleting an account leaves behind', () => {
  it('removes every earlier event of the account, whatever kind, and keeps only the record of the deletion', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const [stored] = await rows<{ id: string }>('member');
    const formerId = stored?.id ?? 'no member';
    const bystander = await signUp(testApp);

    // A history with every kind of event an account can have before it is deleted.
    testApp.clock.advance(DAY);
    expect((await runCommand(testApp, ['account:suspend'], member.email)).exitCode).toBe(0);
    expect((await runCommand(testApp, ['account:restore'], member.email)).exitCode).toBe(0);
    const again = await signIn(testApp, member.email);
    expect((await runCommand(testApp, ['account:end-sessions'], member.email)).exitCode).toBe(0);
    testApp.clock.advance(DAY);
    const last = await signIn(testApp, member.email, androidApp);
    expect((await account(testApp, again)).status).toBe(401);

    const eventsOf = async (memberId: string) =>
      (await rows<{ member_id: string; kind: string; at: string }>('account_event')).filter(
        (event) => event.member_id === memberId,
      );
    expect((await eventsOf(formerId)).map((event) => event.kind).sort()).toEqual(
      [
        'account_created',
        'signed_in',
        'suspended',
        'restored',
        'signed_in',
        'sessions_ended',
        'signed_in',
      ].sort(),
    );
    const others = (await rows('account_event')).length - 7;

    testApp.clock.advance(HOUR);
    const deletedAt = testApp.clock.now();
    expect((await deleteWith(testApp, last, await deletionCode(testApp, last))).status).toBe(200);

    const left = await eventsOf(formerId);
    expect(left.map((event) => event.kind)).toEqual(['account_deleted']);
    expect(new Date(left[0]?.at ?? '').getTime()).toBe(deletedAt.getTime());
    // Nobody else's events were touched.
    expect(await rows('account_event')).toHaveLength(others + 1);
    expect((await account(testApp, bystander)).status).toBe(200);
  });

  it('keeps the account’s events when the code is not accepted', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const code = await deletionCode(testApp, member);
    const before = await rows('account_event');
    expect(before).toHaveLength(2);

    expect((await deleteWith(testApp, member, wrongCode(code))).status).toBe(400);
    expect(await rows('account_event')).toEqual(before);
  });

  it('links the closed-account record to nothing: it has no account identifier, and shares only the time with the record of the deletion', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const [stored] = await rows<{ id: string }>('member');
    const formerId = stored?.id ?? 'no member';
    testApp.clock.advance(2 * DAY);
    await deleteWith(testApp, member, await deletionCode(testApp, member));

    // No column for the identifier, under any name.
    const columns = await db.execute<{ name: string; type: string }>(
      sql`select column_name as name, data_type as type from information_schema.columns
           where table_schema = current_schema() and table_name = 'closed_account' order by 1`,
    );
    expect(columns.rows.filter((column) => column.type === 'uuid').map((c) => c.name)).toEqual([
      'id',
    ]);
    expect(columns.rows.map((column) => column.name).join(' ')).not.toMatch(/member/);

    const [closed] = await rows<ClosedAccount>('closed_account');
    const [event] = await rows<{ id: string; member_id: string; kind: string; at: string }>(
      'account_event',
    );
    expect(Object.values(closed ?? {})).not.toContain(formerId);
    expect(event).toMatchObject({ member_id: formerId, kind: 'account_deleted' });
    expect(Object.keys(event ?? {}).sort()).toEqual(['at', 'id', 'kind', 'member_id']);
    // The event names the old identifier and nothing of the closed record:
    // not its own identifier, not the address.
    expect(JSON.stringify(event)).not.toContain(closed?.id ?? 'no record');
    expect(JSON.stringify(event)).not.toContain(member.email);
    // Nothing else stored anywhere holds the old identifier.
    for (const table of [
      'member',
      'agreement',
      'session',
      'invitation',
      'sign_in_code',
      'member_notice',
    ]) {
      expect(JSON.stringify(await rows(table)), table).not.toContain(formerId);
    }
    // The time is all the two have in common.
    expect(new Date(event?.at ?? '').getTime()).toBe(new Date(closed?.deleted_at ?? '').getTime());
  });
});

describe('DELETE /v1/account with a code that is not accepted', () => {
  /** Everything stored about members, to show that a refusal changed none of it. */
  async function everything() {
    const snapshot: Record<string, unknown> = {};
    for (const table of [
      'member',
      'agreement',
      'session',
      'invitation',
      'closed_account',
      'account_event',
    ]) {
      snapshot[table] = await rows(table);
    }
    return snapshot;
  }

  it('deletes nothing with a wrong code, and the person can try again', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const code = await deletionCode(testApp, member);
    const before = await everything();

    expect(await refusal(await deleteWith(testApp, member, wrongCode(code)))).toEqual(NOT_ACCEPTED);

    expect(await everything()).toEqual(before);
    expect((await account(testApp, member)).status).toBe(200);
    // The right code still works.
    expect((await deleteWith(testApp, member, code)).status).toBe(200);
    expect(await rows('member')).toEqual([]);
  });

  it('deletes nothing with a code that was sent for signing in', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await requestCode(testApp, { email: member.email });
    const forSignIn = latestCode(testApp, member.email);
    const before = await everything();

    expect(await refusal(await deleteWith(testApp, member, forSignIn))).toEqual(NOT_ACCEPTED);

    expect(await everything()).toEqual(before);
    expect(await rows('closed_account')).toEqual([]);
    // The sign-in code was never looked at: it is not counted as tried, and still signs in.
    expect(await rows<{ attempts: number }>('sign_in_code')).toEqual([
      expect.objectContaining({ purpose: 'sign_in', attempts: 0 }),
    ]);
    expect(
      (await call(testApp, 'verifySignInCode', { body: { email: member.email, code: forSignIn } }))
        .status,
    ).toBe(200);
  });

  it('deletes nothing with a sign-in code even while a deletion code is waiting', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const forDeletion = await deletionCode(testApp, member);
    await requestCode(testApp, { email: member.email });
    const forSignIn = latestCode(testApp, member.email);

    if (forSignIn !== forDeletion) {
      expect(await refusal(await deleteWith(testApp, member, forSignIn))).toEqual(NOT_ACCEPTED);
      expect(await rows('member')).toHaveLength(1);
    }
  });

  it('deletes nothing with another member’s deletion code', async () => {
    const testApp = createTestApp();
    const asha = await signUp(testApp);
    const ravi = await signUp(testApp);
    const ashasCode = await deletionCode(testApp, asha);
    const ravisCode = await deletionCode(testApp, ravi);

    if (ashasCode !== ravisCode) {
      expect(await refusal(await deleteWith(testApp, ravi, ashasCode))).toEqual(NOT_ACCEPTED);
    }
    expect(await rows('member')).toHaveLength(2);
    expect(await rows('closed_account')).toEqual([]);
  });

  it('deletes nothing once the code is ten minutes old, or has been tried five times', async () => {
    const testApp = createTestApp({ limits: NO_WRONG_CODE_WAITS });
    const member = await signUp(testApp);

    const stale = await deletionCode(testApp, member);
    testApp.clock.advance(10 * MINUTE);
    expect(await refusal(await deleteWith(testApp, member, stale))).toEqual(NOT_ACCEPTED);

    const exhausted = await deletionCode(testApp, member);
    for (let tries = 1; tries <= 5; tries += 1) {
      await deleteWith(testApp, member, wrongCode(exhausted, tries));
    }
    expect(await refusal(await deleteWith(testApp, member, exhausted))).toEqual(NOT_ACCEPTED);

    expect(await rows('member')).toHaveLength(1);
    expect(await rows('closed_account')).toEqual([]);
  });

  it('counts wrong codes that arrive together one by one: five of twenty are tried', async () => {
    const testApp = createTestApp({ limits: NO_WRONG_CODE_WAITS });
    const member = await signUp(testApp);
    const code = await deletionCode(testApp, member);

    await Promise.all(
      Array.from({ length: 20 }, (_unused, index) =>
        deleteWith(testApp, member, wrongCode(code, index + 1)),
      ),
    );
    expect(await rows<{ attempts: number }>('sign_in_code')).toEqual([
      expect.objectContaining({ attempts: 5 }),
    ]);
    expect(await refusal(await deleteWith(testApp, member, code))).toEqual(NOT_ACCEPTED);
    expect(await rows('member')).toHaveLength(1);
  });

  it('deletes nothing without a code having been asked for', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    for (const guess of ['000000', '123456']) {
      expect(await refusal(await deleteWith(testApp, member, guess))).toEqual(NOT_ACCEPTED);
    }
    expect(await rows('member')).toHaveLength(1);
  });

  it.each([
    ['no code', {}],
    ['a code that is not six digits', { code: '12345' }],
    ['a field the contract does not define', { code: '123456', confirm: true }],
  ])('is refused as invalid_request with %s', async (_name, body) => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const response = await call(testApp, 'deleteAccount', { client: member.client, body });
    expect(response.status).toBe(400);
    expect(errorResponseSchema.parse(await response.json()).code).toBe('invalid_request');
    expect(await rows('member')).toHaveLength(1);
  });

  it('is refused with 401, whatever the code, without a session', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const code = await deletionCode(testApp, member);

    const response = await call(testApp, 'deleteAccount', { body: { code } });
    expect(await refusal(response)).toMatchObject({ status: 401, code: 'sign_in_required' });
    expect(await rows('member')).toHaveLength(1);
  });

  it('is logged as a failed verification, without the code or the address', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const code = await deletionCode(testApp, member);
    testApp.logLines.length = 0;

    const response = await deleteWith(testApp, member, wrongCode(code));
    const failures = testApp.logEntries().filter((entry) => entry.event === 'verification_failed');
    expect(failures).toEqual([
      expect.objectContaining({ requestId: response.headers.get('X-Request-Id') }),
    ]);
    const logged = testApp.logLines.join('\n');
    expect(logged).not.toContain(code);
    expect(logged).not.toContain(wrongCode(code));
    expect(logged).not.toContain(member.email);
  });
});

describe('joining again after deleting an account', () => {
  async function deleteAndRejoin(testApp: TestApp) {
    const first = await signUp(testApp, { email: 'asha.rao@example.com' });
    const [firstRecord] = await rows<{ id: string }>('member');
    await deleteWith(testApp, first, await deletionCode(testApp, first));
    testApp.clock.advance(10 * DAY);
    const second = await signUp(testApp, { email: 'asha.rao@example.com' });
    const [secondRecord] = await rows<{ id: string }>('member');
    return { first, second, firstId: firstRecord?.id ?? '', secondId: secondRecord?.id ?? '' };
  }

  it('needs a new invitation: without one the address is sent nothing', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await deleteWith(testApp, member, await deletionCode(testApp, member));
    const sentBefore = testApp.emails.sent.length;

    await requestCode(testApp, { email: member.email });
    await requestCode(testApp, signUpRequest(member.email, 'not-an-invitation'));
    expect(testApp.emails.sent).toHaveLength(sentBefore);
    expect(await rows('member')).toEqual([]);
  });

  it('creates a new account with no link to the old one', async () => {
    const testApp = createTestApp();
    const { first, second, firstId, secondId } = await deleteAndRejoin(testApp);

    expect(secondId).not.toBe(firstId);
    expect(second.account.joinedAt).toBe(testApp.clock.now().toISOString());
    expect(second.account.joinedAt).not.toBe(first.account.joinedAt);
    expect(second.account.agreements.terms.acceptedAt).toBe(second.account.joinedAt);

    // The old account's record names neither account: only the address joins them.
    const closed = await rows<ClosedAccount>('closed_account');
    expect(closed).toEqual([expect.objectContaining({ email: 'asha.rao@example.com' })]);
    expect(JSON.stringify(closed)).not.toContain(firstId);
    expect(JSON.stringify(closed)).not.toContain(secondId);
    // Nothing that belongs to the new account points at the old one.
    for (const table of ['session', 'agreement']) {
      const owners = (await rows<{ member_id: string }>(table)).map((row) => row.member_id);
      expect(new Set(owners)).toEqual(new Set([secondId]));
    }
    const invitations = await rows<{ used_by_member_id: string | null }>('invitation');
    expect(invitations.map((invitation) => invitation.used_by_member_id).sort()).toEqual(
      [null, secondId].sort(),
    );
    const events = await rows<{ member_id: string; kind: string }>('account_event');
    expect(
      events
        .filter((event) => event.member_id === secondId)
        .map((event) => event.kind)
        .sort(),
    ).toEqual(['account_created', 'signed_in']);
    // Of the old account's events, only its deletion is left.
    expect(
      events.filter((event) => event.member_id === firstId).map((event) => event.kind),
    ).toEqual(['account_deleted']);

    // The old session does not open the new account.
    expect((await account(testApp, first)).status).toBe(401);
    expect((await account(testApp, second)).status).toBe(200);
  });

  it('cannot be done with the invitation the first account used', async () => {
    const testApp = createTestApp();
    const invitationCode = await invite(testApp);
    const email = newEmail();
    await requestCode(testApp, signUpRequest(email, invitationCode));
    const member = await verify(testApp, email, latestCode(testApp, email));
    await deleteWith(testApp, member, await deletionCode(testApp, member));
    const sentBefore = emailsTo(testApp, email).length;

    expect((await call(testApp, 'checkInvitation', { body: { invitationCode } })).status).toBe(400);
    await requestCode(testApp, signUpRequest(email, invitationCode));
    expect(emailsTo(testApp, email)).toHaveLength(sentBefore);
    expect(await rows('member')).toEqual([]);
  });

  it('leaves a second closed-account record when the new account is deleted too', async () => {
    const testApp = createTestApp();
    const { second, firstId, secondId } = await deleteAndRejoin(testApp);
    await deleteWith(testApp, second, await deletionCode(testApp, second));

    const closed = await rows<ClosedAccount>('closed_account');
    expect(closed.map((record) => record.email)).toEqual([
      'asha.rao@example.com',
      'asha.rao@example.com',
    ]);
    expect(new Set(closed.map((record) => record.id)).size).toBe(2);
    for (const id of [firstId, secondId]) expect(JSON.stringify(closed)).not.toContain(id);
    // One record of a deletion for each of the two accounts, and nothing else.
    const events = await rows<{ member_id: string; kind: string }>('account_event');
    expect(events.map((event) => `${event.member_id} ${event.kind}`).sort()).toEqual(
      [`${firstId} account_deleted`, `${secondId} account_deleted`].sort(),
    );
  });
});

describe('the closed-account record', () => {
  it('is deleted 180 days after the account was deleted, the next time anyone asks for a code', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await deleteWith(testApp, member, await deletionCode(testApp, member));

    testApp.clock.advance(180 * DAY - 1);
    await requestCode(testApp, { email: newEmail() });
    expect(await rows('closed_account')).toHaveLength(1);

    testApp.clock.advance(1);
    await requestCode(testApp, { email: newEmail() });
    expect(await rows('closed_account')).toEqual([]);
  });

  it('is in no answer of any route, to anyone', async () => {
    const testApp = createTestApp();
    const first = await signUp(testApp, { email: 'asha.rao@example.com' });
    testApp.clock.advance(3 * DAY);
    await deleteWith(testApp, first, await deletionCode(testApp, first));
    const [closed] = await rows<ClosedAccount>('closed_account');
    const [deletion] = await rows<{ member_id: string }>('account_event');
    testApp.clock.advance(7 * DAY);
    const rejoined = await signUp(testApp, { email: 'asha.rao@example.com' });
    const other = await signUp(testApp, { client: androidApp });

    // What only the closed record holds: its identifiers and its dates.
    const kept = [
      closed?.id,
      // The identifier the deleted account had, which only the record of the deletion holds.
      deletion?.member_id,
      new Date(closed?.joined_at ?? '').toISOString(),
      new Date(closed?.deleted_at ?? '').toISOString(),
      new Date(closed?.purge_after ?? '').toISOString(),
      'former',
      'purge',
      'deletedAt',
      'closed',
    ];
    const bodies: Partial<Record<RouteName, unknown>> = {
      checkInvitation: { invitationCode: 'anything' },
      requestSignInCode: { email: 'asha.rao@example.com' },
      verifySignInCode: { email: 'asha.rao@example.com', code: '000000' },
      deleteAccount: { code: '000000' },
    };
    const answers: string[] = [];
    for (const who of [browser, first.client, rejoined.client, other.client]) {
      for (const name of Object.keys(routes) as RouteName[]) {
        if (name === 'signOut') continue;
        const response = await call(testApp, name, {
          client: who,
          ...(name in bodies ? { body: bodies[name] } : {}),
          ...(name === 'member' ? { params: { profileId: UNKNOWN_PROFILE_ID } } : {}),
        });
        answers.push(`${name}: ${await response.text()} ${JSON.stringify([...response.headers])}`);
      }
    }
    await testApp.settle();
    answers.push(rejoined.response.headers.get('Set-Cookie') ?? '');
    expect(sessionCookieOf(rejoined.response)).not.toBeNull();

    const everything = answers.join('\n');
    for (const value of kept) {
      expect(everything, String(value)).not.toContain(String(value));
    }
    // The address itself is the new account's, and its dates are the new ones.
    const shown = accountResponseSchema.parse(await (await account(testApp, rejoined)).json());
    expect(shown.joinedAt).toBe(testApp.clock.now().toISOString());
  });

  it('is written and deleted by one module only, and read only to send a breach notice to former members', () => {
    const source = fileURLToPath(new URL('../src', import.meta.url));
    const files: string[] = [];
    const walk = (directory: string) => {
      for (const name of readdirSync(directory)) {
        const path = join(directory, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (path.endsWith('.ts')) files.push(path);
      }
    };
    walk(source);
    expect(files.length).toBeGreaterThan(20);

    const naming = files
      .filter((file) => /closedAccount\b|closed_account/.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(source.length + 1))
      .sort();
    // A breach notice also goes to every former member whose record is kept
    // (decided by the founder on 2026-12-01): the module that sends notices
    // reads the address and the identifier of a record still kept, and
    // keeps which notice it sent with the record.
    expect(naming).toEqual([
      'modules/accounts/index.ts',
      'modules/accounts/schema.ts',
      'modules/member-notices/index.ts',
      'modules/member-notices/schema.ts',
    ]);
    const notices = readFileSync(join(source, 'modules/member-notices/index.ts'), 'utf8');
    expect(notices).not.toMatch(/(insert|update|delete)\(closedAccount\)/);
    expect(notices.match(/from\(closedAccount\)/g)).toHaveLength(1);

    // In the accounts module it is written and deleted, never read back.
    const accounts = readFileSync(join(source, 'modules/accounts/index.ts'), 'utf8');
    expect(accounts).toMatch(/insert\(closedAccount\)/);
    expect(accounts).toMatch(/delete\(closedAccount\)/);
    expect(accounts).not.toMatch(/from\(closedAccount\)/);
    expect(accounts).not.toMatch(/update\(closedAccount\)/);
  });
});
