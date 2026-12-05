import type { ErrorResponse, MemberListEntry, Profile, RouteName } from '@app/contract';
import { errorResponseSchema, routes } from '@app/contract';
import type { DocumentHistory, DocumentVersion } from '@app/i18n/documents';
import { documentHistory } from '@app/i18n/documents';
import { getTableName, sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { findMemberByEmail, setMemberStatus } from '../src/modules/accounts/index.ts';
import type { Db } from '../src/modules/database/index.ts';
import { createSaveProfileHandler, profilesStartProblems } from '../src/modules/profiles/index.ts';
import { segmenterGraphemeCounter } from '@app/contract';
import type { TestApp, TestAppOptions } from './support/app.ts';
import { createTestApp, TEST_DOCUMENTS, TEST_START_TIME } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema } from './support/database.ts';
import type { Person } from './support/flows.ts';
import { androidApp, browser, call, deletionCode, signUp } from './support/flows.ts';

// Profiles, the members list and one profile: tasks 2.1 to 2.5 of
// add-member-profiles, and the scenarios of specs/member-profiles. Every
// name here is made up.

const { db } = fileTestDatabase();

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
const UNKNOWN_PROFILE_ID = '00000000-0000-4000-8000-000000000000';
const ON: TestAppOptions = { profilesOn: true };

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

/** The error an answer carries, without the request identifier, which differs every time. */
async function refusal(
  response: Response,
): Promise<Omit<ErrorResponse, 'requestId'> & { status: number }> {
  const { requestId: _requestId, ...rest } = errorResponseSchema.parse(await response.json());
  return { status: response.status, ...rest };
}

function save(testApp: TestApp, person: Person, body: unknown) {
  return call(testApp, 'saveProfile', { client: person.client, body });
}

async function createProfile(testApp: TestApp, person: Person, fields: Record<string, unknown>) {
  const response = await save(testApp, person, { ...fields, agreement: AGREEMENT });
  expect(response.status).toBe(200);
  return json<Profile>(response);
}

async function memberId(person: Person): Promise<string> {
  const found = await findMemberByEmail(db, person.email);
  if (!found) throw new Error('no such member');
  return found.id;
}

const rows = async (query: ReturnType<typeof sql>) => (await db.execute(query)).rows;

describe('the switch (task 2.1)', () => {
  it('is off in this build: the flag says so, and only the own profile can be read and deleted', async () => {
    const testApp = createTestApp();
    const config = await call(testApp, 'config');
    expect(await json<{ featureFlags: Record<string, boolean> }>(config)).toMatchObject({
      featureFlags: { profiles: false },
    });

    const person = await signUp(testApp);
    // Signing up counted itself; nothing after this is counted.
    const countsBefore = await rows(sql`select key, count from rate_limit order by key`);
    const notAvailable = {
      status: 404,
      code: 'not_available',
      message: 'This feature is not available.',
    };
    expect(
      await refusal(await save(testApp, person, { displayName: 'Asha', agreement: AGREEMENT })),
    ).toEqual(notAvailable);
    expect(await refusal(await call(testApp, 'members', { client: person.client }))).toEqual(
      notAvailable,
    );
    expect(
      await refusal(
        await call(testApp, 'member', {
          client: person.client,
          params: { profileId: UNKNOWN_PROFILE_ID },
        }),
      ),
    ).toEqual(notAvailable);

    const own = await call(testApp, 'profile', { client: person.client });
    expect(own.status).toBe(200);
    expect(await json(own)).toEqual({ profile: null });
    expect((await call(testApp, 'deleteProfile', { client: person.client })).status).toBe(200);
    // Nothing was stored, and nothing counted: the counts per member belong to the documents that describe profiles.
    expect(await rows(sql`select * from profile`)).toEqual([]);
    expect(await rows(sql`select key, count from rate_limit order by key`)).toEqual(countsBefore);
  });

  it('answers sign_in_required without a session, whether profiles are on or off', async () => {
    for (const profilesOn of [false, true]) {
      const testApp = createTestApp({ profilesOn });
      for (const name of [
        'profile',
        'saveProfile',
        'deleteProfile',
        'members',
        'member',
      ] as RouteName[]) {
        const response = await call(testApp, name, {
          ...(name === 'saveProfile' ? { body: { displayName: 'Asha' } } : {}),
          ...(name === 'member' ? { params: { profileId: UNKNOWN_PROFILE_ID } } : {}),
        });
        expect((await refusal(response)).code, `${name} ${String(profilesOn)}`).toBe(
          'sign_in_required',
        );
      }
    }
  });

  it('shows everything again, unchanged, when switched back on', async () => {
    const on = createTestApp(ON);
    const person = await signUp(on);
    const saved = await createProfile(on, person, { displayName: 'Asha Rao', role: 'Engineer' });
    const off = createTestApp();
    expect((await call(off, 'members', { client: person.client })).status).toBe(404);
    // The member still sees their own.
    expect(await json(await call(off, 'profile', { client: person.client }))).toEqual({
      profile: saved,
    });
    const back = createTestApp(ON);
    expect(await json(await call(back, 'members', { client: person.client }))).toEqual({
      members: [{ id: saved.id, displayName: 'Asha Rao' }],
    });
  });

  describe('at start', () => {
    const covering = (version: string, effectiveDate: string): DocumentVersion => ({
      version,
      effectiveDate: effectiveDate as DocumentVersion['effectiveDate'],
      fingerprint: 'f'.repeat(64),
      kind: 'change',
      whatChanged: 'site.privacy.changeLog.first',
      agreedWordingChanged: false,
      freshAgreementNeeded: false,
      adds: ['profiles'],
    });
    const history: DocumentHistory = {
      ...documentHistory,
      terms: [
        ...documentHistory.terms,
        { ...covering('2027-01-04', '2027-01-18'), whatChanged: 'site.terms.changeLog.first' },
      ],
      privacyNotice: [...documentHistory.privacyNotice, covering('2027-01-04', '2027-01-18')],
    };
    const documents = {
      ...TEST_DOCUMENTS,
      terms: { ...TEST_DOCUMENTS.terms, version: '2027-01-04' },
      privacyNotice: { ...TEST_DOCUMENTS.privacyNotice, version: '2027-01-04' },
    };
    const inEffect = new Date('2027-01-17T18:30:00.000Z');

    it('is nothing to check while profiles are off', () => {
      expect(profilesStartProblems({ on: false, now: TEST_START_TIME, documents: null })).toEqual(
        [],
      );
    });

    it('refuses profiles on with the documents of this build, which are drafts that do not describe them', () => {
      const problems = profilesStartProblems({
        on: true,
        now: TEST_START_TIME,
        documents: TEST_DOCUMENTS,
      });
      expect(problems).toEqual(
        expect.arrayContaining([
          'terms draft-3 is a draft: approve and publish a version that describes profiles',
          'privacyNotice draft-7 does not describe profiles: no version adds them',
        ]),
      );
    });

    it('refuses them before the documents take effect in India, and allows them from that day', () => {
      const early = new Date('2027-01-17T18:29:59.999Z');
      expect(profilesStartProblems({ on: true, now: early, documents, history })).toEqual([
        'terms 2027-01-04 takes effect on 2027-01-18, after 2027-01-17',
        'privacyNotice 2027-01-04 takes effect on 2027-01-18, after 2027-01-17',
      ]);
      expect(profilesStartProblems({ on: true, now: inEffect, documents, history })).toEqual([]);
    });

    it('refuses them when the service is not configured with the documents in force', () => {
      expect(profilesStartProblems({ on: true, now: inEffect, documents: null, history })).toEqual([
        'the service is configured with no documents (the DOCUMENT_ variables)',
      ]);
      expect(
        profilesStartProblems({ on: true, now: inEffect, documents: TEST_DOCUMENTS, history }),
      ).toEqual([
        'DOCUMENT_TERMS_VERSION is not the version of the terms in force',
        'DOCUMENT_PRIVACY_NOTICE_VERSION is not the version of the privacy notice in force',
      ]);
    });
  });
});

describe('the own profile (task 2.2)', () => {
  it('is saved only with the agreement, which is recorded with the versions shown and withdrawn with the profile', async () => {
    const testApp = createTestApp(ON);
    const person = await signUp(testApp);

    // "Saving without agreeing": nothing is saved, and the box is named.
    const without = await save(testApp, person, { displayName: 'Asha Rao' });
    expect(await refusal(without)).toMatchObject({
      status: 400,
      code: 'invalid_request',
      fields: [{ field: 'agreement' }],
    });
    // Versions other than those in force are not an agreement to them.
    const stale = await save(testApp, person, {
      displayName: 'Asha Rao',
      agreement: { ...AGREEMENT, terms: '2020-01-01' },
    });
    expect((await refusal(stale)).fields).toEqual([
      {
        field: 'agreement',
        message: 'Not the current versions of the terms and the privacy notice.',
      },
    ]);
    expect(await rows(sql`select * from profile`)).toEqual([]);

    const saved = await createProfile(testApp, person, { displayName: 'Asha Rao' });
    const id = await memberId(person);
    expect(
      await rows(
        sql`select kind, version, accepted_at = ${TEST_START_TIME.toISOString()}::timestamptz as agreed_now from agreement where member_id = ${id} and kind = 'profile_shown_to_members'`,
      ),
    ).toEqual([
      { kind: 'profile_shown_to_members', version: JSON.stringify(AGREEMENT), agreed_now: true },
    ]);
    // Later saves need no agreement again.
    expect((await save(testApp, person, { role: 'Engineer' })).status).toBe(200);

    // "Deleting withdraws the agreement".
    expect((await call(testApp, 'deleteProfile', { client: person.client })).status).toBe(200);
    expect(await rows(sql`select * from profile`)).toEqual([]);
    expect(
      await rows(sql`select kind from agreement where member_id = ${id} order by kind`),
    ).toEqual([{ kind: 'age_18_or_over' }, { kind: 'email_use' }, { kind: 'terms' }]);
    const again = await save(testApp, person, { displayName: 'Asha Rao' });
    expect((await refusal(again)).fields?.map(({ field }) => field)).toEqual(['agreement']);
    const recreated = await createProfile(testApp, person, { displayName: 'Asha Rao' });
    expect(recreated.id).not.toBe(saved.id);
    // Deleting when there is none is answered the same.
    await call(testApp, 'deleteProfile', { client: person.client });
    expect(await json(await call(testApp, 'deleteProfile', { client: person.client }))).toEqual({});
  });

  it('is listed on the account while it is held, with its versions and time, and gone with the profile (member-account, "Seeing your account")', async () => {
    const testApp = createTestApp(ON);
    const person = await signUp(testApp);
    const account = async () =>
      json<{ agreements: Record<string, unknown> }>(
        await call(testApp, 'account', { client: person.client }),
      );

    // Before any profile, the account holds the three agreements and no other.
    expect(Object.keys((await account()).agreements).sort()).toEqual([
      'age18OrOver',
      'emailUse',
      'terms',
    ]);

    await createProfile(testApp, person, { displayName: 'Asha Rao' });
    expect((await account()).agreements.profileShownToMembers).toEqual({
      terms: AGREEMENT.terms,
      privacyNotice: AGREEMENT.privacyNotice,
      acceptedAt: TEST_START_TIME.toISOString(),
    });

    await call(testApp, 'deleteProfile', { client: person.client });
    expect((await account()).agreements).not.toHaveProperty('profileShownToMembers');
  });

  it('asks for the agreement again after a version that needs it from members with a profile', async () => {
    const renewed: DocumentHistory = {
      ...documentHistory,
      terms: [
        ...documentHistory.terms,
        {
          version: TEST_DOCUMENTS.terms.version,
          effectiveDate: '2026-12-01',
          fingerprint: 'f'.repeat(64),
          kind: 'change',
          whatChanged: 'site.terms.changeLog.first',
          agreedWordingChanged: false,
          freshAgreementNeeded: false,
          adds: ['profiles'],
        },
        {
          version: '2026-12-20',
          effectiveDate: '2027-01-03',
          fingerprint: 'f'.repeat(64),
          kind: 'change',
          whatChanged: 'site.terms.changeLog.first',
          agreedWordingChanged: false,
          freshAgreementNeeded: 'profiles',
        },
      ],
    };
    const before = createTestApp({ ...ON, documentHistory: renewed });
    const person = await signUp(before);
    await createProfile(before, person, { displayName: 'Asha Rao' });

    const newTerms = { ...TEST_DOCUMENTS.terms, version: '2026-12-20' };
    const after = createTestApp({
      ...ON,
      documentHistory: renewed,
      configuration: { documents: { ...TEST_DOCUMENTS, terms: newTerms } },
    });
    const refused = await save(after, person, { role: 'Engineer' });
    expect((await refusal(refused)).fields?.map(({ field }) => field)).toEqual(['agreement']);
    expect(
      (
        await save(after, person, {
          role: 'Engineer',
          agreement: { ...AGREEMENT, terms: '2026-12-20' },
        })
      ).status,
    ).toBe(200);
    expect((await save(after, person, { role: 'Teacher' })).status).toBe(200);
  });

  it('changes only what is sent: an absent field keeps its value, null or empty clears it, and the id stays', async () => {
    const testApp = createTestApp(ON);
    const person = await signUp(testApp);
    const created = await createProfile(testApp, person, {
      displayName: 'Asha Rao',
      formerEmployer: 'Example Bank',
      role: 'Branch manager',
      yearLeft: 2019,
    });
    expect(created).toEqual({
      id: created.id,
      displayName: 'Asha Rao',
      formerEmployer: 'Example Bank',
      role: 'Branch manager',
      yearLeft: 2019,
    });

    const edited = await json<Profile>(await save(testApp, person, { role: 'Regional manager' }));
    expect(edited).toEqual({ ...created, role: 'Regional manager' });
    const cleared = await json<Profile>(
      await save(testApp, person, { formerEmployer: null, role: '  ', yearLeft: null }),
    );
    expect(cleared).toEqual({ id: created.id, displayName: 'Asha Rao' });
    expect(await rows(sql`select former_employer, role, year_left from profile`)).toEqual([
      { former_employer: null, role: null, year_left: null },
    ]);
    // The name cannot be cleared, and is required when the profile is created.
    expect((await save(testApp, person, { displayName: null })).status).toBe(400);
    const other = await signUp(testApp);
    expect(
      (await refusal(await save(testApp, other, { role: 'Engineer', agreement: AGREEMENT })))
        .fields,
    ).toEqual([{ field: 'displayName', message: 'Required when the profile is created.' }]);
    // Strict: an unknown field is refused.
    expect((await refusal(await save(testApp, person, { note: 'hello' }))).fields).toEqual([
      { field: 'note', message: 'Unrecognised field.' },
    ]);
  });

  it('applies the text rules on the server, with the year in India', async () => {
    // 31 December 2026, 20:00 in India.
    const testApp = createTestApp(ON);
    testApp.clock.set(new Date('2026-12-31T14:30:00.000Z'));
    const person = await signUp(testApp);
    const fieldsOf = async (body: unknown) =>
      (
        await refusal(await save(testApp, person, { ...(body as object), agreement: AGREEMENT }))
      ).fields?.map(({ field }) => field);

    expect(await fieldsOf({ displayName: 'Asha', role: 'r'.repeat(81) })).toEqual(['role']);
    expect(await fieldsOf({ displayName: 'Asha', yearLeft: 2027 })).toEqual(['yearLeft']);
    expect(await fieldsOf({ displayName: '‍​' })).toEqual(['displayName', 'displayName']);
    expect(await fieldsOf({ displayName: 'Asha‮Rao' })).toEqual(['displayName']);
    expect(await fieldsOf({ displayName: 'Admin' })).toEqual(['displayName']);
    // The name the product runs under is reserved too.
    const named = createTestApp({ ...ON, configuration: { productName: 'Example Circle' } });
    const member = await signUp(named);
    expect(
      (
        await refusal(
          await save(named, member, { displayName: 'example circle', agreement: AGREEMENT }),
        )
      ).fields?.[0]?.field,
    ).toBe('displayName');
    // An hour later it is 2027 in India.
    testApp.clock.set(new Date('2026-12-31T18:30:00.000Z'));
    expect(
      (await save(testApp, person, { displayName: 'Asha', yearLeft: 2027, agreement: AGREEMENT }))
        .status,
    ).toBe(200);
  });

  it('makes one profile from two first saves at once, with one id', async () => {
    const testApp = createTestApp(ON);
    const person = await signUp(testApp);
    const [first, second] = await Promise.all([
      save(testApp, person, { displayName: 'Asha Rao', agreement: AGREEMENT }),
      save(testApp, person, { displayName: 'Asha R.', agreement: AGREEMENT }),
    ]);
    expect([first?.status, second?.status]).toEqual([200, 200]);
    const ids = new Set([(await json<Profile>(first)).id, (await json<Profile>(second)).id]);
    expect(ids.size).toBe(1);
    expect(await rows(sql`select count(*)::int as count from profile`)).toEqual([{ count: 1 }]);
    expect(
      await rows(
        sql`select count(*)::int as count from agreement where kind = 'profile_shown_to_members'`,
      ),
    ).toEqual([{ count: 1 }]);
  });

  it('saves nothing for a member who is gone by the time the row is locked', async () => {
    const testApp = createTestApp(ON);
    const handler = createSaveProfileHandler({
      db,
      clock: testApp.clock.now,
      countGraphemes: segmenterGraphemeCounter(),
      productName: 'Example Circle',
      documents: TEST_DOCUMENTS,
    });
    testApp.app.put('/test/save-as-gone', (c) =>
      handler(c, {
        sessionId: 'gone',
        channel: 'cookie',
        member: {
          id: UNKNOWN_PROFILE_ID,
          email: 'gone@example.com',
          status: 'active',
          createdAt: TEST_START_TIME,
        },
      }),
    );
    const response = await testApp.app.request('/test/save-as-gone', {
      method: 'PUT',
      headers: { ...browser, 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Asha Rao', agreement: AGREEMENT }),
    });
    expect((await refusal(response)).code).toBe('sign_in_required');
    expect(await rows(sql`select * from profile`)).toEqual([]);
  });

  it('is never cached, whatever the answer', async () => {
    const testApp = createTestApp(ON);
    const person = await signUp(testApp);
    const answers = [
      await save(testApp, person, { displayName: 'Asha', agreement: AGREEMENT }),
      await save(testApp, person, { displayName: '' }),
      await call(testApp, 'profile', { client: person.client }),
      await call(testApp, 'members', { client: person.client }),
      await call(testApp, 'member', { client: person.client, params: { profileId: 'x' } }),
      await call(testApp, 'deleteProfile', { client: person.client }),
    ];
    for (const answer of answers) expect(answer.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('the members list and one profile (task 2.3)', () => {
  /** Members with profiles, one of them suspended and one hidden. */
  async function community() {
    const testApp = createTestApp(ON);
    const people: Record<string, { person: Person; profile: Profile }> = {};
    for (const [key, fields] of [
      [
        'ravi',
        {
          displayName: 'ravi Kumar',
          formerEmployer: 'Example Steel',
          yearLeft: 2018,
          role: 'Fitter',
        },
      ],
      ['asha', { displayName: 'Asha Rao', formerEmployer: 'Example Bank' }],
      ['meera', { displayName: 'Meera', role: 'Clerk' }],
      ['bala', { displayName: 'Bala', yearLeft: 2020 }],
      ['zoya', { displayName: 'Zoya' }],
    ] as const) {
      const person = await signUp(testApp, { client: key === 'ravi' ? androidApp : browser });
      people[key] = { person, profile: await createProfile(testApp, person, fields) };
    }
    const memberWithout = await signUp(testApp);
    await setMemberStatus(db, await memberId(people.bala?.person as Person), 'suspended');
    await db.execute(
      sql`update profile set hidden_at = now() where id = ${people.zoya?.profile.id}`,
    );
    return { testApp, people, memberWithout };
  }

  it('lists the members with a profile shown to members, by display name, with exactly the list’s fields', async () => {
    const { testApp, people, memberWithout } = await community();
    const response = await call(testApp, 'members', { client: memberWithout.client });
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({
      members: [
        { id: people.asha?.profile.id, displayName: 'Asha Rao', formerEmployer: 'Example Bank' },
        { id: people.meera?.profile.id, displayName: 'Meera' },
        {
          id: people.ravi?.profile.id,
          displayName: 'ravi Kumar',
          formerEmployer: 'Example Steel',
          yearLeft: 2018,
        },
      ],
    });
  });

  it('includes the member’s own profile, and a member without one is nowhere', async () => {
    const { testApp, people } = await community();
    const asha = people.asha?.person as Person;
    const { members } = await json<{ members: { id: string }[] }>(
      await call(testApp, 'members', { client: asha.client }),
    );
    expect(members.map(({ id }) => id)).toContain(people.asha?.profile.id);
    expect(members).toHaveLength(3);
  });

  it('orders names that are the same but for capitals by id', async () => {
    const testApp = createTestApp(ON);
    const made: Profile[] = [];
    for (const name of ['sam', 'Sam', 'SAM']) {
      made.push(await createProfile(testApp, await signUp(testApp), { displayName: name }));
    }
    const viewer = await signUp(testApp);
    const { members } = await json<{ members: { id: string }[] }>(
      await call(testApp, 'members', { client: viewer.client }),
    );
    expect(members.map(({ id }) => id)).toEqual(made.map(({ id }) => id).sort());
  });

  it('shows one profile with exactly its fields, and nothing of the account', async () => {
    const { testApp, people, memberWithout } = await community();
    const ravi = people.ravi?.profile as Profile;
    const response = await call(testApp, 'member', {
      client: memberWithout.client,
      params: { profileId: ravi.id },
    });
    const body = await json<Record<string, unknown>>(response);
    expect(body).toEqual({
      id: ravi.id,
      displayName: 'ravi Kumar',
      formerEmployer: 'Example Steel',
      role: 'Fitter',
      yearLeft: 2018,
    });
    const text = JSON.stringify(body);
    expect(text).not.toContain(people.ravi?.person.email);
    expect(text).not.toContain(await memberId(people.ravi?.person as Person));
    expect(text).not.toMatch(/At"|memberId|email|created|updated|hidden/);
  });

  it('answers the same not_found for an unknown, deleted, hidden, suspended or malformed id, and asks nothing for a malformed one', async () => {
    const { testApp, people, memberWithout } = await community();
    const deleted = await createProfile(testApp, await signUp(testApp), { displayName: 'Gone' });
    await db.execute(sql`delete from profile where id = ${deleted.id}`);

    const tables: string[] = [];
    const watched = watchTables(db, tables);
    const watching = createTestApp({ ...ON, db: watched });

    const answer = async (profileId: string) => {
      tables.length = 0;
      const response = await call(watching, 'member', {
        client: memberWithout.client,
        params: { profileId },
      });
      return { refusal: await refusal(response), askedProfiles: tables.includes('profile') };
    };
    const notFound = { status: 404, code: 'not_found', message: 'There is no such profile.' };
    for (const profileId of [
      UNKNOWN_PROFILE_ID,
      deleted.id,
      people.zoya?.profile.id ?? '',
      people.bala?.profile.id ?? '',
    ]) {
      expect(await answer(profileId), profileId).toEqual({
        refusal: notFound,
        askedProfiles: true,
      });
    }
    for (const profileId of [
      'x',
      '12345',
      '4F1C2B9E-0000-4000-8000-00000000000A',
      `${UNKNOWN_PROFILE_ID}0`,
      "' or 1=1 --",
    ]) {
      expect(await answer(profileId), profileId).toEqual({
        refusal: notFound,
        askedProfiles: false,
      });
    }
  });

  it('shows a suspended member’s profile again, unchanged, when the account is restored, and a hidden one when shown again', async () => {
    const { testApp, people, memberWithout } = await community();
    await setMemberStatus(db, await memberId(people.bala?.person as Person), 'active');
    await db.execute(
      sql`update profile set hidden_at = null where id = ${people.zoya?.profile.id}`,
    );
    const { members } = await json<{ members: Profile[] }>(
      await call(testApp, 'members', { client: memberWithout.client }),
    );
    expect(members.find(({ id }) => id === people.bala?.profile.id)).toEqual(people.bala?.profile);
    expect(members.map(({ displayName }) => displayName)).toEqual([
      'Asha Rao',
      'Bala',
      'Meera',
      'ravi Kumar',
      'Zoya',
    ]);
  });

  it('shows a hidden profile to its own member', async () => {
    const { testApp, people } = await community();
    const zoya = people.zoya as { person: Person; profile: Profile };
    expect(await json(await call(testApp, 'profile', { client: zoya.person.client }))).toEqual({
      profile: zoya.profile,
    });
  });
});

describe('a profile is shown only while a current agreement exists (review of task 4.2)', () => {
  /** What another member can see of one profile: whether it is listed, and the answer for it. */
  async function seenBy(testApp: TestApp, viewer: Person, id: string) {
    const { members } = await json<{ members: Profile[] }>(
      await call(testApp, 'members', { client: viewer.client }),
    );
    const one = await call(testApp, 'member', { client: viewer.client, params: { profileId: id } });
    return { listed: members.some((entry) => entry.id === id), status: one.status };
  }

  it('shows nobody a profile whose agreement was cleared, as after a restored backup, until its member agrees again', async () => {
    const testApp = createTestApp(ON);
    const asha = await signUp(testApp);
    const viewer = await signUp(testApp);
    const saved = await createProfile(testApp, asha, { displayName: 'Asha Rao', role: 'Clerk' });
    expect(await seenBy(testApp, viewer, saved.id)).toEqual({ listed: true, status: 200 });

    // The restore procedure clears every profile agreement before reopening.
    await db.execute(sql`delete from agreement where kind = 'profile_shown_to_members'`);
    expect(await seenBy(testApp, viewer, saved.id)).toEqual({ listed: false, status: 404 });
    // The answer is the one for a profile that does not exist.
    const unknown = await call(testApp, 'member', {
      client: viewer.client,
      params: { profileId: UNKNOWN_PROFILE_ID },
    });
    const hidden = await call(testApp, 'member', {
      client: viewer.client,
      params: { profileId: saved.id },
    });
    expect(await refusal(hidden)).toEqual(await refusal(unknown));
    // Its member still sees it, unchanged, and is asked to agree before saving.
    expect(await json(await call(testApp, 'profile', { client: asha.client }))).toEqual({
      profile: saved,
    });
    const refused = await save(testApp, asha, { role: 'Clerk' });
    expect((await refusal(refused)).fields?.map(({ field }) => field)).toEqual(['agreement']);
    expect((await save(testApp, asha, { agreement: AGREEMENT })).status).toBe(200);
    expect(await seenBy(testApp, viewer, saved.id)).toEqual({ listed: true, status: 200 });
  });

  it('shows nobody a profile agreed to at versions a later version asks members with a profile to agree to again', async () => {
    const covering = (version: string, fresh: DocumentVersion['freshAgreementNeeded']) =>
      ({
        version,
        effectiveDate: '2026-12-01',
        fingerprint: 'f'.repeat(64),
        kind: 'change',
        whatChanged: 'site.terms.changeLog.first',
        agreedWordingChanged: false,
        freshAgreementNeeded: fresh,
        adds: ['profiles'],
      }) as DocumentVersion;
    const history = (next: DocumentVersion): DocumentHistory => ({
      ...documentHistory,
      terms: [...documentHistory.terms, covering(TEST_DOCUMENTS.terms.version, false), next],
      privacyNotice: [
        ...documentHistory.privacyNotice,
        covering(TEST_DOCUMENTS.privacyNotice.version, false),
      ],
    });
    const newTerms = { ...TEST_DOCUMENTS.terms, version: '2026-12-20' };
    const appWith = (next: DocumentVersion) =>
      createTestApp({
        ...ON,
        documentHistory: history(next),
        configuration: { documents: { ...TEST_DOCUMENTS, terms: newTerms } },
      });

    const before = createTestApp({
      ...ON,
      documentHistory: history(covering('2026-12-20', false)),
    });
    const asha = await signUp(before);
    const viewer = await signUp(before);
    const saved = await createProfile(before, asha, { displayName: 'Asha Rao' });

    // A later version that needs no fresh agreement: still shown.
    const unchanged = appWith(covering('2026-12-20', false));
    expect(await seenBy(unchanged, viewer, saved.id)).toEqual({ listed: true, status: 200 });

    // One that needs it from members with a profile: shown to nobody...
    const renewed = appWith(covering('2026-12-20', 'profiles'));
    expect(await seenBy(renewed, viewer, saved.id)).toEqual({ listed: false, status: 404 });
    // ... until its member agrees to the new versions.
    expect(
      (await save(renewed, asha, { agreement: { ...AGREEMENT, terms: '2026-12-20' } })).status,
    ).toBe(200);
    expect(await seenBy(renewed, viewer, saved.id)).toEqual({ listed: true, status: 200 });
  });
});

describe('a member always sees their own profile (task 2.8)', () => {
  /** What one member sees of one profile: whether it is listed, and the answer for it. */
  async function seenBy(testApp: TestApp, viewer: Person, id: string) {
    const listResponse = await call(testApp, 'members', { client: viewer.client });
    const { members } = await json<{ members: Profile[] }>(listResponse);
    const one = await call(testApp, 'member', { client: viewer.client, params: { profileId: id } });
    return {
      listed: members.find((entry) => entry.id === id) ?? null,
      status: one.status,
      body: (await one.json()) as unknown,
    };
  }

  async function asha(testApp: TestApp) {
    const person = await signUp(testApp);
    const saved = await createProfile(testApp, person, {
      displayName: 'Asha Rao',
      formerEmployer: 'Example Bank',
      role: 'Clerk',
      yearLeft: 2019,
    });
    const listEntry: MemberListEntry = {
      id: saved.id,
      displayName: 'Asha Rao',
      formerEmployer: 'Example Bank',
      yearLeft: 2019,
    };
    return { person, saved, listEntry };
  }

  /** The member sees their profile, exactly as when it is shown, and another member does not. */
  async function expectOnlyOwnSees(
    testApp: TestApp,
    own: { person: Person; saved: Profile; listEntry: MemberListEntry },
    viewer: Person,
  ) {
    expect(await seenBy(testApp, own.person, own.saved.id)).toEqual({
      listed: own.listEntry,
      status: 200,
      body: own.saved,
    });
    const other = await seenBy(testApp, viewer, own.saved.id);
    expect(other.listed).toBeNull();
    expect(other.status).toBe(404);
    const unknown = await call(testApp, 'member', {
      client: viewer.client,
      params: { profileId: UNKNOWN_PROFILE_ID },
    });
    const { requestId: _a, ...seen } = other.body as ErrorResponse;
    const { requestId: _b, ...notFound } = (await unknown.json()) as ErrorResponse;
    expect(seen).toEqual(notFound);
  }

  it('shows a hidden profile, held by the operator, to its member in the list and by address, exactly as a shown one', async () => {
    const testApp = createTestApp(ON);
    const own = await asha(testApp);
    const viewer = await signUp(testApp);
    const id = await memberId(own.person);
    await db.execute(
      sql`insert into profile_hold (member_id, reason, created_at) values (${id}, 'under_review', now())`,
    );
    await db.execute(sql`update profile set hidden_at = now() where id = ${own.saved.id}`);
    await expectOnlyOwnSees(testApp, own, viewer);
  });

  it('shows a profile created while a hold is on to its member, though it is hidden from the start', async () => {
    const testApp = createTestApp(ON);
    const person = await signUp(testApp);
    const viewer = await signUp(testApp);
    const id = await memberId(person);
    await db.execute(
      sql`insert into profile_hold (member_id, reason, created_at) values (${id}, 'under_review', now())`,
    );
    const saved = await createProfile(testApp, person, { displayName: 'Asha Rao' });
    expect(await rows(sql`select hidden_at is not null as hidden from profile`)).toEqual([
      { hidden: true },
    ]);
    await expectOnlyOwnSees(
      testApp,
      { person, saved, listEntry: { id: saved.id, displayName: 'Asha Rao' } },
      viewer,
    );
  });

  it('shows a profile without a current agreement to its member', async () => {
    const testApp = createTestApp(ON);
    const own = await asha(testApp);
    const viewer = await signUp(testApp);
    await db.execute(sql`delete from agreement where kind = 'profile_shown_to_members'`);
    await expectOnlyOwnSees(testApp, own, viewer);
  });

  it('shows two members with hidden profiles each only their own, and the other’s id answers as an unknown one', async () => {
    const testApp = createTestApp(ON);
    const a = await asha(testApp);
    const bPerson = await signUp(testApp);
    const bSaved = await createProfile(testApp, bPerson, { displayName: 'Bala', role: 'Fitter' });
    const b = { person: bPerson, saved: bSaved, listEntry: { id: bSaved.id, displayName: 'Bala' } };
    // A is held by the operator and hidden; B is hidden without a hold.
    await db.execute(
      sql`insert into profile_hold (member_id, reason, created_at) values (${await memberId(a.person)}, 'under_review', now())`,
    );
    await db.execute(sql`update profile set hidden_at = now()`);
    const list = async (person: Person) =>
      (
        await json<{ members: MemberListEntry[] }>(
          await call(testApp, 'members', { client: person.client }),
        )
      ).members;
    expect(await list(a.person)).toEqual([a.listEntry]);
    expect(await list(b.person)).toEqual([b.listEntry]);
    await expectOnlyOwnSees(testApp, a, b.person);
    await expectOnlyOwnSees(testApp, b, a.person);
  });

  it('keeps the member’s own entry in its alphabetical place among the others', async () => {
    const testApp = createTestApp(ON);
    const viewer = await signUp(testApp);
    const own = await asha(testApp);
    const bala = await createProfile(testApp, await signUp(testApp), { displayName: 'Bala' });
    const aarav = await createProfile(testApp, await signUp(testApp), { displayName: 'Aarav' });
    await db.execute(sql`update profile set hidden_at = now() where id = ${own.saved.id}`);
    const names = async (person: Person) =>
      (
        await json<{ members: Profile[] }>(
          await call(testApp, 'members', { client: person.client }),
        )
      ).members.map(({ id }) => id);
    expect(await names(own.person)).toEqual([aarav.id, own.saved.id, bala.id]);
    expect(await names(viewer)).toEqual([aarav.id, bala.id]);
  });

  it('still answers "not available" for the list and one profile, the own included, while profiles are off', async () => {
    const on = createTestApp(ON);
    const own = await asha(on);
    const off = createTestApp();
    for (const response of [
      await call(off, 'members', { client: own.person.client }),
      await call(off, 'member', { client: own.person.client, params: { profileId: own.saved.id } }),
    ]) {
      expect((await refusal(response)).code).toBe('not_available');
    }
  });
});

describe('the limits per member (task 2.4)', () => {
  it('refuses the 21st save in an hour with the time to wait, and saves nothing', async () => {
    const testApp = createTestApp(ON);
    const person = await signUp(testApp);
    await createProfile(testApp, person, { displayName: 'Asha', role: 'r0' });
    for (let saved = 1; saved < 20; saved += 1) {
      expect((await save(testApp, person, { role: `r${String(saved)}` })).status).toBe(200);
    }
    testApp.clock.advance(10 * 60 * 1000);
    const refused = await save(testApp, person, { role: 'too many' });
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe(String(50 * 60));
    expect(await refusal(refused)).toMatchObject({
      code: 'too_many_requests',
      retryAfterSeconds: 3000,
    });
    expect(await rows(sql`select role from profile`)).toEqual([{ role: 'r19' }]);
    // Deleting is never limited.
    expect((await call(testApp, 'deleteProfile', { client: person.client })).status).toBe(200);
    // Reads are counted apart from saves.
    expect((await call(testApp, 'members', { client: person.client })).status).toBe(200);
  });

  it('counts reads of the own profile, the list and one profile together, per member', async () => {
    const testApp = createTestApp({ ...ON, limits: { profileReadsPerMember: 3 } });
    const asha = await signUp(testApp);
    const ravi = await signUp(testApp);
    const profile = await createProfile(testApp, asha, { displayName: 'Asha' });
    expect((await call(testApp, 'profile', { client: asha.client })).status).toBe(200);
    expect((await call(testApp, 'members', { client: asha.client })).status).toBe(200);
    expect(
      (await call(testApp, 'member', { client: asha.client, params: { profileId: profile.id } }))
        .status,
    ).toBe(200);
    expect((await call(testApp, 'members', { client: asha.client })).status).toBe(429);
    // Another member has an allowance of their own.
    expect((await call(testApp, 'members', { client: ravi.client })).status).toBe(200);
  });

  it('keeps counts that hold no account identifier, under a keyed hash', async () => {
    const testApp = createTestApp(ON);
    const person = await signUp(testApp);
    await createProfile(testApp, person, { displayName: 'Asha' });
    await call(testApp, 'members', { client: person.client });
    const id = await memberId(person);
    const counts = await rows(sql`select key, count from rate_limit`);
    expect(counts.length).toBeGreaterThanOrEqual(2);
    const text = JSON.stringify(counts);
    expect(text).not.toContain(id);
    expect(text).not.toContain(id.replaceAll('-', ''));
    for (const { key } of counts) expect(String(key)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('deleting the account (task 2.5)', () => {
  it('deletes the profile and its agreement, and the closed-account record holds nothing of the profile', async () => {
    const testApp = createTestApp(ON);
    const person = await signUp(testApp);
    await createProfile(testApp, person, {
      displayName: 'Distinctive Displayname',
      formerEmployer: 'Distinctive Employer',
      role: 'Distinctive Role',
      yearLeft: 1999,
    });
    const id = await memberId(person);
    // A hold the operator put on the profile goes too (the security review of task 2.7).
    await db.execute(
      sql`insert into profile_hold (member_id, reason, created_at) values (${id}, 'under_review', now())`,
    );
    const code = await deletionCode(testApp, person);
    expect(
      (await call(testApp, 'deleteAccount', { client: person.client, body: { code } })).status,
    ).toBe(200);

    expect(await rows(sql`select * from profile_hold`)).toEqual([]);
    expect(await rows(sql`select * from profile`)).toEqual([]);
    expect(await rows(sql`select * from agreement where member_id = ${id}`)).toEqual([]);
    const closed = await rows(sql`select * from closed_account`);
    expect(closed).toHaveLength(1);
    const record = JSON.stringify(closed);
    expect(record).not.toContain('Distinctive');
    expect(record).not.toContain('1999');
    expect(record).not.toContain('profile');
    expect(Object.keys(closed[0] ?? {}).sort()).toEqual(
      [
        'age_18_or_over_accepted_at',
        'age_18_or_over_version',
        'deleted_at',
        'email',
        'email_use_accepted_at',
        'email_use_version',
        'id',
        'joined_at',
        'purge_after',
        'terms_accepted_at',
        'terms_version',
      ].sort(),
    );
  });
});

describe('what the routes publish', () => {
  it('needs a session for every profile route', () => {
    for (const name of ['profile', 'saveProfile', 'deleteProfile', 'members', 'member'] as const) {
      expect(routes[name].session).toBe('required');
    }
  });
});

/**
 * The database access, watched: the name of every table a `select` reads
 * from is pushed to `tables`. Everything else passes through.
 */
function watchTables(target: Db, tables: string[]): Db {
  return new Proxy(target, {
    get(object, property, receiver) {
      const value: unknown = Reflect.get(object, property, receiver);
      if (property !== 'select' || typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const builder = (value as (...inner: unknown[]) => object).apply(object, args);
        return new Proxy(builder, {
          get(inner, name, innerReceiver) {
            const member: unknown = Reflect.get(inner, name, innerReceiver);
            if (name !== 'from' || typeof member !== 'function') return member;
            return (table: Parameters<typeof getTableName>[0], ...rest: unknown[]) => {
              tables.push(getTableName(table));
              return (member as (...inner: unknown[]) => unknown).apply(inner, [table, ...rest]);
            };
          },
        });
      };
    },
  });
}
