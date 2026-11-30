import type { AccountResponse } from '@app/contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApiClient, ApiClientOptions, ApiResult } from '../src/index.ts';
import { createApiClient } from '../src/index.ts';
import type { StubServer } from './stub-server.ts';
import { json, startStubServer } from './stub-server.ts';

// The calls for signing in, the session and the account, each against a
// stubbed server. Nothing here belongs to a real person or was ever issued.

const account: AccountResponse = {
  email: 'asha@example.com',
  joinedAt: '2026-12-01T09:30:00.000Z',
  agreements: {
    age18OrOver: { version: '2026-12-01', acceptedAt: '2026-12-01T09:30:00.000Z' },
    emailUse: { version: '2026-12-01', acceptedAt: '2026-12-01T09:30:00.000Z' },
    terms: { version: '2026-12-01', acceptedAt: '2026-12-01T09:30:00.000Z' },
  },
};

const agreements = { age18OrOver: '2026-12-01', emailUse: '2026-12-01', terms: '2026-12-01' };
const signUp = { invitationCode: 'example-invitation-code', agreements };

function errorBody(code: string, extra: Record<string, unknown> = {}) {
  return { code, message: `Developer text for ${code}`, requestId: 'req_7', ...extra };
}

let server: StubServer;

beforeEach(async () => {
  server = await startStubServer();
});

afterEach(async () => {
  await server.close();
});

/** A real `fetch` to the stub server that also records how each request was made. */
function recordingFetch() {
  const inits: RequestInit[] = [];
  const recording: typeof fetch = (input, init) => {
    inits.push(init ?? {});
    return fetch(input, init);
  };
  return { fetch: recording, inits };
}

function clientFor(overrides: Partial<ApiClientOptions> = {}) {
  return createApiClient({
    baseUrl: server.baseUrl,
    platform: 'android',
    version: '1.4.0',
    ...overrides,
  });
}

/** The one request the server received, with its body parsed. */
function received() {
  expect(server.requests).toHaveLength(1);
  const [request] = server.requests;
  return {
    method: request?.method,
    url: request?.url,
    headers: request?.headers ?? {},
    body: request?.body === '' ? undefined : (JSON.parse(request?.body ?? 'null') as unknown),
  };
}

describe('checkInvitation', () => {
  it('posts the invitation code and succeeds when the invitation can be used', async () => {
    server.respondWith(json(200, {}));

    const result = await clientFor().checkInvitation({ invitationCode: 'example-invitation-code' });

    expect(result).toEqual({ ok: true, data: {} });
    expect(received()).toMatchObject({
      method: 'POST',
      url: '/v1/invitations/check',
      body: { invitationCode: 'example-invitation-code' },
    });
  });

  it('fails with invitation_not_valid, whatever the reason', async () => {
    server.respondWith(json(400, errorBody('invitation_not_valid')));

    const result = await clientFor().checkInvitation({ invitationCode: 'used-or-expired' });

    expect(result).toMatchObject({
      ok: false,
      error: { source: 'server', code: 'invitation_not_valid', status: 400 },
    });
  });

  it('fails with too_many_requests and the time to wait', async () => {
    server.respondWith(json(429, errorBody('too_many_requests', { retryAfterSeconds: 900 })));

    const result = await clientFor().checkInvitation({ invitationCode: 'example-invitation-code' });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'too_many_requests', status: 429, retryAfterSeconds: 900 },
    });
  });
});

describe('requestSignInCode', () => {
  it('posts the address alone to sign in, and succeeds on 202 with an empty body', async () => {
    server.respondWith(json(202, {}));

    const result = await clientFor().requestSignInCode({ email: 'asha@example.com' });

    expect(result).toEqual({ ok: true, data: {} });
    expect(received()).toMatchObject({
      method: 'POST',
      url: '/v1/sign-in/codes',
      body: { email: 'asha@example.com' },
    });
  });

  it('posts the invitation and the three agreements to create an account', async () => {
    server.respondWith(json(202, {}));

    await clientFor().requestSignInCode({ email: 'asha@example.com', signUp });

    expect(received().body).toEqual({ email: 'asha@example.com', signUp });
  });

  it('needs no session: no credentials on web and no token on Android or iOS', async () => {
    server.respondWith(json(202, {}));
    const { fetch: recording, inits } = recordingFetch();
    const getSessionToken = vi.fn(() => 'example-session-token');

    await clientFor({ platform: 'web', fetch: recording }).requestSignInCode({
      email: 'asha@example.com',
    });
    await clientFor({ platform: 'ios', getSessionToken }).requestSignInCode({
      email: 'asha@example.com',
    });

    expect(inits[0]).not.toHaveProperty('credentials');
    expect(getSessionToken).not.toHaveBeenCalled();
    for (const request of server.requests) {
      expect(request.headers).not.toHaveProperty('authorization');
    }
  });

  it('fails with too_many_requests and the time to wait', async () => {
    server.respondWith(json(429, errorBody('too_many_requests', { retryAfterSeconds: 1800 })));

    const result = await clientFor().requestSignInCode({ email: 'asha@example.com' });

    expect(result).toEqual({
      ok: false,
      error: {
        source: 'server',
        code: 'too_many_requests',
        status: 429,
        message: 'Developer text for too_many_requests',
        requestId: 'req_7',
        retryAfterSeconds: 1800,
      },
    });
  });

  it('still reads too_many_requests when the time to wait is missing', async () => {
    server.respondWith(json(429, errorBody('too_many_requests')));

    const result = await clientFor().requestSignInCode({ email: 'asha@example.com' });

    expect(result).toMatchObject({ ok: false, error: { code: 'too_many_requests' } });
    expect(result.ok ? {} : result.error).not.toHaveProperty('retryAfterSeconds');
  });

  it('passes on the fields of an invalid_request, such as out-of-date agreements', async () => {
    const fields = [{ field: 'signUp.agreements.terms', message: 'Not the current version.' }];
    server.respondWith(json(400, errorBody('invalid_request', { fields })));

    const result = await clientFor().requestSignInCode({ email: 'asha@example.com', signUp });

    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_request', fields } });
  });
});

describe('verifySignInCode', () => {
  it('posts the address and the code', async () => {
    server.respondWith(json(200, { account }));

    await clientFor({ platform: 'web' }).verifySignInCode({
      email: 'asha@example.com',
      code: '012345',
    });

    expect(received()).toMatchObject({
      method: 'POST',
      url: '/v1/sign-in/sessions',
      body: { email: 'asha@example.com', code: '012345' },
    });
  });

  it('on web is sent with credentials, so the browser keeps the session cookie, and returns no token', async () => {
    server.respondWith(json(200, { account }));
    const { fetch: recording, inits } = recordingFetch();

    const result = await clientFor({ platform: 'web', fetch: recording }).verifySignInCode({
      email: 'asha@example.com',
      code: '012345',
    });

    expect(result).toEqual({ ok: true, data: { account } });
    expect(result.ok && result.data).not.toHaveProperty('sessionToken');
    expect(inits[0]?.credentials).toBe('include');
  });

  it.each(['android', 'ios'] as const)(
    'on %s returns the session token for the app to store, without credentials',
    async (platform) => {
      server.respondWith(json(200, { account, sessionToken: 'example-session-token' }));
      const { fetch: recording, inits } = recordingFetch();
      const getSessionToken = vi.fn(() => 'an-older-token');

      const result = await clientFor({
        platform,
        fetch: recording,
        getSessionToken,
      }).verifySignInCode({ email: 'asha@example.com', code: '012345' });

      expect(result).toEqual({
        ok: true,
        data: { account, sessionToken: 'example-session-token' },
      });
      expect(inits[0]).not.toHaveProperty('credentials');
      // Signing in needs no session, so no earlier token goes with it.
      expect(getSessionToken).not.toHaveBeenCalled();
      expect(received().headers).not.toHaveProperty('authorization');
    },
  );

  it('fails with code_not_accepted, whatever was wrong with the code', async () => {
    server.respondWith(json(400, errorBody('code_not_accepted')));
    const onSignInRequired = vi.fn();

    const result = await clientFor({ onSignInRequired }).verifySignInCode({
      email: 'asha@example.com',
      code: '999999',
    });

    expect(result).toEqual({
      ok: false,
      error: {
        source: 'server',
        code: 'code_not_accepted',
        status: 400,
        message: 'Developer text for code_not_accepted',
        requestId: 'req_7',
      },
    });
    expect(onSignInRequired).not.toHaveBeenCalled();
  });

  it('fails with invitation_not_valid when the invitation was taken in the meantime', async () => {
    server.respondWith(json(400, errorBody('invitation_not_valid')));

    const result = await clientFor().verifySignInCode({
      email: 'asha@example.com',
      code: '012345',
    });

    expect(result).toMatchObject({ ok: false, error: { code: 'invitation_not_valid' } });
  });

  it('fails with too_many_requests and the time to wait', async () => {
    server.respondWith(json(429, errorBody('too_many_requests', { retryAfterSeconds: 60 })));

    const result = await clientFor().verifySignInCode({
      email: 'asha@example.com',
      code: '012345',
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'too_many_requests', retryAfterSeconds: 60 },
    });
  });

  it('reports an answer without the account as unexpected_response', async () => {
    server.respondWith(json(200, { sessionToken: 'example-session-token' }));

    const result = await clientFor().verifySignInCode({
      email: 'asha@example.com',
      code: '012345',
    });

    expect(result).toEqual({
      ok: false,
      error: { source: 'client', code: 'unexpected_response', status: 200 },
    });
  });
});

// The four calls that act for a signed-in person.
const sessionCalls: Array<
  [
    name: string,
    method: string,
    path: string,
    body: unknown,
    success: [status: number, body: unknown],
    call: (client: ApiClient) => Promise<ApiResult<unknown>>,
  ]
> = [
  ['getAccount', 'GET', '/v1/account', undefined, [200, account], (client) => client.getAccount()],
  [
    'signOut',
    'DELETE',
    '/v1/sign-in/sessions/current',
    undefined,
    [200, {}],
    (client) => client.signOut(),
  ],
  [
    'requestAccountDeletionCode',
    'POST',
    '/v1/account/deletion-codes',
    undefined,
    [202, {}],
    (client) => client.requestAccountDeletionCode(),
  ],
  [
    'deleteAccount',
    'DELETE',
    '/v1/account',
    { code: '654321' },
    [200, {}],
    (client) => client.deleteAccount({ code: '654321' }),
  ],
];

describe.each(sessionCalls)('%s', (_name, method, path, body, [status, answer], call) => {
  it(`sends ${method} ${path} and returns the answer`, async () => {
    server.respondWith(json(status, answer));

    const result = await call(clientFor({ getSessionToken: () => 'example-session-token' }));

    expect(result).toEqual({ ok: true, data: answer });
    const request = received();
    expect(request).toMatchObject({ method, url: path });
    expect(request.body).toEqual(body);
    if (body === undefined) expect(request.headers).not.toHaveProperty('content-type');
  });

  it('on web is sent with the browser credentials and no Authorization header', async () => {
    server.respondWith(json(status, answer));
    const { fetch: recording, inits } = recordingFetch();
    const getSessionToken = vi.fn(() => 'token-that-must-not-be-sent');

    await call(clientFor({ platform: 'web', fetch: recording, getSessionToken }));

    expect(inits[0]?.credentials).toBe('include');
    expect(getSessionToken).not.toHaveBeenCalled();
    expect(received().headers).not.toHaveProperty('authorization');
  });

  it.each(['android', 'ios'] as const)(
    'on %s is sent with the token from the provider',
    async (platform) => {
      server.respondWith(json(status, answer));
      const getSessionToken = () => Promise.resolve('example-session-token');

      await call(clientFor({ platform, getSessionToken }));

      expect(received().headers.authorization).toBe('Bearer example-session-token');
    },
  );

  it('fails with sign_in_required and tells the app when there is no valid session', async () => {
    server.respondWith(json(401, errorBody('sign_in_required')));
    const onSignInRequired = vi.fn();
    const onUpdateRequired = vi.fn();

    const result = await call(clientFor({ onSignInRequired, onUpdateRequired }));

    expect(result).toEqual({
      ok: false,
      error: {
        source: 'server',
        code: 'sign_in_required',
        status: 401,
        message: 'Developer text for sign_in_required',
        requestId: 'req_7',
      },
    });
    expect(onSignInRequired).toHaveBeenCalledTimes(1);
    expect(onUpdateRequired).not.toHaveBeenCalled();
  });

  it('resolves with a failure, and does not throw, when the service cannot be reached', async () => {
    const client = clientFor();
    await server.close();

    await expect(call(client)).resolves.toEqual({
      ok: false,
      error: { source: 'client', code: 'network_error' },
    });

    // Restart so the shared teardown has something to close.
    server = await startStubServer();
  });
});

describe('getAccount', () => {
  it('ignores what a newer server adds to the account', async () => {
    server.respondWith(json(200, { ...account, displayName: 'Asha' }));

    await expect(clientFor().getAccount()).resolves.toEqual({ ok: true, data: account });
  });

  it('reports an account that lacks an agreement as unexpected_response', async () => {
    const { terms: _left, ...incomplete } = account.agreements;
    server.respondWith(json(200, { ...account, agreements: incomplete }));

    await expect(clientFor().getAccount()).resolves.toEqual({
      ok: false,
      error: { source: 'client', code: 'unexpected_response', status: 200 },
    });
  });
});

describe('requestAccountDeletionCode', () => {
  it('fails with too_many_requests and the time to wait', async () => {
    server.respondWith(json(429, errorBody('too_many_requests', { retryAfterSeconds: 3600 })));

    const result = await clientFor().requestAccountDeletionCode();

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'too_many_requests', retryAfterSeconds: 3600 },
    });
  });
});

describe('deleteAccount', () => {
  it('fails with code_not_accepted for a wrong code, without signing the person out', async () => {
    server.respondWith(json(400, errorBody('code_not_accepted')));
    const onSignInRequired = vi.fn();

    const result = await clientFor({ onSignInRequired }).deleteAccount({ code: '000000' });

    expect(result).toMatchObject({
      ok: false,
      error: { source: 'server', code: 'code_not_accepted', status: 400 },
    });
    expect(onSignInRequired).not.toHaveBeenCalled();
  });
});

describe('getConfig', () => {
  const config = { minimumVersions: { android: '1.2.0', ios: '1.3.0' }, featureFlags: {} };
  const documents = {
    terms: { version: '2026-12-01', url: 'https://www.example.com/terms' },
    privacyNotice: { version: '2026-12-01', url: 'https://www.example.com/privacy' },
    ageDeclaration: { version: '1' },
  };

  it('returns the documents to show at sign-up when the server sends them', async () => {
    server.respondWith(json(200, { ...config, documents }));

    await expect(clientFor().getConfig()).resolves.toEqual({
      ok: true,
      data: { ...config, documents },
    });
  });

  it('still reads a configuration without them', async () => {
    server.respondWith(json(200, config));

    const result = await clientFor().getConfig();

    expect(result).toEqual({ ok: true, data: config });
    expect(result.ok && result.data.documents).toBeUndefined();
  });

  it('needs no session: no credentials on web', async () => {
    server.respondWith(json(200, config));
    const { fetch: recording, inits } = recordingFetch();

    await clientFor({ platform: 'web', fetch: recording }).getConfig();

    expect(inits[0]).not.toHaveProperty('credentials');
  });
});
