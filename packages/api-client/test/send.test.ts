import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApiClientOptions, SendableRoute } from '../src/send.ts';
import { createSender } from '../src/send.ts';
import type { StubServer } from './stub-server.ts';
import { json, startStubServer } from './stub-server.ts';

// `send` is what every call of the client goes through. These routes stand in
// for the contract's, so each behaviour is shown on its own: a body, a method
// that changes something, a route that needs a session.

interface Note {
  readonly text: string;
}

/** Reads `{ text }` leniently, the way the contract's response schemas do. */
const noteSchema = {
  safeParse(input: unknown): { success: true; data: Note } | { success: false } {
    const text = (input as { text?: unknown } | null)?.text;
    return typeof text === 'string' ? { success: true, data: { text } } : { success: false };
  },
};

/** Accepts any JSON object and keeps none of it: the empty success. */
const emptySchema = {
  safeParse(input: unknown): { success: true; data: Record<string, never> } | { success: false } {
    const isObject = typeof input === 'object' && input !== null && !Array.isArray(input);
    return isObject ? { success: true, data: {} } : { success: false };
  },
};

const readNote = {
  method: 'GET',
  path: '/v1/test/note',
  session: 'not_required',
  success: { schema: noteSchema },
} as const satisfies SendableRoute<Note>;

const writeNote = {
  method: 'POST',
  path: '/v1/test/note',
  session: 'not_required',
  success: { schema: emptySchema },
} as const satisfies SendableRoute<Record<string, never>>;

const readOwnNote = {
  method: 'GET',
  path: '/v1/test/own-note',
  session: 'required',
  success: { schema: noteSchema },
} as const satisfies SendableRoute<Note>;

const removeOwnNote = {
  method: 'DELETE',
  path: '/v1/test/own-note',
  session: 'required',
  success: { schema: emptySchema },
} as const satisfies SendableRoute<Record<string, never>>;

const signInRequired = json(401, {
  code: 'sign_in_required',
  message: 'Sign in to use this route.',
  requestId: 'req_401',
});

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

function senderFor(overrides: Partial<ApiClientOptions> = {}) {
  return createSender({
    baseUrl: server.baseUrl,
    platform: 'android',
    version: '1.4.0',
    ...overrides,
  });
}

describe('a request with a body', () => {
  it('is sent as JSON with the method and path of its route', async () => {
    server.respondWith(json(202, {}));

    const result = await senderFor()(writeNote, { text: 'hello', tags: ['a', 'b'] });

    expect(result).toEqual({ ok: true, data: {} });
    expect(server.requests).toHaveLength(1);
    const [request] = server.requests;
    expect(request).toMatchObject({ method: 'POST', url: '/v1/test/note' });
    expect(request?.headers['content-type']).toBe('application/json');
    expect(JSON.parse(request?.body ?? '')).toEqual({ text: 'hello', tags: ['a', 'b'] });
  });

  it('carries the client identification like every other request', async () => {
    server.respondWith(json(202, {}));

    await senderFor({ platform: 'ios', version: '2.0.0' })(writeNote, { text: 'hello' });

    expect(server.requests[0]?.headers['x-client-platform']).toBe('ios');
    expect(server.requests[0]?.headers['x-client-version']).toBe('2.0.0');
  });

  it('can go with a DELETE request', async () => {
    server.respondWith(json(200, {}));

    const result = await senderFor()(removeOwnNote, { confirm: true });

    expect(result).toEqual({ ok: true, data: {} });
    expect(server.requests[0]).toMatchObject({ method: 'DELETE', url: '/v1/test/own-note' });
    expect(JSON.parse(server.requests[0]?.body ?? '')).toEqual({ confirm: true });
  });

  it('is abandoned after the time limit like any other request', async () => {
    server.respondWith(() => {
      // Hold the request open without answering.
    });

    const result = await senderFor({ timeoutMs: 50 })(writeNote, { text: 'hello' });

    expect(result).toEqual({ ok: false, error: { source: 'client', code: 'timeout' } });
  });

  it('gets the fields of an invalid_request back', async () => {
    const fields = [{ field: 'text', message: 'Required' }];
    server.respondWith(
      json(400, { code: 'invalid_request', message: 'Invalid input', requestId: 'req_1', fields }),
    );

    const result = await senderFor()(writeNote, {});

    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_request', fields } });
  });
});

describe('a request without a body', () => {
  it('sends none, and does not claim to', async () => {
    server.respondWith(json(200, { text: 'kept' }));

    const result = await senderFor()(readNote);

    expect(result).toEqual({ ok: true, data: { text: 'kept' } });
    expect(server.requests[0]).toMatchObject({ method: 'GET', url: '/v1/test/note', body: '' });
    expect(server.requests[0]?.headers).not.toHaveProperty('content-type');
  });

  it('can change something too: a DELETE with nothing to say', async () => {
    server.respondWith(json(200, {}));

    await senderFor()(removeOwnNote);

    expect(server.requests[0]).toMatchObject({ method: 'DELETE', body: '' });
    expect(server.requests[0]?.headers).not.toHaveProperty('content-type');
  });
});

describe('a success', () => {
  it.each([200, 202])('with status %i is read as JSON, even when it is empty', async (status) => {
    server.respondWith(json(status, {}));

    await expect(senderFor()(writeNote, { text: 'hello' })).resolves.toEqual({
      ok: true,
      data: {},
    });
  });

  it('with no body at all is outside the contract: every success carries JSON', async () => {
    server.respondWith((_request, response) => {
      response.writeHead(204);
      response.end();
    });

    await expect(senderFor()(removeOwnNote)).resolves.toEqual({
      ok: false,
      error: { source: 'client', code: 'unexpected_response', status: 204 },
    });
  });
});

describe('on web', () => {
  it('sends the browser credentials with a route that needs a session', async () => {
    server.respondWith(json(200, { text: 'mine' }));
    const { fetch: recording, inits } = recordingFetch();

    const result = await senderFor({ platform: 'web', fetch: recording })(readOwnNote);

    expect(result).toEqual({ ok: true, data: { text: 'mine' } });
    expect(inits).toHaveLength(1);
    expect(inits[0]?.credentials).toBe('include');
  });

  it('sends them with the route that starts a session, so the browser keeps the cookie', async () => {
    server.respondWith(json(200, {}));
    const { fetch: recording, inits } = recordingFetch();

    await senderFor({ platform: 'web', fetch: recording })(writeNote, {}, { startsSession: true });

    expect(inits[0]?.credentials).toBe('include');
  });

  it('sends no credentials with any other route', async () => {
    server.respondWith(json(200, { text: 'kept' }));
    const { fetch: recording, inits } = recordingFetch();
    const send = senderFor({ platform: 'web', fetch: recording });

    await send(readNote);
    server.respondWith(json(202, {}));
    await send(writeNote, { text: 'hello' });

    expect(inits).toHaveLength(2);
    for (const init of inits) expect(init).not.toHaveProperty('credentials');
  });

  it('never asks for a token and never sends an Authorization header', async () => {
    server.respondWith(json(200, { text: 'mine' }));
    const getSessionToken = vi.fn(() => 'token-that-must-not-be-sent');

    await senderFor({ platform: 'web', getSessionToken })(readOwnNote);

    expect(getSessionToken).not.toHaveBeenCalled();
    expect(server.requests[0]?.headers).not.toHaveProperty('authorization');
  });
});

describe.each(['android', 'ios'] as const)('on %s', (platform) => {
  it('sends the token from the provider with a route that needs a session', async () => {
    server.respondWith(json(200, { text: 'mine' }));
    const getSessionToken = vi.fn(() => 'example-session-token');
    const { fetch: recording, inits } = recordingFetch();

    const result = await senderFor({ platform, getSessionToken, fetch: recording })(readOwnNote);

    expect(result).toEqual({ ok: true, data: { text: 'mine' } });
    expect(getSessionToken).toHaveBeenCalledTimes(1);
    expect(server.requests[0]?.headers.authorization).toBe('Bearer example-session-token');
    // The token is what carries the session here, never the browser's credentials.
    expect(inits[0]).not.toHaveProperty('credentials');
  });

  it('waits for a provider that answers later, such as protected device storage', async () => {
    server.respondWith(json(200, {}));
    const getSessionToken = () => Promise.resolve('example-stored-token');

    await senderFor({ platform, getSessionToken })(removeOwnNote);

    expect(server.requests[0]?.headers.authorization).toBe('Bearer example-stored-token');
  });

  it('asks the provider again for every request, so a new token is used at once', async () => {
    server.respondWith(json(200, { text: 'mine' }));
    const tokens = ['example-first-token', 'example-second-token'];
    const send = senderFor({ platform, getSessionToken: () => tokens.shift() });

    await send(readOwnNote);
    await send(readOwnNote);

    expect(server.requests.map((request) => request.headers.authorization)).toEqual([
      'Bearer example-first-token',
      'Bearer example-second-token',
    ]);
  });

  it.each([null, undefined, ''])(
    'sends no Authorization header when the provider has no token (%j)',
    async (nothing) => {
      server.respondWith(signInRequired);

      const result = await senderFor({ platform, getSessionToken: () => nothing })(readOwnNote);

      expect(result.ok).toBe(false);
      expect(server.requests).toHaveLength(1);
      expect(server.requests[0]?.headers).not.toHaveProperty('authorization');
    },
  );

  it('sends no Authorization header when there is no provider', async () => {
    server.respondWith(signInRequired);

    await senderFor({ platform })(readOwnNote);

    expect(server.requests[0]?.headers).not.toHaveProperty('authorization');
  });

  it('keeps the token away from a route that needs no session', async () => {
    server.respondWith(json(200, { text: 'kept' }));
    const getSessionToken = vi.fn(() => 'example-session-token');
    const send = senderFor({ platform, getSessionToken });

    await send(readNote);
    server.respondWith(json(202, {}));
    await send(writeNote, { text: 'hello' }, { startsSession: true });

    expect(getSessionToken).not.toHaveBeenCalled();
    for (const request of server.requests) {
      expect(request.headers).not.toHaveProperty('authorization');
    }
  });

  it('does not disguise a provider that throws as a network failure', async () => {
    const getSessionToken = () => {
      throw new Error('bug in the app');
    };

    await expect(senderFor({ platform, getSessionToken })(readOwnNote)).rejects.toThrow(
      'bug in the app',
    );
    expect(server.requests).toHaveLength(0);
  });
});

describe('an answer of sign_in_required', () => {
  it.each(['web', 'android', 'ios'] as const)('tells the app, on %s', async (platform) => {
    server.respondWith(signInRequired);
    const onSignInRequired = vi.fn();

    const result = await senderFor({ platform, onSignInRequired })(readOwnNote);

    expect(result).toEqual({
      ok: false,
      error: {
        source: 'server',
        code: 'sign_in_required',
        status: 401,
        message: 'Sign in to use this route.',
        requestId: 'req_401',
      },
    });
    expect(onSignInRequired).toHaveBeenCalledTimes(1);
  });

  it('tells the app each time, whichever call was answered that way', async () => {
    server.respondWith(signInRequired);
    const onSignInRequired = vi.fn();
    const send = senderFor({ onSignInRequired });

    await send(readOwnNote);
    await send(removeOwnNote);

    expect(onSignInRequired).toHaveBeenCalledTimes(2);
  });

  it('is not confused with any other answer', async () => {
    const onSignInRequired = vi.fn();
    const onUpdateRequired = vi.fn();
    const send = senderFor({ onSignInRequired, onUpdateRequired });

    server.respondWith(json(200, { text: 'mine' }));
    await send(readOwnNote);
    server.respondWith(json(500, { code: 'internal_error', message: 'Failed', requestId: 'r' }));
    await send(readOwnNote);
    // A status of 401 from something that is not the API says nothing about the session.
    server.respondWith((_request, response) => {
      response.writeHead(401, { 'Content-Type': 'text/html' });
      response.end('<html><body>Unauthorized</body></html>');
    });
    await send(readOwnNote);
    server.respondWith(json(426, { code: 'update_required', message: 'Old', requestId: 'r' }));
    await send(readOwnNote);

    expect(onSignInRequired).not.toHaveBeenCalled();
    expect(onUpdateRequired).toHaveBeenCalledTimes(1);
  });

  it('does not disguise a bug in the app callback as a network failure', async () => {
    server.respondWith(signInRequired);
    const onSignInRequired = () => {
      throw new Error('bug in the app');
    };

    await expect(senderFor({ onSignInRequired })(readOwnNote)).rejects.toThrow('bug in the app');
  });
});
