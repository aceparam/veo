import type { Profile } from '@app/contract';
import { REMOVED_PROFILE_RETENTION_DAYS } from '@app/contract';
import { noticesEn } from '@app/i18n/notices';
import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { findMemberByEmail, setMemberStatus } from '../src/modules/accounts/index.ts';
import {
  CLEAR_WORD,
  operatorCommands,
  PROFILE_CONFIRMATION_WORDS,
  profileCommands,
  profileEmail,
  profileTargetOf,
  removalReasonOptions,
  USAGE,
} from '../src/modules/operator/index.ts';
import { removalReasons } from '../src/modules/profiles/index.ts';
import { purgeStaleData } from '../src/modules/retention/index.ts';
import type { TestApp } from './support/app.ts';
import { createTestApp, TEST_CONTACT, TEST_DOCUMENTS } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema, testDatabaseUrl } from './support/database.ts';
import type { Person } from './support/flows.ts';
import { call, signUp } from './support/flows.ts';
import type { CommandResult } from './support/operator.ts';
import { runCommand, TEST_EMAIL_WORDING } from './support/operator.ts';
import { runNode } from './support/process.ts';

// Task 2.6 of add-member-profiles, as the review of task 4.2 settled it: the
// operator hides, shows again, removes and deletes a profile, by the
// member's email address or the profile's address typed at a prompt, with a
// confirmation, a reason from a fixed list, and the email to send printed.
// Every name here is made up.

const { db } = fileTestDatabase();
const DAY = 24 * 60 * 60 * 1000;

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table profile, removed_profile, rate_limit, session, agreement, sign_in_code, invitation, account_event, closed_account, member cascade`,
  ),
);

const AGREEMENT = {
  terms: TEST_DOCUMENTS.terms.version,
  privacyNotice: TEST_DOCUMENTS.privacyNotice.version,
};
// Distinctive, so that finding any part of one in what a command printed is a leak.
const FIELDS = {
  displayName: 'Opmarker Name',
  formerEmployer: 'Opmarker Employer',
  role: 'Opmarker Role',
  yearLeft: 2011,
};

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

/** A member with a profile, and another member who looks at it. */
async function profileAndViewer(testApp: TestApp) {
  const owner = await signUp(testApp);
  const viewer = await signUp(testApp);
  const saved = await call(testApp, 'saveProfile', {
    client: owner.client,
    body: { ...FIELDS, agreement: AGREEMENT },
  });
  expect(saved.status).toBe(200);
  const profile = await json<Profile>(saved);
  return { owner, viewer, profile, address: `https://app.example.test/members/${profile.id}` };
}

/** Whether the viewer sees the profile, in the list and on its own. */
async function seen(testApp: TestApp, viewer: Person, id: string) {
  const { members } = await json<{ members: Profile[] }>(
    await call(testApp, 'members', { client: viewer.client }),
  );
  const one = await call(testApp, 'member', { client: viewer.client, params: { profileId: id } });
  return { listed: members.some((entry) => entry.id === id), status: one.status };
}

const rows = async (query: ReturnType<typeof sql>) => (await db.execute(query)).rows;

function command(
  testApp: TestApp,
  args: readonly string[],
  input?: string,
  options: { interactive?: boolean } = {},
) {
  return runCommand(testApp, args, input, options);
}

/** Everything a command wrote anywhere: printed, complained and asked. */
const everything = (result: CommandResult) =>
  [...result.printed, ...result.complaints, ...result.asked].join('\n');

function expectNoProfileText(result: CommandResult) {
  expect(everything(result)).not.toMatch(/opmarker/i);
}

const ON = { profilesOn: true } as const;

describe('the commands', () => {
  it('are operator commands, each with its word, listed in the usage', () => {
    for (const name of profileCommands) {
      expect(operatorCommands).toContain(name);
      expect(USAGE).toContain(`  ${name}`);
    }
    expect(PROFILE_CONFIRMATION_WORDS).toEqual({
      'profile:hide': 'HIDE',
      'profile:show': 'SHOW',
      'profile:remove': 'REMOVE',
      'profile:delete': 'DELETE',
    });
  });

  it('take the reasons of the terms and an order, and nothing else: no member request, no complaint', () => {
    expect(removalReasonOptions).toEqual([
      'about-someone-else',
      'presents-as-someone-else',
      'false-or-misleading',
      'accuses-or-insults',
      'contact-details-link-or-another-person',
      'former-employer-agreement',
      'abusive-threatening-or-unlawful',
      'prohibited-content',
      'court-or-authority-order',
    ]);
    expect(removalReasons).toHaveLength(removalReasonOptions.length);
    expect(removalReasons.join(' ')).not.toMatch(/request|complaint/);
  });

  it('read a profile from an email address, its whole address, its path or its id, and nothing else', () => {
    const id = '4f1c2b9e-0000-4000-8000-00000000000a';
    expect(profileTargetOf(' Asha@Example.com ')).toEqual({
      by: 'email',
      email: 'asha@example.com',
    });
    for (const line of [
      `https://app.example.test/members/${id}`,
      `https://app.example.test/members/${id}/`,
      `https://app.example.test/members/${id.toUpperCase()}`,
      `/members/${id}`,
      id,
    ]) {
      expect(profileTargetOf(line), line).toEqual({ by: 'id', id });
    }
    for (const line of [
      'asha',
      'asha@',
      `https://app.example.test/members/${id}/extra`,
      `https://app.example.test/members/${id.slice(1)}`,
      `https://app.example.test/account/${id}`,
      "' or 1=1 --",
    ]) {
      expect(profileTargetOf(line), line).toBeNull();
    }
  });
});

describe('profile:hide and profile:show', () => {
  it('hides a profile from every other member at once, by its address, and prints the email naming the rule the report is about', async () => {
    const testApp = createTestApp(ON);
    const { owner, viewer, profile, address } = await profileAndViewer(testApp);

    const hidden = await command(
      testApp,
      ['profile:hide', '--reason', 'presents-as-someone-else', '--confirmed'],
      address,
    );
    expect(hidden).toMatchObject({ exitCode: 0, complaints: [] });
    expect(await seen(testApp, viewer, profile.id)).toEqual({ listed: false, status: 404 });
    // Its member still sees it, unchanged.
    expect(await json(await call(testApp, 'profile', { client: owner.client }))).toEqual({
      profile,
    });

    const email = profileEmail('profile:hide', 'presents_as_someone_else', TEST_EMAIL_WORDING);
    expect(hidden.printed).toContain(`Subject: ${noticesEn['notice.profile.hidden.subject']}`);
    expect(hidden.printed).toContain(
      'We have hidden your profile from the other members while we look into a report that it may break this rule of our terms for profiles: "do not pretend to be someone else". We have not decided anything yet, and nothing has been deleted.',
    );
    expect(hidden.printed.join('\n')).toContain(email.text);
    // Given the profile's address, it says where to send it: the one address it prints.
    expect(hidden.printed).toContain(`To: ${owner.email}`);
    expect(everything(hidden).match(/\S+@\S+/g)).toEqual([owner.email, `${TEST_CONTACT.email}.`]);
    expect(hidden.printed.join('\n')).toMatch(
      /unless a law or an order forbids telling the member/,
    );
    expectNoProfileText(hidden);
  });

  it('hides "under review" with an email that names no rule and no conclusion, and shows it again unchanged', async () => {
    const testApp = createTestApp(ON);
    const { owner, viewer, profile } = await profileAndViewer(testApp);

    const hidden = await command(
      testApp,
      ['profile:hide', '--reason', 'under-review', '--confirmed'],
      owner.email,
    );
    expect(hidden.exitCode).toBe(0);
    expect(hidden.printed).toContain(noticesEn['notice.profile.hidden.underReview']);
    expect(hidden.printed.join('\n')).not.toMatch(/rule|broke/);
    // Given the address, it does not repeat it.
    expect(hidden.printed).toContain('To: the address you typed');
    expect(everything(hidden)).not.toContain(owner.email);
    expectNoProfileText(hidden);

    // Hiding again changes nothing.
    const again = await command(
      testApp,
      ['profile:hide', '--reason', 'under-review', '--confirmed'],
      owner.email,
    );
    expect(again.exitCode).toBe(1);
    expect(again.complaints[0]).toMatch(/^That profile is already hidden\. Nothing was changed\./);

    const shown = await command(testApp, ['profile:show', '--confirmed'], owner.email);
    expect(shown).toMatchObject({ exitCode: 0, complaints: [] });
    expect(shown.printed).toContain(noticesEn['notice.profile.shown.what']);
    expectNoProfileText(shown);
    expect(await seen(testApp, viewer, profile.id)).toEqual({ listed: true, status: 200 });
    expect(
      await json(
        await call(testApp, 'member', { client: viewer.client, params: { profileId: profile.id } }),
      ),
    ).toEqual(profile);

    const notHidden = await command(testApp, ['profile:show', '--confirmed'], owner.email);
    expect(notHidden).toMatchObject({
      exitCode: 1,
      complaints: ['That profile is not hidden. Nothing was changed.'],
    });
  });

  it('words a hide on an order without naming a rule', async () => {
    const testApp = createTestApp(ON);
    const { address } = await profileAndViewer(testApp);
    const hidden = await command(
      testApp,
      ['profile:hide', '--reason', 'court-or-authority-order', '--confirmed'],
      address,
    );
    expect(hidden.exitCode).toBe(0);
    expect(hidden.printed).toContain(noticesEn['notice.profile.hidden.order']);
  });

  it('keeps a profile hidden while its account is suspended and after it is restored', async () => {
    const testApp = createTestApp(ON);
    const { owner, viewer, profile } = await profileAndViewer(testApp);
    await command(
      testApp,
      ['profile:hide', '--reason', 'under-review', '--confirmed'],
      owner.email,
    );
    const member = await findMemberByEmail(db, owner.email);
    await setMemberStatus(db, member?.id ?? '', 'suspended');
    await setMemberStatus(db, member?.id ?? '', 'active');
    expect(await seen(testApp, viewer, profile.id)).toEqual({ listed: false, status: 404 });
  });
});

describe('profile:remove', () => {
  it('copies the profile for 180 days, tied to nothing, deletes it and its agreement in one step, and prints the email naming the rule', async () => {
    const testApp = createTestApp(ON);
    const { owner, viewer, profile, address } = await profileAndViewer(testApp);
    const now = testApp.clock.now();

    const removed = await command(
      testApp,
      ['profile:remove', '--reason', 'accuses-or-insults', '--confirmed'],
      address,
    );
    expect(removed).toMatchObject({ exitCode: 0, complaints: [] });
    expect(await seen(testApp, viewer, profile.id)).toEqual({ listed: false, status: 404 });
    expect(await rows(sql`select * from profile`)).toEqual([]);
    expect(
      await rows(sql`select * from agreement where kind = 'profile_shown_to_members'`),
    ).toEqual([]);
    // The account stays, and its member can make a new profile.
    expect(await json(await call(testApp, 'profile', { client: owner.client }))).toEqual({
      profile: null,
    });

    const copies = await rows(sql`select * from removed_profile`);
    expect(copies).toHaveLength(1);
    const [copy] = copies;
    expect(Object.keys(copy ?? {}).sort()).toEqual(
      [
        'id',
        'display_name',
        'former_employer',
        'role',
        'year_left',
        'reason',
        'removed_at',
        'purge_after',
      ].sort(),
    );
    expect(copy).toMatchObject({
      display_name: FIELDS.displayName,
      former_employer: FIELDS.formerEmployer,
      role: FIELDS.role,
      year_left: FIELDS.yearLeft,
      reason: 'accuses_or_insults',
    });
    expect(copy?.id).not.toBe(profile.id);
    expect(new Date(String(copy?.removed_at)).getTime()).toBe(now.getTime());
    expect(new Date(String(copy?.purge_after)).getTime()).toBe(
      now.getTime() + REMOVED_PROFILE_RETENTION_DAYS * DAY,
    );

    expect(removed.printed).toContain(`Subject: ${noticesEn['notice.profile.removed.subject']}`);
    expect(removed.printed).toContain(
      'We have removed your profile because it broke this rule of our terms for profiles: "do not accuse or insult a person or an organisation".',
    );
    expect(removed.printed).toContain(
      `Your account stays, and you can make a new profile that keeps to the terms. We keep a copy of the removed profile for ${String(REMOVED_PROFILE_RETENTION_DAYS)} days, which only we can read, and then delete it, unless a court or an authority lawfully asks us to keep it longer.`,
    );
    expect(removed.printed).toContain(`To: ${owner.email}`);
    expectNoProfileText(removed);
  });

  it('words a removal on an order without naming a rule', async () => {
    const testApp = createTestApp(ON);
    const { owner } = await profileAndViewer(testApp);
    const removed = await command(
      testApp,
      ['profile:remove', '--reason', 'court-or-authority-order', '--confirmed'],
      owner.email,
    );
    expect(removed.exitCode).toBe(0);
    expect(removed.printed).toContain(noticesEn['notice.profile.removed.order']);
    expect(await rows(sql`select reason from removed_profile`)).toEqual([
      { reason: 'court_or_authority_order' },
    ]);
  });

  it('is refused, changing nothing, without a reason from the list: not "under review", not a request, not a complaint', async () => {
    const testApp = createTestApp(ON);
    const { owner } = await profileAndViewer(testApp);
    for (const reason of [
      [],
      ['--reason', 'under-review'],
      ['--reason', 'at-member-request'],
      ['--reason', 'under-complaint'],
      ['--reason', 'Opmarker'],
    ]) {
      const refused = await command(
        testApp,
        ['profile:remove', ...reason, '--confirmed'],
        owner.email,
      );
      expect(refused.exitCode, reason.join(' ')).toBe(1);
      expect(refused.complaints.join('\n')).toMatch(/^profile:remove needs --reason, one of: /);
      expect(refused.complaints.join('\n')).not.toMatch(/opmarker/i);
    }
    expect(await rows(sql`select id from profile`)).toHaveLength(1);
    expect(await rows(sql`select id from removed_profile`)).toEqual([]);
  });

  it('deletes the copy with the purge once its 180 days are over, and not before', async () => {
    const testApp = createTestApp(ON);
    const { owner } = await profileAndViewer(testApp);
    const now = testApp.clock.now();
    await command(
      testApp,
      ['profile:remove', '--reason', 'abusive-threatening-or-unlawful', '--confirmed'],
      owner.email,
    );
    const day = (days: number) => new Date(now.getTime() + days * DAY);
    expect((await purgeStaleData(db, day(179))).removedProfiles).toBe(0);
    expect(await rows(sql`select id from removed_profile`)).toHaveLength(1);
    expect((await purgeStaleData(db, day(180))).removedProfiles).toBe(1);
    expect(await rows(sql`select id from removed_profile`)).toEqual([]);
    // And so does data:purge, which says so.
    const purged = await command(testApp, ['data:purge']);
    expect(purged.printed).toContain('  copies of removed profiles: 0');
  });

  it('leaves the copy when the account is deleted afterwards: it is tied to no account', async () => {
    const testApp = createTestApp(ON);
    const { owner } = await profileAndViewer(testApp);
    await command(
      testApp,
      ['profile:remove', '--reason', 'about-someone-else', '--confirmed'],
      owner.email,
    );
    expect((await command(testApp, ['account:delete'], owner.email)).exitCode).toBe(0);
    expect(await rows(sql`select reason from removed_profile`)).toEqual([
      { reason: 'about_someone_else' },
    ]);
  });
});

describe('the hold on a hidden profile (the security review of task 2.7)', () => {
  /** The member's profile deleted in the app, and a new one saved in its place. */
  async function deleteAndSaveAgain(testApp: TestApp, owner: Person) {
    expect((await call(testApp, 'deleteProfile', { client: owner.client })).status).toBe(200);
    const saved = await call(testApp, 'saveProfile', {
      client: owner.client,
      body: { displayName: 'Opmarker Again', agreement: AGREEMENT },
    });
    // Not refused: the answer does not tell the member of a report.
    expect(saved.status).toBe(200);
    const again = await json<Profile>(saved);
    expect(Object.keys(again).sort()).toEqual(['displayName', 'id']);
    return again;
  }

  const holds = () => rows(sql`select reason from profile_hold`);

  it('keeps a profile hidden when its member deletes it and saves a new one, until profile:show', async () => {
    const testApp = createTestApp(ON);
    const { owner, viewer, profile, address } = await profileAndViewer(testApp);
    await command(
      testApp,
      ['profile:hide', '--reason', 'presents-as-someone-else', '--confirmed'],
      address,
    );
    expect(await holds()).toEqual([{ reason: 'presents_as_someone_else' }]);

    const again = await deleteAndSaveAgain(testApp, owner);
    expect(again.id).not.toBe(profile.id);
    expect(await seen(testApp, viewer, again.id)).toEqual({ listed: false, status: 404 });
    expect(await seen(testApp, viewer, profile.id)).toEqual({ listed: false, status: 404 });
    // Its member still sees it, and can change it: still hidden.
    expect(await json(await call(testApp, 'profile', { client: owner.client }))).toEqual({
      profile: again,
    });
    const edited = await call(testApp, 'saveProfile', {
      client: owner.client,
      body: { role: 'Opmarker Role' },
    });
    expect(edited.status).toBe(200);
    expect(await seen(testApp, viewer, again.id)).toEqual({ listed: false, status: 404 });
    // A count of hidden profiles includes it.
    expect((await command(testApp, ['members:count'])).printed.join('\n')).toContain(
      'Profiles: 1, of which hidden: 1.',
    );

    const shown = await command(testApp, ['profile:show', '--confirmed'], owner.email);
    expect(shown).toMatchObject({ exitCode: 0, complaints: [] });
    expect(await holds()).toEqual([]);
    expect(await seen(testApp, viewer, again.id)).toEqual({ listed: true, status: 200 });
  });

  it('stays on the account while the member has no profile, until profile:show is given the account’s address', async () => {
    const testApp = createTestApp(ON);
    const { owner, viewer, address } = await profileAndViewer(testApp);
    await command(
      testApp,
      ['profile:hide', '--reason', 'under-review', '--confirmed'],
      owner.email,
    );
    expect((await call(testApp, 'deleteProfile', { client: owner.client })).status).toBe(200);
    expect(await rows(sql`select id from profile`)).toEqual([]);
    expect(await holds()).toEqual([{ reason: 'under_review' }]);

    // The profile's address names nothing now.
    const byAddress = await command(testApp, ['profile:show', '--confirmed'], address);
    expect(byAddress.exitCode).toBe(1);
    expect(byAddress.complaints[0]).toMatch(/give the account's email address to lift the hold/);
    expect(await holds()).toHaveLength(1);

    const lifted = await command(testApp, ['profile:show', '--confirmed'], owner.email);
    expect(lifted).toMatchObject({ exitCode: 0, complaints: [] });
    expect(lifted.printed).toEqual([
      'That account has no profile now: its member deleted the hidden one. The hold on it is lifted, so a profile its member makes will be shown. There is no email to send.',
    ]);
    expect(await holds()).toEqual([]);
    const saved = await call(testApp, 'saveProfile', {
      client: owner.client,
      body: { displayName: 'Opmarker New', agreement: AGREEMENT },
    });
    const made = await json<Profile>(saved);
    expect(await seen(testApp, viewer, made.id)).toEqual({ listed: true, status: 200 });

    // With neither a profile nor a hold, there is nothing to show.
    expect((await call(testApp, 'deleteProfile', { client: owner.client })).status).toBe(200);
    const nothing = await command(testApp, ['profile:show', '--confirmed'], owner.email);
    expect(nothing.exitCode).toBe(1);
  });

  it.each([
    ['profile:remove', ['--reason', 'about-someone-else']],
    ['profile:delete', []],
  ] as const)('is lifted by %s, so a profile made afterwards is shown', async (name, options) => {
    const testApp = createTestApp(ON);
    const { owner, viewer } = await profileAndViewer(testApp);
    await command(
      testApp,
      ['profile:hide', '--reason', 'under-review', '--confirmed'],
      owner.email,
    );
    const done = await command(testApp, [name, ...options, '--confirmed'], owner.email);
    expect(done).toMatchObject({ exitCode: 0, complaints: [] });
    expect(await holds()).toEqual([]);

    const saved = await call(testApp, 'saveProfile', {
      client: owner.client,
      body: { displayName: 'Opmarker New', agreement: AGREEMENT },
    });
    const made = await json<Profile>(saved);
    expect(await seen(testApp, viewer, made.id)).toEqual({ listed: true, status: 200 });
  });

  it('is deleted with the account', async () => {
    const testApp = createTestApp(ON);
    const { owner } = await profileAndViewer(testApp);
    await command(
      testApp,
      ['profile:hide', '--reason', 'under-review', '--confirmed'],
      owner.email,
    );
    expect((await call(testApp, 'deleteProfile', { client: owner.client })).status).toBe(200);
    expect(await holds()).toHaveLength(1);
    expect((await command(testApp, ['account:delete'], owner.email)).exitCode).toBe(0);
    expect(await holds()).toEqual([]);
  });

  it('holds the reason and when, and nothing the profile said', async () => {
    const testApp = createTestApp(ON);
    const { owner } = await profileAndViewer(testApp);
    const now = testApp.clock.now();
    await command(
      testApp,
      ['profile:hide', '--reason', 'court-or-authority-order', '--confirmed'],
      owner.email,
    );
    const held = await rows(sql`select * from profile_hold`);
    expect(held).toHaveLength(1);
    expect(Object.keys(held[0] ?? {}).sort()).toEqual(['created_at', 'member_id', 'reason']);
    expect(held[0]?.reason).toBe('court_or_authority_order');
    expect(new Date(String(held[0]?.created_at)).getTime()).toBe(now.getTime());
    expect(JSON.stringify(held)).not.toMatch(/opmarker/i);
  });
});

describe('the warning above a member’s address (the security review of task 2.7)', () => {
  const WARNING = noticesEn['notice.profile.operator.doNotPaste'];

  it('is the catalogue’s line', () => {
    expect(WARNING).toBe("Do not paste this output anywhere; it holds a member's email address.");
  });

  it.each([
    ['profile:hide', ['--reason', 'under-review']],
    ['profile:remove', ['--reason', 'about-someone-else']],
    ['profile:delete', []],
  ] as const)(
    'comes straight above "To:" when %s prints the address it was given a profile’s address for',
    async (name, options) => {
      const testApp = createTestApp(ON);
      const { owner, address } = await profileAndViewer(testApp);
      const done = await command(testApp, [name, ...options, '--confirmed'], address);
      expect(done.exitCode).toBe(0);
      const to = done.printed.indexOf(`To: ${owner.email}`);
      expect(to).toBeGreaterThan(0);
      expect(done.printed[to - 1]).toBe(WARNING);
      expect(done.printed.filter((line) => line === WARNING)).toHaveLength(1);
    },
  );

  it('is not printed when the command was given the email address, which it does not repeat', async () => {
    const testApp = createTestApp(ON);
    const { owner } = await profileAndViewer(testApp);
    const done = await command(
      testApp,
      ['profile:hide', '--reason', 'under-review', '--confirmed'],
      owner.email,
    );
    expect(done.printed).toContain('To: the address you typed');
    expect(done.printed).not.toContain(WARNING);
  });
});

describe('profile:delete', () => {
  it('deletes the profile and its agreement because its member asked, keeps no copy, and prints a short confirmation', async () => {
    const testApp = createTestApp(ON);
    const { owner, viewer, profile } = await profileAndViewer(testApp);
    const deleted = await command(testApp, ['profile:delete', '--confirmed'], owner.email);
    expect(deleted).toMatchObject({ exitCode: 0, complaints: [] });
    expect(await seen(testApp, viewer, profile.id)).toEqual({ listed: false, status: 404 });
    expect(await rows(sql`select * from profile`)).toEqual([]);
    expect(await rows(sql`select * from removed_profile`)).toEqual([]);
    expect(
      await rows(sql`select * from agreement where kind = 'profile_shown_to_members'`),
    ).toEqual([]);
    expect(deleted.printed).toContain(`Subject: ${noticesEn['notice.profile.deleted.subject']}`);
    expect(deleted.printed).toContain(noticesEn['notice.profile.deleted.what']);
    expectNoProfileText(deleted);
    // The account stays.
    expect((await call(testApp, 'account', { client: owner.client })).status).toBe(200);
  });

  it('takes no reason', async () => {
    const testApp = createTestApp(ON);
    const { owner } = await profileAndViewer(testApp);
    const refused = await command(
      testApp,
      ['profile:delete', '--reason', 'about-someone-else', '--confirmed'],
      owner.email,
    );
    expect(refused.exitCode).toBe(1);
    expect(await rows(sql`select id from profile`)).toHaveLength(1);
  });
});

describe('what every profile command refuses', () => {
  it('refuses, changing nothing and repeating nothing, an address after the command, none given, one of no profile, or no confirmation', async () => {
    const testApp = createTestApp(ON);
    const { owner, address } = await profileAndViewer(testApp);
    const withoutProfile = await signUp(testApp);
    const before = await rows(sql`select * from profile`);

    for (const name of profileCommands) {
      const reason =
        name === 'profile:hide' || name === 'profile:remove'
          ? ['--reason', 'about-someone-else']
          : [];
      const cases = [
        // On the command line, where it would be kept.
        await command(testApp, [name, ...reason, '--confirmed', owner.email], owner.email),
        await command(testApp, [name, ...reason, '--confirmed', address], address),
        // None, or not an address.
        await command(testApp, [name, ...reason, '--confirmed']),
        await command(testApp, [name, ...reason, '--confirmed'], 'Opmarker Name'),
        // An account with no profile, a profile that does not exist.
        await command(testApp, [name, ...reason, '--confirmed'], withoutProfile.email),
        await command(
          testApp,
          [name, ...reason, '--confirmed'],
          'https://app.example.test/members/00000000-0000-4000-8000-000000000000',
        ),
        // Nobody to ask, and no --confirmed; then a person who does not type the word.
        await command(testApp, [name, ...reason], owner.email),
        await command(testApp, [name, ...reason], `${owner.email}\nyes`, { interactive: true }),
      ];
      expect(
        cases.map((result) => result.exitCode),
        name,
      ).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
      for (const result of cases) {
        expect(result.printed, name).toEqual([]);
        const said = everything(result);
        expect(said).not.toContain(owner.email);
        expect(said).not.toContain(withoutProfile.email);
        expect(said).not.toContain(address);
        expect(said).not.toMatch(/opmarker/i);
      }
    }
    expect(await rows(sql`select * from profile`)).toEqual(before);
    expect(await rows(sql`select * from removed_profile`)).toEqual([]);
  });

  it('asks at a terminal for the address, then for the word, and goes on only with it', async () => {
    const testApp = createTestApp(ON);
    const { owner, viewer, profile } = await profileAndViewer(testApp);
    const hidden = await command(
      testApp,
      ['profile:hide', '--reason', 'under-review'],
      `${owner.email}\nHIDE`,
      { interactive: true },
    );
    expect(hidden.exitCode).toBe(0);
    expect(hidden.asked).toEqual([
      "Email address of the account, or the profile's address: ",
      'Type HIDE in capital letters to go on, or anything else to stop: ',
    ]);
    expect(await seen(testApp, viewer, profile.id)).toEqual({ listed: false, status: 404 });
  });
});

describe('profiles:clear-agreements (the restore procedure)', () => {
  it('deletes every profile agreement, keeps every profile and the other agreements, prints only the count, and shows no profile until its member agrees again', async () => {
    const testApp = createTestApp(ON);
    const first = await profileAndViewer(testApp);
    const second = await profileAndViewer(testApp);
    const otherAgreements = await rows(
      sql`select * from agreement where kind <> 'profile_shown_to_members' order by member_id, kind`,
    );

    const cleared = await command(testApp, ['profiles:clear-agreements', '--confirmed']);
    expect(cleared).toMatchObject({
      exitCode: 0,
      complaints: [],
      printed: ['Profile agreements cleared: 2.'],
    });
    expect(
      await rows(sql`select * from agreement where kind = 'profile_shown_to_members'`),
    ).toEqual([]);
    expect(
      await rows(
        sql`select * from agreement where kind <> 'profile_shown_to_members' order by member_id, kind`,
      ),
    ).toEqual(otherAgreements);
    expect(await rows(sql`select id from profile`)).toHaveLength(2);
    expect(await seen(testApp, first.viewer, second.profile.id)).toEqual({
      listed: false,
      status: 404,
    });
    // Once its member agrees again, it is shown.
    expect(
      (
        await call(testApp, 'saveProfile', {
          client: second.owner.client,
          body: { agreement: AGREEMENT },
        })
      ).status,
    ).toBe(200);
    expect(await seen(testApp, first.viewer, second.profile.id)).toEqual({
      listed: true,
      status: 200,
    });

    // Run again, there is nothing left but the one just given.
    const again = await command(testApp, ['profiles:clear-agreements', '--confirmed']);
    expect(again.printed).toEqual(['Profile agreements cleared: 1.']);
  });

  it('asks for the word, or needs --confirmed, takes nothing else, and changes nothing otherwise', async () => {
    const testApp = createTestApp(ON);
    await profileAndViewer(testApp);
    const refused = [
      await command(testApp, ['profiles:clear-agreements']),
      await command(testApp, ['profiles:clear-agreements'], 'clear', { interactive: true }),
      await command(testApp, ['profiles:clear-agreements', '--all']),
      await command(testApp, ['profiles:clear-agreements', 'asha@example.com', '--confirmed']),
    ];
    expect(refused.map((result) => result.exitCode)).toEqual([1, 1, 1, 1]);
    for (const result of refused) {
      expect(result.printed).toEqual([]);
      expect(everything(result)).not.toContain('asha@example.com');
    }
    expect(refused[1]?.asked[0]).toMatch(new RegExp(`Type ${CLEAR_WORD} in capital letters`));
    expect(
      await rows(sql`select * from agreement where kind = 'profile_shown_to_members'`),
    ).toHaveLength(1);

    const asked = await command(testApp, ['profiles:clear-agreements'], CLEAR_WORD, {
      interactive: true,
    });
    expect(asked.printed).toEqual(['Profile agreements cleared: 1.']);
  });
});

describe('members:count', () => {
  it('counts the profiles and the hidden ones, and nothing they say', async () => {
    const testApp = createTestApp(ON);
    const { owner } = await profileAndViewer(testApp);
    await command(
      testApp,
      ['profile:hide', '--reason', 'under-review', '--confirmed'],
      owner.email,
    );
    const counted = await command(testApp, ['members:count']);
    expect(counted.printed.at(-1)).toBe('Profiles: 1, of which hidden: 1.');
    expectNoProfileText(counted);
  });
});

describe('as the operator runs them', () => {
  it('needs the database address and the wording settings, and no secret', async () => {
    const testApp = createTestApp(ON);
    const { owner } = await profileAndViewer(testApp);
    const environment = {
      DATABASE_URL: testDatabaseUrl(),
      CONTACT_EMAIL: TEST_CONTACT.email,
      CONTACT_REPLY_DAYS: String(TEST_CONTACT.replyDays),
      PRODUCT_NAME: 'Pilot Name',
    };
    const hidden = await runNode(
      'src/operator.ts',
      environment,
      ['profile:hide', '--reason', 'under-review', '--confirmed'],
      { input: `${owner.email}\n` },
    );
    expect(hidden.stderr).toBe('');
    expect(hidden.exitCode).toBe(0);
    expect(hidden.stdout).toContain('This is a message about your Pilot Name account.');
    expect(hidden.stdout).not.toMatch(/opmarker/i);
    expect(hidden.stdout).not.toContain(owner.email);

    // Without the wording's settings, nothing is changed.
    const unworded = await runNode(
      'src/operator.ts',
      { DATABASE_URL: testDatabaseUrl() },
      ['profile:show', '--confirmed'],
      { input: `${owner.email}\n` },
    );
    expect(unworded.exitCode).toBe(1);
    expect(unworded.stderr).toMatch(/^The command was not run\./);
    expect(await rows(sql`select hidden_at from profile where hidden_at is null`)).toEqual([]);
  });
});
