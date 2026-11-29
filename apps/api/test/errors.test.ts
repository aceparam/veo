import type { ErrorResponse } from '@app/contract';
import { apiPaths, errorResponseSchema, REQUEST_ID_HEADER } from '@app/contract';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  InvalidRequestError,
  parseInput,
  readJsonBody,
  REQUEST_BODY_LIMIT_BYTES,
} from '../src/modules/errors/index.ts';
import type { TestApp } from './support/app.ts';
import { createTestApp, webClient } from './support/app.ts';

/** Checks the standard shape exactly: the contract's fields and nothing more. */
async function errorBody(response: Response): Promise<ErrorResponse> {
  expect(response.headers.get('content-type')).toContain('application/json');
  const json: unknown = await response.json();
  const body = errorResponseSchema.parse(json);
  expect(json).toEqual(body);
  expect(body.requestId).toBe(response.headers.get(REQUEST_ID_HEADER));
  expect(body.message).not.toBe('');
  return body;
}

describe('unknown route', () => {
  it.each([
    '/v1/nothing-here',
    '/v1',
    '/v1/health/',
    '/v1/config/extra',
    '/v2/health',
    '/health',
    '/',
  ])('answers %s with 404 not_found in the standard shape', async (path) => {
    const response = await createTestApp().app.request(path, { headers: webClient });
    expect(response.status).toBe(404);
    expect((await errorBody(response)).code).toBe('not_found');
  });

  it('answers a defined path with another method the same way', async () => {
    const response = await createTestApp().app.request(apiPaths.config, {
      method: 'POST',
      headers: webClient,
    });
    expect(response.status).toBe(404);
    expect((await errorBody(response)).code).toBe('not_found');
  });

  it('does not repeat the requested path in the body', async () => {
    const response = await createTestApp().app.request('/v1/<script>alert(1)</script>', {
      headers: webClient,
    });
    expect(await response.text()).not.toContain('script');
  });
});

// No released route takes input yet, so validation is exercised through a
// route that exists only here. It uses the same helper and passes through the
// same steps as any future route.
const signUpSchema = z.strictObject({
  displayName: z.string().min(1),
  age: z.number().int(),
  contact: z.strictObject({ channel: z.enum(['sms', 'email']) }),
});

function withInputRoute(): TestApp {
  return createTestApp({
    extraRoutes: (app) =>
      app.post('/v1/test/input', async (c) => {
        const input = parseInput(signUpSchema, await c.req.json());
        return c.json(input);
      }),
  });
}

function send(testApp: TestApp, input: unknown) {
  return testApp.app.request('/v1/test/input', {
    method: 'POST',
    headers: { ...webClient, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

describe('invalid input', () => {
  it('serves input that is valid', async () => {
    const input = { displayName: 'Asha', age: 52, contact: { channel: 'sms' } };
    const response = await send(withInputRoute(), input);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(input);
  });

  it('answers 400 invalid_request with a list naming each invalid field', async () => {
    const response = await send(withInputRoute(), {
      displayName: '',
      age: 'fifty',
      contact: { channel: 'pigeon' },
    });

    expect(response.status).toBe(400);
    const body = await errorBody(response);
    expect(body.code).toBe('invalid_request');
    expect(body.fields?.map(({ field }) => field).sort()).toEqual([
      'age',
      'contact.channel',
      'displayName',
    ]);
    for (const field of body.fields ?? []) expect(field.message).not.toBe('');
  });

  it('names a missing field', async () => {
    const response = await send(withInputRoute(), { displayName: 'Asha', age: 52 });
    expect(response.status).toBe(400);
    expect((await errorBody(response)).fields?.map(({ field }) => field)).toEqual(['contact']);
  });

  it('parses requests strictly: an unknown field is invalid, at any depth', async () => {
    const response = await send(withInputRoute(), {
      displayName: 'Asha',
      age: 52,
      nickname: 'A',
      contact: { channel: 'sms', verified: true },
    });

    expect(response.status).toBe(400);
    const body = await errorBody(response);
    expect(body.fields?.map(({ field }) => field).sort()).toEqual(['contact.verified', 'nickname']);
  });

  it('does not repeat rejected values in the response', async () => {
    const response = await send(withInputRoute(), {
      displayName: 'Asha',
      age: 'private-value-123',
      contact: { channel: 'sms' },
    });
    expect(await response.text()).not.toContain('private-value-123');
  });

  it('reports input that is not an object at all', () => {
    expect(() => parseInput(signUpSchema, 'text')).toThrow(InvalidRequestError);
    try {
      parseInput(signUpSchema, 'text');
    } catch (error) {
      expect((error as InvalidRequestError).fields).toEqual([
        { field: '(request)', message: expect.any(String) as unknown },
      ]);
    }
  });
});

describe('the body of a request', () => {
  function withBodyRoute(): TestApp {
    return createTestApp({
      extraRoutes: (app) =>
        app.post('/v1/test/body', async (c) => {
          const body = await readJsonBody(c);
          return c.json({ read: body !== undefined, input: parseInput(signUpSchema, body) });
        }),
    });
  }
  const valid = { displayName: 'Asha', age: 52, contact: { channel: 'sms' } };
  const headers = { ...webClient, 'Content-Type': 'application/json' };

  it('is read as JSON when it is no larger than 16 KB', async () => {
    const response = await withBodyRoute().app.request('/v1/test/body', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...valid, displayName: 'a'.repeat(REQUEST_BODY_LIMIT_BYTES - 200) }),
    });
    expect(response.status).toBe(200);
  });

  it.each([
    ['is not JSON', '{"displayName": '],
    ['is empty', ''],
    ['is JSON that is not an object', '"text"'],
  ])('is refused as invalid_request when it %s', async (_name, body) => {
    const response = await withBodyRoute().app.request('/v1/test/body', {
      method: 'POST',
      headers,
      body,
    });
    expect(response.status).toBe(400);
    expect((await errorBody(response)).code).toBe('invalid_request');
  });

  it('is refused as invalid_request, unread, when it says it is larger than the limit', async () => {
    let pulled = 0;
    const neverRead = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new TextEncoder().encode('x'.repeat(1024)));
      },
    });
    const response = await withBodyRoute().app.request('/v1/test/body', {
      method: 'POST',
      headers: { ...headers, 'Content-Length': String(REQUEST_BODY_LIMIT_BYTES + 1) },
      body: neverRead,
      duplex: 'half',
    } as RequestInit);

    expect(response.status).toBe(400);
    expect((await errorBody(response)).code).toBe('invalid_request');
    // The stream fills its own small buffer when it is created; nothing more was taken from it.
    expect(pulled).toBeLessThanOrEqual(1);
  });

  it('is abandoned once it has grown past the limit, when it does not say how large it is', async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1024;
        controller.enqueue(new TextEncoder().encode('x'.repeat(1024)));
      },
    });
    const response = await withBodyRoute().app.request('/v1/test/body', {
      method: 'POST',
      headers,
      body: endless,
      duplex: 'half',
    } as RequestInit);

    expect(response.status).toBe(400);
    expect((await errorBody(response)).code).toBe('invalid_request');
    // It never ends, and still the request was answered, having read little more than the limit.
    expect(sent).toBeLessThanOrEqual(REQUEST_BODY_LIMIT_BYTES + 4096);
  });

  it('is refused the same way on a real route, without being stored or logged', async () => {
    const testApp = createTestApp();
    const response = await testApp.app.request(apiPaths.requestSignInCode, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: 'asha@example.com', padding: 'p'.repeat(64 * 1024) }),
    });
    expect(response.status).toBe(400);
    expect((await errorBody(response)).code).toBe('invalid_request');
    expect(testApp.logLines.join('\n')).not.toContain('asha');
  });
});

describe('unexpected failure', () => {
  const INTERNAL_DETAIL = 'select * from members where phone = 5550100';

  class DatabaseFailure extends Error {
    readonly query = INTERNAL_DETAIL;
    constructor() {
      super(`Failed query: ${INTERNAL_DETAIL}`);
      this.name = 'DatabaseFailure';
    }
  }

  function withFailingRoutes(): TestApp {
    return createTestApp({
      extraRoutes: (app) => {
        app.get('/v1/test/throws', () => {
          throw new DatabaseFailure();
        });
        app.get('/v1/test/rejects', async () => {
          await Promise.reject(new DatabaseFailure());
          return new Response();
        });
        app.get('/v1/test/throws-text', () => {
          // eslint-disable-next-line @typescript-eslint/only-throw-error -- code that throws a non-error must still be handled
          throw INTERNAL_DETAIL;
        });
      },
    });
  }

  it.each(['/v1/test/throws', '/v1/test/rejects', '/v1/test/throws-text'])(
    'answers %s with 500 internal_error and no stack trace or internal detail',
    async (path) => {
      const response = await withFailingRoutes().app.request(path, { headers: webClient });

      expect(response.status).toBe(500);
      const text = await response.clone().text();
      const body = await errorBody(response);
      expect(body.code).toBe('internal_error');
      expect(Object.keys(body).sort()).toEqual(['code', 'message', 'requestId']);

      expect(text).not.toContain(INTERNAL_DETAIL);
      expect(text).not.toContain('Failed query');
      expect(text).not.toContain('DatabaseFailure');
      expect(text).not.toMatch(/\bat\s.+:\d+:\d+/);
      expect(text).not.toContain('.ts');
      expect(text).not.toContain('node_modules');
    },
  );

  it('writes the cause to the log under the same request identifier', async () => {
    const { app, logEntries } = withFailingRoutes();
    const response = await app.request('/v1/test/throws', { headers: webClient });

    const failure = logEntries().find((entry) => entry.event === 'unhandled_error');
    expect(failure).toMatchObject({
      level: 'error',
      requestId: response.headers.get(REQUEST_ID_HEADER),
      errorName: 'DatabaseFailure',
    });
    expect(String(failure?.stack)).toContain('errors.test.ts');
  });

  it('keeps serving after a failure', async () => {
    const { app } = withFailingRoutes();
    await app.request('/v1/test/throws', { headers: webClient });
    expect((await app.request(apiPaths.health)).status).toBe(200);
  });
});
