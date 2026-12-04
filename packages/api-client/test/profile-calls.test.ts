import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ApiClientOptions } from '../src/index.ts';
import { createApiClient } from '../src/index.ts';
import type { StubServer } from './stub-server.ts';
import { json, startStubServer } from './stub-server.ts';

// The profile calls of add-member-profiles, each against a stubbed server.
// The names are made up.

let server: StubServer;

beforeEach(async () => {
  server = await startStubServer();
});

afterEach(async () => {
  await server.close();
});

function clientFor(overrides: Partial<ApiClientOptions> = {}) {
  return createApiClient({
    baseUrl: server.baseUrl,
    platform: 'android',
    version: '1.4.0',
    getSessionToken: () => 'example-session-token',
    ...overrides,
  });
}

function only() {
  expect(server.requests).toHaveLength(1);
  const [request] = server.requests;
  return {
    method: request?.method,
    url: request?.url,
    authorization: request?.headers.authorization,
    body: request?.body === '' ? undefined : (JSON.parse(request?.body ?? 'null') as unknown),
  };
}

const profile = { id: '4f1c2b9e-0000-4000-8000-000000000001', displayName: 'Asha Rao' };

describe('the profile calls', () => {
  it('getProfile reads the own profile, with the session', async () => {
    server.respondWith(json(200, { profile: null }));
    expect(await clientFor().getProfile()).toEqual({ ok: true, data: { profile: null } });
    expect(only()).toMatchObject({
      method: 'GET',
      url: '/v1/profile',
      authorization: 'Bearer example-session-token',
    });
  });

  it('saveProfile puts the fields, and reads the stored profile leniently', async () => {
    server.respondWith(json(200, { ...profile, memberId: 'never-shown', createdAt: 'x' }));
    const result = await clientFor().saveProfile({
      displayName: 'Asha Rao',
      role: null,
      agreement: { terms: 't1', privacyNotice: 'p1' },
    });
    expect(result).toEqual({ ok: true, data: profile });
    expect(only()).toMatchObject({
      method: 'PUT',
      url: '/v1/profile',
      body: {
        displayName: 'Asha Rao',
        role: null,
        agreement: { terms: 't1', privacyNotice: 'p1' },
      },
    });
  });

  it('deleteProfile deletes', async () => {
    server.respondWith(json(200, {}));
    expect(await clientFor().deleteProfile()).toEqual({ ok: true, data: {} });
    expect(only()).toMatchObject({ method: 'DELETE', url: '/v1/profile' });
  });

  it('getMembers lists, and passes on not_available', async () => {
    server.respondWith(json(404, { code: 'not_available', message: 'Off.', requestId: 'req_1' }));
    const result = await clientFor().getMembers();
    expect(result).toMatchObject({ ok: false, error: { source: 'server', code: 'not_available' } });
    expect(only()).toMatchObject({ method: 'GET', url: '/v1/members' });
  });

  it('getMember puts the profile id in the path, encoded', async () => {
    server.respondWith(json(200, profile));
    expect(await clientFor().getMember(profile.id)).toEqual({ ok: true, data: profile });
    expect(only().url).toBe(`/v1/members/${profile.id}`);
  });

  it('getMember cannot be led to another path by the id it is given', async () => {
    server.respondWith(json(404, { code: 'not_found', message: 'No.', requestId: 'req_2' }));
    await clientFor().getMember('../account?x=1#frag');
    expect(only().url).toBe('/v1/members/%2E%2E%2Faccount%3Fx%3D1%23frag');
  });

  it('getMember sends nothing for an id that is ".", ".." or empty, which no encoding keeps on its path', async () => {
    for (const id of ['.', '..', '']) {
      await expect(clientFor().getMember(id), id).rejects.toThrow('profileId');
    }
    expect(server.requests).toHaveLength(0);
  });

  it('sends the cookie on web, and no Authorization header', async () => {
    const inits: RequestInit[] = [];
    const recording: typeof fetch = (input, init) => {
      inits.push(init ?? {});
      return fetch(input, init);
    };
    server.respondWith(json(200, { members: [] }));
    await clientFor({ platform: 'web', fetch: recording }).getMembers();
    expect(inits[0]?.credentials).toBe('include');
    expect(only().authorization).toBeUndefined();
  });
});
