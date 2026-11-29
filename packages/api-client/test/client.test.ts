import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApiClientOptions } from '../src/index.ts';
import { createApiClient, REQUEST_TIMEOUT_MS } from '../src/index.ts';
import type { StubServer } from './stub-server.ts';
import { json, startStubServer } from './stub-server.ts';

const config = {
  minimumVersions: { android: '1.2.0', ios: '1.3.0' },
  featureFlags: { newHome: true },
};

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
    ...overrides,
  });
}

describe('a successful request', () => {
  it('returns the configuration', async () => {
    server.respondWith(json(200, config));

    await expect(clientFor().getConfig()).resolves.toEqual({ ok: true, data: config });
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]).toMatchObject({ method: 'GET', url: '/v1/config' });
  });

  it('ignores fields and flags this build does not know', async () => {
    server.respondWith(
      json(200, {
        minimumVersions: { ...config.minimumVersions, web: '3.0.0' },
        featureFlags: { ...config.featureFlags, fromTheFuture: true },
        announcement: 'new field',
      }),
    );

    await expect(clientFor().getConfig()).resolves.toEqual({
      ok: true,
      data: {
        minimumVersions: config.minimumVersions,
        featureFlags: { newHome: true, fromTheFuture: true },
      },
    });
  });

  it('accepts a base URL with a trailing slash', async () => {
    server.respondWith(json(200, { status: 'ok' }));

    const result = await clientFor({ baseUrl: `${server.baseUrl}/` }).getHealth();

    expect(result).toEqual({ ok: true, data: { status: 'ok' } });
    expect(server.requests[0]?.url).toBe('/v1/health');
  });
});

describe('client identification', () => {
  it.each([
    ['android', '1.4.0'],
    ['ios', '2.0.0-beta.1'],
    ['web', '0.1.0'],
  ] as const)('sends platform %s and version %s with every request', async (platform, version) => {
    server.respondWith(json(200, config));
    const client = clientFor({ platform, version });

    await client.getConfig();
    server.respondWith(json(200, { status: 'ok' }));
    await client.getHealth();

    expect(server.requests).toHaveLength(2);
    for (const request of server.requests) {
      expect(request.headers['x-client-platform']).toBe(platform);
      expect(request.headers['x-client-version']).toBe(version);
    }
  });

  it('refuses to be created with a version that is not a semantic version', () => {
    expect(() => clientFor({ version: '1.4' })).toThrow();
    expect(() => clientFor({ platform: 'windows' as 'web' })).toThrow();
  });
});

describe('a request that takes too long', () => {
  it('is abandoned with the code timeout when the server never answers', async () => {
    server.respondWith(() => {
      // Hold the request open without answering.
    });
    const started = Date.now();

    const result = await clientFor({ timeoutMs: 50 }).getConfig();

    expect(result).toEqual({ ok: false, error: { source: 'client', code: 'timeout' } });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('is abandoned when the answer starts but never finishes', async () => {
    server.respondWith((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.write('{"minimumVersions":');
    });

    const result = await clientFor({ timeoutMs: 50 }).getConfig();

    expect(result).toEqual({ ok: false, error: { source: 'client', code: 'timeout' } });
  });

  it('uses a fixed limit of ten seconds unless told otherwise', async () => {
    expect(REQUEST_TIMEOUT_MS).toBe(10_000);

    vi.useFakeTimers();
    try {
      const neverAnswers: typeof fetch = (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      let settled = false;
      const pending = clientFor({ fetch: neverAnswers })
        .getConfig()
        .finally(() => {
          settled = true;
        });

      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toEqual({
        ok: false,
        error: { source: 'client', code: 'timeout' },
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a network failure', () => {
  it('resolves with the code network_error when nothing is listening', async () => {
    const client = clientFor();
    await server.close();

    await expect(client.getConfig()).resolves.toEqual({
      ok: false,
      error: { source: 'client', code: 'network_error' },
    });

    // Restart so the shared teardown has something to close.
    server = await startStubServer();
  });

  it('resolves with the code network_error when the connection is cut', async () => {
    server.respondWith((request) => {
      request.socket.destroy();
    });

    await expect(clientFor().getConfig()).resolves.toEqual({
      ok: false,
      error: { source: 'client', code: 'network_error' },
    });
  });
});

describe('an error response', () => {
  it('turns update_required into its typed code and tells the app', async () => {
    server.respondWith(
      json(426, {
        code: 'update_required',
        message: 'This app version is no longer supported.',
        requestId: 'req_123',
      }),
    );
    const onUpdateRequired = vi.fn();

    const result = await clientFor({ onUpdateRequired }).getConfig();

    expect(result).toEqual({
      ok: false,
      error: {
        source: 'server',
        code: 'update_required',
        status: 426,
        message: 'This app version is no longer supported.',
        requestId: 'req_123',
      },
    });
    expect(onUpdateRequired).toHaveBeenCalledTimes(1);
  });

  it('tells the app about update_required from any call', async () => {
    server.respondWith(json(426, { code: 'update_required', message: 'Old', requestId: 'r' }));
    const onUpdateRequired = vi.fn();
    const client = clientFor({ onUpdateRequired });

    await client.getHealth();
    await client.getConfig();

    expect(onUpdateRequired).toHaveBeenCalledTimes(2);
  });

  it.each([
    [400, 'client_identification_required'],
    [404, 'not_found'],
    [500, 'internal_error'],
    [503, 'not_ready'],
  ] as const)('turns a %i response into the code %s', async (status, code) => {
    server.respondWith(json(status, { code, message: 'Developer text', requestId: 'req_9' }));
    const onUpdateRequired = vi.fn();

    const result = await clientFor({ onUpdateRequired }).getConfig();

    expect(result).toEqual({
      ok: false,
      error: { source: 'server', code, status, message: 'Developer text', requestId: 'req_9' },
    });
    expect(onUpdateRequired).not.toHaveBeenCalled();
  });

  it('passes on the invalid fields of an invalid_request', async () => {
    const fields = [{ field: 'name', message: 'Required' }];
    server.respondWith(
      json(400, { code: 'invalid_request', message: 'Invalid input', requestId: 'req_4', fields }),
    );

    const result = await clientFor().getConfig();

    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_request', fields } });
  });
});

describe('an answer outside the contract', () => {
  it('reports an error code this build does not know as unexpected_response', async () => {
    server.respondWith(
      json(403, { code: 'account_suspended', message: 'Added later', requestId: 'req_5' }),
    );

    await expect(clientFor().getConfig()).resolves.toEqual({
      ok: false,
      error: { source: 'client', code: 'unexpected_response', status: 403 },
    });
  });

  it('reports a response that is not JSON, such as a proxy error page', async () => {
    server.respondWith((_request, response) => {
      response.writeHead(502, { 'Content-Type': 'text/html' });
      response.end('<html><body>Bad gateway</body></html>');
    });

    await expect(clientFor().getConfig()).resolves.toEqual({
      ok: false,
      error: { source: 'client', code: 'unexpected_response', status: 502 },
    });
  });

  it('reports a success whose body does not match the contract', async () => {
    server.respondWith(json(200, { minimumVersions: { android: 'soon' } }));

    await expect(clientFor().getConfig()).resolves.toEqual({
      ok: false,
      error: { source: 'client', code: 'unexpected_response', status: 200 },
    });
  });

  it('does not disguise a bug in the app callback as a network failure', async () => {
    server.respondWith(json(426, { code: 'update_required', message: 'Old', requestId: 'r' }));
    const onUpdateRequired = () => {
      throw new Error('bug in the app');
    };

    await expect(clientFor({ onUpdateRequired }).getConfig()).rejects.toThrow('bug in the app');
  });
});
