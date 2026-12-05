import { readdirSync } from 'node:fs';
import path from 'node:path';

import { SIGN_IN_CODE_LENGTH } from '@app/contract';

import { createDemoApi, DEMO_STORAGE_KEY } from '../fakeApi';
import type { DemoStorage } from '../fakeApi';
import {
  DEMO_API_BASE_URL,
  DEMO_CODE,
  DEMO_DOCUMENT_VERSIONS,
  DEMO_INVITATION_CODE,
  DEMO_USED_INVITATION_CODE,
  siteBasePathProblem,
} from '../settings';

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

function demo(storage: DemoStorage | null = null) {
  const api = createDemoApi({
    documentsBaseUrl: 'https://host.example/site',
    storage,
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
