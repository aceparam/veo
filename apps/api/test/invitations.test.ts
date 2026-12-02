import { errorResponseSchema, routes } from '@app/contract';
import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  claimInvitation,
  findUsableInvitation,
  INVITATION_LIFETIME_MS,
} from '../src/modules/invitations/index.ts';
import { createMember } from '../src/modules/accounts/index.ts';
import type { DocumentHistory } from '@app/i18n/documents';
import { documentHistory, versionedDocuments } from '@app/i18n/documents';
import type { Fact } from '@app/i18n/facts';
import { deploymentFacts } from '@app/i18n/facts';

import {
  FOUNDER_ONLY_EXPLANATION,
  invitationsForTheFounderOnly,
  reasonsForFounderOnly,
  runOperatorCommand,
} from '../src/modules/operator/index.ts';
import { hashSecret } from '../src/modules/secrets/index.ts';
import type { TestApp } from './support/app.ts';
import { createTestApp, CURRENT_AGREEMENTS, MEMBER_ORIGIN, webClient } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema, testDatabaseUrl } from './support/database.ts';
import { serviceEnvironment } from './support/environment.ts';
import { call, invite, newEmail } from './support/flows.ts';
import { codesPrinted, linksPrinted, runCommand, TEST_MEMBER_APP_URL } from './support/operator.ts';
import { runNode } from './support/process.ts';

const DAY = 24 * 60 * 60 * 1000;
const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() => db.execute(sql`truncate table invitation, rate_limit, member cascade`));

async function storedInvitations() {
  const result = await db.execute<Record<string, unknown>>(sql`select * from invitation`);
  return result.rows;
}

function check(testApp: TestApp, invitationCode: unknown, options = {}) {
  return call(testApp, 'checkInvitation', { body: { invitationCode }, ...options });
}

/** An error body without the one part that differs between any two requests. */
async function refusal(response: Response) {
  const { requestId: _requestId, ...rest } = errorResponseSchema.parse(await response.json());
  return { status: response.status, ...rest };
}

describe('invite:create', () => {
  it('prints three distinct links and codes when asked for three, each valid for 14 days', async () => {
    const testApp = createTestApp();
    const result = await runCommand(testApp, ['invite:create', '--count', '3']);

    expect(result.exitCode).toBe(0);
    expect(result.complaints).toEqual([]);
    const codes = codesPrinted(result);
    const links = linksPrinted(result);
    expect(new Set(codes).size).toBe(3);
    expect(new Set(links).size).toBe(3);
    const expires = new Date(testApp.clock.now().getTime() + 14 * DAY).toISOString();
    expect(result.printed[0]).toContain(`until ${expires}`);

    for (const code of codes) {
      expect((await check(testApp, code)).status).toBe(200);
    }
    testApp.clock.advance(14 * DAY - 1);
    expect((await check(testApp, codes[0])).status).toBe(200);
    testApp.clock.advance(1);
    for (const code of codes) {
      expect((await check(testApp, code)).status).toBe(400);
    }
  });

  it('puts the code in the part of the link that browsers do not send to servers', async () => {
    const result = await runCommand(createTestApp(), ['invite:create', '--count', '2']);
    const codes = codesPrinted(result);
    const links = linksPrinted(result);

    links.forEach((link, index) => {
      const code = codes[index] ?? 'missing';
      const url = new URL(link);
      expect(link).toBe(`${TEST_MEMBER_APP_URL}/invitation#${code}`);
      expect(url.hash).toBe(`#${code}`);
      // What a browser sends to the server, and puts in a referrer, holds no code.
      expect(url.origin).toBe(MEMBER_ORIGIN);
      expect(url.pathname).toBe('/app/invitation');
      expect(url.search).toBe('');
      expect(`${url.origin}${url.pathname}${url.search}`).not.toContain(code);
    });
  });

  it('prints codes that are 32 random bytes of URL-safe text, for pasting into the mobile app', async () => {
    const result = await runCommand(createTestApp(), ['invite:create', '--count', '1']);
    const [code] = codesPrinted(result);
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('stores only the hash of each code, and nothing about the invited person', async () => {
    const testApp = createTestApp();
    const result = await runCommand(testApp, [
      'invite:create',
      '--count',
      '2',
      '--label',
      'pilot-1',
    ]);
    const codes = codesPrinted(result);

    const rows = await storedInvitations();
    expect(rows).toHaveLength(2);
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual([
      'code_hash',
      'created_at',
      'expires_at',
      'id',
      'label',
      'revoked_at',
      'used_at',
      'used_by_member_id',
    ]);
    expect(rows.map((row) => row.code_hash).sort()).toEqual(codes.map(hashSecret).sort());
    for (const row of rows) {
      expect(row).toMatchObject({
        label: 'pilot-1',
        revoked_at: null,
        used_at: null,
        used_by_member_id: null,
      });
    }
    const everything = JSON.stringify(rows);
    for (const code of codes) expect(everything).not.toContain(code);
  });

  it('accepts a label of lower-case letters, digits and hyphens, up to 24 characters', async () => {
    const testApp = createTestApp();
    for (const label of ['a', 'pilot-1', '2026-12', 'x'.repeat(24)]) {
      const result = await runCommand(testApp, ['invite:create', '--count', '1', '--label', label]);
      expect(result.exitCode, label).toBe(0);
    }
    expect(await storedInvitations()).toHaveLength(4);
  });

  it.each([
    ['a space', 'asha rao'],
    ['a capital letter', 'Asha'],
    ['more than 24 characters', 'x'.repeat(25)],
    ['an email address', 'asha@example.com'],
    ['an underscore', 'pilot_1'],
    ['a full stop', 'a.b'],
    ['a letter with an accent', 'renée'],
    ['nothing', ''],
    ['a line break', 'pilot\n1'],
  ])('refuses a label with %s and creates nothing', async (_name, label) => {
    const result = await runCommand(createTestApp(), [
      'invite:create',
      '--count',
      '3',
      '--label',
      label,
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.printed).toEqual([]);
    expect(result.complaints.join(' ')).toContain('1 to 24 lower-case letters, digits or hyphens');
    expect(result.complaints.join(' ')).toContain("not a person's name");
    expect(await storedInvitations()).toEqual([]);
  });

  it.each([
    [['invite:create']],
    [['invite:create', '--count', '0']],
    [['invite:create', '--count', '51']],
    [['invite:create', '--count', '-1']],
    [['invite:create', '--count', '2.5']],
    [['invite:create', '--count', 'three']],
    [['invite:create', '--count', '1', '--note', 'for asha']],
    [['invite:create', '--count', '1', 'asha@example.com']],
  ])('refuses %j and creates nothing', async (args) => {
    const result = await runCommand(createTestApp(), args);
    expect(result.exitCode).toBe(1);
    expect(result.printed).toEqual([]);
    expect(await storedInvitations()).toEqual([]);
  });

  it('runs as the operator runs it, with the link built from MEMBER_APP_URL', async () => {
    // Its settings, and nothing else of the service's. The documents are
    // drafts today, so the command makes one invitation, for the founder,
    // and a script says so with --founder-only.
    const finished = await runNode(
      'src/operator.ts',
      { MEMBER_APP_URL: `${MEMBER_ORIGIN}/members/`, DATABASE_URL: testDatabaseUrl() },
      ['invite:create', '--count', '1', '--label', 'pilot-1', '--founder-only'],
    );

    expect(finished.stderr).toBe('');
    expect(finished.exitCode).toBe(0);
    const links = finished.stdout.split('\n').filter((line) => line.startsWith('Link: '));
    const codes = finished.stdout
      .split('\n')
      .filter((line) => line.startsWith('Code: '))
      .map((line) => line.slice(6));
    expect(links).toHaveLength(1);
    expect(codes).toHaveLength(1);
    codes.forEach((code, index) => {
      expect(links[index]).toBe(`Link: ${MEMBER_ORIGIN}/members/invitation#${code}`);
    });

    // They are real: the API accepts each of them.
    const testApp = createTestApp();
    // The command used the real time, the test API its own; the invitation
    // was created "now", so it is valid at the real time.
    testApp.clock.set(new Date());
    for (const code of codes) expect((await check(testApp, code)).status).toBe(200);
  });

  it('is not run without the address of the member app, which it needs for the links, and creates nothing', async () => {
    const missing = await runNode('src/operator.ts', { DATABASE_URL: testDatabaseUrl() }, [
      'invite:create',
      '--count',
      '1',
    ]);
    expect(missing.exitCode).toBe(1);
    expect(missing.stdout).toBe('');
    expect(missing.stderr).toContain('The command was not run.');
    expect(missing.stderr).toContain('- MEMBER_APP_URL is required but is not set');
    // That is the one thing asked for: not the key, not the sender.
    expect(missing.stderr.match(/^- /gm)).toHaveLength(1);

    const unusable = await runNode(
      'src/operator.ts',
      { DATABASE_URL: testDatabaseUrl(), MEMBER_APP_URL: 'member.example.test' },
      ['invite:create', '--count', '1'],
    );
    expect(unusable.exitCode).toBe(1);
    expect(unusable.stderr).toContain('- MEMBER_APP_URL must be the address of the member web app');
    expect(await storedInvitations()).toEqual([]);
  });

  it('reads no setting but those two and the versions: whatever else is set, or wrong, makes no difference', async () => {
    const finished = await runNode(
      'src/operator.ts',
      {
        // None of these would let the service start.
        ...serviceEnvironment,
        SIGN_IN_CODE_KEY: 'short',
        EMAIL_SENDER: 'nothing-that-exists',
        MEMBER_APP_ORIGIN: 'https://elsewhere.example.test',
        MEMBER_APP_URL: `${MEMBER_ORIGIN}/app`,
        DATABASE_URL: testDatabaseUrl(),
      },
      ['invite:create', '--count', '1', '--founder-only'],
    );
    expect(finished.stderr).toBe('');
    expect(finished.exitCode).toBe(0);
    expect(finished.stdout).toContain(`Link: ${MEMBER_ORIGIN}/app/invitation#`);
  });

  it('says so, and creates nothing, when it is run without the address of the member app some other way', async () => {
    const printed: string[] = [];
    const complaints: string[] = [];
    const testApp = createTestApp();
    const exitCode = await runOperatorCommand(['invite:create', '--count', '1'], {
      db: testApp.db,
      clock: testApp.clock.now,
      memberAppUrl: null,
      ask: () => Promise.resolve(null),
      interactive: false,
      invitationsForTheFounderOnly: false,
      notices: null,
      print: (line) => printed.push(line),
      complain: (line) => complaints.push(line),
    });
    expect(exitCode).toBe(1);
    expect(printed).toEqual([]);
    expect(complaints).toEqual([
      'invite:create needs MEMBER_APP_URL, to print the invitation links.',
    ]);
    expect(await storedInvitations()).toEqual([]);
  });
});

describe('invite:create while the documents are drafts or not yet published (task 5.2)', () => {
  const gated = { invitationsForTheFounderOnly: true } as const;

  it('explains, asks a person at a terminal for FOUNDER, and creates one invitation only when it is typed', async () => {
    const testApp = createTestApp();
    for (const answer of ['', 'founder', 'yes', 'FOUNDER please']) {
      const refused = await runCommand(testApp, ['invite:create', '--count', '1'], answer, {
        ...gated,
        interactive: true,
      });
      expect(refused.exitCode).toBe(1);
      expect(refused.printed.slice(0, 3)).toEqual([...FOUNDER_ONLY_EXPLANATION]);
      expect(refused.asked).toEqual([
        'Type FOUNDER in capital letters if this invitation is for the founder alone, or anything else to stop: ',
      ]);
      expect(refused.complaints).toEqual(['Stopped. Nothing was created.']);
      expect(codesPrinted(refused)).toEqual([]);
    }
    expect(await storedInvitations()).toEqual([]);

    const created = await runCommand(testApp, ['invite:create', '--count', '1'], 'FOUNDER', {
      ...gated,
      interactive: true,
    });
    expect(created.exitCode).toBe(0);
    expect(created.printed[0]).toBe(FOUNDER_ONLY_EXPLANATION[0]);
    expect(codesPrinted(created)).toHaveLength(1);
    expect(await storedInvitations()).toHaveLength(1);
  });

  it('refuses where nobody can be asked, unless --founder-only says it is for the founder', async () => {
    const testApp = createTestApp();
    const refused = await runCommand(testApp, ['invite:create', '--count', '1'], 'FOUNDER', gated);
    expect(refused.exitCode).toBe(1);
    expect(refused.asked).toEqual([]);
    expect(refused.complaints).toEqual([
      'Nothing was created. Nobody is at a terminal to be asked. If the invitation is for the founder alone, run it again with --founder-only.',
    ]);
    expect(await storedInvitations()).toEqual([]);

    const created = await runCommand(
      testApp,
      ['invite:create', '--count', '1', '--founder-only'],
      undefined,
      gated,
    );
    expect(created.exitCode).toBe(0);
    expect(created.printed).toContain(
      '--founder-only was given: this invitation is for the founder alone.',
    );
    expect(codesPrinted(created)).toHaveLength(1);
    expect(await storedInvitations()).toHaveLength(1);
  });

  it('says, with --gate and nothing else, whether the gate is on, and creates nothing: what the server’s wrapper asks before it records an invitation made under it', async () => {
    const testApp = createTestApp();
    const on = await runCommand(testApp, ['invite:create', '--gate'], undefined, gated);
    expect(on.exitCode).toBe(0);
    expect(on.printed).toEqual(['founder-only: yes']);
    const off = await runCommand(testApp, ['invite:create', '--gate']);
    expect(off.printed).toEqual(['founder-only: no']);
    const mixed = await runCommand(
      testApp,
      ['invite:create', '--gate', '--count', '1'],
      undefined,
      gated,
    );
    expect(mixed.exitCode).toBe(1);
    expect(mixed.complaints).toEqual(['--gate takes nothing else. Nothing was created.']);
    expect(await storedInvitations()).toEqual([]);
  });

  it('makes one invitation at a time, and refuses more even for the founder', async () => {
    const testApp = createTestApp();
    for (const extra of [[], ['--founder-only']]) {
      const refused = await runCommand(
        testApp,
        ['invite:create', '--count', '2', ...extra],
        'FOUNDER',
        { ...gated, interactive: true },
      );
      expect(refused.exitCode).toBe(1);
      expect(refused.complaints).toEqual([
        'Nothing was created. While the documents are drafts or not yet published, invite:create makes one invitation at a time: use --count 1.',
      ]);
    }
    expect(await storedInvitations()).toEqual([]);
  });

  it('asks nothing and explains nothing once the documents are published', async () => {
    const testApp = createTestApp();
    const created = await runCommand(testApp, ['invite:create', '--count', '2'], undefined, {
      invitationsForTheFounderOnly: false,
    });
    expect(created.exitCode).toBe(0);
    expect(created.asked).toEqual([]);
    expect(created.printed.join('\n')).not.toContain('only the founder');
    expect(codesPrinted(created)).toHaveLength(2);
  });

  it('is on while a configured version is a draft, while the text is a draft, or while a fact the documents use is unconfirmed', () => {
    const dated = {
      terms: '2026-12-05',
      privacyNotice: '2026-12-05',
      ageDeclaration: '2026-12-05',
    };
    const approved = Object.fromEntries(
      versionedDocuments.map((document) => [
        document,
        [{ ...documentHistory[document][0], version: '2026-12-05', effectiveDate: '2026-12-05' }],
      ]),
    ) as unknown as DocumentHistory;
    const confirmed = Object.fromEntries(
      Object.entries(deploymentFacts).map(([id, fact]) => {
        const { toConfirm: _toConfirm, ...rest } = fact as Fact & { toConfirm?: unknown };
        return [id, rest];
      }),
    ) as Record<string, Fact>;

    // Today, with the real data: the text is a draft, and facts are unconfirmed.
    expect(reasonsForFounderOnly(dated)).toEqual(['textDraft', 'factToConfirm']);
    expect(invitationsForTheFounderOnly(null)).toBe(true);
    // Published, confirmed and configured with dated versions: off.
    expect(reasonsForFounderOnly(dated, { history: approved, facts: confirmed })).toEqual([]);
    expect(invitationsForTheFounderOnly(dated, { history: approved, facts: confirmed })).toBe(
      false,
    );
    // Each of the three alone turns it on.
    expect(
      reasonsForFounderOnly(
        { ...dated, privacyNotice: 'draft-5' },
        { history: approved, facts: confirmed },
      ),
    ).toEqual(['configuredDraft']);
    expect(reasonsForFounderOnly(dated, { history: documentHistory, facts: confirmed })).toEqual([
      'textDraft',
    ]);
    expect(reasonsForFounderOnly(dated, { history: approved, facts: deploymentFacts })).toEqual([
      'factToConfirm',
    ]);
  });

  it('is on as the operator runs it today: piped, without --founder-only, it creates nothing', async () => {
    const refused = await runNode(
      'src/operator.ts',
      { MEMBER_APP_URL: `${MEMBER_ORIGIN}/members`, DATABASE_URL: testDatabaseUrl() },
      ['invite:create', '--count', '1'],
      { input: 'FOUNDER\n' },
    );
    expect(refused.exitCode).toBe(1);
    expect(refused.stdout).toContain(FOUNDER_ONLY_EXPLANATION[0]);
    expect(refused.stderr).toContain('run it again with --founder-only');
    expect(refused.stdout).not.toMatch(/^Code: /m);
    expect(await storedInvitations()).toEqual([]);

    const many = await runNode(
      'src/operator.ts',
      { MEMBER_APP_URL: `${MEMBER_ORIGIN}/members`, DATABASE_URL: testDatabaseUrl() },
      ['invite:create', '--count', '3', '--founder-only'],
    );
    expect(many.exitCode).toBe(1);
    expect(await storedInvitations()).toEqual([]);
  });
});

describe('POST /v1/invitations/check', () => {
  it('answers 200 with an empty body for an invitation that can be used now', async () => {
    const testApp = createTestApp();
    const response = await check(testApp, await invite(testApp));
    expect(response.status).toBe(routes.checkInvitation.success.status);
    expect(await response.json()).toEqual({});
  });

  it('only looks: an invitation that was checked is still unused, however often', async () => {
    const testApp = createTestApp();
    const code = await invite(testApp);
    for (let checks = 0; checks < 3; checks += 1) {
      expect((await check(testApp, code)).status).toBe(200);
    }
    expect(await storedInvitations()).toEqual([expect.objectContaining({ used_at: null })]);
  });

  it('accepts the code with spaces around it, as it may be pasted', async () => {
    const testApp = createTestApp();
    const code = await invite(testApp);
    expect((await check(testApp, `  ${code}\n`)).status).toBe(200);
  });

  it('refuses a used, an expired, a revoked and an unknown invitation alike, without saying which', async () => {
    const testApp = createTestApp();
    const now = testApp.clock.now();

    const used = await invite(testApp);
    const usedRecord = await findUsableInvitation(db, used, now);
    const member = await createMember(db, {
      email: newEmail(),
      agreements: CURRENT_AGREEMENTS,
      now,
    });
    expect(await claimInvitation(db, usedRecord?.id ?? '', member?.id ?? '', now)).toBe(true);

    const revoked = await invite(testApp);
    expect((await runCommand(testApp, ['invite:revoke'], revoked)).exitCode).toBe(0);

    const expired = await invite(testApp);
    await db.execute(
      sql`update invitation set expires_at = ${now.toISOString()}::timestamptz where code_hash = ${hashSecret(expired)}`,
    );

    const unknown = 'A'.repeat(43);

    const answers = [];
    for (const code of [used, revoked, expired, unknown]) {
      answers.push(await refusal(await check(testApp, code)));
    }
    expect(answers[0]).toEqual({
      status: 400,
      code: 'invitation_not_valid',
      message: 'The invitation is not valid.',
    });
    for (const answer of answers) expect(answer).toEqual(answers[0]);
  });

  it('stops accepting an invitation 14 days after it was created, to the millisecond', async () => {
    const testApp = createTestApp();
    const code = await invite(testApp);

    testApp.clock.advance(INVITATION_LIFETIME_MS - 1);
    expect((await check(testApp, code)).status).toBe(200);
    testApp.clock.advance(1);
    expect(await refusal(await check(testApp, code))).toMatchObject({
      status: 400,
      code: 'invitation_not_valid',
    });
  });

  it.each([
    ['no code', {}],
    ['an empty code', { invitationCode: '   ' }],
    ['a code that is not text', { invitationCode: 12345 }],
    ['a code of more than 200 characters', { invitationCode: 'x'.repeat(201) }],
    ['a field the contract does not define', { invitationCode: 'abc', email: 'asha@example.com' }],
  ])('refuses a request with %s as invalid_request', async (_name, body) => {
    const response = await call(createTestApp(), 'checkInvitation', { body });
    expect(response.status).toBe(400);
    const text = await response.clone().text();
    expect(errorResponseSchema.parse(await response.json()).code).toBe('invalid_request');
    expect(text).not.toContain('asha@example.com');
  });

  it('refuses a body that is not JSON as invalid_request', async () => {
    const response = await createTestApp().app.request(routes.checkInvitation.path, {
      method: 'POST',
      headers: { ...webClient, 'Content-Type': 'application/json' },
      body: '{"invitationCode": ',
    });
    expect(response.status).toBe(400);
    expect(errorResponseSchema.parse(await response.json()).code).toBe('invalid_request');
  });

  it('allows twenty checks an hour from one network origin, then answers 429 with the time to wait', async () => {
    const testApp = createTestApp();
    const code = await invite(testApp);

    for (let checks = 0; checks < 20; checks += 1) {
      expect((await check(testApp, code, { network: '203.0.113.7' })).status).toBe(200);
    }
    testApp.clock.advance(15 * 60 * 1000);
    const limited = await check(testApp, code, { network: '203.0.113.7' });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe(String(45 * 60));
    expect(errorResponseSchema.parse(await limited.json())).toMatchObject({
      code: 'too_many_requests',
      retryAfterSeconds: 45 * 60,
    });

    // Another caller is not held up, and an hour later nor is the first.
    expect((await check(testApp, code, { network: '198.51.100.24' })).status).toBe(200);
    testApp.clock.advance(45 * 60 * 1000);
    expect((await check(testApp, code, { network: '203.0.113.7' })).status).toBe(200);
  });

  it('limits a wrong code as much as a right one, so codes cannot be tried freely', async () => {
    const testApp = createTestApp({ limits: { requestsPerNetworkOrigin: 2 } });
    const from = { network: '203.0.113.7' };
    expect((await check(testApp, 'guess-1', from)).status).toBe(400);
    expect((await check(testApp, 'guess-2', from)).status).toBe(400);
    expect((await check(testApp, 'guess-3', from)).status).toBe(429);
  });

  it('marks its answers as not to be stored', async () => {
    const testApp = createTestApp();
    const valid = await check(testApp, await invite(testApp));
    const refused = await check(testApp, 'unknown');
    expect(valid.headers.get('Cache-Control')).toBe('no-store');
    expect(refused.headers.get('Cache-Control')).toBe('no-store');
  });

  it('writes neither the code nor its hash to the log', async () => {
    const testApp = createTestApp();
    const code = await invite(testApp);
    await check(testApp, code);
    await check(testApp, 'not-a-real-invitation-code');

    const logged = testApp.logLines.join('\n');
    expect(logged).not.toContain(code);
    expect(logged).not.toContain(hashSecret(code));
    expect(logged).not.toContain('not-a-real-invitation-code');
    expect(testApp.requestLogs()).toHaveLength(2);
  });
});

describe('invite:revoke', () => {
  it('makes an unused invitation refused from then on', async () => {
    const testApp = createTestApp();
    const code = await invite(testApp);
    expect((await check(testApp, code)).status).toBe(200);

    const result = await runCommand(testApp, ['invite:revoke'], code);
    expect(result.exitCode).toBe(0);
    expect(result.printed.join(' ')).toContain('revoked');
    expect(result.printed.join(' ')).not.toContain(code);

    expect(await refusal(await check(testApp, code))).toMatchObject({
      code: 'invitation_not_valid',
    });
    testApp.clock.advance(DAY);
    expect((await check(testApp, code)).status).toBe(400);
  });

  it('takes the whole link as well as the code', async () => {
    const testApp = createTestApp();
    const created = await runCommand(testApp, ['invite:create', '--count', '1']);
    const [link] = linksPrinted(created);
    const [code] = codesPrinted(created);

    expect((await runCommand(testApp, ['invite:revoke'], link ?? '')).exitCode).toBe(0);
    expect((await check(testApp, code)).status).toBe(400);
  });

  it('leaves every other invitation as it was', async () => {
    const testApp = createTestApp();
    const [first, second] = [await invite(testApp), await invite(testApp)];
    await runCommand(testApp, ['invite:revoke'], first);
    expect((await check(testApp, second)).status).toBe(200);
  });

  it.each([
    ['an unknown code', 'A'.repeat(43)],
    ['no code', undefined],
    ['an empty line', ''],
    ['a code too long to be one', 'A'.repeat(201)],
  ])('changes nothing and exits 1 for %s on standard input', async (_name, input) => {
    const testApp = createTestApp();
    const code = await invite(testApp);
    const result = await runCommand(testApp, ['invite:revoke'], input);
    expect(result.exitCode).toBe(1);
    expect(result.printed).toEqual([]);
    expect((await check(testApp, code)).status).toBe(200);
  });

  it('asks for the code once, on standard input', async () => {
    const testApp = createTestApp();
    const result = await runCommand(testApp, ['invite:revoke'], await invite(testApp));
    expect(result.exitCode).toBe(0);
    expect(result.asked).toEqual(['Invitation code or link: ']);
  });

  it('refuses a code given after its name, says to use standard input, and revokes nothing', async () => {
    const testApp = createTestApp();
    const code = await invite(testApp);
    for (const args of [[code], [code, 'two'], [`${TEST_MEMBER_APP_URL}/invitation#${code}`]]) {
      // Even with the code also on standard input.
      const result = await runCommand(testApp, ['invite:revoke', ...args], code);
      expect(result.exitCode).toBe(1);
      expect(result.printed).toEqual([]);
      expect(result.asked).toEqual([]);
      const complaint = result.complaints.join('\n');
      expect(complaint).toContain('standard input');
      expect(complaint).toContain('shell history');
      expect(complaint).not.toContain(code);
    }
    expect((await check(testApp, code)).status).toBe(200);
  });

  it('runs as the operator runs it: the code piped to standard input, the database address its only setting', async () => {
    const testApp = createTestApp();
    testApp.clock.set(new Date());
    const [first, second] = [await invite(testApp), await invite(testApp)];
    const environment = { DATABASE_URL: testDatabaseUrl() };

    const asArgument = await runNode('src/operator.ts', environment, ['invite:revoke', first], {
      input: `${first}\n`,
    });
    expect(asArgument.exitCode).toBe(1);
    expect(asArgument.stdout).toBe('');
    expect(asArgument.stderr).toContain('send it as one line on standard input');
    expect(asArgument.stdout + asArgument.stderr).not.toContain(first);
    expect((await check(testApp, first)).status).toBe(200);

    const revoked = await runNode('src/operator.ts', environment, ['invite:revoke'], {
      input: `${first}\n`,
    });
    expect(revoked.stderr).toBe('');
    expect(revoked.exitCode).toBe(0);
    expect(revoked.stdout).toContain('The invitation is revoked.');
    expect(revoked.stdout).not.toContain(first);
    expect((await check(testApp, first)).status).toBe(400);
    expect((await check(testApp, second)).status).toBe(200);

    // The whole link, as it was sent to the person.
    const byLink = await runNode('src/operator.ts', environment, ['invite:revoke'], {
      input: `${TEST_MEMBER_APP_URL}/invitation#${second}\n`,
    });
    expect(byLink.exitCode).toBe(0);
    expect((await check(testApp, second)).status).toBe(400);
  });

  it('exits 1 for an invitation that was already revoked', async () => {
    const testApp = createTestApp();
    const code = await invite(testApp);
    expect((await runCommand(testApp, ['invite:revoke'], code)).exitCode).toBe(0);
    expect((await runCommand(testApp, ['invite:revoke'], code)).exitCode).toBe(1);
  });
});

describe('creating or changing an invitation', () => {
  it.each([
    ['POST', '/v1/invitations'],
    ['PUT', '/v1/invitations'],
    ['GET', '/v1/invitations'],
    ['POST', '/v1/invitations/create'],
    ['POST', '/v1/invitation'],
    ['POST', '/v1/invitations/revoke'],
    ['DELETE', '/v1/invitations/check'],
    ['PUT', '/v1/invitations/check'],
    ['GET', '/v1/invitations/check'],
    ['POST', '/v1/invitations/check/new'],
    ['POST', '/v1/admin/invitations'],
  ])('is not something a client can do: %s %s answers 404 not_found', async (method, path) => {
    const testApp = createTestApp();
    const response = await testApp.app.request(path, {
      method,
      headers: { ...webClient, 'Content-Type': 'application/json' },
      ...(method === 'GET' ? {} : { body: JSON.stringify({ count: 1, label: 'pilot-1' }) }),
    });

    expect(response.status).toBe(404);
    expect(errorResponseSchema.parse(await response.json()).code).toBe('not_found');
    expect(await storedInvitations()).toEqual([]);
  });

  it('has no route in the contract: the only route about invitations checks one', () => {
    const aboutInvitations = Object.entries(routes).filter(([, route]) =>
      route.path.includes('invitation'),
    );
    expect(aboutInvitations.map(([name]) => name)).toEqual(['checkInvitation']);
  });

  it('is not done by checking: a check with an unknown code stores nothing', async () => {
    const testApp = createTestApp();
    await check(testApp, 'A'.repeat(43));
    expect(await storedInvitations()).toEqual([]);
  });
});
