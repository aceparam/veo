import { readdirSync } from 'node:fs';
import path from 'node:path';

import { SIGN_IN_CODE_LENGTH } from '@app/contract';
import { demoEn } from '@app/i18n/demo';

import { createDemoApi, DEMO_STORAGE_KEY } from '../fakeApi';
import type { DemoStorage } from '../fakeApi';
import { sampleMembers, sampleOwnProfile } from '../sampleData';
import {
  DEMO_API_BASE_URL,
  DEMO_CODE,
  DEMO_DOCUMENT_VERSIONS,
  DEMO_INVITATION_CODE,
  DEMO_SAMPLE_EMAIL,
  DEMO_USED_INVITATION_CODE,
  siteBasePathProblem,
} from '../settings';
import { DEMO_STATE_PARAMETER, demoStateGroups, demoStateHref, demoStates } from '../states';

// The clickable demo's stand-in for the API (`../fakeApi.ts`). The browser
// test (`../e2e/demo.spec.ts`) taps through the whole journey on the built
// demo; these check the stand-in's answers one at a time.

const agreements = {
  age18OrOver: DEMO_DOCUMENT_VERSIONS.ageDeclaration,
  emailUse: DEMO_DOCUMENT_VERSIONS.privacyNotice,
  terms: DEMO_DOCUMENT_VERSIONS.terms,
};

function memoryStorage(): DemoStorage & { readonly items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

function demo(storage: DemoStorage | null = null, state: string | null = null) {
  const api = createDemoApi({
    documentsBaseUrl: 'https://host.example/site',
    storage,
    state,
    delayMs: 0,
    now: () => new Date('2026-12-05T10:00:00.000Z'),
  });
  const call = async (method: string, route: string, body?: unknown) => {
    const response = await api.fetch(`${DEMO_API_BASE_URL}${route}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  return { api, call };
}

async function signedUp(storage: DemoStorage | null = null, email = 'asha@example.com') {
  const created = demo(storage);
  await created.call('POST', '/v1/sign-in/codes', {
    email,
    signUp: { invitationCode: DEMO_INVITATION_CODE, agreements },
  });
  await created.call('POST', '/v1/sign-in/sessions', { email, code: DEMO_CODE });
  return created;
}

describe('the demo’s stand-in for the API', () => {
  it('serves a configuration with profiles off and the preview’s documents', async () => {
    const { call } = demo();
    const { status, body } = await call('GET', '/v1/config');
    expect(status).toBe(200);
    expect(body).toEqual({
      minimumVersions: { android: '1.0.0', ios: '1.0.0' },
      featureFlags: { profiles: false },
      documents: {
        terms: { version: DEMO_DOCUMENT_VERSIONS.terms, url: 'https://host.example/site/terms' },
        privacyNotice: {
          version: DEMO_DOCUMENT_VERSIONS.privacyNotice,
          url: 'https://host.example/site/privacy',
        },
        ageDeclaration: { version: DEMO_DOCUMENT_VERSIONS.ageDeclaration },
      },
      signInCodeLength: SIGN_IN_CODE_LENGTH,
    });
  });

  it('shows and takes a code of the length the real service sends', () => {
    expect(DEMO_CODE).toMatch(new RegExp(`^[0-9]{${SIGN_IN_CODE_LENGTH}}$`));
  });

  it('accepts the demo invitation and refuses any other, with the one answer', async () => {
    const { call } = demo();
    expect(
      (await call('POST', '/v1/invitations/check', { invitationCode: DEMO_INVITATION_CODE }))
        .status,
    ).toBe(200);
    for (const invitationCode of [DEMO_USED_INVITATION_CODE, 'anything']) {
      const { status, body } = await call('POST', '/v1/invitations/check', { invitationCode });
      expect(status).toBe(400);
      expect(body.code).toBe('invitation_not_valid');
    }
  });

  it('shows the code instead of sending it, and takes it to create the account', async () => {
    const { api, call } = demo();
    expect(api.notice()).toBeNull();
    const listener = jest.fn();
    api.subscribe(listener);

    const asked = await call('POST', '/v1/sign-in/codes', {
      email: ' Asha@Example.com ',
      signUp: { invitationCode: DEMO_INVITATION_CODE, agreements },
    });
    expect(asked.status).toBe(202);
    expect(api.notice()).toEqual({ kind: 'code', code: DEMO_CODE });
    expect(listener).toHaveBeenCalled();

    const wrong = await call('POST', '/v1/sign-in/sessions', {
      email: 'asha@example.com',
      code: '87654321',
    });
    expect(wrong).toEqual({
      status: 400,
      body: expect.objectContaining({ code: 'code_not_accepted' }) as unknown,
    });

    const right = await call('POST', '/v1/sign-in/sessions', {
      email: 'asha@example.com',
      code: DEMO_CODE,
    });
    expect(right.status).toBe(200);
    expect(right.body).toEqual({
      account: {
        email: 'asha@example.com',
        joinedAt: '2026-12-05T10:00:00.000Z',
        agreements: {
          age18OrOver: { version: agreements.age18OrOver, acceptedAt: '2026-12-05T10:00:00.000Z' },
          emailUse: { version: agreements.emailUse, acceptedAt: '2026-12-05T10:00:00.000Z' },
          terms: { version: agreements.terms, acceptedAt: '2026-12-05T10:00:00.000Z' },
        },
      },
    });
    expect(api.notice()).toBeNull();
    expect((await call('GET', '/v1/account')).status).toBe(200);
    // The invitation is used now.
    expect(
      (await call('POST', '/v1/invitations/check', { invitationCode: DEMO_INVITATION_CODE }))
        .status,
    ).toBe(400);
  });

  it('says no code would arrive for an address with no account, and accepts none', async () => {
    const { api, call } = await signedUp();
    await call('DELETE', '/v1/sign-in/sessions/current');

    await call('POST', '/v1/sign-in/codes', { email: 'nobody@example.com' });
    expect(api.notice()).toEqual({ kind: 'noCode' });
    const refused = await call('POST', '/v1/sign-in/sessions', {
      email: 'nobody@example.com',
      code: DEMO_CODE,
    });
    expect(refused.body.code).toBe('code_not_accepted');

    await call('POST', '/v1/sign-in/codes', { email: 'asha@example.com' });
    expect(api.notice()).toEqual({ kind: 'code', code: DEMO_CODE });
    expect(
      (await call('POST', '/v1/sign-in/sessions', { email: 'asha@example.com', code: DEMO_CODE }))
        .status,
    ).toBe(200);
  });

  it('signs out, and then answers sign_in_required where a session is needed', async () => {
    const { call } = await signedUp();
    expect((await call('DELETE', '/v1/sign-in/sessions/current')).status).toBe(200);
    for (const [method, route] of [
      ['GET', '/v1/account'],
      ['DELETE', '/v1/sign-in/sessions/current'],
      ['POST', '/v1/account/deletion-codes'],
      ['GET', '/v1/profile'],
      ['GET', '/v1/members'],
    ] as const) {
      const { status, body } = await call(method, route);
      expect([route, status, body.code]).toEqual([route, 401, 'sign_in_required']);
    }
  });

  it('deletes the account only with the code of a deletion request, and the invitation works again', async () => {
    const { api, call } = await signedUp();
    expect((await call('DELETE', '/v1/account', { code: DEMO_CODE })).body.code).toBe(
      'code_not_accepted',
    );
    await call('POST', '/v1/account/deletion-codes');
    expect(api.notice()).toEqual({ kind: 'code', code: DEMO_CODE });
    expect((await call('DELETE', '/v1/account', { code: '00000000' })).body.code).toBe(
      'code_not_accepted',
    );
    expect((await call('DELETE', '/v1/account', { code: DEMO_CODE })).status).toBe(200);
    expect((await call('GET', '/v1/account')).status).toBe(401);
    expect(
      (await call('POST', '/v1/invitations/check', { invitationCode: DEMO_INVITATION_CODE }))
        .status,
    ).toBe(200);
  });

  it('keeps profiles off', async () => {
    const { call } = await signedUp();
    expect(await call('GET', '/v1/profile')).toEqual({ status: 200, body: { profile: null } });
    expect((await call('PUT', '/v1/profile', { displayName: 'Asha' })).body.code).toBe(
      'not_available',
    );
    expect((await call('GET', '/v1/members')).body.code).toBe('not_available');
    expect((await call('GET', '/v1/members/p-1')).body.code).toBe('not_available');
  });

  it('refuses a request that does not fit the contract', async () => {
    const { call } = demo();
    expect((await call('POST', '/v1/sign-in/codes', { email: 'not an address' })).body.code).toBe(
      'invalid_request',
    );
    expect((await call('GET', '/v1/nothing-here')).status).toBe(404);
  });

  it('never makes a request: any other address is refused as the browser refuses one it cannot reach', async () => {
    const { api } = demo();
    const realFetch = jest.fn();
    const saved = globalThis.fetch;
    globalThis.fetch = realFetch;
    try {
      await expect(api.fetch('https://elsewhere.example/v1/config')).rejects.toThrow(TypeError);
      await expect(api.fetch(`${DEMO_API_BASE_URL}.elsewhere.example/v1/config`)).rejects.toThrow(
        TypeError,
      );
    } finally {
      globalThis.fetch = saved;
    }
    expect(realFetch).not.toHaveBeenCalled();
  });

  it('keeps the account in the tab’s storage across a reload, never a code, and forgets it on deletion', async () => {
    const storage = memoryStorage();
    const first = await signedUp(storage);
    const kept = storage.items.get(DEMO_STORAGE_KEY) ?? '';
    expect(JSON.parse(kept)).toEqual({
      account: expect.objectContaining({ email: 'asha@example.com' }) as unknown,
      signedIn: true,
      profiles: null,
    });
    expect(kept).not.toContain(DEMO_CODE);

    const reloaded = demo(storage);
    expect((await reloaded.call('GET', '/v1/account')).status).toBe(200);

    await first.call('POST', '/v1/account/deletion-codes');
    await first.call('DELETE', '/v1/account', { code: DEMO_CODE });
    expect(storage.items.has(DEMO_STORAGE_KEY)).toBe(false);
  });

  it('works in memory alone when the storage refuses', async () => {
    const refusing: DemoStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const { call } = await signedUp(refusing);
    expect((await call('GET', '/v1/account')).status).toBe(200);
  });

  it('stops waiting when the app abandons a request', async () => {
    const api = createDemoApi({ documentsBaseUrl: 'https://host.example', delayMs: 10_000 });
    const controller = new AbortController();
    const answer = api.fetch(`${DEMO_API_BASE_URL}/v1/config`, { signal: controller.signal });
    controller.abort();
    await expect(answer).rejects.toThrow('abandoned');
  });
});

describe('the states the start page’s index opens the demo in', () => {
  /** The demo opened in a state, as from a link of the index. */
  const opened = (state: string, storage: DemoStorage | null = null) => demo(storage, state);

  it('each have a unique id, a heading, a name and a line of description', () => {
    const ids = demoStates.map((state) => state.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const state of demoStates) {
      expect(demoStateGroups).toContain(state.group);
      const words = demoEn as Record<string, string>;
      expect([state.id, typeof words[`demo.state.${state.id}.label`]]).toEqual([
        state.id,
        'string',
      ]);
      expect([state.id, typeof words[`demo.state.${state.id}.about`]]).toEqual([
        state.id,
        'string',
      ]);
    }
    for (const group of demoStateGroups) {
      expect(demoStates.some((state) => state.group === group)).toBe(true);
    }
  });

  it('are linked with the state in the query, before an invitation’s fragment', () => {
    const [start] = demoStates;
    expect(start && demoStateHref('/site/demo/app', start)).toBe(
      `/site/demo/app/invitation?${DEMO_STATE_PARAMETER}=start#${DEMO_INVITATION_CODE}`,
    );
    const home = demoStates.find((state) => state.id === 'home');
    expect(home && demoStateHref('/site/demo/app', home)).toBe('/site/demo/app/?state=home');
  });

  it('replace what the tab kept, and an unknown state changes nothing', async () => {
    const storage = memoryStorage();
    await signedUp(storage);
    const { call } = opened('signed-out', storage);
    expect((await call('GET', '/v1/account')).status).toBe(401);
    expect(JSON.parse(storage.items.get(DEMO_STORAGE_KEY) ?? '')).toMatchObject({
      account: { email: DEMO_SAMPLE_EMAIL },
      signedIn: false,
    });

    const again = opened('no-such-state', storage);
    expect(again.api.startStep()).toBeNull();
    expect((await again.call('GET', '/v1/account')).status).toBe(401);
  });

  it('start the journey afresh, with nobody signed up', async () => {
    const storage = memoryStorage();
    await signedUp(storage);
    const { call } = opened('start', storage);
    const check = await call('POST', '/v1/invitations/check', {
      invitationCode: DEMO_INVITATION_CODE,
    });
    expect(check.status).toBe(200);
    expect(storage.items.has(DEMO_STORAGE_KEY)).toBe(false);
  });

  it('sign the sample account in, or leave it signed out with a code for it', async () => {
    const home = opened('home');
    expect((await home.call('GET', '/v1/account')).body.email).toBe(DEMO_SAMPLE_EMAIL);
    expect(home.api.profilesPreview()).toBe(false);

    const signedOut = opened('signed-out');
    expect((await signedOut.call('GET', '/v1/account')).status).toBe(401);
    await signedOut.call('POST', '/v1/sign-in/codes', { email: DEMO_SAMPLE_EMAIL });
    expect(signedOut.api.notice()).toEqual({ kind: 'code', code: DEMO_CODE });

    const code = opened('code-after-sign-in');
    expect(code.api.startStep()).toBe('codeAfterSignIn');
    expect(code.api.notice()).toEqual({ kind: 'code', code: DEMO_CODE });
    const session = await code.call('POST', '/v1/sign-in/sessions', {
      email: DEMO_SAMPLE_EMAIL,
      code: DEMO_CODE,
    });
    expect(session.status).toBe(200);
  });

  it('wait for the code of a sign-up, which then creates the sample account', async () => {
    const { api, call } = opened('code-after-sign-up');
    expect(api.startStep()).toBe('codeAfterSignUp');
    expect((await call('GET', '/v1/account')).status).toBe(401);
    await call('POST', '/v1/sign-in/sessions', { email: DEMO_SAMPLE_EMAIL, code: DEMO_CODE });
    const account = await call('GET', '/v1/account');
    expect(account.body).toMatchObject({
      email: DEMO_SAMPLE_EMAIL,
      agreements: { terms: { version: DEMO_DOCUMENT_VERSIONS.terms } },
    });
  });

  it('wait for the code of a deletion, which then deletes the account', async () => {
    const { api, call } = opened('delete-account-code');
    expect(api.startStep()).toBe('deleteAccountCode');
    expect((await call('DELETE', '/v1/account', { code: DEMO_CODE })).status).toBe(200);
    expect((await call('GET', '/v1/account')).status).toBe(401);
    expect(opened('account-deleted').api.startStep()).toBe('accountDeleted');
  });

  it('fail the configuration once, then serve it, for the cannot-connect screen', async () => {
    const { call } = opened('cannot-connect');
    expect((await call('GET', '/v1/config')).status).toBe(500);
    expect((await call('GET', '/v1/config')).status).toBe(200);
  });

  it('serve no documents, so sign-up cannot be offered', async () => {
    const { body } = await opened('sign-up-unavailable').call('GET', '/v1/config');
    expect(body.documents).toBeUndefined();
  });

  it('show the update screen of an installed app first', () => {
    expect(opened('update-required').api.startStep()).toBe('updateRequired');
  });
});

describe('the profiles preview, in the demo only', () => {
  const preview = (state = 'members', storage: DemoStorage | null = null) => demo(storage, state);

  it('switches profiles on and says so, for its states only', async () => {
    const { api, call } = preview();
    expect(api.profilesPreview()).toBe(true);
    expect((await call('GET', '/v1/config')).body.featureFlags).toEqual({ profiles: true });
    for (const state of demoStates) {
      expect([state.id, demo(null, state.id).api.profilesPreview()]).toEqual([
        state.id,
        state.group === 'profiles',
      ]);
    }
  });

  it('lists the sample members by name, without their role, and shows each in full', async () => {
    const { call } = preview();
    const { body } = await call('GET', '/v1/members');
    const members = body.members as { id: string; displayName: string; role?: string }[];
    expect(members.map((member) => member.displayName)).toEqual(
      [...sampleMembers, sampleOwnProfile].map((profile) => profile.displayName).sort(),
    );
    expect(members.every((member) => member.role === undefined)).toBe(true);
    const [first] = sampleMembers;
    expect((await call('GET', `/v1/members/${first?.id ?? ''}`)).body).toEqual(first);
    expect((await call('GET', '/v1/members/sample-gone')).body.code).toBe('not_found');
  });

  it('has no member before anyone has a profile', async () => {
    const { body } = await preview('members-none').call('GET', '/v1/members');
    expect(body.members).toEqual([]);
  });

  it('asks for the agreement and a name before the first save, then records the agreement', async () => {
    const { call } = preview('profile-new');
    expect((await call('GET', '/v1/profile')).body).toEqual({ profile: null });

    const refused = await call('PUT', '/v1/profile', { role: 'Analyst' });
    expect(refused.body.code).toBe('invalid_request');
    expect((refused.body.fields as { field: string }[]).map(({ field }) => field)).toEqual([
      'agreement',
      'displayName',
    ]);

    const agreement = {
      terms: DEMO_DOCUMENT_VERSIONS.terms,
      privacyNotice: DEMO_DOCUMENT_VERSIONS.privacyNotice,
    };
    const saved = await call('PUT', '/v1/profile', {
      displayName: '  Sample Member D ',
      formerEmployer: '',
      agreement,
    });
    expect(saved).toEqual({
      status: 200,
      body: { id: sampleOwnProfile.id, displayName: 'Sample Member D' },
    });
    const account = await call('GET', '/v1/account');
    expect(account.body.agreements).toMatchObject({
      profileShownToMembers: { ...agreement, acceptedAt: '2026-12-05T10:00:00.000Z' },
    });
  });

  it('changes and clears fields of a saved profile, and refuses text the rules do not allow', async () => {
    const { call } = preview('profile-edit');
    const saved = await call('PUT', '/v1/profile', { role: 'Lead analyst', yearLeft: null });
    expect(saved.body).toEqual({
      id: sampleOwnProfile.id,
      displayName: sampleOwnProfile.displayName,
      formerEmployer: sampleOwnProfile.formerEmployer,
      role: 'Lead analyst',
    });
    const refused = await call('PUT', '/v1/profile', { displayName: '!!!' });
    expect(refused.body.fields).toEqual([
      { field: 'displayName', message: expect.any(String) as unknown },
    ]);
    expect((await call('PUT', '/v1/profile', { yearLeft: 2999 })).body.code).toBe(
      'invalid_request',
    );
  });

  it('asks for the agreement again when it was given to earlier documents', async () => {
    const { call } = preview('profile-agreement-again');
    const refused = await call('PUT', '/v1/profile', { role: 'Analyst' });
    expect(refused.body.fields).toEqual([
      { field: 'agreement', message: expect.any(String) as unknown },
    ]);
  });

  it('deletes the own profile and the agreement with it', async () => {
    const storage = memoryStorage();
    const { call } = preview('profiles-account', storage);
    expect((await call('GET', '/v1/account')).body.agreements).toHaveProperty(
      'profileShownToMembers',
    );
    expect((await call('DELETE', '/v1/profile')).status).toBe(200);
    expect((await call('GET', '/v1/profile')).body).toEqual({ profile: null });
    expect((await call('GET', '/v1/account')).body.agreements).not.toHaveProperty(
      'profileShownToMembers',
    );
    // Kept in the tab, so a reload stays in the preview.
    expect(demo(storage).api.profilesPreview()).toBe(true);
  });

  it('holds only invented sample people and example companies', () => {
    for (const profile of [...sampleMembers, sampleOwnProfile]) {
      expect(profile.displayName).toMatch(/\bSample\b/);
      if (profile.formerEmployer !== undefined) expect(profile.formerEmployer).toMatch(/^Example /);
    }
  });
});

describe('the demo’s routes', () => {
  /** Every route file under a router root, relative to it. */
  const routesIn = (root: string) =>
    readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => file.split(path.sep).join('/'))
      .sort();

  it('are the app’s own, one for one, so the demo shows every screen the app has', () => {
    const app = routesIn(path.join(__dirname, '../../src/app'));
    const demoRoutes = routesIn(path.join(__dirname, '../app'));
    expect(demoRoutes).toEqual(app);
  });
});

describe('the site prefix the demo is built for', () => {
  it.each(['', '/repository', '/preview', '/a/b'])('accepts "%s"', (prefix) => {
    expect(siteBasePathProblem(prefix)).toBeNull();
  });
  it.each(['/', 'repository', '/repository/', '/a b', '/"><script>'])('refuses "%s"', (prefix) => {
    expect(siteBasePathProblem(prefix)).not.toBeNull();
  });
});
