import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { noticesEn } from '@app/i18n/notices';

import { deleteMemberAccount } from '../src/modules/account-deletion/index.ts';
import { createMember, setMemberStatus } from '../src/modules/accounts/index.ts';
import type { NoticeRequest } from '../src/modules/member-notices/index.ts';
import {
  noticeKinds,
  noticeTextProblem,
  renderNotice,
  sendNotice,
} from '../src/modules/member-notices/index.ts';
import type { NoticeSettings } from '../src/modules/operator/index.ts';
import { EmailDeliveryError } from '../src/modules/sign-in/index.ts';
import type { TestApp, TestEmailSender } from './support/app.ts';
import {
  createTestApp,
  createTestEmailSender,
  CURRENT_AGREEMENTS,
  TEST_CONTACT,
  TEST_DOCUMENTS,
} from './support/app.ts';
import { fileTestDatabase, migrateTestSchema } from './support/database.ts';
import { newEmail } from './support/flows.ts';
import { runCommand } from './support/operator.ts';

// Task 5.1 of add-terms-and-privacy-notice: `members:notify` sends every
// member one email, to them alone, worded from the catalogue, for each thing
// the documents promise to tell members by email.

const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, session, agreement, invitation, account_event, closed_account, member_notice, member cascade`,
  ),
);

const context = {
  productName: 'Pilot Name',
  contact: TEST_CONTACT,
  documentAddresses: {
    terms: TEST_DOCUMENTS.terms.url,
    privacyNotice: TEST_DOCUMENTS.privacyNotice.url,
  },
} as const;

function settingsWith(sender: TestEmailSender | null, dailyAllowance = 100): NoticeSettings {
  return {
    context,
    versions: {
      terms: TEST_DOCUMENTS.terms.version,
      privacyNotice: TEST_DOCUMENTS.privacyNotice.version,
      ageDeclaration: TEST_DOCUMENTS.ageDeclaration.version,
    },
    sender,
    dailyAllowance,
    sendTimeoutMs: 200,
  };
}

/** Members with made-up addresses, the last of them suspended. */
async function members(testApp: TestApp, count: number, suspended = 0): Promise<string[]> {
  const addresses: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const email = newEmail();
    const created = await createMember(db, {
      email,
      agreements: CURRENT_AGREEMENTS,
      now: testApp.clock.now(),
    });
    if (!created) throw new Error('The member was not created.');
    if (index >= count - suspended) await setMemberStatus(db, created.id, 'suspended');
    addresses.push(email);
  }
  return addresses;
}

const CHANGE = ['--kind', 'document-change', '--document', 'terms', '--date', '2026-12-20'];

function notify(
  testApp: TestApp,
  sender: TestEmailSender | null,
  args: readonly string[],
  input?: string,
  options: { interactive?: boolean; dailyAllowance?: number } = {},
) {
  return runCommand(testApp, ['members:notify', ...args], input, {
    notices: settingsWith(sender, options.dailyAllowance),
    interactive: options.interactive ?? false,
  });
}

/** The record of a run: the one JSON line it printed. */
function recordOf(printed: readonly string[]): Record<string, unknown> {
  const lines = printed.filter((line) => line.startsWith('{'));
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
}

async function rows() {
  return (await db.execute<Record<string, unknown>>(sql`select * from member_notice`)).rows;
}

describe('members:notify', () => {
  it('sends each member exactly one email, to them alone, suspended members included', async () => {
    const testApp = createTestApp();
    const addresses = await members(testApp, 3, 1);
    const sender = createTestEmailSender();

    const result = await notify(testApp, sender, [...CHANGE, '--confirmed']);

    expect(result.exitCode).toBe(0);
    expect(sender.sent).toHaveLength(3);
    expect(sender.sent.map((message) => message.to).sort()).toEqual([...addresses].sort());
    // The same words for everyone, and one recipient each.
    const message = renderNotice(
      { kind: 'document-change', document: 'terms', date: '2026-12-20', sooner: null },
      context,
    );
    for (const sent of sender.sent) {
      expect(sent).toMatchObject({ subject: message.subject, text: message.text });
      expect(sent.idempotencyKey).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(new Set(sender.sent.map((sent) => sent.idempotencyKey)).size).toBe(3);
    expect(result.printed).toContain('Sent: 3. Not sent: 0. No answer, so not known: 0.');
    // Nothing printed names a member.
    const printed = [...result.printed, ...result.complaints].join('\n');
    for (const address of addresses) expect(printed).not.toContain(address);
  });

  it('writes to nobody twice: run again, it has nobody left to send to', async () => {
    const testApp = createTestApp();
    await members(testApp, 2);
    const sender = createTestEmailSender();
    await notify(testApp, sender, [...CHANGE, '--confirmed']);

    const again = await notify(testApp, sender, [...CHANGE, '--confirmed']);

    expect(again.exitCode).toBe(0);
    expect(again.printed).toContain(
      'Nothing to send: every member this notice is for has been sent it.',
    );
    expect(sender.sent).toHaveLength(2);
  });

  it('sends again only to those a run failed to reach, and to nobody who joined since', async () => {
    const testApp = createTestApp();
    await members(testApp, 2);
    const refusing = createTestEmailSender();
    refusing.failWith(new EmailDeliveryError('refused'));

    const failed = await notify(testApp, refusing, [...CHANGE, '--confirmed']);
    expect(failed.exitCode).toBe(1);
    expect(failed.printed).toContain('Sent: 0. Not sent: 2. No answer, so not known: 0.');
    expect(recordOf(failed.printed)).toMatchObject({ sent: 0, failed: 2, firstRun: true });

    // One more member joins; the notice is not theirs.
    const [joinedLater] = await members(testApp, 1);
    const sender = createTestEmailSender();
    const retried = await notify(testApp, sender, [...CHANGE, '--confirmed']);
    expect(retried.exitCode).toBe(0);
    expect(sender.sent).toHaveLength(2);
    expect(sender.sent.map((message) => message.to)).not.toContain(joinedLater);
    expect(recordOf(retried.printed)).toMatchObject({ sent: 2, failed: 0, firstRun: false });

    const third = await notify(testApp, sender, [...CHANGE, '--confirmed']);
    expect(third.printed).toContain(
      'Nothing to send: every member this notice is for has been sent it.',
    );
    expect(sender.sent).toHaveLength(2);
  });

  it('does not send again where it is not known whether the email arrived, unless told to', async () => {
    const testApp = createTestApp();
    const [address] = await members(testApp, 1);
    const silent = createTestEmailSender();
    // Fails with an error that names the address, as a library might.
    silent.failWith(new Error(`timeout sending to ${address ?? ''}`));

    const first = await notify(testApp, silent, [...CHANGE, '--confirmed']);
    expect(first.exitCode).toBe(1);
    expect(first.printed).toContain('Sent: 0. Not sent: 0. No answer, so not known: 1.');
    expect([...first.printed, ...first.complaints].join('\n')).not.toContain(address);

    const sender = createTestEmailSender();
    const plain = await notify(testApp, sender, [...CHANGE, '--confirmed']);
    expect(plain.printed.join('\n')).toContain('add --include-uncertain');
    expect(sender.sent).toEqual([]);

    const included = await notify(testApp, sender, [
      ...CHANGE,
      '--confirmed',
      '--include-uncertain',
    ]);
    expect(included.exitCode).toBe(0);
    expect(sender.sent).toHaveLength(1);
  });

  it.each([
    ['a 409', 'conflict'],
    ['a 5xx', 'server_error'],
  ] as const)(
    'counts %s answer as not known whether it arrived: not sent again unless told to, and then with the same key',
    async (_name, answered) => {
      const testApp = createTestApp();
      await members(testApp, 1);
      const failing = createTestEmailSender();
      failing.failWith(new EmailDeliveryError('refused', answered));
      const keys: (string | undefined)[] = [];
      const recording = {
        ...failing,
        send: (...args: Parameters<TestEmailSender['send']>) => {
          keys.push(args[0].idempotencyKey);
          return failing.send(...args);
        },
      };

      const first = await notify(testApp, recording, [...CHANGE, '--confirmed']);
      expect(first.exitCode).toBe(1);
      expect(first.printed).toContain('Sent: 0. Not sent: 0. No answer, so not known: 1.');
      // The claim is kept.
      const [row] = await rows();
      expect(row?.attempted_at).not.toBeNull();
      expect(row?.sent_at).toBeNull();
      expect(keys).toHaveLength(1);

      const sender = createTestEmailSender();
      const plain = await notify(testApp, sender, [...CHANGE, '--confirmed']);
      expect(plain.printed.join('\n')).toContain('add --include-uncertain');
      expect(sender.sent).toEqual([]);

      const included = await notify(testApp, sender, [
        ...CHANGE,
        '--confirmed',
        '--include-uncertain',
      ]);
      expect(included.exitCode).toBe(0);
      expect(sender.sent).toHaveLength(1);
      expect(sender.sent[0]?.idempotencyKey).toBe(keys[0]);
    },
  );

  it('counts any other 4xx answer as refused: the next run sends it', async () => {
    const testApp = createTestApp();
    await members(testApp, 1);
    const refusing = createTestEmailSender();
    refusing.failWith(new EmailDeliveryError('refused', 'client_error'));
    const first = await notify(testApp, refusing, [...CHANGE, '--confirmed']);
    expect(first.printed).toContain('Sent: 0. Not sent: 1. No answer, so not known: 0.');
    expect((await rows())[0]?.attempted_at).toBeNull();

    const sender = createTestEmailSender();
    await notify(testApp, sender, [...CHANGE, '--confirmed']);
    expect(sender.sent).toHaveLength(1);
  });

  it('stops at once when the email service accepts no more, and the rest wait for the next run', async () => {
    const testApp = createTestApp();
    await members(testApp, 3);
    const full = createTestEmailSender();
    full.failWith(new EmailDeliveryError('quota_exhausted'));
    let attempts = 0;
    const counting = {
      ...full,
      send: (...args: Parameters<TestEmailSender['send']>) => {
        attempts += 1;
        return full.send(...args);
      },
    };
    const result = await notify(testApp, counting, [...CHANGE, '--confirmed']);
    expect(attempts).toBe(1);
    expect(result.printed).toContain('Sent: 0. Not sent: 3. No answer, so not known: 0.');
  });

  it('never sends one member the same notice twice, even when two runs overlap', async () => {
    const testApp = createTestApp();
    await members(testApp, 4);
    const sender = createTestEmailSender();
    const release = sender.hold();
    const message = renderNotice(
      { kind: 'pilot-ending', date: '2027-01-31', sooner: null },
      context,
    );
    const run = () =>
      sendNotice({ db, sender, clock: testApp.clock.now, notice: 'pilot-ending test', message });
    const both = Promise.all([run(), run()]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    release();
    const [one, two] = await both;
    expect(one.sent + two.sent).toBe(4);
    expect(new Set(sender.sent.map((sent) => sent.to)).size).toBe(4);
    expect(sender.sent).toHaveLength(4);
  });

  it('shows the email and the number of members in a dry run, and sends and stores nothing', async () => {
    const testApp = createTestApp();
    await members(testApp, 2, 1);
    const sender = createTestEmailSender();

    const result = await notify(testApp, sender, [...CHANGE, '--dry-run']);

    expect(result.exitCode).toBe(0);
    expect(sender.sent).toEqual([]);
    expect(await rows()).toEqual([]);
    expect(result.printed).toContain(
      'A new notice. It goes to every member: 2, suspended ones included.',
    );
    expect(result.printed).toContain('Subject: A change to the terms');
    expect(result.printed.filter((line) => line.startsWith('{'))).toEqual([]);
  });

  it('refuses a run that would go over the daily allowance, and sends nothing', async () => {
    const testApp = createTestApp();
    await members(testApp, 3);
    const sender = createTestEmailSender();

    const refused = await notify(testApp, sender, [...CHANGE, '--confirmed'], undefined, {
      dailyAllowance: 2,
    });
    expect(refused.exitCode).toBe(1);
    expect(refused.complaints[0]).toMatch(
      /^Refused: this run would send 3 emails, and 0 notice emails were sent in the last 24 hours\. The allowance is 2 a day \(EMAIL_DAILY_ALLOWANCE\)\. Nothing was sent\./,
    );
    expect(sender.sent).toEqual([]);
    expect(await rows()).toEqual([]);

    // Emails already sent today count too.
    await notify(testApp, sender, [...CHANGE, '--confirmed'], undefined, { dailyAllowance: 3 });
    const second = await notify(
      testApp,
      sender,
      ['--kind', 'pilot-ending', '--date', '2027-01-31', '--confirmed'],
      undefined,
      { dailyAllowance: 5 },
    );
    expect(second.exitCode).toBe(1);
    expect(second.complaints[0]).toContain('3 notice emails were sent in the last 24 hours');
    expect(sender.sent).toHaveLength(3);
  });

  it('asks a person to type SEND, and needs --confirmed where nobody can be asked', async () => {
    const testApp = createTestApp();
    await members(testApp, 1);
    const sender = createTestEmailSender();

    const piped = await notify(testApp, sender, CHANGE, 'SEND');
    expect(piped.exitCode).toBe(1);
    expect(piped.complaints[0]).toContain(
      'run it with --dry-run to see the email, then again with --confirmed',
    );

    const stopped = await notify(testApp, sender, CHANGE, 'send', { interactive: true });
    expect(stopped.complaints).toEqual(['Stopped. Nothing was sent.']);
    expect(stopped.printed).toContain('Subject: A change to the terms');
    expect(sender.sent).toEqual([]);

    const sent = await notify(testApp, sender, CHANGE, 'SEND', { interactive: true });
    expect(sent.exitCode).toBe(0);
    expect(sent.asked).toEqual([
      'Type SEND in capital letters to send it to 1 member, or anything else to stop: ',
    ]);
    expect(sender.sent).toHaveLength(1);
  });

  describe('a notice of the same kind and date, worded differently from one already run', () => {
    const BREACH = ['--kind', 'breach', '--date', '2026-12-01'];
    const FIRST_WORDS = [
      'a copy of the database was left where others could read it.',
      'We have removed it and are finding out who opened it.',
    ].join('\n');
    const RETYPED = [
      'a copy of the database was left where others could see it.',
      'We have removed it and are finding out who opened it.',
    ].join('\n');

    async function sentOnce(testApp: TestApp, sender: TestEmailSender) {
      const first = await notify(testApp, sender, [...BREACH, '--confirmed'], FIRST_WORDS);
      expect(first.exitCode).toBe(0);
    }

    it('is told of plainly in a dry run: how many members the earlier one reached', async () => {
      const testApp = createTestApp();
      await members(testApp, 3);
      const sender = createTestEmailSender();
      await sentOnce(testApp, sender);

      const dry = await notify(testApp, sender, [...BREACH, '--dry-run'], RETYPED);

      // Exit status 3: a real run needs the second confirmation.
      expect(dry.exitCode).toBe(3);
      expect(dry.printed).toContain(
        'WARNING: a notice of this kind for the same date was already run in other words. It reached 3 members; for 0 it is not known whether it arrived.',
      );
      expect(dry.printed.join('\n')).toContain('--new-wording');
      expect(sender.sent).toHaveLength(3);
    });

    it('is refused where nobody can be asked, unless --new-wording is given, and nothing printed repeats the words or names a member', async () => {
      const testApp = createTestApp();
      const addresses = await members(testApp, 2);
      const sender = createTestEmailSender();
      await sentOnce(testApp, sender);

      const refused = await notify(testApp, sender, [...BREACH, '--confirmed'], RETYPED);
      expect(refused.exitCode).toBe(1);
      expect(refused.complaints.join('\n')).toContain('--new-wording');
      expect(refused.complaints.join('\n')).toContain('Nothing was sent.');
      expect(sender.sent).toHaveLength(2);
      expect((await rows()).length).toBe(2);

      const allowed = await notify(
        testApp,
        sender,
        [...BREACH, '--confirmed', '--new-wording'],
        RETYPED,
      );
      expect(allowed.exitCode).toBe(0);
      expect(sender.sent).toHaveLength(4);

      const printed = [...refused.printed, ...refused.complaints, ...allowed.printed].join('\n');
      expect(printed).not.toContain('could see it');
      expect(printed).not.toContain('could read it');
      for (const address of addresses) expect(printed).not.toContain(address);

      // Once the new wording has been run, running it again to reach the rest needs nothing more.
      const resumed = await notify(testApp, sender, [...BREACH, '--confirmed'], RETYPED);
      expect(resumed.exitCode).toBe(0);
      expect(resumed.printed).toContain(
        'Nothing to send: every member this notice is for has been sent it.',
      );
    });

    it('asks a person at a terminal to type AGAIN after SEND', async () => {
      const testApp = createTestApp();
      await members(testApp, 1);
      const sender = createTestEmailSender();
      await sentOnce(testApp, sender);

      const stopped = await notify(testApp, sender, BREACH, `${RETYPED}\nSEND\nyes`, {
        interactive: true,
      });
      expect(stopped.exitCode).toBe(1);
      expect(stopped.complaints).toEqual(['Stopped. Nothing was sent.']);
      expect(stopped.asked.at(-1)).toMatch(/^Type AGAIN in capital letters/);
      expect(sender.sent).toHaveLength(1);

      const sent = await notify(testApp, sender, BREACH, `${RETYPED}\nSEND\nAGAIN`, {
        interactive: true,
      });
      expect(sent.exitCode).toBe(0);
      expect(sender.sent).toHaveLength(2);
    });

    it('is not asked about for a different date, or a different document', async () => {
      const testApp = createTestApp();
      await members(testApp, 1);
      const sender = createTestEmailSender();
      await notify(testApp, sender, [...CHANGE, '--confirmed']);

      const otherDocument = await notify(testApp, sender, [
        '--kind',
        'document-change',
        '--document',
        'privacy-notice',
        '--date',
        '2026-12-20',
        '--dry-run',
      ]);
      expect(otherDocument.exitCode).toBe(0);
      expect(otherDocument.printed.join('\n')).not.toContain('WARNING');

      const otherDate = await notify(testApp, sender, [
        '--kind',
        'document-change',
        '--document',
        'terms',
        '--date',
        '2026-12-21',
        '--dry-run',
      ]);
      expect(otherDate.exitCode).toBe(0);
      expect(otherDate.printed.join('\n')).not.toContain('WARNING');

      const sooner = await notify(testApp, sender, [...CHANGE, '--sooner', 'law', '--dry-run']);
      expect(sooner.exitCode).toBe(3);
    });
  });

  it('sends nothing through a service whose sender would print the addresses', async () => {
    const testApp = createTestApp();
    await members(testApp, 1);
    const result = await notify(testApp, null, [...CHANGE, '--confirmed']);
    expect(result.exitCode).toBe(1);
    expect(result.complaints[0]).toContain('EMAIL_SENDER is "development"');
    expect(await rows()).toEqual([]);
  });

  it('records each run in one line: the kind, the dates, the versions and the counts, and no name', async () => {
    const testApp = createTestApp();
    await members(testApp, 2);
    const sender = createTestEmailSender();
    const result = await notify(
      testApp,
      sender,
      [
        '--kind',
        'company-takeover',
        '--company',
        'Example Labs',
        '--date',
        '2027-01-15',
        '--confirmed',
      ],
      '12 Example Road, Example City 560001.',
    );
    expect(result.exitCode).toBe(0);
    const record = recordOf(result.printed);
    expect(record).toMatchObject({
      level: 'info',
      event: 'member_notice_run',
      kind: 'company-takeover',
      date: '2027-01-15',
      termsVersion: TEST_DOCUMENTS.terms.version,
      privacyNoticeVersion: TEST_DOCUMENTS.privacyNotice.version,
      ageDeclarationVersion: TEST_DOCUMENTS.ageDeclaration.version,
      recipients: 2,
      sent: 2,
      failed: 0,
      uncertain: 0,
    });
    expect(typeof record.time).toBe('string');
    const line = JSON.stringify(record);
    for (const name of ['Example Labs', 'Example Road', 'Pilot Name']) {
      expect(line).not.toContain(name);
    }
    // The email says it, of course.
    expect(sender.sent[0]?.text).toContain('Example Labs, 12 Example Road, Example City 560001.');
  });

  it('holds to the notice it promised: 14 days for a change, 30 for a company or the end of the pilot, unless sooner says why', async () => {
    const testApp = createTestApp(); // 2026-12-01
    const sender = createTestEmailSender();
    const cases: [string[], RegExp | null][] = [
      [
        ['--kind', 'document-change', '--document', 'terms', '--date', '2026-12-14'],
        /2026-12-15 or later/,
      ],
      [['--kind', 'document-change', '--document', 'terms', '--date', '2026-12-15'], null],
      [
        [
          '--kind',
          'document-change',
          '--document',
          'terms',
          '--date',
          '2026-12-02',
          '--sooner',
          'law',
        ],
        null,
      ],
      [['--kind', 'retention-change', '--date', '2026-12-10'], /2026-12-15 or later/],
      [
        ['--kind', 'company-takeover', '--company', 'Example Labs', '--date', '2026-12-30'],
        /2026-12-31 or later/,
      ],
      [['--kind', 'pilot-ending', '--date', '2026-12-30'], /2026-12-31 or later/],
      [['--kind', 'pilot-ending', '--date', '2026-12-10', '--sooner', 'company-failed'], null],
      [['--kind', 'breach', '--date', '2026-12-02'], /today or earlier/],
      [
        ['--kind', 'restore', '--date', '2026-12-01', '--since', '2026-12-02'],
        /no later than that/,
      ],
      [['--kind', 'document-change', '--date', '2026-12-20'], /needs --document/],
      // A rename is an ordinary change (decided by the founder on
      // 2026-12-01): 14 days, unless sooner says why.
      [
        ['--kind', 'name-change', '--new-name', 'Better Name', '--date', '2026-12-01'],
        /2026-12-15 or later/,
      ],
      [
        ['--kind', 'name-change', '--new-name', 'Better Name', '--date', '2026-12-14'],
        /--date must be 2026-12-15 or later: members are told of a change of name at least 14 days before/,
      ],
      [['--kind', 'name-change', '--new-name', 'Better Name', '--date', '2026-12-15'], null],
      [
        [
          '--kind',
          'name-change',
          '--new-name',
          'Better Name',
          '--date',
          '2026-12-01',
          '--sooner',
          'law',
        ],
        null,
      ],
      [
        [
          '--kind',
          'name-change',
          '--new-name',
          'Better Name',
          '--date',
          '2026-11-30',
          '--sooner',
          'safety',
        ],
        /today or later/,
      ],
      [
        ['--kind', 'breach', '--date', '2026-12-01', '--sooner', 'law'],
        /does not take --sooner/,
      ],
      [['--kind', 'nothing'], /--kind must be one of/],
      [
        ['--kind', 'document-change', '--document', 'terms', '--date', '2026-02-30'],
        /must be a date/,
      ],
    ];
    for (const [args, refusal] of cases) {
      const result = await notify(
        testApp,
        sender,
        [...args, '--dry-run'],
        '1 Example Road, Example City.',
      );
      if (refusal === null) expect(result.exitCode, args.join(' ')).toBe(0);
      else expect(result.complaints.join('\n'), args.join(' ')).toMatch(refusal);
    }
    expect(sender.sent).toEqual([]);
  });

  it('removes what it kept about a member with the account', async () => {
    const testApp = createTestApp();
    const [address] = await members(testApp, 2);
    const sender = createTestEmailSender();
    await notify(testApp, sender, [...CHANGE, '--confirmed']);
    expect(await rows()).toHaveLength(2);
    const found = await db.execute<{ id: string; email: string }>(
      sql`select id, email from member where email = ${address ?? ''}`,
    );
    const [member] = found.rows;
    if (!member) throw new Error('No member.');
    await db.transaction((tx) => deleteMemberAccount(tx, member, testApp.clock.now()));
    expect(await rows()).toHaveLength(1);
  });
});

describe('the wording of each notice', () => {
  const requests: NoticeRequest[] = [
    { kind: 'document-change', document: 'privacy-notice', date: '2026-12-20', sooner: 'safety' },
    { kind: 'name-change', date: '2026-12-20', newName: 'Better Name', sooner: null },
    { kind: 'email-service-change', date: '2026-12-20', sooner: null },
    { kind: 'retention-change', date: '2026-12-20', sooner: 'law' },
    {
      kind: 'company-takeover',
      date: '2027-01-15',
      companyName: 'Example Labs',
      companyAddress: '12 Example Road, Example City.',
    },
    { kind: 'pilot-ending', date: '2027-01-31', sooner: null },
    { kind: 'restore', date: '2026-12-01', since: '2026-11-28' },
    {
      kind: 'breach',
      date: '2026-12-01',
      whatHappened: 'a copy of the database was left where others could read it.',
      whatWeAreDoing: 'We have removed it and are finding out who opened it.',
    },
  ];

  it('has one for every kind', () => {
    expect(requests.map((request) => request.kind)).toEqual([...noticeKinds]);
  });

  it.each(requests)(
    'is the catalogue’s, with a neutral first line, the contact address and no link but a document: $kind',
    (request) => {
      const { subject, text } = renderNotice(request, context);
      const paragraphs = text.split('\n\n');
      expect(paragraphs[0]).toBe(noticesEn['notice.opening']);
      expect(paragraphs.at(-3)).toBe(
        noticesEn['notice.why'].replace('{productName}', 'Pilot Name'),
      );
      expect(paragraphs.at(-2)).toBe(`Questions? Write to us at ${TEST_CONTACT.email}.`);
      expect(subject).not.toMatch(/\{|\}/);
      expect(text).not.toMatch(/\{|\}/);
      // The only addresses: the contact address and a document's page.
      expect(text.match(/\S+@\S+/g)).toEqual([`${TEST_CONTACT.email}.`]);
      for (const link of text.match(/https?:\/\/\S+/g) ?? []) {
        expect([TEST_DOCUMENTS.terms.url, TEST_DOCUMENTS.privacyNotice.url]).toContain(link);
      }
      // Dates as people read them.
      expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    },
  );

  it('says why a new name comes sooner than 14 days, only when it does, in the words of any change', () => {
    const ordinary = renderNotice(
      { kind: 'name-change', date: '2026-12-20', newName: 'Better Name', sooner: null },
      context,
    );
    const sooner = renderNotice(
      { kind: 'name-change', date: '2026-12-05', newName: 'Better Name', sooner: 'law' },
      context,
    );
    expect(ordinary.text).not.toContain('sooner than usual');
    const paragraphs = sooner.text.split('\n\n');
    expect(paragraphs[1]).toBe(
      'Pilot Name is a temporary name. From 5 December 2026 the service will be called Better Name.',
    );
    expect(paragraphs[2]).toBe(noticesEn['notice.sooner.law']);
  });

  it('says what the privacy notice promises after a breach: what happened, what it may mean, what we do, what you can do', () => {
    const breach = requests.at(-1) as NoticeRequest;
    const { text } = renderNotice(breach, context);
    for (const heading of [
      'What happened',
      'What it may mean for you',
      'What we are doing about it',
      'What you can do',
    ]) {
      expect(text.split('\n\n')).toContain(heading);
    }
    expect(text).toContain('On 1 December 2026 we found that a copy of the database was left');
  });

  it('takes a sentence from the operator only within tight rules, and never repeats it in a refusal', () => {
    expect(noticeTextProblem('a copy of the database was left open.', 'sentence')).toBeNull();
    for (const bad of [
      'short.',
      'someone wrote to asha@example.com about it.',
      'see https://example.com for what happened.',
      'see www.example.org for what happened here.',
      'it was <b>bad</b> and we are sorry about it.',
      'it was "bad" and we are sorry about it now.',
      'there is no full stop at the end of this one',
      `${'a'.repeat(400)}.`,
      'two  spaces are not allowed in this sentence.',
      'it went to example.com and nowhere else at all.',
    ]) {
      const problem = noticeTextProblem(bad, 'sentence');
      expect(problem, bad).not.toBeNull();
      expect(problem).not.toContain(bad);
    }
    expect(noticeTextProblem('Plot 12/3, Example Road, Example City.', 'postalAddress')).toBeNull();
  });
});
