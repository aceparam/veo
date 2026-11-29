import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { findMemberByEmail } from '../src/modules/accounts/index.ts';
import { operatorCommands, USAGE } from '../src/modules/operator/index.ts';
import type { TestApp } from './support/app.ts';
import { createTestApp } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema, testDatabaseUrl } from './support/database.ts';
import { serviceEnvironment } from './support/environment.ts';
import type { Person } from './support/flows.ts';
import {
  androidApp,
  browser,
  call,
  emailsTo,
  latestCode,
  newEmail,
  requestCode,
  signIn,
  signUp,
} from './support/flows.ts';
import { runCommand } from './support/operator.ts';
import { runNode } from './support/process.ts';

const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, session, agreement, invitation, account_event, closed_account, member cascade`,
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

    const result = await runCommand(testApp, ['account:suspend', email]);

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
    await runCommand(testApp, ['account:suspend', member.email]);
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

    await runCommand(testApp, ['account:suspend', member.email]);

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
    await runCommand(testApp, ['account:suspend', member.email]);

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
      runCommand(testApp, ['account:suspend', member.email]),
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
      (await runCommand(testApp, ['account:suspend', ' Asha.Rao@Example.COM '])).exitCode,
    ).toBe(0);
    expect(await statusOf('asha.rao@example.com')).toBe('suspended');
  });
});

describe('account:restore', () => {
  it('lets the person sign in again, with a new code and a new session', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await runCommand(testApp, ['account:suspend', member.email]);

    const result = await runCommand(testApp, ['account:restore', member.email]);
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
    await runCommand(testApp, ['account:suspend', member.email]);

    const events = await eventsSince(testApp, () =>
      runCommand(testApp, ['account:restore', member.email]),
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

    const result = await runCommand(testApp, ['account:end-sessions', email]);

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
      runCommand(testApp, ['account:end-sessions', member.email]),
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
      const result = await runCommand(testApp, ['account:end-sessions', member.email]);
      expect(result.printed[0]).toContain('Sessions ended: 0.');
    });
    expect(events.map((event) => event.kind)).toEqual(['sessions_ended']);
  });
});

describe('every account command', () => {
  const accountCommands = ['account:suspend', 'account:restore', 'account:end-sessions'] as const;

  it.each(accountCommands)(
    '%s changes nothing and exits 1 for an address that has no account',
    async (command) => {
      const testApp = createTestApp();
      const member = await signUp(testApp);
      await db.execute(sql`truncate table account_event`);

      const result = await runCommand(testApp, [command, newEmail()]);

      expect(result.exitCode).toBe(1);
      expect(result.printed).toEqual([]);
      expect(result.complaints).toEqual(['No account has that email address.']);
      expect(await rows('account_event')).toEqual([]);
      expect(await statusOf(member.email)).toBe('active');
      expect((await account(testApp, member)).status).toBe(200);
    },
  );

  it.each(accountCommands)('%s refuses anything but one email address', async (command) => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    for (const args of [[], ['not an address'], [member.email, 'second@example.com'], ['']]) {
      const result = await runCommand(testApp, [command, ...args]);
      expect(result.exitCode, JSON.stringify(args)).toBe(1);
      expect(result.printed).toEqual([]);
    }
    expect(await statusOf(member.email)).toBe('active');
    expect((await account(testApp, member)).status).toBe(200);
  });

  it.each(accountCommands)('%s never prints the address it was given', async (command) => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const done = await runCommand(testApp, [command, member.email]);
    const unknown = await runCommand(testApp, [command, 'nobody@example.com']);

    const printed = [
      ...done.printed,
      ...done.complaints,
      ...unknown.printed,
      ...unknown.complaints,
    ];
    expect(printed.join('\n')).not.toContain(member.email);
    expect(printed.join('\n')).not.toContain('nobody@example.com');
  });

  it('runs as the operator runs it, with the service’s own configuration', async () => {
    const testApp = createTestApp();
    testApp.clock.set(new Date());
    const member = await signUp(testApp);
    const environment = { ...serviceEnvironment, DATABASE_URL: testDatabaseUrl() };

    const suspended = await runNode('src/operator.ts', environment, [
      'account:suspend',
      member.email,
    ]);
    expect(suspended.stderr).toBe('');
    expect(suspended.exitCode).toBe(0);
    expect(suspended.stdout).toContain('The account is suspended. Sessions ended: 1.');
    expect(suspended.stdout).not.toContain(member.email);
    expect((await account(testApp, member)).status).toBe(401);

    const restored = await runNode('src/operator.ts', environment, [
      'account:restore',
      member.email,
    ]);
    expect(restored.exitCode).toBe(0);
    expect(await statusOf(member.email)).toBe('active');

    const unknown = await runNode('src/operator.ts', environment, [
      'account:end-sessions',
      'nobody@example.com',
    ]);
    expect(unknown.exitCode).toBe(1);
    expect(unknown.stderr).toContain('No account has that email address.');
    expect(unknown.stdout).toBe('');
  });
});

describe('the operator command line', () => {
  it('knows the six commands of the design, and no other', () => {
    expect([...operatorCommands].sort()).toEqual([
      'account:end-sessions',
      'account:restore',
      'account:suspend',
      'data:purge',
      'invite:create',
      'invite:revoke',
    ]);
    for (const command of operatorCommands) expect(USAGE).toContain(command);
  });

  it('says, where it explains invite:create, that a label is not a person’s name and that the output is not to be kept', () => {
    expect(USAGE).toContain("not a person's name");
    expect(USAGE).toContain('Do not keep the output.');
  });

  it.each([[[]], [['account:delete', 'asha@example.com']], [['invite:list']], [['--help']]])(
    'explains itself and exits 1 for %j, without repeating what was typed',
    async (args) => {
      const result = await runCommand(createTestApp(), args);
      expect(result.exitCode).toBe(1);
      expect(result.printed).toEqual([]);
      expect(result.complaints.join('\n')).toContain('Commands:');
      expect(result.complaints.join('\n')).not.toContain('asha@example.com');
    },
  );

  it('says the command failed, without the statement or the address, when the database cannot be reached', async () => {
    const finished = await runNode(
      'src/operator.ts',
      {
        ...serviceEnvironment,
        DATABASE_URL: 'postgres://app:not-a-real-password@127.0.0.1:1/unreachable',
      },
      ['account:suspend', 'asha@example.com'],
    );
    expect(finished.exitCode).toBe(1);
    expect(finished.stderr).toContain('The command failed (ECONNREFUSED).');
    expect(finished.stdout + finished.stderr).not.toContain('asha@example.com');
    expect(finished.stdout + finished.stderr).not.toContain('not-a-real-password');
    expect(finished.stdout + finished.stderr).not.toContain('select');
  });
});
