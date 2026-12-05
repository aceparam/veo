import { errorResponseSchema, SIGN_IN_CODE_LENGTH, sessionResponseSchema } from '@app/contract';
import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { findMemberByEmail, setMemberStatus } from '../src/modules/accounts/index.ts';
import { revokeInvitation } from '../src/modules/invitations/index.ts';
import { hashSecret } from '../src/modules/secrets/index.ts';
import type { TestApp } from './support/app.ts';
import {
  createTestApp,
  NO_WRONG_CODE_WAITS,
  CURRENT_AGREEMENTS,
  TEST_START_TIME,
} from './support/app.ts';
import { fileTestDatabase, migrateTestSchema } from './support/database.ts';
import type { Person } from './support/flows.ts';
import {
  androidApp,
  call,
  deletionCode,
  invite,
  latestCode,
  newEmail,
  requestCode,
  signUp,
  signUpRequest,
} from './support/flows.ts';

const MINUTE = 60 * 1000;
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

function verifyWith(testApp: TestApp, email: string, code: string, options = {}) {
  return call(testApp, 'verifySignInCode', { body: { email, code }, ...options });
}

/** An error answer without the identifier that differs between any two requests. */
async function refusal(response: Response) {
  const { requestId: _requestId, ...rest } = errorResponseSchema.parse(await response.json());
  return { status: response.status, ...rest };
}

const NOT_ACCEPTED = {
  status: 400,
  code: 'code_not_accepted',
  message: 'The code was not accepted.',
};

/** A code that is certainly not the one that was sent. */
function wrongCode(right: string, offset = 1): string {
  return String((Number(right) + offset) % 10 ** SIGN_IN_CODE_LENGTH).padStart(
    SIGN_IN_CODE_LENGTH,
    '0',
  );
}

/** A member with a code waiting, and that code. */
async function memberWithCode(testApp: TestApp): Promise<{ member: Person; code: string }> {
  const member = await signUp(testApp);
  await requestCode(testApp, { email: member.email });
  return { member, code: latestCode(testApp, member.email) };
}

describe('a correct code', () => {
  it('signs a member in: the answer is their account, and the session it starts works', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);

    const response = await verifyWith(testApp, member.email, code, { client: androidApp });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const json: unknown = await response.json();
    const body = sessionResponseSchema.parse(json);
    expect(json).toEqual(body);
    expect(body.account).toEqual({
      email: member.email,
      joinedAt: TEST_START_TIME.toISOString(),
      agreements: {
        age18OrOver: {
          version: CURRENT_AGREEMENTS.age18OrOver,
          acceptedAt: TEST_START_TIME.toISOString(),
        },
        emailUse: {
          version: CURRENT_AGREEMENTS.emailUse,
          acceptedAt: TEST_START_TIME.toISOString(),
        },
        terms: { version: CURRENT_AGREEMENTS.terms, acceptedAt: TEST_START_TIME.toISOString() },
      },
    });

    const account = await call(testApp, 'account', {
      client: { ...androidApp, Authorization: `Bearer ${body.sessionToken ?? ''}` },
    });
    expect(account.status).toBe(200);
  });

  it('then stops working: it is deleted when it is used', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);
    expect(await rows('sign_in_code')).toHaveLength(1);

    expect((await verifyWith(testApp, member.email, code)).status).toBe(200);
    expect(await rows('sign_in_code')).toEqual([]);
    expect(await refusal(await verifyWith(testApp, member.email, code))).toEqual(NOT_ACCEPTED);
  });

  it('works until just before ten minutes have passed, and not at ten minutes', async () => {
    const testApp = createTestApp();
    const first = await memberWithCode(testApp);
    testApp.clock.advance(10 * MINUTE - 1);
    expect((await verifyWith(testApp, first.member.email, first.code)).status).toBe(200);

    await requestCode(testApp, { email: first.member.email });
    const second = latestCode(testApp, first.member.email);
    testApp.clock.advance(10 * MINUTE);
    expect(await refusal(await verifyWith(testApp, first.member.email, second))).toEqual(
      NOT_ACCEPTED,
    );
  });

  it('is accepted with the address typed in other capitals and with spaces around the code', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp, { email: 'asha.rao@example.com' });
    await requestCode(testApp, { email: member.email });

    const response = await verifyWith(
      testApp,
      ' Asha.Rao@EXAMPLE.com ',
      ` ${latestCode(testApp, member.email)} `,
    );
    expect(response.status).toBe(200);
  });

  it('is recorded as a sign-in, with the account identifier, the kind and the time and nothing else', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);
    await db.execute(sql`truncate table account_event`);
    testApp.clock.advance(3 * MINUTE);

    await verifyWith(testApp, member.email, code, { network: '203.0.113.7' });

    const record = await findMemberByEmail(db, member.email);
    const events = await rows<Record<string, unknown>>('account_event');
    expect(events).toHaveLength(1);
    expect(Object.keys(events[0] ?? {}).sort()).toEqual(['at', 'id', 'kind', 'member_id']);
    expect(events[0]).toMatchObject({ member_id: record?.id, kind: 'signed_in' });
    expect(new Date(String(events[0]?.at))).toEqual(testApp.clock.now());
    expect(JSON.stringify(events)).not.toContain('203.0.113.7');
  });
});

describe('a correct code that was sent for sign-up', () => {
  it('creates the account, marks the invitation as used and stores the three agreements, together', async () => {
    const testApp = createTestApp();
    const email = newEmail();
    const invitationCode = await invite(testApp);
    await requestCode(testApp, signUpRequest(email, invitationCode));
    expect(await rows('member')).toEqual([]);

    testApp.clock.advance(2 * MINUTE);
    const joined = testApp.clock.now();
    const response = await verifyWith(testApp, email, latestCode(testApp, email));
    expect(response.status).toBe(200);
    expect(sessionResponseSchema.parse(await response.json()).account).toMatchObject({
      email,
      joinedAt: joined.toISOString(),
    });

    const members = await rows<{ id: string; email: string; status: string }>('member');
    expect(members).toEqual([expect.objectContaining({ email, status: 'active' })]);
    const memberId = members[0]?.id;

    const invitations = await rows<Record<string, unknown>>('invitation');
    expect(invitations).toEqual([
      expect.objectContaining({
        code_hash: hashSecret(invitationCode),
        used_by_member_id: memberId,
      }),
    ]);
    expect(new Date(String(invitations[0]?.used_at))).toEqual(joined);

    const agreements = await rows<{
      kind: string;
      version: string;
      accepted_at: string;
      member_id: string;
    }>('agreement');
    expect(
      agreements
        .map(({ kind, version, member_id }) => ({ kind, version, member_id }))
        .sort((a, b) => a.kind.localeCompare(b.kind)),
    ).toEqual([
      { kind: 'age_18_or_over', version: CURRENT_AGREEMENTS.age18OrOver, member_id: memberId },
      { kind: 'email_use', version: CURRENT_AGREEMENTS.emailUse, member_id: memberId },
      { kind: 'terms', version: CURRENT_AGREEMENTS.terms, member_id: memberId },
    ]);
    for (const agreement of agreements) {
      expect(new Date(agreement.accepted_at)).toEqual(joined);
    }

    expect(
      (await rows<{ kind: string }>('account_event')).map((event) => event.kind).sort(),
    ).toEqual(['account_created', 'signed_in']);
    expect(await rows('sign_in_code')).toEqual([]);
    // The invitation cannot create a second account.
    expect((await call(testApp, 'checkInvitation', { body: { invitationCode } })).status).toBe(400);
  });

  it('stores only what sign-in needs about the person: the address, the status and the date', async () => {
    const testApp = createTestApp();
    await signUp(testApp);
    const [member] = await rows<Record<string, unknown>>('member');
    expect(Object.keys(member ?? {}).sort()).toEqual(['created_at', 'email', 'id', 'status']);
  });

  it('is refused with invitation_not_valid, and creates nothing, when the invitation was revoked in the meantime', async () => {
    const testApp = createTestApp();
    const email = newEmail();
    const invitationCode = await invite(testApp);
    await requestCode(testApp, signUpRequest(email, invitationCode));
    await revokeInvitation(db, invitationCode, testApp.clock.now());

    const code = latestCode(testApp, email);
    expect(await refusal(await verifyWith(testApp, email, code))).toEqual({
      status: 400,
      code: 'invitation_not_valid',
      message: 'The invitation is not valid.',
    });
    expect(await rows('member')).toEqual([]);
    expect(await rows('agreement')).toEqual([]);
    expect(await rows('session')).toEqual([]);
    expect(await rows('account_event')).toEqual([]);
    // The code is finished: it is refused like any other from now on.
    expect(await rows('sign_in_code')).toEqual([]);
    expect(await refusal(await verifyWith(testApp, email, code))).toEqual(NOT_ACCEPTED);
  });

  it('is refused when the invitation expired between the request and the code', async () => {
    const testApp = createTestApp();
    const email = newEmail();
    const invitationCode = await invite(testApp);
    testApp.clock.advance(14 * 24 * 60 * MINUTE - 5 * MINUTE);
    await requestCode(testApp, signUpRequest(email, invitationCode));
    testApp.clock.advance(5 * MINUTE);

    expect(
      await refusal(await verifyWith(testApp, email, latestCode(testApp, email))),
    ).toMatchObject({ code: 'invitation_not_valid' });
    expect(await rows('member')).toEqual([]);
  });

  it('cannot be had without an invitation: nobody else is ever sent one', async () => {
    const testApp = createTestApp();
    const email = newEmail();
    await requestCode(testApp, { email });
    await requestCode(testApp, signUpRequest(email, 'not-an-invitation'));

    expect(testApp.emails.sent).toEqual([]);
    for (const guess of ['000000', '123456', '999999']) {
      expect(await refusal(await verifyWith(testApp, email, guess))).toEqual(NOT_ACCEPTED);
    }
    expect(await rows('member')).toEqual([]);
  });
});

// Decision 1 of harden-sign-in: every code issued has eight digits; a code
// of six still has a valid shape, for apps built before, and never matches.
describe('the length of a code', () => {
  it('is eight digits in every email: to sign up, to sign in and to delete an account', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await requestCode(testApp, { email: member.email });
    const signIn = latestCode(testApp, member.email);
    const deletion = await deletionCode(testApp, member);
    for (const code of [signIn, deletion]) expect(code).toMatch(/^[0-9]{8}$/);
    for (const message of testApp.emails.sent) {
      expect(message.text).toMatch(/(?<![0-9])[0-9]{8}(?![0-9])/);
      expect(message.text).not.toMatch(/(?<![0-9])[0-9]{6}(?![0-9])/);
    }
  });

  it('refuses a six-digit code of the right shape as not accepted, like any wrong code', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);
    // The first six digits of the real code, and the last six: neither matches.
    for (const six of [code.slice(0, 6), code.slice(2)]) {
      expect(await refusal(await verifyWith(testApp, member.email, six))).toEqual(NOT_ACCEPTED);
    }
    // The real code still works.
    expect((await verifyWith(testApp, member.email, code)).status).toBe(200);
  });

  it('accepts the code typed with a space or a hyphen in the middle', async () => {
    const testApp = createTestApp();
    const spaced = await memberWithCode(testApp);
    const withSpace = `${spaced.code.slice(0, 4)} ${spaced.code.slice(4)}`;
    expect((await verifyWith(testApp, spaced.member.email, withSpace)).status).toBe(200);

    const hyphened = await memberWithCode(testApp);
    const withHyphen = `${hyphened.code.slice(0, 4)}-${hyphened.code.slice(4)}`;
    expect((await verifyWith(testApp, hyphened.member.email, withHyphen)).status).toBe(200);
  });

  it('refuses a code of seven or nine digits, or with other characters, as a request of the wrong shape', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);
    for (const shape of [code.slice(1), `${code}1`, `${code.slice(0, 4)}.${code.slice(4)}`]) {
      const answer = await refusal(await verifyWith(testApp, member.email, shape));
      expect(answer).toMatchObject({ status: 400, code: 'invalid_request' });
    }
  });
});

describe('a code that is not accepted', () => {
  it('gets one answer, code_not_accepted, whether it is wrong, expired, used, superseded, exhausted, for a suspended member or for an address with no code', async () => {
    const testApp = createTestApp({ limits: NO_WRONG_CODE_WAITS });
    const answers: Record<string, unknown> = {};

    const wrong = await memberWithCode(testApp);
    answers.wrong = await refusal(
      await verifyWith(testApp, wrong.member.email, wrongCode(wrong.code)),
    );

    const used = await memberWithCode(testApp);
    await verifyWith(testApp, used.member.email, used.code);
    answers.used = await refusal(await verifyWith(testApp, used.member.email, used.code));

    const superseded = await memberWithCode(testApp);
    await requestCode(testApp, { email: superseded.member.email });
    answers.superseded = await refusal(
      await verifyWith(testApp, superseded.member.email, superseded.code),
    );

    const exhausted = await memberWithCode(testApp);
    for (let tries = 1; tries <= 5; tries += 1) {
      await verifyWith(testApp, exhausted.member.email, wrongCode(exhausted.code, tries));
    }
    answers.exhausted = await refusal(
      await verifyWith(testApp, exhausted.member.email, exhausted.code),
    );

    const suspended = await memberWithCode(testApp);
    const record = await findMemberByEmail(db, suspended.member.email);
    await setMemberStatus(db, record?.id ?? '', 'suspended');
    answers.suspended = await refusal(
      await verifyWith(testApp, suspended.member.email, suspended.code),
    );

    answers.noCode = await refusal(await verifyWith(testApp, newEmail(), '123456'));

    const expired = await memberWithCode(testApp);
    testApp.clock.advance(10 * MINUTE);
    answers.expired = await refusal(await verifyWith(testApp, expired.member.email, expired.code));

    for (const [why, answer] of Object.entries(answers)) {
      expect(answer, why).toEqual(NOT_ACCEPTED);
    }
  });

  it('leaves the right code working when a wrong one was tried fewer than five times', async () => {
    const testApp = createTestApp({ limits: NO_WRONG_CODE_WAITS });
    const { member, code } = await memberWithCode(testApp);
    for (let tries = 1; tries <= 4; tries += 1) {
      expect(
        await refusal(await verifyWith(testApp, member.email, wrongCode(code, tries))),
      ).toEqual(NOT_ACCEPTED);
    }
    expect((await verifyWith(testApp, member.email, code)).status).toBe(200);
  });

  it('stops working after five wrong attempts, even when the right code is entered next', async () => {
    const testApp = createTestApp({ limits: NO_WRONG_CODE_WAITS });
    const { member, code } = await memberWithCode(testApp);
    for (let tries = 1; tries <= 5; tries += 1) {
      await verifyWith(testApp, member.email, wrongCode(code, tries));
    }

    expect(await refusal(await verifyWith(testApp, member.email, code))).toEqual(NOT_ACCEPTED);
    expect(await rows('session')).toHaveLength(1); // the one from signing up
    // A new code is the way on.
    await requestCode(testApp, { email: member.email });
    expect(
      (await verifyWith(testApp, member.email, latestCode(testApp, member.email))).status,
    ).toBe(200);
  });

  it('is replaced by a newer code, which works while the older one does not', async () => {
    const testApp = createTestApp();
    const { member, code: older } = await memberWithCode(testApp);
    testApp.clock.advance(MINUTE);
    await requestCode(testApp, { email: member.email });
    const newer = latestCode(testApp, member.email);

    if (older !== newer) {
      expect(await refusal(await verifyWith(testApp, member.email, older))).toEqual(NOT_ACCEPTED);
    }
    expect((await verifyWith(testApp, member.email, newer)).status).toBe(200);
  });

  it('works only for the address it was sent to', async () => {
    const testApp = createTestApp();
    const asha = await memberWithCode(testApp);
    const ravi = await memberWithCode(testApp);

    if (asha.code !== ravi.code) {
      expect(await refusal(await verifyWith(testApp, ravi.member.email, asha.code))).toEqual(
        NOT_ACCEPTED,
      );
    }
    // Each still signs in with their own.
    expect((await verifyWith(testApp, asha.member.email, asha.code)).status).toBe(200);
    expect((await verifyWith(testApp, ravi.member.email, ravi.code)).status).toBe(200);
  });

  it('works only for the purpose it was sent for: a code to delete an account does not sign anyone in', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const forDeletion = await deletionCode(testApp, member);
    const sessionsBefore = (await rows('session')).length;

    expect(await refusal(await verifyWith(testApp, member.email, forDeletion))).toEqual(
      NOT_ACCEPTED,
    );
    expect(await rows('session')).toHaveLength(sessionsBefore);
    // It was never looked at, so it was not counted as an attempt either.
    expect(await rows<{ attempts: number }>('sign_in_code')).toEqual([
      expect.objectContaining({ purpose: 'delete_account', attempts: 0 }),
    ]);
  });

  it('that was sent before a suspension is refused after it, and stays refused when the suspension is lifted', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);
    const record = await findMemberByEmail(db, member.email);
    const sessionsBefore = (await rows('session')).length;

    // Only the status changes here, so it is verification itself that refuses.
    await setMemberStatus(db, record?.id ?? '', 'suspended');
    expect(await rows('sign_in_code')).toHaveLength(1);
    expect(await refusal(await verifyWith(testApp, member.email, code))).toEqual(NOT_ACCEPTED);
    expect(await rows('session')).toHaveLength(sessionsBefore);

    await setMemberStatus(db, record?.id ?? '', 'active');
    expect(await refusal(await verifyWith(testApp, member.email, code))).toEqual(NOT_ACCEPTED);
  });

  it('is logged as a failed verification with the request identifier, and with neither the code nor the address', async () => {
    const testApp = createTestApp();
    const { member, code } = await memberWithCode(testApp);
    const guess = wrongCode(code);
    testApp.logLines.length = 0;

    const response = await verifyWith(testApp, member.email, guess);

    const failures = testApp.logEntries().filter((entry) => entry.event === 'verification_failed');
    expect(failures).toEqual([
      expect.objectContaining({
        level: 'info',
        requestId: response.headers.get('X-Request-Id'),
        code: 'code_not_accepted',
      }),
    ]);
    expect(Object.keys(failures[0] ?? {}).sort()).toEqual([
      'code',
      'event',
      'level',
      'requestId',
      'time',
    ]);
    const logged = testApp.logLines.join('\n');
    expect(logged).not.toContain(guess);
    expect(logged).not.toContain(code);
    expect(logged).not.toContain(member.email);
    expect(logged).not.toContain(member.email.split('@')[0]);
  });

  it.each([
    ['five digits', '12345'],
    ['seven digits', '1234567'],
    ['letters', 'abcdef'],
    ['digits from another script', '१२३४५६'],
    ['nothing', ''],
  ])(
    'is refused as invalid_request, and not counted as an attempt, when it is %s',
    async (_name, code) => {
      const testApp = createTestApp();
      const { member } = await memberWithCode(testApp);

      const response = await verifyWith(testApp, member.email, code);
      expect(response.status).toBe(400);
      expect(errorResponseSchema.parse(await response.json()).code).toBe('invalid_request');
      expect(await rows<{ attempts: number }>('sign_in_code')).toEqual([
        expect.objectContaining({ attempts: 0 }),
      ]);
    },
  );
});

describe('guesses that arrive at the same moment', () => {
  it('are counted one by one: of twenty wrong codes at once, five are tried, and the code is finished', async () => {
    const testApp = createTestApp({ limits: NO_WRONG_CODE_WAITS });
    const { member, code } = await memberWithCode(testApp);

    const responses = await Promise.all(
      Array.from({ length: 20 }, (_unused, index) =>
        verifyWith(testApp, member.email, wrongCode(code, index + 1)),
      ),
    );
    expect(responses.map((response) => response.status)).toEqual(
      Array.from({ length: 20 }, () => 400),
    );

    // Twenty arrived; the count stopped at five, so only five were ever compared.
    expect(await rows<{ attempts: number }>('sign_in_code')).toEqual([
      expect.objectContaining({ attempts: 5 }),
    ]);
    expect(await refusal(await verifyWith(testApp, member.email, code))).toEqual(NOT_ACCEPTED);
  });

  it('cannot find the code by trying many at once: at most five of a hundred guesses are compared', async () => {
    const testApp = createTestApp({
      limits: { ...NO_WRONG_CODE_WAITS, requestsPerNetworkOrigin: 1000 },
    });
    const { member, code } = await memberWithCode(testApp);
    const sessionsBefore = (await rows('session')).length;

    // The hundred guesses include the right code, last of all.
    const guesses = [
      ...Array.from({ length: 99 }, (_unused, index) => wrongCode(code, index + 1)),
      code,
    ];
    const responses = await Promise.all(
      guesses.map((guess) => verifyWith(testApp, member.email, guess)),
    );

    const signedIn = responses.filter((response) => response.status === 200).length;
    expect(signedIn).toBeLessThanOrEqual(1);
    expect((await rows('session')).length).toBe(sessionsBefore + signedIn);
    const left = await rows<{ attempts: number }>('sign_in_code');
    // Either the right code was among the five that were tried, and is used
    // up, or it was not, and the code is finished at five attempts.
    expect(left).toEqual(signedIn === 1 ? [] : [expect.objectContaining({ attempts: 5 })]);
  });

  it('use a code once: of twenty requests with the right code at once, one signs in', async () => {
    const testApp = createTestApp({ limits: NO_WRONG_CODE_WAITS });
    const { member, code } = await memberWithCode(testApp);
    const sessionsBefore = (await rows('session')).length;

    const responses = await Promise.all(
      Array.from({ length: 20 }, () => verifyWith(testApp, member.email, code)),
    );

    expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
    expect(responses.filter((response) => response.status === 400)).toHaveLength(19);
    expect(await rows('session')).toHaveLength(sessionsBefore + 1);
    expect(await rows('sign_in_code')).toEqual([]);
  });

  it('create one account from one sign-up code, however often it is sent at once', async () => {
    const testApp = createTestApp();
    const email = newEmail();
    await requestCode(testApp, signUpRequest(email, await invite(testApp)));
    const code = latestCode(testApp, email);

    const responses = await Promise.all(
      Array.from({ length: 10 }, () => verifyWith(testApp, email, code)),
    );

    expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
    expect(await rows('member')).toHaveLength(1);
    expect(await rows('agreement')).toHaveLength(3);
    expect(await rows('session')).toHaveLength(1);
  });
});

describe('two people with the same invitation', () => {
  it('who complete sign-up at the same moment: exactly one account is created and the other is told the invitation is not valid', async () => {
    // Several rounds, since which of the two the database lets through first is not ours to choose.
    for (let round = 0; round < 6; round += 1) {
      await db.execute(
        sql`truncate table sign_in_code, session, agreement, invitation, account_event, member cascade`,
      );
      const testApp = createTestApp();
      const invitationCode = await invite(testApp);
      const [first, second] = [newEmail(), newEmail()];
      await requestCode(testApp, signUpRequest(first, invitationCode));
      await requestCode(testApp, signUpRequest(second, invitationCode));

      const responses = await Promise.all([
        verifyWith(testApp, first, latestCode(testApp, first)),
        verifyWith(testApp, second, latestCode(testApp, second)),
      ]);

      const statuses = responses.map((response) => response.status).sort();
      expect(statuses).toEqual([200, 400]);
      const loser = responses.find((response) => response.status === 400);
      expect(await refusal(loser ?? new Response())).toMatchObject({
        code: 'invitation_not_valid',
      });

      const members = await rows<{ id: string; email: string }>('member');
      expect(members).toHaveLength(1);
      const winner = responses[0]?.status === 200 ? first : second;
      expect(members[0]?.email).toBe(winner);
      // Nothing of the other person is left: no account, no agreements, no session, no code.
      expect(await rows('agreement')).toHaveLength(3);
      expect(await rows('session')).toHaveLength(1);
      expect(await rows('sign_in_code')).toEqual([]);
      expect(await rows('invitation')).toEqual([
        expect.objectContaining({ used_by_member_id: members[0]?.id }),
      ]);
    }
  });

  it('one after the other: the second is told the invitation is not valid', async () => {
    const testApp = createTestApp();
    const invitationCode = await invite(testApp);
    const [first, second] = [newEmail(), newEmail()];
    await requestCode(testApp, signUpRequest(first, invitationCode));
    await requestCode(testApp, signUpRequest(second, invitationCode));

    expect((await verifyWith(testApp, first, latestCode(testApp, first))).status).toBe(200);
    expect(
      await refusal(await verifyWith(testApp, second, latestCode(testApp, second))),
    ).toMatchObject({ code: 'invitation_not_valid' });
    expect((await rows<{ email: string }>('member')).map((member) => member.email)).toEqual([
      first,
    ]);
  });
});

describe('the limit on trying codes from one network origin', () => {
  it('allows twenty attempts an hour, then answers 429 with the time to wait, whatever the code', async () => {
    const testApp = createTestApp();
    const from = { network: '203.0.113.7' };
    for (let tries = 0; tries < 20; tries += 1) {
      expect((await verifyWith(testApp, newEmail(), '123456', from)).status).toBe(400);
    }

    const { member, code } = await memberWithCode(testApp);
    const limited = await verifyWith(testApp, member.email, code, from);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('3600');
    expect(errorResponseSchema.parse(await limited.json())).toMatchObject({
      code: 'too_many_requests',
      retryAfterSeconds: 3600,
    });
    // The refused request did not use up an attempt, and nobody else is held up.
    expect(await rows<{ attempts: number }>('sign_in_code')).toEqual([
      expect.objectContaining({ attempts: 0 }),
    ]);
    expect(
      (await verifyWith(testApp, member.email, code, { network: '198.51.100.24' })).status,
    ).toBe(200);
  });
});
