import { createApiClient } from '@app/api-client';
import { apiPaths, REQUEST_ID_HEADER } from '@app/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  identifiedAs,
  MEMBER_ORIGIN,
  testDatabaseUrl,
  UNREACHABLE_DATABASE_URL,
} from './support/app.ts';
import type { RunningService } from './support/process.ts';
import { startService } from './support/process.ts';

// The real service, started the way `pnpm start` starts it, called over HTTP
// by the client the member app and the public site use.

const environment = {
  CORS_ALLOWED_ORIGINS: `${MEMBER_ORIGIN},https://site.example.test`,
  MINIMUM_VERSION_ANDROID: '1.4.0',
  MINIMUM_VERSION_IOS: '1.2.0',
  FEATURE_FLAGS: '{"newHome":true,"groupChat":false}',
};

describe('the running service with its database up', () => {
  let service: RunningService;
  beforeAll(async () => {
    service = await startService({ ...environment, DATABASE_URL: testDatabaseUrl() });
  });
  afterAll(async () => {
    const finished = await service.stop();
    expect(finished.exitCode).toBe(0);
  });

  it('serves the shared API client: health and configuration', async () => {
    const client = createApiClient({ baseUrl: service.baseUrl, platform: 'web', version: '1.0.0' });

    expect(await client.getHealth()).toEqual({ ok: true, data: { status: 'ok' } });
    expect(await client.getConfig()).toEqual({
      ok: true,
      data: {
        minimumVersions: { android: '1.4.0', ios: '1.2.0' },
        featureFlags: { newHome: true, groupChat: false },
      },
    });
  });

  it('gives an outdated Android app its configuration, and 426 everywhere else', async () => {
    let updateRequired = 0;
    const client = createApiClient({
      baseUrl: service.baseUrl,
      platform: 'android',
      version: '1.0.0',
      onUpdateRequired: () => (updateRequired += 1),
    });

    const config = await client.getConfig();
    expect(config.ok).toBe(true);
    expect(updateRequired).toBe(0);

    const elsewhere = await fetch(`${service.baseUrl}/v1/anything-else`, {
      headers: identifiedAs('android', '1.0.0'),
    });
    expect(elsewhere.status).toBe(426);
    expect(await elsewhere.json()).toMatchObject({ code: 'update_required' });
  });

  it('refuses a request with no identification in a way the client can read', async () => {
    const response = await fetch(`${service.baseUrl}${apiPaths.config}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'client_identification_required' });
  });

  it('reports ready', async () => {
    const response = await fetch(`${service.baseUrl}${apiPaths.readiness}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ready' });
  });

  it('lets the member web app, and no unknown origin, read a response', async () => {
    const allowed = await fetch(`${service.baseUrl}${apiPaths.config}`, {
      headers: { ...identifiedAs('web', '1.0.0'), Origin: MEMBER_ORIGIN },
    });
    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe(MEMBER_ORIGIN);
    expect(allowed.headers.get('Access-Control-Expose-Headers')).toContain(REQUEST_ID_HEADER);

    const unknown = await fetch(`${service.baseUrl}${apiPaths.config}`, {
      headers: { ...identifiedAs('web', '1.0.0'), Origin: 'https://elsewhere.example.test' },
    });
    expect(unknown.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('writes one structured log line per request, with the identifier it returned', async () => {
    const response = await fetch(`${service.baseUrl}${apiPaths.health}`, {
      headers: { 'User-Agent': 'TestPhone/1.0', 'X-Forwarded-For': '203.0.113.7' },
    });
    const requestId = response.headers.get(REQUEST_ID_HEADER);
    expect(requestId).not.toBeNull();

    await expect.poll(() => service.output()).toContain(`"requestId":"${requestId ?? ''}"`);
    const line = service
      .output()
      .split('\n')
      .find((candidate) => candidate.includes(requestId ?? 'missing'));
    expect(JSON.parse(line ?? '{}')).toMatchObject({
      event: 'request',
      method: 'GET',
      route: apiPaths.health,
      status: 200,
    });
    expect(line).not.toContain('TestPhone');
    expect(line).not.toContain('203.0.113.7');
    expect(line).not.toContain('127.0.0.1');
  });
});

describe('the running service with its database unreachable', () => {
  let service: RunningService;
  beforeAll(async () => {
    service = await startService({ ...environment, DATABASE_URL: UNREACHABLE_DATABASE_URL });
  });
  afterAll(() => service.stop());

  it('starts, reports itself as running, and reports not ready', async () => {
    const health = await fetch(`${service.baseUrl}${apiPaths.health}`);
    expect(health.status).toBe(200);

    const ready = await fetch(`${service.baseUrl}${apiPaths.readiness}`);
    expect(ready.status).toBe(503);
    expect(await ready.json()).toMatchObject({ code: 'not_ready' });
  });

  it('still serves configuration, which does not need the database', async () => {
    const client = createApiClient({ baseUrl: service.baseUrl, platform: 'ios', version: '2.0.0' });
    expect((await client.getConfig()).ok).toBe(true);
  });
});
