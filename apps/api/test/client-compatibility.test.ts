import type { ErrorResponse } from '@app/contract';
import {
  apiPaths,
  CLIENT_PLATFORM_HEADER,
  CLIENT_VERSION_HEADER,
  errorResponseSchema,
  REQUEST_ID_HEADER,
} from '@app/contract';
import { describe, expect, it } from 'vitest';

import type { TestApp } from './support/app.ts';
import { createTestApp, identifiedAs, testConfiguration } from './support/app.ts';

// The test configuration serves Android from 1.4.0 and iOS from 1.2.0.
const { minimumVersions } = testConfiguration;

// No released route enforces the minimum version yet: the health routes are
// not checked at all and /v1/config is exempt. This stands in for the first
// ordinary route, which is held to both rules by default.
const ORDINARY_ROUTE = '/v1/test/ordinary';

function withOrdinaryRoute(): TestApp {
  return createTestApp({
    extraRoutes: (app) => app.get(ORDINARY_ROUTE, (c) => c.json({ served: true })),
  });
}

async function errorOf(response: Response): Promise<ErrorResponse> {
  const body = errorResponseSchema.parse(await response.json());
  expect(body.requestId).toBe(response.headers.get(REQUEST_ID_HEADER));
  return body;
}

describe('client identification', () => {
  it.each([
    ['no identification at all', {}],
    ['no version', { [CLIENT_PLATFORM_HEADER]: 'android' }],
    ['no platform', { [CLIENT_VERSION_HEADER]: '2.0.0' }],
    ['an empty platform', { [CLIENT_PLATFORM_HEADER]: '', [CLIENT_VERSION_HEADER]: '2.0.0' }],
    ['an empty version', { [CLIENT_PLATFORM_HEADER]: 'web', [CLIENT_VERSION_HEADER]: ' ' }],
  ])('refuses a request with %s: 400 client_identification_required', async (_name, headers) => {
    for (const path of [apiPaths.config, ORDINARY_ROUTE]) {
      const response = await withOrdinaryRoute().app.request(path, { headers });
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('client_identification_required');
    }
  });

  // The specification covers missing values only. A value that is present but
  // unusable identifies the client no better, so it is refused the same way.
  it.each([
    [
      'an unknown platform',
      { [CLIENT_PLATFORM_HEADER]: 'windows', [CLIENT_VERSION_HEADER]: '2.0.0' },
    ],
    [
      'a platform in the wrong case',
      { [CLIENT_PLATFORM_HEADER]: 'Android', [CLIENT_VERSION_HEADER]: '2.0.0' },
    ],
    [
      'a version that is not a semantic version',
      { [CLIENT_PLATFORM_HEADER]: 'ios', [CLIENT_VERSION_HEADER]: '2.0' },
    ],
    [
      'a version that is not a version',
      { [CLIENT_PLATFORM_HEADER]: 'web', [CLIENT_VERSION_HEADER]: 'latest' },
    ],
    [
      'an over-long version',
      { [CLIENT_PLATFORM_HEADER]: 'web', [CLIENT_VERSION_HEADER]: `1.0.0-${'a'.repeat(80)}` },
    ],
  ])('treats %s the same as a missing one', async (_name, headers) => {
    for (const path of [apiPaths.config, ORDINARY_ROUTE]) {
      const response = await withOrdinaryRoute().app.request(path, { headers });
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('client_identification_required');
    }
  });

  it('says which header is at fault without repeating what was sent', async () => {
    const response = await withOrdinaryRoute().app.request(ORDINARY_ROUTE, {
      headers: { [CLIENT_PLATFORM_HEADER]: 'windows-phone-7' },
    });
    const body = await errorOf(response);
    expect(body.message).toContain('X-Client-Platform is invalid');
    expect(body.message).toContain('X-Client-Version is missing');
    expect(body.message).not.toContain('windows-phone-7');
    expect(body).not.toHaveProperty('fields');
  });

  it('reads the header names without regard to case', async () => {
    const response = await withOrdinaryRoute().app.request(ORDINARY_ROUTE, {
      headers: { 'x-client-platform': 'web', 'X-CLIENT-VERSION': '1.0.0' },
    });
    expect(response.status).toBe(200);
  });

  it('is not needed for the health routes', async () => {
    const { app } = createTestApp();
    for (const path of [apiPaths.health, apiPaths.readiness]) {
      expect((await app.request(path)).status).toBe(200);
    }
  });

  it('skips the health routes entirely: unusable or outdated identification changes nothing', async () => {
    const { app } = createTestApp();
    for (const path of [apiPaths.health, apiPaths.readiness]) {
      for (const headers of [
        { [CLIENT_PLATFORM_HEADER]: 'windows', [CLIENT_VERSION_HEADER]: 'nonsense' },
        identifiedAs('android', '0.0.1'),
        identifiedAs('ios', '0.0.1'),
      ]) {
        expect((await app.request(path, { headers })).status).toBe(200);
      }
    }
  });

  it('follows the GET route for a HEAD request, which is served by it', async () => {
    const { app } = createTestApp();
    for (const path of [apiPaths.health, apiPaths.readiness]) {
      expect((await app.request(path, { method: 'HEAD' })).status).toBe(200);
    }
    expect((await app.request(apiPaths.config, { method: 'HEAD' })).status).toBe(400);
  });

  // A route is its method and path together. The health routes are exempt as
  // GET requests only, so nothing that could change data is exempt by accident.
  it.each(['POST', 'DELETE', 'PUT', 'PATCH'])(
    'does not extend the exemption of a health path to a %s request',
    async (method) => {
      const { app } = createTestApp();
      for (const path of [apiPaths.health, apiPaths.readiness]) {
        const unidentified = await app.request(path, { method });
        expect(unidentified.status).toBe(400);
        expect((await errorOf(unidentified)).code).toBe('client_identification_required');

        const outdated = await app.request(path, {
          method,
          headers: identifiedAs('android', '0.0.1'),
        });
        expect(outdated.status).toBe(426);

        const identified = await app.request(path, {
          method,
          headers: identifiedAs('android', minimumVersions.android),
        });
        expect(identified.status).toBe(404);
        expect((await errorOf(identified)).code).toBe('not_found');
      }
    },
  );

  it('does not extend the exemption of /v1/config from the minimum version to another method', async () => {
    const response = await createTestApp().app.request(apiPaths.config, {
      method: 'POST',
      headers: identifiedAs('android', '0.0.1'),
    });
    expect(response.status).toBe(426);
  });

  it('is required before a path is looked up, so an unknown path without it is refused too', async () => {
    const { app } = createTestApp();
    const unidentified = await app.request('/v1/nothing-here');
    expect(unidentified.status).toBe(400);
    expect((await errorOf(unidentified)).code).toBe('client_identification_required');

    const identified = await app.request('/v1/nothing-here', {
      headers: identifiedAs('android', minimumVersions.android),
    });
    expect(identified.status).toBe(404);
    expect((await errorOf(identified)).code).toBe('not_found');
  });
});

describe('minimum supported app version', () => {
  it.each([
    ['android', '1.3.9'],
    ['android', '1.3.99'],
    ['android', '0.9.0'],
    ['android', '1.4.0-rc.1'],
    ['ios', '1.1.9'],
    ['ios', '1.2.0-beta.2'],
    ['ios', '0.0.1'],
  ] as const)('refuses an outdated %s app (%s): 426 update_required', async (platform, version) => {
    const response = await withOrdinaryRoute().app.request(ORDINARY_ROUTE, {
      headers: identifiedAs(platform, version),
    });
    expect(response.status).toBe(426);
    const body = await errorOf(response);
    expect(body.code).toBe('update_required');
    expect(Object.keys(body).sort()).toEqual(['code', 'message', 'requestId']);
  });

  it.each([
    ['android', '1.4.0'],
    ['android', '1.4.1'],
    ['android', '1.10.0'],
    ['android', '2.0.0'],
    ['android', '1.4.0+build.7'],
    ['ios', '1.2.0'],
    ['ios', '1.2.1-beta.1'],
    ['ios', '12.0.0'],
  ] as const)('serves a supported %s app (%s) normally', async (platform, version) => {
    const response = await withOrdinaryRoute().app.request(ORDINARY_ROUTE, {
      headers: identifiedAs(platform, version),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ served: true });
  });

  it.each(['0.0.1', '1.0.0', '1.3.9', '99.0.0'])(
    'never refuses web for its version (%s)',
    async (version) => {
      const response = await withOrdinaryRoute().app.request(ORDINARY_ROUTE, {
        headers: identifiedAs('web', version),
      });
      expect(response.status).toBe(200);
    },
  );

  it('holds each platform to its own minimum', async () => {
    // 1.3.0 is too old for Android (1.4.0) and new enough for iOS (1.2.0).
    const { app } = withOrdinaryRoute();
    const android = await app.request(ORDINARY_ROUTE, {
      headers: identifiedAs('android', '1.3.0'),
    });
    const ios = await app.request(ORDINARY_ROUTE, { headers: identifiedAs('ios', '1.3.0') });
    expect(android.status).toBe(426);
    expect(ios.status).toBe(200);
  });

  it('follows the configured minimum', async () => {
    const raised = createTestApp({
      configuration: { minimumVersions: { android: '2.0.0', ios: '2.0.0' } },
      extraRoutes: (app) => app.get(ORDINARY_ROUTE, (c) => c.json({ served: true })),
    });
    const response = await raised.app.request(ORDINARY_ROUTE, {
      headers: identifiedAs('android', '1.9.9'),
    });
    expect(response.status).toBe(426);
  });

  it('tells an outdated app to update on any path that is not exempt, defined or not', async () => {
    const response = await createTestApp().app.request('/v1/nothing-here', {
      headers: identifiedAs('android', '1.0.0'),
    });
    expect(response.status).toBe(426);
    expect((await errorOf(response)).code).toBe('update_required');
  });

  it('keeps /v1/config reachable for an outdated app', async () => {
    const response = await createTestApp().app.request(apiPaths.config, {
      headers: identifiedAs('android', '1.0.0'),
    });
    expect(response.status).toBe(200);
  });
});
