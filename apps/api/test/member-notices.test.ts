import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { documentsEn } from '@app/i18n/documents';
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
import { TEST_EFFECTIVE_DATE, TEST_HISTORY } from './support/documents.ts';
import { newEmail } from './support/flows.ts';
import { runCommand } from './support/operator.ts';

// Task 5.1 of add-terms-and-privacy-notice: `members:notify` sends every
// member one email, to them alone, worded from the catalogue, for each thing
// the documents promise to tell members by email.

const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, code_failure, session, agreement, invitation, account_event, former_member_notice, closed_account, member_notice, member cascade`,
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

const CONFIGURED = {
  terms: TEST_DOCUMENTS.terms.version,
  privacyNotice: TEST_DOCUMENTS.privacyNotice.version,
  ageDeclaration: TEST_DOCUMENTS.ageDeclaration.version,
};

function settingsWith(
  sender: TestEmailSender | null,
  dailyAllowance = 100,
  versions: NoticeSettings['versions'] = CONFIGURED,
): NoticeSettings {
  return {
    context,
    versions,
    sender,
    dailyAllowance,
    history: TEST_HISTORY,
    sendTimeoutMs: 200,
  };
}

/** The request `CHANGE` makes: the configured version of the terms, from the catalogue. */
const TERMS_CHANGE: NoticeRequest = {
  kind: 'document-change',
  document: 'terms',
  version: TEST_DOCUMENTS.terms.version,
  date: TEST_EFFECTIVE_DATE,
  whatChanged: 'site.terms.changeLog.conditionsNamed',
  sooner: null,
};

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

const CHANGE = ['--kind', 'document-change', '--document', 'terms'];

function notify(
  testApp: TestApp,
  sender: TestEmailSender | null,
  args: readonly string[],
  input?: string,
  options: {
    interactive?: boolean;
    dailyAllowance?: number;
    versions?: NoticeSettings['versions'];
  } = {},
) {
  return runCommand(testApp, ['members:notify', ...args], input, {
    notices: settingsWith(sender, options.dailyAllowance, options.versions),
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
    const message = renderNotice(TERMS_CHANGE, context);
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
    expect(one.members.sent + two.members.sent).toBe(4);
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
        '--dry-run',
      ]);
      expect(otherDocument.exitCode).toBe(0);
      expect(otherDocument.printed.join('\n')).not.toContain('WARNING');

      const otherDate = await notify(testApp, sender, [
        '--kind',
        'pilot-ending',
        '--date',
        '2027-01-31',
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

  it('holds to the notice it promised: 30 days for a company or the end of the pilot, 14 for a new name, unless sooner says why', async () => {
    const testApp = createTestApp(); // 2026-12-01
    const sender = createTestEmailSender();
    const cases: [string[], RegExp | null][] = [
      [['--kind', 'document-change', '--document', 'terms'], null],
      [['--kind', 'document-change', '--document', 'terms', '--sooner', 'law'], null],
      [
        ['--kind', 'company-takeover', '--company', 'Example Labs', '--date', '2026-12-30'],
        /2026-12-31 or later/,
      ],
      [['--kind', 'pilot-ending', '--date', '2026-12-30'], /2026-12-31 or later/],
      [['--kind', 'pilot-ending', '--date', '2026-12-10', '--sooner', 'company-failed'], null],
      [
        ['--kind', 'pilot-ending', '--date', '2026-12-10', '--sooner', 'pilot-cannot-continue'],
        null,
      ],
      [['--kind', 'breach', '--date', '2026-12-02'], /today or earlier/],
      [
        ['--kind', 'restore', '--date', '2026-12-01', '--since', '2026-12-02'],
        /no later than that/,
      ],
      [['--kind', 'document-change'], /needs --document/],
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
        /2026-12-01 or later/,
      ],
      // The reason of the end of the pilot is its own.
      [
        [
          '--kind',
          'name-change',
          '--new-name',
          'Better Name',
          '--date',
          '2026-12-01',
          '--sooner',
          'pilot-cannot-continue',
        ],
        /does not take --sooner pilot-cannot-continue/,
      ],
      [
        ['--kind', 'document-change', '--document', 'terms', '--sooner', 'pilot-cannot-continue'],
        /does not take --sooner pilot-cannot-continue/,
      ],
      [['--kind', 'breach', '--date', '2026-12-01', '--sooner', 'law'], /does not take --sooner/],
      [['--kind', 'nothing'], /--kind must be one of/],
      // Folded into a change to the privacy notice.
      [['--kind', 'retention-change', '--date', '2026-12-20'], /--kind must be one of/],
      [['--kind', 'email-service-change', '--date', '2026-12-20'], /--kind must be one of/],
      [['--kind', 'pilot-ending', '--date', '2026-02-30'], /must be a date/],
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

  it('never suggests --sooner as a way past the notice period', async () => {
    const testApp = createTestApp();
    const refused = await notify(testApp, null, [
      '--kind',
      'pilot-ending',
      '--date',
      '2026-12-30',
      '--dry-run',
    ]);
    expect(refused.complaints.join('\n')).toContain('Choose a later date.');
    expect(refused.complaints.join('\n')).toContain('never to get past this check');
    expect(refused.complaints.join('\n')).not.toContain('If it had to come sooner, say why');
  });

  describe('a change to a document', () => {
    it('takes its date and what is changing from the configured version, and no date from the operator', async () => {
      const testApp = createTestApp();
      await members(testApp, 1);
      const sender = createTestEmailSender();
      const typed = await notify(testApp, sender, [...CHANGE, '--date', '2026-12-20', '--dry-run']);
      expect(typed.exitCode).toBe(1);
      expect(typed.complaints[0]).toContain('does not take --date');
      expect(typed.complaints[0]).toContain('from the catalogue');

      const sent = await notify(testApp, sender, [...CHANGE, '--confirmed']);
      expect(sent.exitCode).toBe(0);
      const text = sender.sent[0]?.text ?? '';
      expect(text).toContain('The new version takes effect on 20 December 2026.');
      expect(text.split('\n\n')).toContain(
        `What is changing: ${documentsEn['site.terms.changeLog.conditionsNamed']}`,
      );
      expect(recordOf(sent.printed)).toMatchObject({
        kind: 'document-change',
        document: 'terms',
        version: TEST_DOCUMENTS.terms.version,
        date: TEST_EFFECTIVE_DATE,
      });
    });

    it.each([
      ['a draft', 'draft-9', /is a draft: it never takes effect/],
      ['a version members must agree to again in the app', '2026-12-05', /agree again in the app/],
      ['a correction', '2026-12-06', /a correction of spelling or layout/],
      ['a version not in the catalogue', '2027-01-01', /is not in the documents' catalogue/],
    ])('refuses %s', async (_name, version, refusal) => {
      const testApp = createTestApp();
      await members(testApp, 1);
      const sender = createTestEmailSender();
      const result = await notify(testApp, sender, [...CHANGE, '--confirmed'], undefined, {
        versions: { ...CONFIGURED, terms: version },
      });
      expect(result.exitCode).toBe(1);
      expect(result.complaints.join('\n')).toMatch(refusal);
      expect(sender.sent).toEqual([]);
      expect(await rows()).toEqual([]);
    });

    it('sends a version that asks only members with a profile to agree again in the app', async () => {
      const testApp = createTestApp();
      await members(testApp, 1);
      const sender = createTestEmailSender();
      const result = await notify(testApp, sender, [...CHANGE, '--confirmed'], undefined, {
        versions: { ...CONFIGURED, terms: '2026-12-07' },
      });
      expect(result.complaints).toEqual([]);
      expect(result.exitCode).toBe(0);
      expect(sender.sent).toHaveLength(1);
    });

    it('refuses where the service is configured with no versions', async () => {
      const testApp = createTestApp();
      const result = await notify(testApp, null, [...CHANGE, '--dry-run'], undefined, {
        versions: null,
      });
      expect(result.complaints.join('\n')).toContain('configured with no document versions');
    });

    it('is refused when first sent less than 14 days before the version takes effect', async () => {
      const testApp = createTestApp();
      testApp.clock.set(new Date('2026-12-10T09:00:00.000Z'));
      const result = await notify(testApp, null, [...CHANGE, '--dry-run']);
      expect(result.complaints.join('\n')).toMatch(
        /takes effect on 2026-12-20, and that day must be 2026-12-24 or later/,
      );
    });

    it('checks a run again on a later day against the day it was first sent, not today', async () => {
      const testApp = createTestApp(); // 2026-12-01: 19 days ahead
      await members(testApp, 2);
      const refusing = createTestEmailSender();
      refusing.failWith(new EmailDeliveryError('refused'));
      const first = await notify(testApp, refusing, [...CHANGE, '--confirmed']);
      expect(first.printed).toContain('Sent: 0. Not sent: 2. No answer, so not known: 0.');

      // Nine days later, eleven days before it takes effect.
      testApp.clock.set(new Date('2026-12-10T09:00:00.000Z'));
      const sender = createTestEmailSender();
      const retried = await notify(testApp, sender, [...CHANGE, '--confirmed']);
      expect(retried.complaints).toEqual([]);
      expect(retried.exitCode).toBe(0);
      expect(sender.sent).toHaveLength(2);
    });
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

describe('a breach notice to former members (decided by the founder on 2026-12-01)', () => {
  const BREACH = ['--kind', 'breach', '--date', '2026-12-01'];
  const WORDS = [
    'a copy of the database was left where others could read it.',
    'We have removed it and are finding out who opened it.',
  ].join('\n');
  const formerSubject = noticesEn['notice.breach.subject'];

  async function formerRows() {
    return (await db.execute<Record<string, unknown>>(sql`select * from former_member_notice`))
      .rows;
  }

  /** Deletes the accounts of these addresses, as the app does, leaving a closed-account record each. */
  async function deleteAccounts(testApp: TestApp, addresses: readonly string[]) {
    for (const address of addresses) {
      const found = await db.execute<{ id: string; email: string }>(
        sql`select id, email from member where email = ${address}`,
      );
      const [member] = found.rows;
      if (!member) throw new Error('No member.');
      await db.transaction((tx) => deleteMemberAccount(tx, member, testApp.clock.now()));
    }
  }

  const formerEmails = (sender: TestEmailSender) =>
    sender.sent.filter((sent) => sent.text.startsWith(noticesEn['notice.formerMember.opening']));
  const memberEmails = (sender: TestEmailSender) =>
    sender.sent.filter((sent) => sent.text.startsWith(noticesEn['notice.opening']));

  it('sends one email, in their own words, to every address in a closed-account record still kept, and counts them apart', async () => {
    const testApp = createTestApp();
    const [stays, ...leaving] = await members(testApp, 4);
    const [gone, expired, rejoins] = leaving;
    await deleteAccounts(testApp, leaving);
    // A record past its time, not yet purged: not told.
    await db.execute(
      sql`update closed_account set purge_after = ${new Date(testApp.clock.now().getTime() - 1000).toISOString()}::timestamptz where email = ${expired ?? ''}`,
    );
    // An address with an account again: told as a member, once.
    await createMember(db, {
      email: rejoins ?? '',
      agreements: CURRENT_AGREEMENTS,
      now: testApp.clock.now(),
    });
    const sender = createTestEmailSender();

    const dry = await notify(testApp, sender, [...BREACH, '--dry-run'], WORDS);
    expect(dry.printed).toContain(
      'It also goes to every former member whose closed-account record is kept, in words of their own: 1.',
    );
    expect(dry.printed).toContain(noticesEn['notice.formerMember.opening']);
    expect(await formerRows()).toEqual([]);

    const result = await notify(testApp, sender, [...BREACH, '--confirmed'], WORDS);
    expect(result.exitCode).toBe(0);
    expect(
      memberEmails(sender)
        .map((sent) => sent.to)
        .sort(),
    ).toEqual([stays, rejoins].sort());
    expect(formerEmails(sender).map((sent) => sent.to)).toEqual([gone]);
    expect(formerEmails(sender)[0]?.subject).toBe(formerSubject);
    expect(sender.sent).toHaveLength(3);
    expect(result.printed).toContain('Sent: 2. Not sent: 0. No answer, so not known: 0.');
    expect(result.printed).toContain(
      'To former members: sent: 1. Not sent: 0. No answer, so not known: 0.',
    );
    expect(recordOf(result.printed)).toMatchObject({
      kind: 'breach',
      recipients: 2,
      sent: 2,
      formerRecipients: 1,
      formerSent: 1,
      formerFailed: 0,
      formerUncertain: 0,
    });
    // Nothing printed names anyone.
    const printed = [...dry.printed, ...result.printed, ...result.complaints].join('\n');
    for (const address of [stays, ...leaving]) expect(printed).not.toContain(address);
  });

  it('sends one email to an address that has several records', async () => {
    const testApp = createTestApp();
    const [address] = await members(testApp, 1);
    await deleteAccounts(testApp, [address ?? '']);
    await createMember(db, {
      email: address ?? '',
      agreements: CURRENT_AGREEMENTS,
      now: testApp.clock.now(),
    });
    await deleteAccounts(testApp, [address ?? '']);
    const sender = createTestEmailSender();
    const result = await notify(testApp, sender, [...BREACH, '--confirmed'], WORDS);
    expect(result.exitCode).toBe(0);
    expect(formerEmails(sender)).toHaveLength(1);
  });

  it('sends again only to the former members a run failed to reach, adds nobody later, and never twice', async () => {
    const testApp = createTestApp();
    const [stays, gone] = await members(testApp, 2);
    await deleteAccounts(testApp, [gone ?? '']);
    const refusing = createTestEmailSender();
    refusing.failWith(new EmailDeliveryError('refused'));
    const failed = await notify(testApp, refusing, [...BREACH, '--confirmed'], WORDS);
    expect(failed.exitCode).toBe(1);
    expect(failed.printed).toContain(
      'To former members: sent: 0. Not sent: 1. No answer, so not known: 0.',
    );

    // The member who stayed deletes their account now: they were sent the
    // members' notice, and are not added as a former member.
    await deleteAccounts(testApp, [stays ?? '']);
    const sender = createTestEmailSender();
    const retried = await notify(testApp, sender, [...BREACH, '--confirmed'], WORDS);
    expect(retried.exitCode).toBe(0);
    expect(retried.printed).toContain('This run sends only to 1 former member.');
    expect(sender.sent.map((sent) => sent.to)).toEqual([gone]);
    expect(recordOf(retried.printed)).toMatchObject({ firstRun: false, formerSent: 1 });

    const third = await notify(testApp, sender, [...BREACH, '--confirmed'], WORDS);
    expect(third.printed).toContain(
      'Nothing to send: every member this notice is for has been sent it.',
    );
    expect(sender.sent).toHaveLength(1);
  });

  it('does not send again to a former member where it is not known whether it arrived, unless told to, and then with the same key', async () => {
    const testApp = createTestApp();
    const [, gone] = await members(testApp, 2);
    await deleteAccounts(testApp, [gone ?? '']);
    const silent = createTestEmailSender();
    silent.failWith(new Error(`timeout sending to ${gone ?? ''}`));
    const first = await notify(testApp, silent, [...BREACH, '--confirmed'], WORDS);
    expect(first.printed).toContain(
      'To former members: sent: 0. Not sent: 0. No answer, so not known: 1.',
    );
    expect([...first.printed, ...first.complaints].join('\n')).not.toContain(gone);

    const sender = createTestEmailSender();
    const plain = await notify(testApp, sender, [...BREACH, '--confirmed'], WORDS);
    expect(plain.printed.join('\n')).toContain('add --include-uncertain');
    expect(sender.sent).toEqual([]);
    const included = await notify(
      testApp,
      sender,
      [...BREACH, '--confirmed', '--include-uncertain'],
      WORDS,
    );
    expect(included.exitCode).toBe(0);
    expect(formerEmails(sender).map((sent) => sent.to)).toEqual([gone]);
    expect(formerEmails(sender)[0]?.idempotencyKey).toMatch(/^[0-9a-f]{64}$/);
  });

  it('counts the former members against the daily allowance', async () => {
    const testApp = createTestApp();
    const [, gone] = await members(testApp, 2);
    await deleteAccounts(testApp, [gone ?? '']);
    const sender = createTestEmailSender();
    const refused = await notify(testApp, sender, [...BREACH, '--confirmed'], WORDS, {
      dailyAllowance: 1,
    });
    expect(refused.complaints[0]).toMatch(/^Refused: this run would send 2 emails/);
    expect(sender.sent).toEqual([]);
  });

  it('warns when the former members were sent the same breach in other words', async () => {
    const testApp = createTestApp();
    const [, gone] = await members(testApp, 2);
    await deleteAccounts(testApp, [gone ?? '']);
    const sender = createTestEmailSender();
    await notify(testApp, sender, [...BREACH, '--confirmed'], WORDS);
    const dry = await notify(
      testApp,
      sender,
      [...BREACH, '--dry-run'],
      WORDS.replace('could read it', 'could see it'),
    );
    expect(dry.exitCode).toBe(3);
    expect(dry.printed.join('\n')).toContain('It reached 1 former member;');
  });

  it('sends no other notice to former members', async () => {
    const testApp = createTestApp();
    const [, gone] = await members(testApp, 2);
    await deleteAccounts(testApp, [gone ?? '']);
    const sender = createTestEmailSender();
    const result = await notify(testApp, sender, [
      '--kind',
      'pilot-ending',
      '--date',
      '2027-01-31',
      '--confirmed',
    ]);
    expect(result.exitCode).toBe(0);
    expect(sender.sent.map((sent) => sent.to)).not.toContain(gone);
    expect(await formerRows()).toEqual([]);
    expect(recordOf(result.printed)).not.toHaveProperty('formerRecipients');
  });

  it('removes what it kept about a former member with the closed-account record', async () => {
    const testApp = createTestApp();
    const [, gone] = await members(testApp, 2);
    await deleteAccounts(testApp, [gone ?? '']);
    await notify(testApp, createTestEmailSender(), [...BREACH, '--confirmed'], WORDS);
    expect(await formerRows()).toHaveLength(1);
    await db.execute(sql`delete from closed_account`);
    expect(await formerRows()).toEqual([]);
  });
});

describe('the wording of each notice', () => {
  const privacyChange: NoticeRequest = {
    kind: 'document-change',
    document: 'privacy-notice',
    version: TEST_DOCUMENTS.privacyNotice.version,
    date: '2026-12-20',
    whatChanged: 'site.privacy.changeLog.secondReview',
    sooner: 'safety',
  };
  const requests: NoticeRequest[] = [
    privacyChange,
    { kind: 'name-change', date: '2026-12-20', newName: 'Better Name', sooner: null },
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
    { kind: 'rules-reminder', date: '2027-03-01' },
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

  it('opens with a line that fits every kind, and says no other member can see the address', () => {
    expect(noticesEn['notice.opening']).toBe(
      'This is a message to every member, not to you alone.',
    );
    expect(noticesEn['notice.why']).toContain(
      'We send it to each member separately, so no other member can see your address.',
    );
  });

  it('says what is changing, that a member can leave, and that keeping the account applies the new version only for the terms', () => {
    const privacy = renderNotice({ ...privacyChange, sooner: null }, context).text.split('\n\n');
    const terms = renderNotice(TERMS_CHANGE, context).text.split('\n\n');
    expect(privacy).toContain(
      `What is changing: ${documentsEn['site.privacy.changeLog.secondReview']}`,
    );
    expect(terms).toContain(
      `What is changing: ${documentsEn['site.terms.changeLog.conditionsNamed']}`,
    );
    const leave =
      'If you do not agree, you can delete your account from the Your account page before 20 December 2026, or write to us and we will delete it.';
    expect(privacy).toContain(leave);
    expect(terms).toContain(leave);
    const applies = noticesEn['notice.documentChange.termsApply'];
    expect(terms).toContain(applies);
    expect(privacy).not.toContain(applies);
    // A new name is a change too.
    const renamed = renderNotice(
      { kind: 'name-change', date: '2026-12-20', newName: 'Better Name', sooner: null },
      context,
    ).text;
    expect(renamed.split('\n\n')).toContain(leave);
  });

  it('tells a suspended member, who cannot sign in, that they can write instead, wherever the Your account page is offered', () => {
    for (const request of [TERMS_CHANGE, ...requests]) {
      const { text } = renderNotice(request, context);
      for (const paragraph of text.split('\n\n')) {
        if (paragraph.includes('Your account page')) {
          expect(paragraph, request.kind).toContain('or write to us and we will delete it');
        }
        expect(paragraph).not.toContain('account screen');
      }
    }
  });

  it('says, when a company takes over, that the 180-day record passes too and who stays answerable for before', () => {
    const takeover = requests.find((request) => request.kind === 'company-takeover');
    const { text } = renderNotice(takeover as NoticeRequest, context);
    expect(text.split('\n\n')).toContain(
      'If you delete your account, the record we keep for 180 days afterwards passes to the company too. The person who runs it now stays answerable to you for anything that happened before that day.',
    );
  });

  it('tells members after a restore that nothing is needed of those who did not delete', () => {
    const restore = requests.find((request) => request.kind === 'restore');
    const { text } = renderNotice(restore as NoticeRequest, context);
    expect(text.split('\n\n')).toContain('If you did not, you do not need to do anything.');
  });

  it('gives the end of the pilot a reason of its own for coming sooner', () => {
    const { text } = renderNotice(
      { kind: 'pilot-ending', date: '2026-12-10', sooner: 'pilot-cannot-continue' },
      context,
    );
    expect(text.split('\n\n')).toContain(
      "We are giving less than 30 days' notice because we cannot keep the pilot running that long.",
    );
  });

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
    const breach = requests.find((request) => request.kind === 'breach') as NoticeRequest;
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
    const paragraphs = text.split('\n\n');
    // Everything we hold, a loss or a change as well as a sight, and that
    // someone may now know the person is a member.
    const means = paragraphs[paragraphs.indexOf('What it may mean for you') + 1] ?? '';
    for (const part of [
      'your email address, when you joined and signed in',
      'which notices we sent you',
      'your messages, if you wrote to us',
      'the emails we sent you in the last 30 days',
      'changed or lost',
      'Someone may now know that you are a member.',
      'They could write to you pretending to be us.',
    ]) {
      expect(means).toContain(part);
    }
    // The fixed line after what we are doing, and the warning about codes.
    const doing = paragraphs.indexOf('What we are doing about it');
    expect(paragraphs[doing + 2]).toBe(
      'We are still finding out more, and will write again if we learn something that changes this email.',
    );
    expect(text).toContain(
      'We do not ask anyone to send us a sign-in code: delete any email that asks for one, and type a code only into a sign-in page you opened yourself.',
    );
  });

  it('words the breach notice for a former member: what the closed-account record holds, and no account to delete', () => {
    const breach = requests.find((request) => request.kind === 'breach') as NoticeRequest;
    const { subject, text } = renderNotice(breach, context, 'formerMember');
    const member = renderNotice(breach, context);
    expect(subject).toBe(member.subject);
    const paragraphs = text.split('\n\n');
    expect(paragraphs[0]).toBe(
      'This is a message to every member and former member, not to you alone.',
    );
    expect(text).toContain('Someone may now know that you were a member.');
    expect(text).toContain('the record of your deleted account');
    expect(text).toContain('Your account is already deleted');
    expect(text).not.toContain('Your account page');
    expect(paragraphs.at(-3)).toBe(
      'You are sent this because you deleted a Pilot Name account in the last 180 days, and we still keep a record of it, as our privacy notice says. We send it to each person separately, so nobody else can see your address.',
    );
    // The operator's sentences and the fixed line are the same.
    expect(text).toContain('On 1 December 2026 we found that a copy of the database was left');
    expect(text).toContain('We are still finding out more');
    expect(text).not.toMatch(/\{|\}/);
    // Only a breach goes to former members.
    expect(() => renderNotice(requests[0] as NoticeRequest, context, 'formerMember')).toThrow();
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

describe('the reminder of the rules for profiles (add-member-profiles)', () => {
  const REMINDER = ['--kind', 'rules-reminder', '--date', '2026-12-01'];
  const withProfiles = (on: boolean): NoticeSettings => ({
    ...settingsWith(createTestEmailSender()),
    profilesOn: on,
  });

  it('says the three things the spec names, and links to both documents', () => {
    const { subject, text } = renderNotice({ kind: 'rules-reminder', date: '2027-03-01' }, context);
    expect(subject).toBe('A reminder of the rules for profiles');
    const paragraphs = text.split('\n\n');
    expect(paragraphs).toContain(noticesEn['notice.rulesReminder.consequences']);
    expect(noticesEn['notice.rulesReminder.consequences']).toMatch(/remove it/);
    expect(noticesEn['notice.rulesReminder.consequences']).toMatch(/suspend the account/);
    expect(paragraphs).toContain(noticesEn['notice.rulesReminder.offences']);
    expect(noticesEn['notice.rulesReminder.offences']).toMatch(
      /offences .* report them to the authorities/,
    );
    expect(paragraphs).toContain(
      `You can read the terms at ${TEST_DOCUMENTS.terms.url} and the privacy notice, which says what we do with a profile, at ${TEST_DOCUMENTS.privacyNotice.url}`,
    );
  });

  it('is refused while profiles are off, though its dry run shows it', async () => {
    const testApp = createTestApp();
    await members(testApp, 2);
    const run = (args: readonly string[]) =>
      runCommand(testApp, ['members:notify', ...args], undefined, { notices: withProfiles(false) });
    const refused = await run([...REMINDER, '--confirmed']);
    expect(refused.exitCode).toBe(1);
    expect(refused.complaints.join('\n')).toMatch(/^Profiles are off .* Nothing was sent\./);
    const dry = await run([...REMINDER, '--dry-run']);
    expect(dry.exitCode).toBe(0);
    expect(dry.printed).toContain('Subject: A reminder of the rules for profiles');
    expect(dry.printed).toContain(
      'Profiles are off (PROFILES_ON): a real run of this reminder is refused.',
    );
    expect(await db.execute(sql`select * from member_notice`)).toMatchObject({ rows: [] });
  });

  it('goes to every member, suspended ones included, once per round, while profiles are on', async () => {
    const testApp = createTestApp();
    const addresses = await members(testApp, 3, 1);
    const notices = withProfiles(true);
    const sender = notices.sender as TestEmailSender;
    const run = (args: readonly string[]) =>
      runCommand(testApp, ['members:notify', ...args], undefined, { notices });
    const sent = await run([...REMINDER, '--confirmed']);
    expect(sent.exitCode, sent.complaints.join('\n')).toBe(0);
    expect(sender.sent.map((email) => email.to).sort()).toEqual([...addresses].sort());
    const again = await run([...REMINDER, '--confirmed']);
    expect(again.printed).toContain(
      'Nothing to send: every member this notice is for has been sent it.',
    );
    expect(sender.sent).toHaveLength(3);
    // The record holds the kind and the date, and no address.
    const recordLine = sent.printed.find((line) => line.includes('member_notice_run')) ?? '';
    expect(JSON.parse(recordLine)).toMatchObject({ kind: 'rules-reminder', date: '2026-12-01' });
    for (const address of addresses) expect(sent.printed.join('\n')).not.toContain(address);
  });

  it('takes a date of today or earlier, and nothing else', async () => {
    const testApp = createTestApp();
    const run = (args: readonly string[]) =>
      runCommand(testApp, ['members:notify', ...args], undefined, { notices: withProfiles(true) });
    expect((await run(['--kind', 'rules-reminder', '--dry-run'])).complaints.join('')).toMatch(
      /needs --date/,
    );
    expect(
      (await run(['--kind', 'rules-reminder', '--date', '2099-01-01', '--dry-run'])).complaints,
    ).toEqual([
      '--date is the day this round of reminders began, today or earlier. Nothing was sent.',
    ]);
    expect((await run([...REMINDER, '--sooner', 'law', '--dry-run'])).complaints.join('')).toMatch(
      /does not take --sooner/,
    );
  });
});
