import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createMember, setMemberStatus } from '../src/modules/accounts/index.ts';
import { createInvitations, revokeInvitation } from '../src/modules/invitations/index.ts';
import { INVITATION_LIMIT_LOCK_KEY } from '../src/modules/operator/count.ts';
import {
  FOUNDER_ONLY_EXPLANATION,
  PILOT_ACCOUNT_LIMIT,
  runOperatorCommand,
  withinThePilotLimit,
} from '../src/modules/operator/index.ts';
import type { TestApp } from './support/app.ts';
import { createTestApp, CURRENT_AGREEMENTS, MEMBER_ORIGIN } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema, testDatabaseUrl } from './support/database.ts';
import { invite, newEmail, signUp } from './support/flows.ts';
import type { CommandResult } from './support/operator.ts';
import { codesPrinted, runCommand, TEST_MEMBER_APP_URL } from './support/operator.ts';
import { runNode } from './support/process.ts';

// `invite:create` holds itself to the pilot's limit (decision 1 of
// add-terms-and-privacy-notice: ten members besides the founder, so eleven
// accounts in all). It refuses, creating nothing, when the accounts, the
// open invitations and the ones asked for would be more than eleven, and
// says in one line of numbers how many more fit. There is no option that
// overrides it.

const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, code_failure, session, agreement, invitation, account_event, closed_account, member_notice, member cascade`,
  ),
);

/** Accounts with made-up addresses, the last `suspended` of them suspended. */
async function accounts(testApp: TestApp, count: number, suspended = 0): Promise<string[]> {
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

async function invitations(testApp: TestApp, count: number, label?: string): Promise<string[]> {
  const codes: string[] = [];
  for (let index = 0; index < count; index += 1) codes.push(await invite(testApp, label));
  return codes;
}

async function storedInvitations(): Promise<number> {
  const result = await db.execute<{ n: number }>(sql`select count(*)::int as n from invitation`);
  return result.rows[0]?.n ?? -1;
}

/** Everything in the tables the command touches, to see that a refusal changed nothing. */
async function snapshot(): Promise<string> {
  const member = await db.execute(sql`select * from member order by id`);
  const invitation = await db.execute(sql`select * from invitation order by id`);
  const events = await db.execute(sql`select * from account_event order by id`);
  return JSON.stringify([member.rows, invitation.rows, events.rows]);
}

const create = (
  testApp: TestApp,
  count: number,
  extra: readonly string[] = [],
  input?: string,
  options = {},
) => runCommand(testApp, ['invite:create', '--count', String(count), ...extra], input, options);

function refusedWith(result: CommandResult, line: string) {
  expect(result.exitCode).toBe(1);
  expect(result.complaints).toEqual([line]);
  expect(codesPrinted(result)).toEqual([]);
  expect(result.printed.join('\n')).not.toMatch(/Link:|Code:|Created/);
}

/** Whether a session is waiting for the lock `invite:create` counts under. */
async function aRunIsWaitingForTheLock(): Promise<boolean> {
  const result = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from pg_locks
        where locktype = 'advisory' and not granted and objsubid = 1
          and classid = ${Math.floor(INVITATION_LIMIT_LOCK_KEY / 2 ** 32)}
          and objid = ${INVITATION_LIMIT_LOCK_KEY % 2 ** 32}`,
  );
  return (result.rows[0]?.n ?? 0) > 0;
}

async function until(condition: () => Promise<boolean>): Promise<void> {
  for (let tries = 0; tries < 200; tries += 1) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('It did not happen in time.');
}

describe('invite:create against the pilot’s limit', () => {
  it('creates the invitation that makes eleven, and refuses the one that would make twelve', async () => {
    const testApp = createTestApp();
    await accounts(testApp, 9, 2);
    await invitations(testApp, 1);

    const fits = await create(testApp, 1);
    expect(fits.exitCode).toBe(0);
    expect(fits.complaints).toEqual([]);
    expect(codesPrinted(fits)).toHaveLength(1);
    expect(await storedInvitations()).toBe(2);

    const before = await snapshot();
    const full = await create(testApp, 1);
    refusedWith(
      full,
      'Nothing was created: it would pass the pilot’s limit. Accounts: 9, open invitations: 2, asked for: 1, in all: 12. The limit is 11. No more invitations fit.',
    );
    expect(await snapshot()).toBe(before);
    expect(PILOT_ACCOUNT_LIMIT).toBe(11);
  });

  it('refuses a count that would pass the limit, all of it, and says how many fit', async () => {
    const testApp = createTestApp();
    await accounts(testApp, 6);
    await invitations(testApp, 2);

    const over = await create(testApp, 4);
    refusedWith(
      over,
      'Nothing was created: it would pass the pilot’s limit. Accounts: 6, open invitations: 2, asked for: 4, in all: 12. The limit is 11. 3 more invitations fit.',
    );
    expect(await storedInvitations()).toBe(2);

    const largest = await create(testApp, 50);
    refusedWith(
      largest,
      'Nothing was created: it would pass the pilot’s limit. Accounts: 6, open invitations: 2, asked for: 50, in all: 58. The limit is 11. 3 more invitations fit.',
    );

    const exactly = await create(testApp, 3);
    expect(exactly.exitCode).toBe(0);
    expect(codesPrinted(exactly)).toHaveLength(3);
    expect(await storedInvitations()).toBe(5);

    const oneMore = await create(testApp, 1);
    expect(oneMore.complaints[0]).toMatch(/ No more invitations fit\.$/);
  });

  it('says "1 more invitation fits" in the singular', async () => {
    const testApp = createTestApp();
    await accounts(testApp, 10);
    const over = await create(testApp, 2);
    refusedWith(
      over,
      'Nothing was created: it would pass the pilot’s limit. Accounts: 10, open invitations: 0, asked for: 2, in all: 12. The limit is 11. 1 more invitation fits.',
    );
  });

  it('counts as members:count does: suspended accounts count, used, revoked and expired invitations do not', async () => {
    const testApp = createTestApp();
    await accounts(testApp, 7, 3);
    await signUp(testApp); // its invitation is used: the account counts, the invitation does not
    const [toRevoke] = await invitations(testApp, 2);
    // Accounts 8, open invitations 2: one more fits, two do not.
    expect((await create(testApp, 2)).exitCode).toBe(1);
    expect(await revokeInvitation(db, toRevoke ?? '', testApp.clock.now())).toBe(true);
    // A revoked invitation frees its place.
    expect((await create(testApp, 2)).exitCode).toBe(0);
    expect((await create(testApp, 1)).exitCode).toBe(1);
    // And invitations free their places when they expire.
    testApp.clock.advance(14 * 24 * 60 * 60 * 1000);
    expect((await create(testApp, 2)).exitCode).toBe(0);
  });

  it('takes no option that overrides the limit', async () => {
    const testApp = createTestApp();
    await accounts(testApp, 11);
    for (const extra of [['--force'], ['--over-limit'], ['--no-limit'], ['--yes']]) {
      const refused = await create(testApp, 1, extra);
      expect(refused.exitCode, extra.join(' ')).toBe(1);
      expect(refused.complaints).toEqual([
        'Use: invite:create --count N [--label x] [--founder-only]',
      ]);
    }
    expect(await storedInvitations()).toBe(0);
  });
});

describe('invite:create when two runs overlap', () => {
  it('counts under a lock held until the invitations are committed: a second run waits, then counts them', async () => {
    const testApp = createTestApp();
    await accounts(testApp, 10);
    const now = testApp.clock.now();

    let commitTheFirst: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      commitTheFirst = resolve;
    });
    let firstHasCounted: () => void = () => undefined;
    const counted = new Promise<void>((resolve) => {
      firstHasCounted = resolve;
    });
    // The first run has counted 10 + 0 + 1, created its invitation, and not yet committed.
    const first = withinThePilotLimit(db, now, 1, async (tx) => {
      const codes = await createInvitations(tx, { count: 1, now });
      firstHasCounted();
      await holding;
      return codes;
    });
    await counted;

    // The second run counts before it asks anything, while the first's
    // invitation is not committed, so that count passes; it then waits for
    // the lock, and counts again once the first has committed.
    const second = create(testApp, 1);
    await until(aRunIsWaitingForTheLock);
    commitTheFirst();

    const firstOutcome = await first;
    expect('created' in firstOutcome && firstOutcome.created).toHaveLength(1);
    refusedWith(
      await second,
      'Nothing was created: it would pass the pilot’s limit. Accounts: 10, open invitations: 1, asked for: 1, in all: 12. The limit is 11. No more invitations fit.',
    );
    expect(await storedInvitations()).toBe(1);
  });

  it('lets through only as many of several runs at once as fit', async () => {
    const testApp = createTestApp();
    await accounts(testApp, 2);
    // Room for 9: three runs of 3 fit, and no more.
    const results = await Promise.all(Array.from({ length: 6 }, () => create(testApp, 3)));
    const passed = results.filter((result) => result.exitCode === 0);
    const refused = results.filter((result) => result.exitCode === 1);
    expect(passed).toHaveLength(3);
    expect(refused).toHaveLength(3);
    for (const result of refused) {
      expect(result.complaints).toHaveLength(1);
      expect(result.complaints[0]).toMatch(
        /^Nothing was created: it would pass the pilot’s limit\. Accounts: 2, open invitations: 9, asked for: 3, in all: 14\. The limit is 11\. No more invitations fit\.$/,
      );
    }
    expect(await storedInvitations()).toBe(9);
  });
});

describe('invite:create’s limit and the founder-only gate', () => {
  const gated = { invitationsForTheFounderOnly: true } as const;

  it('refuses at the limit before it explains the gate or asks for FOUNDER', async () => {
    const testApp = createTestApp();
    await accounts(testApp, 10);
    await invitations(testApp, 1);
    const line =
      'Nothing was created: it would pass the pilot’s limit. Accounts: 10, open invitations: 1, asked for: 1, in all: 12. The limit is 11. No more invitations fit.';

    const atATerminal = await create(testApp, 1, [], 'FOUNDER', { ...gated, interactive: true });
    refusedWith(atATerminal, line);
    expect(atATerminal.asked).toEqual([]);
    expect(atATerminal.printed).toEqual([]);

    const withTheOption = await create(testApp, 1, ['--founder-only'], undefined, gated);
    refusedWith(withTheOption, line);
    expect(withTheOption.printed).toEqual([]);

    const nobodyToAsk = await create(testApp, 1, [], undefined, gated);
    refusedWith(nobodyToAsk, line);
    expect(await storedInvitations()).toBe(1);
  });

  it('still asks for FOUNDER, and creates the invitation, while one fits', async () => {
    const testApp = createTestApp();
    await accounts(testApp, 10);
    const created = await create(testApp, 1, [], 'FOUNDER', { ...gated, interactive: true });
    expect(created.exitCode).toBe(0);
    expect(created.printed.slice(0, 3)).toEqual([...FOUNDER_ONLY_EXPLANATION]);
    expect(created.asked).toHaveLength(1);
    expect(codesPrinted(created)).toHaveLength(1);
  });

  it('keeps refusing more than one invitation at a time under the gate, within the limit', async () => {
    const testApp = createTestApp();
    const refused = await create(testApp, 2, [], 'FOUNDER', { ...gated, interactive: true });
    expect(refused.exitCode).toBe(1);
    expect(refused.complaints).toEqual([
      'Nothing was created. While the documents are drafts or not yet published, invite:create makes one invitation at a time: use --count 1.',
    ]);
    expect(await storedInvitations()).toBe(0);
  });

  it('counts again after FOUNDER is typed, and refuses if the last place went while it asked', async () => {
    const testApp = createTestApp();
    await accounts(testApp, 10);
    const printed: string[] = [];
    const complaints: string[] = [];
    const exitCode = await runOperatorCommand(['invite:create', '--count', '1'], {
      db: testApp.db,
      clock: testApp.clock.now,
      memberAppUrl: TEST_MEMBER_APP_URL,
      ask: async () => {
        // Another run takes the last place while the founder is typing.
        await invite(testApp);
        return 'FOUNDER';
      },
      interactive: true,
      invitationsForTheFounderOnly: true,
      notices: null,
      print: (line) => printed.push(line),
      complain: (line) => complaints.push(line),
    });
    expect(exitCode).toBe(1);
    expect(complaints).toEqual([
      'Nothing was created: it would pass the pilot’s limit. Accounts: 10, open invitations: 1, asked for: 1, in all: 12. The limit is 11. No more invitations fit.',
    ]);
    expect(printed.join('\n')).not.toMatch(/Code:/);
    expect(await storedInvitations()).toBe(1);
  });
});

describe('invite:create’s refusal at the limit', () => {
  it('prints numbers only, logs nothing and changes nothing', async () => {
    const testApp = createTestApp();
    const addresses = await accounts(testApp, 7, 1);
    const codes = await invitations(testApp, 2, 'batch-7');
    const person = await signUp(testApp);
    const before = await snapshot();
    const logged = testApp.logLines.length;

    const results = [
      await create(testApp, 2, ['--label', 'pilot-9']),
      await create(testApp, 3, [], 'FOUNDER', {
        invitationsForTheFounderOnly: true,
        interactive: true,
      }),
    ];
    expect(await snapshot()).toBe(before);
    expect(testApp.logLines.length).toBe(logged);

    const ids = await db.execute<{ id: string }>(
      sql`select id::text as id from member union all select id::text from invitation`,
    );
    expect(ids.rows.length).toBe(11);
    for (const result of results) {
      expect(result.exitCode).toBe(1);
      const output = [...result.printed, ...result.complaints, ...result.asked].join('\n');
      expect(output).toMatch(/^Nothing was created: it would pass the pilot’s limit\./);
      for (const secret of [
        ...addresses,
        person.email,
        ...codes,
        'batch-7',
        'pilot-9',
        ...ids.rows.map((row) => row.id),
      ]) {
        expect(output).not.toContain(secret);
      }
      expect(output).not.toContain('@');
      expect(output).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
      expect(output).not.toMatch(/[A-Za-z0-9_-]{43}/);
    }
  });

  it('is refused as the operator runs it, on standard error, with exit status 1', async () => {
    const testApp = createTestApp();
    testApp.clock.set(new Date());
    await accounts(testApp, 11);

    const result = await runNode(
      'src/operator.ts',
      { MEMBER_APP_URL: `${MEMBER_ORIGIN}/members`, DATABASE_URL: testDatabaseUrl() },
      ['invite:create', '--count', '1', '--founder-only'],
    );
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr.trim()).toBe(
      'Nothing was created: it would pass the pilot’s limit. Accounts: 11, open invitations: 0, asked for: 1, in all: 12. The limit is 11. No more invitations fit.',
    );
    expect(await storedInvitations()).toBe(0);
  });
});
