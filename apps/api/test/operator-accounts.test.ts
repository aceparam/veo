import { PassThrough } from 'node:stream';

import { CLOSED_ACCOUNT_RETENTION_DAYS } from '@app/contract';
import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { findMemberByEmail } from '../src/modules/accounts/index.ts';
import {
  createAsk,
  needsMemberAppUrl,
  operatorCommands,
  USAGE,
} from '../src/modules/operator/index.ts';
import type { TestApp } from './support/app.ts';
import { createTestApp } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema, testDatabaseUrl } from './support/database.ts';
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
  signIn,
  signUp,
  signUpRequest,
} from './support/flows.ts';
import { runCommand } from './support/operator.ts';
import { runNode } from './support/process.ts';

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

async function statusOf(email: string): Promise<string | undefined> {
  return (await findMemberByEmail(db, email))?.status;
}

/** The account events recorded since the member signed up. */
async function eventsSince(testApp: TestApp, act: () => Promise<unknown>) {
  await db.execute(sql`truncate table account_event`);
  await act();
  return rows<{ id: string; member_id: string; kind: string; at: string }>('account_event');
}

const account = (testApp: TestApp, person: Person) =>
  call(testApp, 'account', { client: person.client });

/** A member signed in twice: in a browser and in the Android app. */
async function memberOnTwoDevices(testApp: TestApp) {
  const onLaptop = await signUp(testApp, { client: browser });
  const onPhone = await signIn(testApp, onLaptop.email, androidApp);
  return { email: onLaptop.email, onLaptop, onPhone };
}

describe('account:suspend', () => {
  it('ends every session of the account at once: its next request is refused with sign_in_required', async () => {
    const testApp = createTestApp();
    const { email, onLaptop, onPhone } = await memberOnTwoDevices(testApp);
    const bystander = await signUp(testApp);
    expect((await account(testApp, onLaptop)).status).toBe(200);
    expect((await account(testApp, onPhone)).status).toBe(200);

    const result = await runCommand(testApp, ['account:suspend'], email);

    expect(result).toMatchObject({ exitCode: 0, complaints: [] });
    expect(result.printed).toEqual(['The account is suspended. Sessions ended: 2.']);
    for (const session of [onLaptop, onPhone]) {
      const response = await account(testApp, session);
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: 'sign_in_required' });
    }
    expect(await statusOf(email)).toBe('suspended');
    const sessions = await rows<{ ended_at: string | null }>('session');
    expect(sessions.filter((session) => session.ended_at !== null)).toHaveLength(2);
    // Nobody else is touched.
    expect((await account(testApp, bystander)).status).toBe(200);
  });

  it('means the address is sent no code, while the answer stays the same as for anyone', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const before = await requestCode(testApp, { email: member.email });
    await runCommand(testApp, ['account:suspend'], member.email);
    const sentBefore = emailsTo(testApp, member.email).length;

    const after = await requestCode(testApp, { email: member.email });

    expect(after.status).toBe(before.status);
    expect(await after.text()).toBe(await before.text());
    expect(emailsTo(testApp, member.email)).toHaveLength(sentBefore);
    expect(await rows('sign_in_code')).toEqual([]);
  });

  it('means a code that was sent before it does not work after it', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await requestCode(testApp, { email: member.email });
    const code = latestCode(testApp, member.email);

    await runCommand(testApp, ['account:suspend'], member.email);

    const response = await call(testApp, 'verifySignInCode', {
      body: { email: member.email, code },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'code_not_accepted' });
    expect(await rows('sign_in_code')).toEqual([]);
    expect((await rows<{ ended_at: string | null }>('session')).every((s) => s.ended_at)).toBe(
      true,
    );
  });

  it('keeps the person out of their account: they cannot see it, sign out of it or delete it', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await runCommand(testApp, ['account:suspend'], member.email);

    for (const name of ['account', 'signOut', 'requestAccountDeletionCode'] as const) {
      expect((await call(testApp, name, { client: member.client })).status, name).toBe(401);
    }
    expect(
      (await call(testApp, 'deleteAccount', { client: member.client, body: { code: '123456' } }))
        .status,
    ).toBe(401);
    expect(await rows('member')).toHaveLength(1);
  });

  it('records one account event: the account, that it was suspended, and when', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const record = await findMemberByEmail(db, member.email);
    testApp.clock.advance(60_000);

    const events = await eventsSince(testApp, () =>
      runCommand(testApp, ['account:suspend'], member.email),
    );
    expect(events).toHaveLength(1);
    expect(Object.keys(events[0] ?? {}).sort()).toEqual(['at', 'id', 'kind', 'member_id']);
    expect(events[0]).toMatchObject({ member_id: record?.id, kind: 'suspended' });
    expect(new Date(events[0]?.at ?? '')).toEqual(testApp.clock.now());
  });

  it('takes the address in any capitals', async () => {
    const testApp = createTestApp();
    await signUp(testApp, { email: 'asha.rao@example.com' });
    expect(
      (await runCommand(testApp, ['account:suspend'], ' Asha.Rao@Example.COM ')).exitCode,
    ).toBe(0);
    expect(await statusOf('asha.rao@example.com')).toBe('suspended');
  });
});

describe('account:restore', () => {
  it('lets the person sign in again, with a new code and a new session', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await runCommand(testApp, ['account:suspend'], member.email);

    const result = await runCommand(testApp, ['account:restore'], member.email);
    expect(result).toMatchObject({ exitCode: 0, complaints: [] });
    expect(await statusOf(member.email)).toBe('active');

    // The sessions that were ended stay ended.
    expect((await account(testApp, member)).status).toBe(401);
    const again = await signIn(testApp, member.email);
    expect((await account(testApp, again)).status).toBe(200);
  });

  it('records one account event: the account, that it was restored, and when', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const record = await findMemberByEmail(db, member.email);
    await runCommand(testApp, ['account:suspend'], member.email);

    const events = await eventsSince(testApp, () =>
      runCommand(testApp, ['account:restore'], member.email),
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ member_id: record?.id, kind: 'restored' });
    expect(Object.keys(events[0] ?? {}).sort()).toEqual(['at', 'id', 'kind', 'member_id']);
  });
});

describe('account:end-sessions', () => {
  it('signs the person out everywhere and leaves the account as it was', async () => {
    const testApp = createTestApp();
    const { email, onLaptop, onPhone } = await memberOnTwoDevices(testApp);
    const bystander = await signUp(testApp);

    const result = await runCommand(testApp, ['account:end-sessions'], email);

    expect(result).toMatchObject({ exitCode: 0, complaints: [] });
    expect(result.printed[0]).toContain('Sessions ended: 2.');
    expect((await account(testApp, onLaptop)).status).toBe(401);
    expect((await account(testApp, onPhone)).status).toBe(401);
    expect(await statusOf(email)).toBe('active');
    expect((await account(testApp, bystander)).status).toBe(200);

    // Not suspended: the person signs in again straight away.
    const again = await signIn(testApp, email);
    expect((await account(testApp, again)).status).toBe(200);
  });

  it('records one account event: the account, that its sessions were ended, and when', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const record = await findMemberByEmail(db, member.email);

    const events = await eventsSince(testApp, () =>
      runCommand(testApp, ['account:end-sessions'], member.email),
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ member_id: record?.id, kind: 'sessions_ended' });
    expect(Object.keys(events[0] ?? {}).sort()).toEqual(['at', 'id', 'kind', 'member_id']);
  });

  it('says so when there was no session to end, and still records that the operator acted', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await call(testApp, 'signOut', { client: member.client });

    const events = await eventsSince(testApp, async () => {
      const result = await runCommand(testApp, ['account:end-sessions'], member.email);
      expect(result.printed[0]).toContain('Sessions ended: 0.');
    });
    expect(events.map((event) => event.kind)).toEqual(['sessions_ended']);
  });
});

const DAY = 24 * 60 * 60 * 1000;

// Task 2.5 of deploy-invite-only-pilot. Scenario "Deleting on request" in
// specs/service-hosting: the same result as deletion from inside the app.
describe('account:delete', () => {
  it('deletes the account: the member, its sessions and its agreements are gone, and the person is signed out everywhere', async () => {
    const testApp = createTestApp();
    const { email, onLaptop, onPhone } = await memberOnTwoDevices(testApp);
    const bystander = await signUp(testApp);

    const result = await runCommand(testApp, ['account:delete'], email);

    expect(result).toMatchObject({ exitCode: 0, complaints: [] });
    expect(await findMemberByEmail(db, email)).toBeNull();
    expect(await rows('member')).toHaveLength(1);
    expect(await rows('session')).toHaveLength(1);
    expect(await rows('agreement')).toHaveLength(3);
    for (const session of [onLaptop, onPhone]) {
      const response = await account(testApp, session);
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: 'sign_in_required' });
    }
    // Nobody else is touched.
    expect((await account(testApp, bystander)).status).toBe(200);
  });

  it('leaves the closed-account record with its purge date, and one event that says an account was deleted', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const record = await findMemberByEmail(db, member.email);
    await signIn(testApp, member.email);
    testApp.clock.advance(3 * DAY);
    const now = testApp.clock.now();

    await runCommand(testApp, ['account:delete'], member.email);

    const closed = await rows<Record<string, unknown>>('closed_account');
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ email: member.email });
    expect(new Date(String(closed[0]?.deleted_at))).toEqual(now);
    expect(new Date(String(closed[0]?.joined_at))).toEqual(record?.createdAt);
    expect(new Date(String(closed[0]?.purge_after))).toEqual(
      new Date(now.getTime() + CLOSED_ACCOUNT_RETENTION_DAYS * DAY),
    );
    // It does not hold the account's identifier.
    expect(JSON.stringify(closed)).not.toContain(record?.id);

    // Everything recorded for the account until then is gone with it.
    const events = await rows<{ member_id: string; kind: string; at: string }>('account_event');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ member_id: record?.id, kind: 'account_deleted' });
    expect(new Date(events[0]?.at ?? '')).toEqual(now);
  });

  it('says what it did and until when the record is kept, without the address', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);

    const result = await runCommand(testApp, ['account:delete'], member.email);

    const keptUntil = new Date(
      testApp.clock.now().getTime() + CLOSED_ACCOUNT_RETENTION_DAYS * DAY,
    ).toISOString();
    expect(result.printed).toEqual([
      'The account is deleted and its sessions are ended. This cannot be undone.',
      `One closed-account record is kept until ${keptUntil}, as after deletion from the app.`,
    ]);
  });

  it('leaves exactly what deletion from the app leaves, table by table', async () => {
    const testApp = createTestApp();

    /** Everything stored about one person, with what differs from person to person named. */
    async function everythingAbout(email: string, memberId: string) {
      const named = (text: string) =>
        text.replaceAll(memberId, '<member>').replaceAll(email, '<email>');
      const table = async (name: string, order: string, without: readonly string[]) => {
        const found = await db.execute(
          sql`select to_jsonb(t) as row from ${sql.identifier(name)} t order by ${sql.raw(order)}`,
        );
        return found.rows
          .map(({ row }) => {
            const kept = { ...(row as Record<string, unknown>) };
            for (const column of without) delete kept[column];
            return named(JSON.stringify(kept));
          })
          .filter((row) => row.includes('<member>') || row.includes('<email>'));
      };
      return {
        member: await table('member', 'created_at', []),
        agreement: await table('agreement', 'kind', ['id']),
        session: await table('session', 'created_at, channel', ['id', 'secret_hash']),
        signInCode: await table('sign_in_code', 'created_at', ['id', 'code_hmac']),
        accountEvent: await table('account_event', 'at', ['id', 'written_order']),
        closedAccount: await table('closed_account', 'deleted_at', ['id']),
        // The invitation each used: still used, and linked to nobody.
        invitation: (
          await db.execute<{ used: boolean; linked: boolean }>(
            sql`select used_at is not null as used, used_by_member_id is not null as linked from invitation order by created_at, id`,
          )
        ).rows,
      };
    }

    /** A member with some history: two devices, two sign-ins, and a sign-in code waiting. */
    async function memberWithHistory() {
      const onLaptop = await signUp(testApp, { client: browser });
      await signIn(testApp, onLaptop.email, androidApp);
      const record = await findMemberByEmail(db, onLaptop.email);
      return { person: onLaptop, id: record?.id ?? '' };
    }

    // Two people with the same history at the same times.
    const throughTheApp = await memberWithHistory();
    const byTheOperator = await memberWithHistory();
    testApp.clock.advance(5 * DAY);
    // Each has a code waiting to sign in, and the first has asked to delete.
    const confirmation = await deletionCode(testApp, throughTheApp.person);
    await requestCode(testApp, { email: throughTheApp.person.email });
    await requestCode(testApp, { email: byTheOperator.person.email });
    expect(await rows('sign_in_code')).toHaveLength(3);
    const before = {
      app: await everythingAbout(throughTheApp.person.email, throughTheApp.id),
      operator: await everythingAbout(byTheOperator.person.email, byTheOperator.id),
    };
    // Before either is deleted, each has two sessions, the same history and codes waiting.
    expect(before.app.session).toHaveLength(2);
    expect(before.operator.session).toHaveLength(2);
    expect(before.app.accountEvent).toEqual(before.operator.accountEvent);
    expect(before.app.accountEvent.length).toBeGreaterThan(2);
    expect(before.app.signInCode).toHaveLength(2);
    expect(before.operator.signInCode).toHaveLength(1);

    const deleted = await call(testApp, 'deleteAccount', {
      client: throughTheApp.person.client,
      body: { code: confirmation },
    });
    expect(deleted.status).toBe(200);
    const result = await runCommand(testApp, ['account:delete'], byTheOperator.person.email);
    expect(result.exitCode).toBe(0);

    const afterApp = await everythingAbout(throughTheApp.person.email, throughTheApp.id);
    const afterOperator = await everythingAbout(byTheOperator.person.email, byTheOperator.id);
    expect(afterOperator).toEqual(afterApp);

    // And that is: nothing but the closed-account record and the one event.
    expect(afterOperator.member).toEqual([]);
    expect(afterOperator.agreement).toEqual([]);
    expect(afterOperator.session).toEqual([]);
    expect(afterOperator.signInCode).toEqual([]);
    expect(afterOperator.closedAccount).toHaveLength(1);
    expect(afterOperator.closedAccount[0]).toContain('"email":"<email>"');
    expect(afterOperator.closedAccount[0]).toContain('"purge_after"');
    expect(afterOperator.accountEvent).toHaveLength(1);
    expect(afterOperator.accountEvent[0]).toContain('"kind":"account_deleted"');
    expect(afterOperator.invitation).toEqual([
      { used: true, linked: false },
      { used: true, linked: false },
    ]);
    // The two closed-account records are the same but for the address.
    expect(await rows('closed_account')).toHaveLength(2);
    expect(await rows('member')).toEqual([]);
    expect(await rows('sign_in_code')).toEqual([]);
  });

  it('deletes a suspended account, which its owner cannot delete from the app', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await runCommand(testApp, ['account:suspend'], member.email);
    expect(
      (await call(testApp, 'requestAccountDeletionCode', { client: member.client })).status,
    ).toBe(401);

    const result = await runCommand(testApp, ['account:delete'], member.email);

    expect(result.exitCode).toBe(0);
    expect(await rows('member')).toEqual([]);
    expect(await rows('closed_account')).toHaveLength(1);
    expect((await rows<{ kind: string }>('account_event')).map((event) => event.kind)).toEqual([
      'account_deleted',
    ]);
  });

  it('means a code that was sent before it does not work after it, and no new one is sent', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await requestCode(testApp, { email: member.email });
    const code = latestCode(testApp, member.email);

    await runCommand(testApp, ['account:delete'], member.email);

    expect(await rows('sign_in_code')).toEqual([]);
    const response = await call(testApp, 'verifySignInCode', {
      body: { email: member.email, code },
    });
    expect(response.status).toBe(400);
    const sentBefore = emailsTo(testApp, member.email).length;
    expect((await requestCode(testApp, { email: member.email })).status).toBe(202);
    expect(emailsTo(testApp, member.email)).toHaveLength(sentBefore);
  });

  it('lets the person start again with a new invitation and a new account', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const first = await findMemberByEmail(db, member.email);
    await runCommand(testApp, ['account:delete'], member.email);

    await requestCode(testApp, signUpRequest(member.email, await invite(testApp)));
    const again = await call(testApp, 'verifySignInCode', {
      body: { email: member.email, code: latestCode(testApp, member.email) },
    });

    expect(again.status).toBe(200);
    const second = await findMemberByEmail(db, member.email);
    expect(second?.id).not.toBe(first?.id);
    // The record of the first account is still kept for its time.
    expect(await rows('closed_account')).toHaveLength(1);
  });

  it('cannot be done twice: the second time there is no such account', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    expect((await runCommand(testApp, ['account:delete'], member.email)).exitCode).toBe(0);

    const again = await runCommand(testApp, ['account:delete'], member.email);

    expect(again.exitCode).toBe(1);
    expect(again.complaints).toEqual(['No account has that email address.']);
    expect(await rows('closed_account')).toHaveLength(1);
    expect(await rows('account_event')).toHaveLength(1);
  });
});

describe('every account command', () => {
  const accountCommands = [
    'account:suspend',
    'account:restore',
    'account:end-sessions',
    'account:delete',
  ] as const;

  it.each(accountCommands)(
    '%s changes nothing and exits 1 for an address that has no account',
    async (command) => {
      const testApp = createTestApp();
      const member = await signUp(testApp);
      await db.execute(sql`truncate table account_event`);

      const result = await runCommand(testApp, [command], newEmail());

      expect(result.exitCode).toBe(1);
      expect(result.printed).toEqual([]);
      expect(result.complaints).toEqual(['No account has that email address.']);
      expect(await rows('account_event')).toEqual([]);
      expect(await rows('closed_account')).toEqual([]);
      expect(await statusOf(member.email)).toBe('active');
      expect((await account(testApp, member)).status).toBe(200);
    },
  );

  it.each(accountCommands)(
    '%s reads the address from standard input, asking for it once',
    async (command) => {
      const testApp = createTestApp();
      const member = await signUp(testApp);

      const result = await runCommand(testApp, [command], member.email);

      expect(result.exitCode).toBe(0);
      expect(result.asked).toEqual(['Email address of the account: ']);
    },
  );

  it.each(accountCommands)(
    '%s refuses anything but one email address on standard input',
    async (command) => {
      const testApp = createTestApp();
      const member = await signUp(testApp);
      await db.execute(sql`truncate table account_event`);
      for (const input of [
        undefined,
        '',
        '   ',
        'not an address',
        `${member.email} second@example.com`,
        `${member.email},second@example.com`,
        `<${member.email}>`,
      ]) {
        const result = await runCommand(testApp, [command], input);
        expect(result.exitCode, JSON.stringify(input)).toBe(1);
        expect(result.printed).toEqual([]);
        expect(result.complaints.join('\n')).not.toContain(member.email);
      }
      expect(await rows('account_event')).toEqual([]);
      expect(await statusOf(member.email)).toBe('active');
      expect((await account(testApp, member)).status).toBe(200);
    },
  );

  it.each(accountCommands)(
    '%s refuses an address given after its name, says to use standard input, and does not act on it',
    async (command) => {
      const testApp = createTestApp();
      const member = await signUp(testApp);
      await db.execute(sql`truncate table account_event`);
      for (const args of [
        [member.email],
        [member.email, 'second@example.com'],
        ['--email', member.email],
        [`--email=${member.email}`],
        ['-'],
        [''],
      ]) {
        // Even with the address also on standard input: the command is refused as it was typed.
        const result = await runCommand(testApp, [command, ...args], member.email);
        expect(result.exitCode, JSON.stringify(args)).toBe(1);
        expect(result.printed).toEqual([]);
        const complaint = result.complaints.join('\n');
        expect(complaint).toContain('standard input');
        expect(complaint).toContain('shell history');
        // What was typed is not repeated.
        expect(complaint).not.toContain(member.email);
        expect(complaint).not.toContain('second@example.com');
        // Standard input was not read.
        expect(result.asked).toEqual([]);
      }
      expect(await rows('account_event')).toEqual([]);
      expect(await rows('closed_account')).toEqual([]);
      expect(await statusOf(member.email)).toBe('active');
      expect((await account(testApp, member)).status).toBe(200);
    },
  );

  it.each(accountCommands)('%s never prints the address it was given', async (command) => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const done = await runCommand(testApp, [command], member.email);
    const unknown = await runCommand(testApp, [command], 'nobody@example.com');
    const asArgument = await runCommand(testApp, [command, 'somebody@example.com']);

    const printed = [done, unknown, asArgument]
      .flatMap((result) => [...result.printed, ...result.complaints, ...result.asked])
      .join('\n');
    expect(printed).not.toContain(member.email);
    expect(printed).not.toContain('nobody@example.com');
    expect(printed).not.toContain('somebody@example.com');
    expect(printed).not.toContain('@');
  });
});

describe('the operator’s commands, run as the operator runs them', () => {
  /** All a command about an account is given: the database address. */
  const databaseOnly = () => ({ DATABASE_URL: testDatabaseUrl() });
  const operator = (
    args: readonly string[],
    input?: string,
    environment: Record<string, string> = databaseOnly(),
  ) => runNode('src/operator.ts', environment, args, input === undefined ? {} : { input });

  it('act on the address piped to standard input, with the database address as their only setting', async () => {
    const testApp = createTestApp();
    testApp.clock.set(new Date());
    const member = await signUp(testApp);

    const suspended = await operator(['account:suspend'], `${member.email}\n`);
    expect(suspended.stderr).toBe('');
    expect(suspended.exitCode).toBe(0);
    expect(suspended.stdout).toContain('The account is suspended. Sessions ended: 1.');
    expect(suspended.stdout).not.toContain(member.email);
    expect((await account(testApp, member)).status).toBe(401);

    const restored = await operator(['account:restore'], `${member.email}\n`);
    expect(restored.stderr).toBe('');
    expect(restored.exitCode).toBe(0);
    expect(await statusOf(member.email)).toBe('active');

    const ended = await operator(['account:end-sessions'], `${member.email}\n`);
    expect(ended.stderr).toBe('');
    expect(ended.exitCode).toBe(0);
    expect(ended.stdout).toContain('Sessions ended: 0.');

    const unknown = await operator(['account:end-sessions'], 'nobody@example.com\n');
    expect(unknown.exitCode).toBe(1);
    expect(unknown.stderr).toContain('No account has that email address.');
    expect(unknown.stdout).toBe('');

    const deleted = await operator(['account:delete'], `${member.email}\n`);
    expect(deleted.stderr).toBe('');
    expect(deleted.exitCode).toBe(0);
    expect(deleted.stdout).toContain('The account is deleted and its sessions are ended.');
    expect(deleted.stdout).not.toContain(member.email);
    expect(await rows('member')).toEqual([]);
    expect(await rows('closed_account')).toHaveLength(1);
    expect((await rows<{ kind: string }>('account_event')).map((event) => event.kind)).toEqual([
      'account_deleted',
    ]);
  });

  it.each([
    ['with no line ending', (email: string) => email],
    ['with a Windows line ending', (email: string) => `${email}\r\n`],
    ['with spaces around it, in capitals', (email: string) => `  ${email.toUpperCase()}  \n`],
    [
      'followed by other lines, which are not read',
      (email: string) => `${email}\nnobody@example.com\n`,
    ],
  ])('take the address %s', async (_name, input) => {
    const testApp = createTestApp();
    testApp.clock.set(new Date());
    const member = await signUp(testApp);

    const suspended = await operator(['account:suspend'], input(member.email));

    expect(suspended.stderr).toBe('');
    expect(suspended.exitCode).toBe(0);
    expect(await statusOf(member.email)).toBe('suspended');
  });

  it('finish when standard input is left open after the line, as a wrapper or a person leaves it', async () => {
    const testApp = createTestApp();
    testApp.clock.set(new Date());
    const member = await signUp(testApp);

    const suspended = await runNode('src/operator.ts', databaseOnly(), ['account:suspend'], {
      input: `${member.email}\n`,
      keepInputOpen: true,
      killAfterMs: 15_000,
    });

    expect(suspended.exitCode).toBe(0);
    expect(await statusOf(member.email)).toBe('suspended');
  });

  it('show no question when standard input is not a terminal', async () => {
    const testApp = createTestApp();
    testApp.clock.set(new Date());
    const member = await signUp(testApp);

    const ended = await operator(['account:end-sessions'], `${member.email}\n`);

    expect(ended.stderr).toBe('');
    expect(ended.stdout).not.toContain('Email address');
  });

  it.each(['account:suspend', 'account:restore', 'account:end-sessions', 'account:delete'])(
    '%s refuses an address on the command line: nothing changes, and neither stream repeats it',
    async (command) => {
      const testApp = createTestApp();
      testApp.clock.set(new Date());
      const member = await signUp(testApp);

      const refused = await operator([command, member.email], `${member.email}\n`);

      expect(refused.exitCode).toBe(1);
      expect(refused.stdout).toBe('');
      expect(refused.stderr).toContain('send it as one line on standard input');
      expect(refused.stderr).toContain('shell history');
      expect(refused.stdout + refused.stderr).not.toContain(member.email);
      expect(refused.stdout + refused.stderr).not.toContain('@');
      expect(await statusOf(member.email)).toBe('active');
      expect((await account(testApp, member)).status).toBe(200);
      expect(await rows('closed_account')).toEqual([]);
    },
  );

  it('refuse to act when standard input holds nothing', async () => {
    const testApp = createTestApp();
    testApp.clock.set(new Date());
    const member = await signUp(testApp);

    for (const input of [undefined, '', '\n']) {
      const nothing = await operator(['account:delete'], input);
      expect(nothing.exitCode, JSON.stringify(input)).toBe(1);
      expect(nothing.stdout).toBe('');
      expect(nothing.stderr).toContain('Nothing was given.');
    }
    expect(await statusOf(member.email)).toBe('active');
  });

  it('read no setting but the database address: whatever else is set, or wrong, makes no difference', async () => {
    const testApp = createTestApp();
    testApp.clock.set(new Date());
    const member = await signUp(testApp);

    const suspended = await operator(['account:suspend'], `${member.email}\n`, {
      ...databaseOnly(),
      // None of these would let the service start.
      SIGN_IN_CODE_KEY: 'short',
      EMAIL_SENDER: 'nothing-that-exists',
      MEMBER_APP_URL: 'not an address',
      CORS_ALLOWED_ORIGINS: '*',
    });

    expect(suspended.stderr).toBe('');
    expect(suspended.exitCode).toBe(0);
    expect(await statusOf(member.email)).toBe('suspended');
  });

  it('are not run without the database address, which is named, and no other setting is asked for', async () => {
    for (const command of [
      'account:suspend',
      'account:restore',
      'account:end-sessions',
      'account:delete',
      'invite:revoke',
      'data:purge',
    ]) {
      const finished = await operator([command], 'asha@example.com\n', {});
      expect(finished.exitCode, command).toBe(1);
      expect(finished.stdout).toBe('');
      expect(finished.stderr).toContain('The command was not run.');
      expect(finished.stderr).toContain('- DATABASE_URL is required but is not set');
      expect(finished.stderr.match(/^- /gm)).toHaveLength(1);
      expect(finished.stderr).not.toContain('asha@example.com');
    }
  });

  it('say the command failed, without the statement or the address, when the database cannot be reached', async () => {
    const finished = await operator(['account:suspend'], 'asha@example.com\n', {
      DATABASE_URL: 'postgres://app:not-a-real-password@127.0.0.1:1/unreachable',
    });
    expect(finished.exitCode).toBe(1);
    expect(finished.stderr).toContain('The command failed (ECONNREFUSED).');
    expect(finished.stdout + finished.stderr).not.toContain('asha@example.com');
    expect(finished.stdout + finished.stderr).not.toContain('not-a-real-password');
    expect(finished.stdout + finished.stderr).not.toContain('select');
  });

  it('explain themselves for a command that does not exist, needing no setting at all for that', async () => {
    for (const args of [[], ['invite:list'], ['--help'], ['account:remove', 'asha@example.com']]) {
      const finished = await operator(args, undefined, {});
      expect(finished.exitCode, JSON.stringify(args)).toBe(1);
      expect(finished.stdout).toBe('');
      expect(finished.stderr).toContain('Commands:');
      expect(finished.stderr).not.toContain('DATABASE_URL is required');
      expect(finished.stderr).not.toContain('asha@example.com');
    }
  });
});

describe('asking for a line', () => {
  /** Standard input and the place a question is shown, as two streams a test can write and read. */
  function streams(isTTY: boolean) {
    const input = Object.assign(new PassThrough(), { isTTY });
    const prompt = new PassThrough();
    let shown = '';
    prompt.on('data', (chunk: Buffer) => (shown += chunk.toString()));
    return { input, prompt, shown: () => shown };
  }

  it('shows the question to a person at a terminal, and takes what they type', async () => {
    const terminal = streams(true);
    const answer = createAsk(terminal)('Email address of the account: ');
    await expect.poll(() => terminal.shown()).toContain('Email address of the account: ');

    terminal.input.write('asha@example.com\n');

    expect(await answer).toBe('asha@example.com');
    // The question is all that was written: what was typed is not repeated.
    expect(terminal.shown()).toBe('Email address of the account: ');
  });

  it('gives nothing when the person ends the input instead of answering', async () => {
    const terminal = streams(true);
    const answer = createAsk(terminal)('Email address of the account: ');
    await expect.poll(() => terminal.shown()).toContain('Email address');

    terminal.input.end();

    expect(await answer).toBeNull();
  });

  it('shows nothing when standard input is a pipe, and takes its first line', async () => {
    const pipe = streams(false);
    const answer = createAsk(pipe)('Email address of the account: ');
    pipe.input.write('asha@example.com\nravi@example.com\n');

    expect(await answer).toBe('asha@example.com');
    expect(pipe.shown()).toBe('');
  });

  it('gives nothing for a pipe that ends without a line', async () => {
    const pipe = streams(false);
    const answer = createAsk(pipe)('Invitation code or link: ');
    pipe.input.end();

    expect(await answer).toBeNull();
    expect(pipe.shown()).toBe('');
  });

  it('takes a last line that has no line ending', async () => {
    const pipe = streams(false);
    const answer = createAsk(pipe)('Invitation code or link: ');
    pipe.input.end('asha@example.com');

    expect(await answer).toBe('asha@example.com');
  });
});

describe('the operator command line', () => {
  it('knows the six commands of the sign-in design, account:delete, members:notify, members:count, the profile commands and waits:clear-all, and no other', () => {
    expect([...operatorCommands].sort()).toEqual([
      'account:delete',
      'account:end-sessions',
      'account:restore',
      'account:suspend',
      'data:purge',
      'invite:create',
      'invite:revoke',
      'members:count',
      'members:notify',
      'profile:delete',
      'profile:hide',
      'profile:remove',
      'profile:show',
      'profiles:clear-agreements',
      'waits:clear-all',
    ]);
    for (const command of operatorCommands) expect(USAGE).toContain(command);
  });

  it('says, where it explains invite:create, that a label is not a person’s name and that the output is not to be kept', () => {
    expect(USAGE).toContain("not a person's name");
    expect(USAGE).toContain('Do not keep the output.');
  });

  it('says that an address or a code is typed when asked or sent on standard input, and never put after the command', () => {
    expect(USAGE).toContain('standard input');
    expect(USAGE).toContain('Do not put');
    expect(USAGE).toContain('shell history');
    // No command is shown taking an address or a code after its name.
    expect(USAGE).not.toMatch(/<email>|<code>|<address>/);
    expect(USAGE).not.toContain('@');
  });

  it('says which settings a command needs: the database address, and for invite:create the member app’s address', () => {
    expect(USAGE).toContain('Every command needs DATABASE_URL.');
    expect(USAGE).toContain('invite:create also needs MEMBER_APP_URL and reads the three');
    expect(operatorCommands.filter(needsMemberAppUrl)).toEqual(['invite:create']);
  });

  it.each([[[]], [['account:remove', 'asha@example.com']], [['invite:list']], [['--help']]])(
    'explains itself and exits 1 for %j, without repeating what was typed',
    async (args) => {
      const result = await runCommand(createTestApp(), args);
      expect(result.exitCode).toBe(1);
      expect(result.printed).toEqual([]);
      expect(result.complaints.join('\n')).toContain('Commands:');
      expect(result.complaints.join('\n')).not.toContain('asha@example.com');
    },
  );
});
