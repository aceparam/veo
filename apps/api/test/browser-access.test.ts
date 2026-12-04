import {
  apiPaths,
  CLIENT_PLATFORM_HEADER,
  CLIENT_VERSION_HEADER,
  REQUEST_ID_HEADER,
} from '@app/contract';
import { describe, expect, it } from 'vitest';

import { ALLOWED_REQUEST_HEADERS } from '../src/modules/browser-access/index.ts';
import type { TestApp } from './support/app.ts';
import {
  createTestApp,
  identifiedAs,
  MEMBER_ORIGIN,
  SITE_ORIGIN,
  webClient,
} from './support/app.ts';

const ALLOW_ORIGIN = 'Access-Control-Allow-Origin';

function list(value: string | null): string[] {
  return (value ?? '').split(',').map((item) => item.trim().toLowerCase());
}

function preflight(testApp: TestApp, origin: string, path: string = apiPaths.config) {
  return testApp.app.request(path, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'x-client-platform,x-client-version',
    },
  });
}

describe('a configured origin', () => {
  it.each([MEMBER_ORIGIN, SITE_ORIGIN])('%s is permitted to read the response', async (origin) => {
    const response = await createTestApp().app.request(apiPaths.config, {
      headers: { ...webClient, Origin: origin },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get(ALLOW_ORIGIN)).toBe(origin);
  });

  it('may read X-Request-Id', async () => {
    const response = await createTestApp().app.request(apiPaths.config, {
      headers: { ...webClient, Origin: MEMBER_ORIGIN },
    });
    expect(list(response.headers.get('Access-Control-Expose-Headers'))).toContain(
      REQUEST_ID_HEADER.toLowerCase(),
    );
  });

  it('may send the client identification headers, as the preflight answer says', async () => {
    const response = await preflight(createTestApp(), MEMBER_ORIGIN);

    expect(response.status).toBe(204);
    expect(response.headers.get(ALLOW_ORIGIN)).toBe(MEMBER_ORIGIN);
    expect(list(response.headers.get('Access-Control-Allow-Headers'))).toEqual(
      expect.arrayContaining([
        CLIENT_PLATFORM_HEADER.toLowerCase(),
        CLIENT_VERSION_HEADER.toLowerCase(),
      ]),
    );
    expect(list(response.headers.get('Access-Control-Allow-Methods'))).toContain('get');
  });

  it('gets its preflight answered although a preflight carries no identification', async () => {
    const response = await preflight(createTestApp(), MEMBER_ORIGIN, '/v1/some/future/route');
    expect(response.status).toBe(204);
  });

  it.each([
    ['a refused request', 400, apiPaths.config, {}],
    ['an outdated app', 426, '/v1/anything', identifiedAs('android', '1.0.0')],
    ['an unknown route', 404, '/v1/nothing-here', webClient],
    ['an unexpected failure', 500, '/v1/test/failure', webClient],
  ])('may read the error of %s (status %i)', async (_name, status, path, headers) => {
    const testApp = createTestApp({
      extraRoutes: (app) =>
        app.get('/v1/test/failure', () => {
          throw new Error('forced failure');
        }),
    });
    const response = await testApp.app.request(path, {
      headers: { ...headers, Origin: MEMBER_ORIGIN },
    });
    expect(response.status).toBe(status);
    expect(response.headers.get(ALLOW_ORIGIN)).toBe(MEMBER_ORIGIN);
    expect(list(response.headers.get('Access-Control-Expose-Headers'))).toContain(
      REQUEST_ID_HEADER.toLowerCase(),
    );
  });

  it.each(['POST', 'DELETE'])(
    'may send %s with a JSON body, as the preflight answer says',
    async (method) => {
      const response = await createTestApp().app.request(apiPaths.deleteAccount, {
        method: 'OPTIONS',
        headers: {
          Origin: MEMBER_ORIGIN,
          'Access-Control-Request-Method': method,
          'Access-Control-Request-Headers': 'content-type,x-client-platform,x-client-version',
        },
      });

      expect(response.status).toBe(204);
      expect(response.headers.get(ALLOW_ORIGIN)).toBe(MEMBER_ORIGIN);
      expect(list(response.headers.get('Access-Control-Allow-Methods'))).toEqual(
        expect.arrayContaining(['get', 'post', 'delete']),
      );
      expect(list(response.headers.get('Access-Control-Allow-Headers')).sort()).toEqual([
        'content-type',
        'x-client-platform',
        'x-client-version',
      ]);
    },
  );

  it('may use exactly the methods the contract has routes for, and no other', async () => {
    const response = await preflight(createTestApp(), MEMBER_ORIGIN);
    expect(list(response.headers.get('Access-Control-Allow-Methods')).sort()).toEqual([
      'delete',
      'get',
      'post',
      'put',
    ]);
  });

  it('is told that the answer depends on the origin, so a cache keeps answers apart', async () => {
    const response = await createTestApp().app.request(apiPaths.config, {
      headers: { ...webClient, Origin: MEMBER_ORIGIN },
    });
    expect(list(response.headers.get('Vary'))).toContain('origin');
  });
});

describe('an unknown origin', () => {
  it.each([
    'https://elsewhere.example.test',
    // Near misses of a configured origin.
    'http://member.example.test',
    'https://member.example.test:8443',
    'https://member.example.test.elsewhere.example.test',
    'https://sub.member.example.test',
    'null',
  ])('%s gets no header permitting it to read the response', async (origin) => {
    const response = await createTestApp().app.request(apiPaths.config, {
      headers: { ...webClient, Origin: origin },
    });
    expect(response.headers.get(ALLOW_ORIGIN)).toBeNull();
  });

  it('gets no permission from a preflight either', async () => {
    const response = await preflight(createTestApp(), 'https://elsewhere.example.test');
    expect(response.headers.get(ALLOW_ORIGIN)).toBeNull();
  });

  it('is never answered with a wildcard', async () => {
    const { app } = createTestApp();
    for (const origin of ['https://elsewhere.example.test', MEMBER_ORIGIN]) {
      const response = await app.request(apiPaths.health, { headers: { Origin: origin } });
      expect(response.headers.get(ALLOW_ORIGIN)).not.toBe('*');
    }
  });
});

describe('a request with no origin', () => {
  it('is served, with no cross-origin permission: the mobile apps are not browsers', async () => {
    const response = await createTestApp().app.request(apiPaths.config, {
      headers: identifiedAs('android', '2.0.0'),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get(ALLOW_ORIGIN)).toBeNull();
  });
});

describe('sending the session cookie from a page', () => {
  const ALLOW_CREDENTIALS = 'Access-Control-Allow-Credentials';

  function preflightFor(origin: string, path: string, method: string) {
    return createTestApp().app.request(path, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': method,
        'Access-Control-Request-Headers': 'content-type,x-client-platform,x-client-version',
      },
    });
  }

  it('is permitted to the member web app, on a request and on its preflight', async () => {
    const response = await createTestApp().app.request(apiPaths.config, {
      headers: { ...webClient, Origin: MEMBER_ORIGIN },
    });
    expect(response.headers.get(ALLOW_ORIGIN)).toBe(MEMBER_ORIGIN);
    expect(response.headers.get(ALLOW_CREDENTIALS)).toBe('true');

    for (const [path, method] of [
      [apiPaths.verifySignInCode, 'POST'],
      [apiPaths.account, 'GET'],
      [apiPaths.deleteAccount, 'DELETE'],
      [apiPaths.signOut, 'DELETE'],
    ] as const) {
      const answer = await preflightFor(MEMBER_ORIGIN, path, method);
      expect(answer.headers.get(ALLOW_ORIGIN)).toBe(MEMBER_ORIGIN);
      expect(answer.headers.get(ALLOW_CREDENTIALS)).toBe('true');
    }
  });

  it('is not permitted to the public site, which may read answers but never with credentials', async () => {
    const response = await createTestApp().app.request(apiPaths.config, {
      headers: { ...webClient, Origin: SITE_ORIGIN },
    });
    expect(response.headers.get(ALLOW_ORIGIN)).toBe(SITE_ORIGIN);
    expect(response.headers.get(ALLOW_CREDENTIALS)).toBeNull();

    for (const [path, method] of [
      [apiPaths.verifySignInCode, 'POST'],
      [apiPaths.account, 'GET'],
      [apiPaths.deleteAccount, 'DELETE'],
    ] as const) {
      const answer = await preflightFor(SITE_ORIGIN, path, method);
      expect(answer.headers.get(ALLOW_CREDENTIALS)).toBeNull();
    }
  });

  it.each(['https://elsewhere.example.test', 'https://sub.member.example.test', 'null'])(
    'is not permitted to %s, which may not read answers at all',
    async (origin) => {
      const response = await createTestApp().app.request(apiPaths.account, {
        headers: { ...webClient, Origin: origin },
      });
      expect(response.headers.get(ALLOW_ORIGIN)).toBeNull();
      expect(response.headers.get(ALLOW_CREDENTIALS)).toBeNull();

      const answer = await preflightFor(origin, apiPaths.account, 'GET');
      expect(answer.headers.get(ALLOW_ORIGIN)).toBeNull();
      expect(answer.headers.get(ALLOW_CREDENTIALS)).toBeNull();
    },
  );

  it('is permitted to whichever origin is configured as the member web app, and only that one', async () => {
    const testApp = createTestApp({
      configuration: {
        allowedOrigins: [MEMBER_ORIGIN, SITE_ORIGIN],
        memberAppOrigin: SITE_ORIGIN,
      },
    });
    const member = await testApp.app.request(apiPaths.config, {
      headers: { ...webClient, Origin: MEMBER_ORIGIN },
    });
    const site = await testApp.app.request(apiPaths.config, {
      headers: { ...webClient, Origin: SITE_ORIGIN },
    });
    expect(member.headers.get(ALLOW_CREDENTIALS)).toBeNull();
    expect(site.headers.get(ALLOW_CREDENTIALS)).toBe('true');
  });

  it('is never permitted to every origin at once', async () => {
    for (const origin of [MEMBER_ORIGIN, SITE_ORIGIN, 'https://elsewhere.example.test']) {
      const response = await createTestApp().app.request(apiPaths.account, {
        headers: { ...webClient, Origin: origin },
      });
      expect(response.headers.get(ALLOW_ORIGIN)).not.toBe('*');
    }
  });
});

describe('the Authorization header', () => {
  it.each([MEMBER_ORIGIN, SITE_ORIGIN, 'https://elsewhere.example.test'])(
    'is never a header a page on %s may send, even when the preflight asks for it',
    async (origin) => {
      for (const path of [apiPaths.account, apiPaths.signOut, apiPaths.config]) {
        const response = await createTestApp().app.request(path, {
          method: 'OPTIONS',
          headers: {
            Origin: origin,
            'Access-Control-Request-Method': 'GET',
            'Access-Control-Request-Headers': 'authorization,x-client-platform,x-client-version',
          },
        });
        const allowed = list(response.headers.get('Access-Control-Allow-Headers'));
        expect(allowed).not.toContain('authorization');
        expect(allowed).not.toContain('*');
      }
    },
  );

  it('is not in the list the API allows, and the list is closed', () => {
    expect(ALLOWED_REQUEST_HEADERS.map((header) => header.toLowerCase()).sort()).toEqual([
      'content-type',
      'x-client-platform',
      'x-client-version',
    ]);
  });

  it('is not echoed back when the preflight asks for nothing else', async () => {
    const response = await createTestApp().app.request(apiPaths.account, {
      method: 'OPTIONS',
      headers: {
        Origin: MEMBER_ORIGIN,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization',
      },
    });
    expect(list(response.headers.get('Access-Control-Allow-Headers'))).not.toContain(
      'authorization',
    );
  });
});
