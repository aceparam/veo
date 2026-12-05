import { INVITATION_LIFETIME_DAYS } from '@app/contract';
import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createMember, setMemberStatus } from '../src/modules/accounts/index.ts';
import { revokeInvitation } from '../src/modules/invitations/index.ts';
import {
  PILOT_ACCOUNT_LIMIT,
  PILOT_MEMBERS_BESIDES_THE_FOUNDER,
} from '../src/modules/operator/index.ts';
import type { TestApp } from './support/app.ts';
import { createTestApp, CURRENT_AGREEMENTS } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema, testDatabaseUrl } from './support/database.ts';
import { invite, newEmail, signUp } from './support/flows.ts';
import { runCommand } from './support/operator.ts';
import { runNode } from './support/process.ts';

// `members:count` (decided by the founder on 2026-12-01, in the design of
// add-terms-and-privacy-notice): before each invitation, the operator counts
// the accounts and the invitations that could still create one, against the
// limit of ten members besides the founder. Counts only, and it reads only.

const { db } = fileTestDatabase();
const DAY = 24 * 60 * 60 * 1000;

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

/** Everything in the tables the command reads, to see that it changed nothing. */
async function snapshot(): Promise<string> {
  const member = await db.execute(sql`select * from member order by id`);
  const invitation = await db.execute(sql`select * from invitation order by id`);
  const events = await db.execute(sql`select * from account_event order by id`);
  return JSON.stringify([member.rows, invitation.rows, events.rows]);
}

const count = (testApp: TestApp, args: readonly string[] = []) =>
  runCommand(testApp, ['members:count', ...args]);

describe('members:count', () => {
  it('states the limit as decided: ten members besides the founder, eleven accounts in all', () => {
    expect(PILOT_MEMBERS_BESIDES_THE_FOUNDER).toBe(10);
    expect(PILOT_ACCOUNT_LIMIT).toBe(11);
  });

  it('counts nothing on an empty database, and says one more invitation fits', async () => {
    const result = await count(createTestApp());
    expect(result.exitCode).toBe(0);
    expect(result.complaints).toEqual([]);
    expect(result.asked).toEqual([]);
    expect(result.printed).toEqual([
      'Accounts: 0, of which suspended: 0. Suspended accounts and the founder’s own count.',
      `Open invitations: 0. These were created in the last ${String(INVITATION_LIFETIME_DAYS)} days and are not used, revoked or expired.`,
      'Accounts, plus open invitations, plus the one about to be created: 1. The limit is 11: ten members besides the founder, and the founder’s own account.',
      'One more invitation fits the limit.',
      'Profiles: 0, of which hidden: 0.',
    ]);
  });

  it('counts every account, suspended ones included, and only the invitations that could still create one', async () => {
    const testApp = createTestApp(); // 2026-12-01
    await accounts(testApp, 4, 1);
    // Created 13 days and 23 hours ago, unused: still open.
    testApp.clock.set(new Date(testApp.clock.now().getTime() - 14 * DAY + 60 * 60 * 1000));
    await invitations(testApp, 1);
    // Created exactly 14 days ago: expired at this very moment.
    testApp.clock.set(new Date(testApp.clock.now().getTime() - 60 * 60 * 1000));
    await invitations(testApp, 1);
    testApp.clock.advance(14 * DAY);
    // Today: two open, one revoked, one used by the account it created.
    await invitations(testApp, 2, 'pilot-1');
    const [revoked] = await invitations(testApp, 1);
    expect(await revokeInvitation(db, revoked ?? '', testApp.clock.now())).toBe(true);
    await signUp(testApp);

    const result = await count(testApp);
    expect(result.exitCode).toBe(0);
    expect(result.printed).toEqual([
      'Accounts: 5, of which suspended: 1. Suspended accounts and the founder’s own count.',
      'Open invitations: 3. These were created in the last 14 days and are not used, revoked or expired.',
      'Accounts, plus open invitations, plus the one about to be created: 9. The limit is 11: ten members besides the founder, and the founder’s own account.',
      'One more invitation fits the limit.',
      'Profiles: 0, of which hidden: 0.',
    ]);
  });

  it('lets the eleventh account in and says no to a twelfth', async () => {
    const testApp = createTestApp();
    await accounts(testApp, 9, 2);
    await invitations(testApp, 1);
    const fits = await count(testApp);
    expect(fits.exitCode).toBe(0);
    expect(fits.printed.slice(2)).toEqual([
      'Accounts, plus open invitations, plus the one about to be created: 11. The limit is 11: ten members besides the founder, and the founder’s own account.',
      'One more invitation fits the limit.',
      'Profiles: 0, of which hidden: 0.',
    ]);

    await invitations(testApp, 1);
    const full = await count(testApp);
    // It did what it was asked: the answer is the count, not a failure.
    expect(full.exitCode).toBe(0);
    expect(full.printed.slice(2)).toEqual([
      'Accounts, plus open invitations, plus the one about to be created: 12. The limit is 11: ten members besides the founder, and the founder’s own account.',
      'One more invitation does NOT fit the limit. Do not create it.',
      'Profiles: 0, of which hidden: 0.',
    ]);
  });

  it('changes nothing, and prints no address, code, label or identifier', async () => {
    const testApp = createTestApp();
    const addresses = await accounts(testApp, 3, 1);
    const codes = await invitations(testApp, 2, 'batch-7');
    const person = await signUp(testApp);
    const before = await snapshot();
    const logged = testApp.logLines.length;

    const result = await count(testApp);
    expect(result.exitCode).toBe(0);
    expect(await snapshot()).toBe(before);

    const ids = await db.execute<{ id: string }>(
      sql`select id::text as id from member union all select id::text from invitation`,
    );
    expect(ids.rows.length).toBe(7);
    const printed = [...result.printed, ...result.complaints, ...result.asked].join('\n');
    for (const secret of [
      ...addresses,
      person.email,
      ...codes,
      'batch-7',
      ...ids.rows.map((row) => row.id),
    ]) {
      expect(printed).not.toContain(secret);
    }
    expect(printed).not.toContain('@');
    expect(printed).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    // Nothing is logged by it either.
    expect(testApp.logLines.length).toBe(logged);
  });

  it('takes nothing after its name, and does not repeat what was typed', async () => {
    const testApp = createTestApp();
    for (const args of [['asha@example.com'], ['--all'], ['--count', '1']]) {
      const result = await count(testApp, args);
      expect(result.exitCode, args.join(' ')).toBe(1);
      expect(result.printed).toEqual([]);
      expect(result.complaints.join('\n')).toBe('members:count takes nothing after its name.');
    }
  });

  it('runs as the operator runs it, with the database address as its only setting', async () => {
    const testApp = createTestApp();
    testApp.clock.set(new Date());
    await accounts(testApp, 2, 1);
    await invitations(testApp, 1);

    const result = await runNode('src/operator.ts', { DATABASE_URL: testDatabaseUrl() }, [
      'members:count',
    ]);
    expect(result.stderr).toBe('');
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Accounts: 2, of which suspended: 1.');
    expect(result.stdout).toContain('Open invitations: 1.');
    expect(result.stdout).toContain(
      'Accounts, plus open invitations, plus the one about to be created: 4.',
    );
    expect(result.stdout).toContain('One more invitation fits the limit.');
    expect(result.stdout).not.toContain('@');
  });
});
