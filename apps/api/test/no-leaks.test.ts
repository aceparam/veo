import type { RouteName } from '@app/contract';
import { apiPaths } from '@app/contract';
import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createDatabase } from '../src/modules/database/index.ts';
import { hashSecret } from '../src/modules/secrets/index.ts';
import { DEVELOPMENT_EMAIL_EVENT, EmailDeliveryError } from '../src/modules/sign-in/index.ts';
import type { TestApp } from './support/app.ts';
import {
  createTestApp,
  CURRENT_AGREEMENTS,
  MEMBER_ORIGIN,
  SITE_ORIGIN,
  TEST_CONTACT,
  TEST_DOCUMENTS,
  UNREACHABLE_DATABASE_URL,
} from './support/app.ts';
import { fileTestDatabase, migrateTestSchema, testDatabaseUrl } from './support/database.ts';
import { TEST_HISTORY } from './support/documents.ts';
import { startEncryptedDatabase } from './support/encrypted-database.ts';
import { documentEnvironment, serviceEnvironment } from './support/environment.ts';
import { codeInText, codeOtherThan, UNISSUED_CODE } from './support/codes.ts';
import type { CallOptions } from './support/flows.ts';
import {
  androidApp,
  browser,
  call,
  codeIn,
  SESSION_COOKIE_NAME,
  sessionCookieOf,
  signUp,
  signUpRequest,
} from './support/flows.ts';
import { codesPrinted, runCommand } from './support/operator.ts';
import { runNode, startService } from './support/process.ts';
import {
  codeHandedOver,
  startResendStub,
  TEST_FROM_ADDRESS,
  TEST_FROM_NAME,
  TEST_SENDING_CREDENTIAL,
  VENDOR_ANSWER_MARKER,
} from './support/resend-stub.ts';

const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, code_failure, session, agreement, invitation, account_event, closed_account, member cascade`,
  ),
);

/** Addresses used below. Each is distinctive, so finding a part of one anywhere is a leak. */
const ASHA = 'asha.leaktest@example.com';
const RAVI = 'ravi.leaktest@example.com';
const STRANGER = 'stranger.leaktest@example.com';
const NETWORK = '203.0.113.77';

/** Makes requests and keeps every answer, to be searched afterwards. */
function recorder(testApp: TestApp) {
  const answers: Array<{ name: string; status: number; text: string }> = [];
  return {
    answers,
    async call(name: RouteName, options: CallOptions = {}): Promise<Response> {
      const response = await call(testApp, name, { network: NETWORK, ...options });
      const headers = [...response.headers]
        // The cookie is how a browser is given its session; it is not an error answer.
        .filter(([header]) => header !== 'set-cookie')
        .map(([header, value]) => `${header}: ${value}`)
        .join('\n');
      answers.push({
        name,
        status: response.status,
        text: `${headers}\n${await response.clone().text()}`,
      });
      return response;
    },
  };
}

describe('codes, invitation codes, session secrets and email addresses', () => {
  it('appear in no log line and no error answer, through every flow', async () => {
    const testApp = createTestApp({ limits: { codesPerAddress: 4 } });
    const record = recorder(testApp);
    const secrets = new Set<string>([ASHA, RAVI, STRANGER, 'leaktest', NETWORK]);
    const latest = (email: string) => {
      const code = codeIn(testApp.emails.sent.filter((message) => message.to === email).at(-1));
      secrets.add(code);
      return code;
    };
    /** The session an answer started, as the headers that carry it from then on. */
    const session = (
      response: Response,
      client: Readonly<Record<string, string>>,
    ): { secret: string; client: Record<string, string> } => {
      const fromCookie = sessionCookieOf(response);
      const body = JSON.parse(record.answers.at(-1)?.text.split('\n').at(-1) ?? '{}') as {
        sessionToken?: string;
      };
      const secret = fromCookie ?? body.sessionToken ?? '';
      expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
      secrets.add(secret);
      secrets.add(hashSecret(secret));
      return {
        secret,
        client: fromCookie
          ? { ...client, Cookie: `${SESSION_COOKIE_NAME}=${secret}` }
          : { ...client, Authorization: `Bearer ${secret}` },
      };
    };

    // The operator creates invitations.
    const created = await runCommand(testApp, [
      'invite:create',
      '--count',
      '3',
      '--label',
      'pilot-1',
    ]);
    const [invitation, second, toRevoke] = codesPrinted(created) as [string, string, string];
    for (const code of [invitation, second, toRevoke]) {
      secrets.add(code);
      secrets.add(hashSecret(code));
    }
    const revoked = await runCommand(testApp, ['invite:revoke'], toRevoke);

    // Invitations are checked: valid, revoked, unknown, malformed.
    await record.call('checkInvitation', { body: { invitationCode: invitation } });
    await record.call('checkInvitation', { body: { invitationCode: toRevoke } });
    await record.call('checkInvitation', {
      body: { invitationCode: 'unknown-invitation-code-leaktest' },
    });
    await record.call('checkInvitation', { body: { invitationCode: invitation, email: ASHA } });

    // Requests of the wrong shape, carrying what a person might type.
    await record.call('requestSignInCode', { body: { email: 'asha.leaktest at example.com' } });
    await record.call('requestSignInCode', { body: { email: ASHA, phone: '+91 98765 43210' } });
    await record.call('requestSignInCode', {
      body: {
        email: ASHA,
        signUp: { invitationCode: invitation, agreements: { ...CURRENT_AGREEMENTS, terms: 'old' } },
      },
    });
    await record.call('verifySignInCode', { body: { email: ASHA, code: 'leaktest-not-a-code' } });

    // Sign-up in a browser, with wrong codes on the way.
    await record.call('requestSignInCode', { body: signUpRequest(ASHA, invitation) });
    await testApp.settle();
    const signUpCode = latest(ASHA);
    const wrong = codeOtherThan(signUpCode);
    secrets.add(wrong);
    await record.call('verifySignInCode', { body: { email: ASHA, code: wrong } });
    await record.call('verifySignInCode', { body: { email: STRANGER, code: signUpCode } });
    const { client: asBrowser, secret: browserSecret } = session(
      await record.call('verifySignInCode', { body: { email: ASHA, code: signUpCode } }),
      browser,
    );
    // The same code again, and the invitation again.
    await record.call('verifySignInCode', { body: { email: ASHA, code: signUpCode } });
    await record.call('checkInvitation', { body: { invitationCode: invitation } });

    // A second person signs up in the Android app.
    await record.call('requestSignInCode', {
      client: androidApp,
      body: signUpRequest(RAVI, second),
    });
    await testApp.settle();
    const { client: asApp } = session(
      await record.call('verifySignInCode', {
        client: androidApp,
        body: { email: RAVI, code: latest(RAVI) },
      }),
      androidApp,
    );

    // Signed-in requests, good and refused.
    await record.call('account', { client: asBrowser });
    await record.call('account', { client: asApp });
    await record.call('account', { client: { ...asBrowser, Origin: SITE_ORIGIN } });
    await record.call('account', {
      client: {
        ...androidApp,
        Authorization: `Bearer ${browserSecret}`,
      },
    });
    await record.call('account', { client: browser });

    // Addresses that are sent nothing, an email that cannot be delivered, and the limit.
    await record.call('requestSignInCode', { body: { email: STRANGER } });
    await record.call('requestSignInCode', { body: signUpRequest(STRANGER, toRevoke) });
    testApp.emails.failWith(new Error(`550 mailbox ${ASHA} is unavailable`));
    await record.call('requestSignInCode', { body: { email: ASHA } });
    await testApp.settle();
    testApp.emails.failWith(null);
    await record.call('requestSignInCode', { body: { email: ASHA } });
    await testApp.settle();
    latest(ASHA);
    for (let asked = 0; asked < 3; asked += 1)
      await record.call('requestSignInCode', { body: { email: ASHA } });
    await testApp.settle();

    // Sign-out, and the session after it.
    await record.call('signOut', { client: asApp });
    await record.call('account', { client: asApp });

    // The operator sends every member a notice (task 5.1): refused once,
    // then sent; with no answer once, then sent again to that member alone;
    // and a breach notice, whose two sentences are typed.
    const notices = {
      context: {
        productName: null,
        contact: TEST_CONTACT,
        documentAddresses: {
          terms: TEST_DOCUMENTS.terms.url,
          privacyNotice: TEST_DOCUMENTS.privacyNotice.url,
        },
      },
      versions: {
        terms: TEST_DOCUMENTS.terms.version,
        privacyNotice: TEST_DOCUMENTS.privacyNotice.version,
        ageDeclaration: TEST_DOCUMENTS.ageDeclaration.version,
      },
      sender: testApp.emails,
      dailyAllowance: 100,
      history: TEST_HISTORY,
    };
    const notify = (args: string[], input?: string) =>
      runCommand(testApp, ['members:notify', ...args], input, { notices });
    const change = ['--kind', 'document-change', '--document', 'terms'];
    testApp.emails.failWith(new EmailDeliveryError('refused'));
    const noticeRuns = [await notify([...change, '--confirmed'])];
    testApp.emails.failWith(new Error(`550 mailbox ${ASHA} is unavailable`));
    noticeRuns.push(await notify([...change, '--confirmed']));
    testApp.emails.failWith(null);
    noticeRuns.push(
      await notify([...change, '--confirmed']),
      await notify([...change, '--confirmed', '--include-uncertain']),
      await notify(
        ['--kind', 'breach', '--date', '2026-12-01', '--dry-run'],
        'a copy of the database was left where others could read it.\nWe have removed it and are checking who opened it.',
      ),
      // An address typed where a sentence goes is refused, and not repeated.
      await notify(
        ['--kind', 'breach', '--date', '2026-12-01', '--confirmed'],
        `the address ${RAVI} was seen by someone else.\nWe are looking into it.`,
      ),
    );
    expect(noticeRuns.map((run) => run.exitCode)).toEqual([1, 1, 0, 0, 0, 1]);
    const noticeLines = noticeRuns.flatMap((run) => [...run.printed, ...run.complaints]);
    expect(noticeLines).toContain('Sent: 0. Not sent: 2. No answer, so not known: 0.');
    expect(noticeLines).toContain('Sent: 0. Not sent: 0. No answer, so not known: 2.');
    expect(noticeLines).toContain('Sent: 2. Not sent: 0. No answer, so not known: 0.');

    // The operator counts the accounts and the open invitations before
    // inviting anyone: counts only, never an address, a code, a label or an
    // identifier; and, by mistake, with an address typed after it.
    const counted = [
      await runCommand(testApp, ['members:count']),
      await runCommand(testApp, ['members:count', RAVI]),
    ];
    expect(counted.map((command) => command.exitCode)).toEqual([0, 1]);
    expect(counted[0]?.printed.join('\n')).toMatch(/^Accounts: \d+, of which suspended: \d+\./);
    const identifiers = await db.execute<{ id: string }>(
      sql`select id::text as id from member union all select id::text from invitation`,
    );
    expect(identifiers.rows.length).toBeGreaterThan(2);
    for (const command of counted) {
      const printed = [...command.printed, ...command.complaints, ...command.asked].join('\n');
      for (const { id } of identifiers.rows) expect(printed).not.toContain(id);
      expect(printed).not.toContain('pilot-1');
      expect(printed).not.toContain('@');
    }

    // The operator suspends, restores, ends sessions and deletes, with the
    // address on standard input; and, by mistake, with it on the command line.
    const commands = [
      ...noticeRuns,
      ...counted,
      await runCommand(testApp, ['account:suspend'], RAVI),
      await runCommand(testApp, ['account:restore'], RAVI),
      await runCommand(testApp, ['account:end-sessions'], RAVI),
      await runCommand(testApp, ['account:suspend'], STRANGER),
      await runCommand(testApp, ['account:delete'], STRANGER),
      await runCommand(testApp, ['account:suspend', RAVI]),
      await runCommand(testApp, ['account:delete', RAVI], RAVI),
      await runCommand(testApp, ['account:restore'], `${RAVI}, ${STRANGER}`),
      await runCommand(testApp, ['invite:revoke', second]),
      await runCommand(testApp, ['invite:revoke'], 'unknown-invitation-code-leaktest'),
      await runCommand(testApp, ['account:delete'], RAVI),
      await runCommand(testApp, ['account:delete'], RAVI),
      await runCommand(testApp, ['data:purge']),
      revoked,
    ];
    expect(
      commands.slice(noticeRuns.length + counted.length).map((command) => command.exitCode),
    ).toEqual([0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0]);

    // Deleting an account: a wrong code, a sign-in code, then the right one.
    await record.call('requestAccountDeletionCode', { client: asBrowser });
    await testApp.settle();
    const deletion = latest(ASHA);
    await record.call('deleteAccount', { client: asBrowser, body: { code: wrong } });
    await record.call('deleteAccount', { client: asBrowser, body: { code: 'leaktest' } });
    await record.call('deleteAccount', { client: asBrowser, body: { code: deletion } });
    await record.call('account', { client: asBrowser });
    await record.call('deleteAccount', { client: asBrowser, body: { code: deletion } });
    await testApp.settle();

    // A breach notice, which also goes to every former member whose
    // closed-account record is kept (decided by the founder on 2026-12-01):
    // refused once, then with no answer for an address that the failure
    // names, then sent, then sent again to those not known.
    const breach = ['--kind', 'breach', '--date', '2026-12-01'];
    const breachWords =
      'an email with every address was sent to the wrong place.\nWe have asked for it to be deleted and are finding out more.';
    const closed = await db.execute<{ email: string }>(sql`select email from closed_account`);
    expect(closed.rows.map((row) => row.email)).toEqual(expect.arrayContaining([RAVI, ASHA]));
    testApp.emails.failWith(new EmailDeliveryError('refused'));
    const formerRuns = [await notify([...breach, '--confirmed'], breachWords)];
    testApp.emails.failWith(new Error(`550 mailbox ${RAVI} and ${ASHA} are unavailable`));
    formerRuns.push(await notify([...breach, '--confirmed'], breachWords));
    testApp.emails.failWith(null);
    formerRuns.push(
      await notify([...breach, '--dry-run'], breachWords),
      await notify([...breach, '--confirmed', '--include-uncertain'], breachWords),
    );
    expect(formerRuns.map((run) => run.exitCode)).toEqual([1, 1, 0, 0]);
    const formerLines = formerRuns.flatMap((run) => [...run.printed, ...run.complaints]);
    expect(formerLines.join('\n')).toMatch(/To former members: sent: 0\. Not sent: [1-9]/);
    expect(formerLines.join('\n')).toMatch(/To former members: sent: [1-9]\d*\. Not sent: 0\./);
    const toFormer = testApp.emails.sent.filter((sent) =>
      sent.text.startsWith('This is a message to every member and former member'),
    );
    expect(toFormer.map((sent) => sent.to)).toEqual(expect.arrayContaining([RAVI, ASHA]));
    for (const sent of toFormer) {
      // One recipient, and nobody else's address in the words.
      for (const other of [RAVI, ASHA, STRANGER].filter((address) => address !== sent.to)) {
        expect(sent.text).not.toContain(other);
      }
    }
    commands.push(...formerRuns);

    // The journey really happened: accounts were made and one was deleted.
    const statuses = record.answers.map((answer) => `${answer.name} ${answer.status}`);
    for (const expected of [
      'checkInvitation 200',
      'checkInvitation 400',
      'requestSignInCode 202',
      'requestSignInCode 400',
      'requestSignInCode 429',
      'verifySignInCode 200',
      'verifySignInCode 400',
      'account 200',
      'account 401',
      'signOut 200',
      'requestAccountDeletionCode 202',
      'deleteAccount 400',
      'deleteAccount 200',
      'deleteAccount 401',
    ]) {
      expect(statuses, expected).toContain(expected);
    }
    expect(testApp.emails.sent.length).toBeGreaterThanOrEqual(4);
    expect(secrets.size).toBeGreaterThan(15);

    // No log line holds any of it.
    expect(testApp.logLines.length).toBeGreaterThan(record.answers.length);
    for (const line of testApp.logLines) {
      for (const secret of secrets) expect(line, `log line holds ${secret}`).not.toContain(secret);
      expect(line).not.toContain('98765');
      expect(line).not.toContain('@');
    }
    // The failed delivery and the failed verifications are in the log, so it was not simply empty.
    const events = testApp.logEntries().map((entry) => entry.event);
    expect(events).toContain('background_task_failed');
    expect(events).toContain('verification_failed');

    // No error answer holds any of it.
    const errors = record.answers.filter((answer) => answer.status >= 400);
    expect(errors.length).toBeGreaterThan(15);
    for (const answer of errors) {
      for (const secret of secrets) {
        expect(answer.text, `${answer.name} ${answer.status} holds ${secret}`).not.toContain(
          secret,
        );
      }
      expect(answer.text).not.toContain('98765');
      expect(answer.text).not.toContain('leaktest');
    }

    // What the account commands print holds no address either.
    for (const command of commands) {
      const printed = [...command.printed, ...command.complaints, ...command.asked].join('\n');
      for (const secret of secrets) expect(printed).not.toContain(secret);
    }
  });

  it('stay out of the log when a database statement that carries them fails', async () => {
    const testApp = createTestApp();
    const record = recorder(testApp);
    await record.call('requestSignInCode', { body: signUpRequest(ASHA, 'x') });
    await testApp.settle();
    testApp.logLines.length = 0;

    // The statement that tries a code is given the address. Make it fail.
    await db.execute(sql`alter table sign_in_code rename to sign_in_code_moved`);
    try {
      const failed = await record.call('verifySignInCode', {
        body: { email: ASHA, code: UNISSUED_CODE },
      });
      expect(failed.status).toBe(500);
      expect(await failed.json()).toMatchObject({ code: 'internal_error' });
      expect(failed.headers.get('Cache-Control')).toBe('no-store');
      // And the statement that stores a code, which runs after the answer.
      await db.execute(sql`alter table member rename to member_moved`);
      const alsoFailed = await record.call('requestSignInCode', { body: { email: ASHA } });
      expect(alsoFailed.status).toBe(500);
    } finally {
      await db.execute(sql`alter table if exists member_moved rename to member`);
      await db.execute(sql`alter table sign_in_code_moved rename to sign_in_code`);
    }

    const failures = testApp.logEntries().filter((entry) => entry.event === 'unhandled_error');
    expect(failures).toHaveLength(2);
    expect(failures[0]).toMatchObject({ errorName: 'Error', reason: '42P01' });
    // Where it failed is still there for the operator.
    expect(String(failures[0]?.stack)).toContain('codes.ts');
    for (const line of testApp.logLines) {
      expect(line).not.toContain('leaktest');
      expect(line).not.toContain(UNISSUED_CODE);
      expect(line).not.toContain('params');
      expect(line).not.toMatch(/update "sign_in_code"|select .* from "member"/i);
    }
    for (const answer of record.answers.filter((candidate) => candidate.status >= 400)) {
      expect(answer.text).not.toContain('leaktest');
      expect(answer.text).not.toContain('sign_in_code');
    }
  });

  it('stay out of the log when the database cannot be reached at all', async () => {
    const unreachable = createDatabase({ url: UNREACHABLE_DATABASE_URL, timeoutMs: 300 });
    try {
      const testApp = createTestApp({ db: unreachable.db });
      for (const [name, body] of [
        ['requestSignInCode', { email: ASHA }],
        ['verifySignInCode', { email: ASHA, code: UNISSUED_CODE }],
        ['checkInvitation', { invitationCode: 'unknown-invitation-code-leaktest' }],
      ] as const) {
        const response = await call(testApp, name, { body });
        expect(response.status).toBe(500);
        expect(await response.text()).not.toContain('leaktest');
      }
      const response = await call(testApp, 'account', {
        client: { ...androidApp, Authorization: `Bearer ${'s'.repeat(43)}` },
      });
      expect(response.status).toBe(500);

      expect(
        testApp.logEntries().filter((entry) => entry.event === 'unhandled_error'),
      ).toHaveLength(4);
      for (const line of testApp.logLines) {
        expect(line).not.toContain('leaktest');
        expect(line).not.toContain(UNISSUED_CODE);
        expect(line).not.toContain('s'.repeat(43));
        expect(line).not.toContain(hashSecret('s'.repeat(43)));
      }
    } finally {
      await unreachable.close();
    }
  });
});

describe('profile text', () => {
  // add-member-profiles: "Profile text never reaches a log". Each value is
  // distinctive, so finding a part of one anywhere is a leak.
  const NAME = 'Leakmarker Displayname';
  const ROLE = 'Leakmarker Role';
  const AGREEMENT = {
    terms: TEST_DOCUMENTS.terms.version,
    privacyNotice: TEST_DOCUMENTS.privacyNotice.version,
  };

  it('appears in no log line and no refusal: not when saved, read or listed, not when refused, not when the database refuses it', async () => {
    const testApp = createTestApp({ profilesOn: true });
    const record = recorder(testApp);
    const person = await signUp(testApp);
    const saved = await record.call('saveProfile', {
      client: person.client,
      body: { displayName: NAME, formerEmployer: 'Leakmarker Employer', agreement: AGREEMENT },
    });
    expect(saved.status).toBe(200);
    const { id } = (await saved.json()) as { id: string };
    await record.call('members', { client: person.client });
    await record.call('member', { client: person.client, params: { profileId: id } });
    await record.call('profile', { client: person.client });

    // Refused by the text rules: too long, hidden characters, a reserved name.
    for (const body of [
      { role: `${ROLE} ${'x'.repeat(80)}` },
      { role: `${ROLE}\u202E` },
      { displayName: `${NAME}\u2066`, role: `${ROLE}\u0000` },
      { yearLeft: 'Leakmarker' },
    ]) {
      const refused = await record.call('saveProfile', { client: person.client, body });
      expect(refused.status).toBe(400);
    }

    // Refused by the database, which repeats the row in its own message.
    await db.execute(
      sql`alter table profile add constraint forced_refusal check (false) not valid`,
    );
    try {
      const failed = await record.call('saveProfile', {
        client: person.client,
        body: { role: ROLE },
      });
      expect(failed.status).toBe(500);
      expect(await failed.json()).toMatchObject({ code: 'internal_error' });
    } finally {
      await db.execute(sql`alter table profile drop constraint forced_refusal`);
    }
    await testApp.settle();

    const failures = testApp.logEntries().filter((entry) => entry.event === 'unhandled_error');
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ reason: '23514' });
    // The request log names the route as defined, never the profile's id.
    const routesLogged = testApp.requestLogs().map((entry) => entry.route);
    expect(routesLogged).toContain('/v1/members/:profileId');
    for (const line of testApp.logLines) {
      expect(line).not.toMatch(/leakmarker/i);
      expect(line).not.toContain(id);
      expect(line).not.toContain('params');
    }
    for (const answer of record.answers.filter((candidate) => candidate.status >= 400)) {
      expect(answer.text, answer.name).not.toMatch(/leakmarker/i);
      expect(answer.text, answer.name).not.toContain('profile"');
    }
  });
});

describe('the operator’s profile commands', () => {
  // Task 2.6 of add-member-profiles: what they print, complain and ask
  // holds nothing a profile says, and they log nothing. The member's email
  // address is printed once, as where to send the email, and only when the
  // command was given the profile's address instead.
  const NAME = 'Leakmarker Displayname';
  const AGREEMENT = {
    terms: TEST_DOCUMENTS.terms.version,
    privacyNotice: TEST_DOCUMENTS.privacyNotice.version,
  };

  it('print, complain, ask and log no profile text, and no address they were given', async () => {
    const testApp = createTestApp({ profilesOn: true });
    const people = [];
    for (const suffix of ['one', 'two', 'three']) {
      const person = await signUp(testApp);
      const saved = await call(testApp, 'saveProfile', {
        client: person.client,
        body: {
          displayName: `${NAME} ${suffix}`,
          formerEmployer: 'Leakmarker Employer',
          role: 'Leakmarker Role',
          agreement: AGREEMENT,
        },
      });
      expect(saved.status).toBe(200);
      const { id } = (await saved.json()) as { id: string };
      people.push({ person, id, address: `https://app.example.test/members/${id}` });
    }
    const [one, two, three] = people as [
      (typeof people)[number],
      (typeof people)[number],
      (typeof people)[number],
    ];
    const logged = testApp.logLines.length;
    const ok = [
      await runCommand(
        testApp,
        ['profile:hide', '--reason', 'under-review', '--confirmed'],
        one.person.email,
      ),
      await runCommand(testApp, ['profile:show', '--confirmed'], one.address),
      await runCommand(
        testApp,
        ['profile:hide', '--reason', 'false-or-misleading', '--confirmed'],
        one.address,
      ),
      await runCommand(
        testApp,
        ['profile:remove', '--reason', 'about-someone-else', '--confirmed'],
        two.person.email,
      ),
      await runCommand(testApp, ['profile:delete', '--confirmed'], three.address),
      await runCommand(testApp, ['members:count']),
      await runCommand(testApp, ['data:purge']),
      await runCommand(testApp, ['profiles:clear-agreements', '--confirmed']),
    ];
    const refused = [
      await runCommand(
        testApp,
        ['profile:hide', '--reason', 'under-review', '--confirmed'],
        one.person.email,
      ),
      await runCommand(
        testApp,
        ['profile:remove', '--reason', 'Leakmarker', '--confirmed'],
        one.person.email,
      ),
      await runCommand(testApp, ['profile:remove', '--confirmed', one.address], one.address),
      await runCommand(testApp, ['profile:delete', '--confirmed'], `${NAME} one`),
      await runCommand(testApp, ['profile:show', '--confirmed'], two.address),
      await runCommand(testApp, ['profile:show'], one.person.email),
      await runCommand(testApp, ['profiles:clear-agreements', one.person.email]),
    ];
    expect(ok.map((result) => result.exitCode)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(refused.map((result) => result.exitCode)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    for (const result of [...ok, ...refused]) {
      const said = [...result.printed, ...result.complaints, ...result.asked].join('\n');
      expect(said).not.toMatch(/leakmarker/i);
      for (const { id } of people) expect(said).not.toContain(id);
      // An address only as where to send the email, given a profile's address.
      const addresses = said.match(/[^\s:]+@[^\s.]+\.[^\s]+/g) ?? [];
      for (const address of addresses) {
        expect([
          TEST_CONTACT.email,
          `${TEST_CONTACT.email}.`,
          one.person.email,
          three.person.email,
        ]).toContain(address);
      }
    }
    expect(ok[0]?.printed.join('\n')).not.toContain(one.person.email);
    expect(ok[3]?.printed.join('\n')).not.toContain(two.person.email);
    expect(ok[1]?.printed).toContain(`To: ${one.person.email}`);
    expect(ok[4]?.printed).toContain(`To: ${three.person.email}`);
    expect(testApp.logLines.length).toBe(logged);
    // The copy kept of the removed profile is in its table and nowhere else.
    const copies = await db.execute(sql`select display_name from removed_profile`);
    expect(copies.rows).toEqual([{ display_name: `${NAME} two` }]);
  });
});

describe('a profile made while its member’s profile is held hidden', () => {
  // The security review of task 2.7: deleting a hidden profile and saving a
  // new one keeps it hidden. Neither the answers, the logs nor the hold say
  // anything the profile does, and the answers do not say it is hidden.
  it('is answered as any save, and nothing it says reaches a log or the hold', async () => {
    const testApp = createTestApp({ profilesOn: true });
    const agreement = {
      terms: TEST_DOCUMENTS.terms.version,
      privacyNotice: TEST_DOCUMENTS.privacyNotice.version,
    };
    const person = await signUp(testApp);
    const viewer = await signUp(testApp);
    const body = { displayName: 'Quietmarker Name', role: 'Quietmarker Role', agreement };
    expect((await call(testApp, 'saveProfile', { client: person.client, body })).status).toBe(200);
    expect(
      (
        await runCommand(
          testApp,
          ['profile:hide', '--reason', 'under-review', '--confirmed'],
          person.email,
        )
      ).exitCode,
    ).toBe(0);
    const logged = testApp.logLines.length;
    expect((await call(testApp, 'deleteProfile', { client: person.client })).status).toBe(200);
    const saved = await call(testApp, 'saveProfile', { client: person.client, body });
    const answer = await saved.text();
    expect(saved.status).toBe(200);
    expect(answer).not.toMatch(/hidden|hold|review/i);
    const { id } = JSON.parse(answer) as { id: string };
    const one = await call(testApp, 'member', { client: viewer.client, params: { profileId: id } });
    expect(one.status).toBe(404);
    expect(await one.text()).not.toMatch(/quietmarker|hidden|hold/i);
    const list = await call(testApp, 'members', { client: viewer.client });
    expect(await list.text()).not.toMatch(/quietmarker/i);
    const lines = testApp.logLines.slice(logged).join('\n');
    expect(lines).not.toMatch(/quietmarker/i);
    expect(lines).not.toContain(person.email);
    const held = await db.execute(sql`select * from profile_hold`);
    expect(JSON.stringify(held.rows)).not.toMatch(/quietmarker/i);
  });
});

describe('the running service', () => {
  it('writes them only in the development sender’s lines: every other line it prints is free of them', async () => {
    const environment = {
      ...serviceEnvironment,
      ...documentEnvironment,
      TRUSTED_PROXY_HEADER: 'X-Real-Client-Address',
      DATABASE_URL: testDatabaseUrl(),
    };
    const created = await runNode('src/operator.ts', environment, [
      'invite:create',
      '--count',
      '1',
      '--founder-only',
    ]);
    const invitation = /^Code: (.+)$/m.exec(created.stdout)?.[1] ?? '';
    expect(invitation).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const service = await startService(environment);
    const secrets = new Set<string>([
      ASHA,
      'leaktest',
      invitation,
      hashSecret(invitation),
      NETWORK,
    ]);
    const sentCodes = () =>
      service
        .output()
        .split('\n')
        .filter((line) => line.includes(`"event":"${DEVELOPMENT_EMAIL_EVENT}"`))
        .map((line) => JSON.parse(line) as { to: string; subject: string; text: string });
    const request = (
      path: string,
      method: string,
      body?: unknown,
      extra: Record<string, string> = {},
    ) =>
      fetch(`${service.baseUrl}${path}`, {
        method,
        headers: {
          'X-Client-Platform': 'web',
          'X-Client-Version': '1.0.0',
          'X-Real-Client-Address': NETWORK,
          Origin: MEMBER_ORIGIN,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...extra,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });

    let finished;
    try {
      expect(
        (await request(apiPaths.checkInvitation, 'POST', { invitationCode: invitation })).status,
      ).toBe(200);
      expect(
        (await request(apiPaths.requestSignInCode, 'POST', signUpRequest(ASHA, invitation))).status,
      ).toBe(202);
      await expect.poll(() => sentCodes().length).toBe(1);
      const code = codeIn(sentCodes()[0]);
      secrets.add(code);

      expect(
        (await request(apiPaths.verifySignInCode, 'POST', { email: ASHA, code: 'nope' })).status,
      ).toBe(400);
      const signedIn = await request(apiPaths.verifySignInCode, 'POST', { email: ASHA, code });
      expect(signedIn.status).toBe(200);
      const secret = sessionCookieOf(signedIn) ?? '';
      secrets.add(secret);
      secrets.add(hashSecret(secret));
      expect(await signedIn.text()).not.toContain(secret);
      const cookie = { Cookie: `${SESSION_COOKIE_NAME}=${secret}` };

      expect((await request(apiPaths.account, 'GET', undefined, cookie)).status).toBe(200);
      expect(
        (await request(apiPaths.account, 'GET', undefined, { ...cookie, Origin: SITE_ORIGIN }))
          .status,
      ).toBe(401);
      expect(
        (await request(apiPaths.requestAccountDeletionCode, 'POST', undefined, cookie)).status,
      ).toBe(202);
      await expect.poll(() => sentCodes().length).toBe(2);
      const deletion = codeIn(sentCodes()[1]);
      secrets.add(deletion);
      expect(
        (await request(apiPaths.deleteAccount, 'DELETE', { code: deletion }, cookie)).status,
      ).toBe(200);
      expect((await request(apiPaths.account, 'GET', undefined, cookie)).status).toBe(401);
    } finally {
      finished = await service.stop();
    }

    expect(finished.exitCode).toBe(0);
    expect(finished.stderr).toBe('');
    const lines = finished.stdout.split('\n').filter((line) => line !== '');
    const emails = lines.filter((line) => line.includes(`"event":"${DEVELOPMENT_EMAIL_EVENT}"`));
    const logs = lines.filter((line) => !emails.includes(line));
    expect(emails).toHaveLength(2);
    expect(logs.length).toBeGreaterThan(8);
    for (const line of logs) {
      for (const secret of secrets)
        expect(line, `a log line holds ${secret}`).not.toContain(secret);
      expect(line).not.toContain('@');
      // Every other line is a structured log line.
      expect(JSON.parse(line)).toHaveProperty('level');
    }
    // The development sender's lines are the exception, and they are not log lines.
    expect(emails[0]).toContain(ASHA);
    expect(JSON.parse(emails[0] ?? '{}')).not.toHaveProperty('level');
  });
});

describe('the running service with the real email sender', () => {
  it('prints no address, code, credential or answer of the delivery service at all, whether the email is accepted or not', async () => {
    const stub = await startResendStub();
    // With the real sender the service insists on a database whose
    // certificate it can check, so the test database gets an encrypted door.
    const encrypted = await startEncryptedDatabase(testDatabaseUrl());
    const environment = {
      ...serviceEnvironment,
      ...documentEnvironment,
      EMAIL_SENDER: 'resend',
      RESEND_API_KEY: TEST_SENDING_CREDENTIAL,
      EMAIL_FROM: TEST_FROM_ADDRESS,
      PRODUCT_NAME: TEST_FROM_NAME,
      TRUSTED_PROXY_HEADER: 'X-Real-Client-Address',
      DATABASE_URL: encrypted.url,
    };
    const created = await runNode(
      'src/operator.ts',
      { DATABASE_URL: testDatabaseUrl(), MEMBER_APP_URL: serviceEnvironment.MEMBER_APP_URL },
      ['invite:create', '--count', '1', '--founder-only'],
    );
    const invitation = /^Code: (.+)$/m.exec(created.stdout)?.[1] ?? '';
    expect(invitation).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // The real service and the real sender. Only the machine its one request
    // reaches is replaced, from outside the service: see the preload file.
    const service = await startService(
      { ...environment, TEST_RESEND_STUB_URL: stub.url },
      { nodeOptions: ['--import', './test/support/resend-stub-preload.ts'] },
    );
    const secrets = new Set<string>([
      ASHA,
      'leaktest',
      invitation,
      hashSecret(invitation),
      NETWORK,
      TEST_SENDING_CREDENTIAL,
      VENDOR_ANSWER_MARKER,
      TEST_FROM_ADDRESS,
      // The name the service runs under is a setting like the others, and
      // the service prints none of them.
      TEST_FROM_NAME,
    ]);
    const request = (
      path: string,
      method: string,
      body?: unknown,
      extra: Record<string, string> = {},
    ) =>
      fetch(`${service.baseUrl}${path}`, {
        method,
        headers: {
          'X-Client-Platform': 'web',
          'X-Client-Version': '1.0.0',
          'X-Real-Client-Address': NETWORK,
          Origin: MEMBER_ORIGIN,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...extra,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const failures = () =>
      service
        .output()
        .split('\n')
        .filter((line) => line.includes('"event":"background_task_failed"'))
        .map((line) => JSON.parse(line) as Record<string, unknown>);

    let finished;
    try {
      // Refused, then out of allowance: the answers repeat the address and the credential.
      stub.answer({ kind: 'refuse', status: 422, name: 'validation_error' });
      expect(
        (await request(apiPaths.requestSignInCode, 'POST', signUpRequest(ASHA, invitation))).status,
      ).toBe(202);
      await expect.poll(() => failures().length).toBe(1);
      stub.answer({ kind: 'refuse', status: 429, name: 'daily_quota_exceeded' });
      expect(
        (await request(apiPaths.requestSignInCode, 'POST', signUpRequest(ASHA, invitation))).status,
      ).toBe(202);
      await expect.poll(() => failures().length).toBe(2);
      expect(failures().map((failure) => failure.reason)).toEqual([
        'email_refused',
        'email_quota_exhausted',
      ]);
      for (const refused of stub.requests) {
        secrets.add(codeInText((refused.json as { text: string }).text));
      }

      // Accepted: the person signs up, with the code the delivery service was handed.
      stub.answer({ kind: 'accept' });
      expect(
        (await request(apiPaths.requestSignInCode, 'POST', signUpRequest(ASHA, invitation))).status,
      ).toBe(202);
      await expect.poll(() => stub.requests.length).toBe(3);
      expect(stub.requests[2]?.json).toMatchObject({
        from: `${TEST_FROM_NAME} <${TEST_FROM_ADDRESS}>`,
        to: [ASHA],
      });
      expect(stub.requests[2]?.headers.authorization).toBe(`Bearer ${TEST_SENDING_CREDENTIAL}`);
      const code = codeHandedOver(stub, ASHA);
      secrets.add(code);
      const signedIn = await request(apiPaths.verifySignInCode, 'POST', { email: ASHA, code });
      expect(signedIn.status).toBe(200);
      const secret = sessionCookieOf(signedIn) ?? '';
      secrets.add(secret);
      secrets.add(hashSecret(secret));
      const cookie = { Cookie: `${SESSION_COOKIE_NAME}=${secret}` };

      // Deleting the account: the deletion email goes the same way.
      expect(
        (await request(apiPaths.requestAccountDeletionCode, 'POST', undefined, cookie)).status,
      ).toBe(202);
      await expect.poll(() => stub.requests.length).toBe(4);
      const deletion = codeHandedOver(stub, ASHA);
      secrets.add(deletion);
      expect(
        (await request(apiPaths.deleteAccount, 'DELETE', { code: deletion }, cookie)).status,
      ).toBe(200);
    } finally {
      finished = await service.stop();
      await stub.close();
      await encrypted.close();
    }

    expect(finished.exitCode).toBe(0);
    expect(finished.stderr).toBe('');
    // The service reached its database through the encrypted door and no other way.
    expect(encrypted.encryptedConnections()).toBeGreaterThan(0);
    const lines = finished.stdout.split('\n').filter((line) => line !== '');
    expect(lines.length).toBeGreaterThan(8);
    expect(secrets.size).toBeGreaterThan(12);
    for (const line of lines) {
      for (const secret of secrets) expect(line, `a line holds ${secret}`).not.toContain(secret);
      expect(line).not.toContain('@');
      // With the real sender every line is a structured log line: nothing prints an email.
      expect(JSON.parse(line)).toHaveProperty('level');
      expect(line).not.toContain(DEVELOPMENT_EMAIL_EVENT);
    }
  });
});

describe('a failure that nothing catches, in the running service', () => {
  // The way a database statement fails: the message, and what is attached to
  // it, repeat the values of the statement. Left to Node, all of it would be
  // printed.
  it.each([
    ['an exception thrown outside any request', 'exception', 'uncaught_exception'],
    ['a rejected promise that nobody waits for', 'rejection', 'unhandled_rejection'],
  ])(
    'is %s: the service writes its name and code, ends with status 1, and prints nothing of the address it carries',
    async (_what, kind, event) => {
      const directory = mkdtempSync(join(tmpdir(), 'api-test-crash-'));
      const trigger = join(directory, 'now');
      const service = await startService(
        {
          ...serviceEnvironment,
          DATABASE_URL: UNREACHABLE_DATABASE_URL,
          TEST_CRASH_TRIGGER: trigger,
          TEST_CRASH_KIND: kind,
          TEST_CRASH_ADDRESS: ASHA,
        },
        { nodeOptions: ['--import', './test/support/crash-preload.ts'] },
      );
      let finished;
      try {
        writeFileSync(trigger, '');
        await expect
          .poll(() => service.output(), { timeout: 10_000 })
          .toContain(`"event":"${event}"`);
      } finally {
        // It has ended by itself; this only collects what it wrote.
        finished = await service.stop();
        rmSync(directory, { recursive: true, force: true });
      }

      expect(finished.exitCode).toBe(1);
      // Node printed nothing of its own: no message, no `detail`, no `parameters`.
      expect(finished.stderr).toBe('');
      const lines = finished.stdout.split('\n').filter((line) => line !== '');
      for (const line of lines) {
        expect(line).not.toContain(ASHA);
        expect(line).not.toContain('leaktest');
        expect(line).not.toContain('@');
        expect(JSON.parse(line)).toHaveProperty('level');
      }
      const written = lines
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((line) => line.event === event);
      expect(written).toHaveLength(1);
      expect(Object.keys(written[0] ?? {}).sort()).toEqual([
        'errorName',
        'event',
        'level',
        'reason',
        'time',
      ]);
      expect(written[0]).toMatchObject({ level: 'error', errorName: 'Error', reason: '23505' });
    },
  );
});
