import { createApiClient } from '@app/api-client';
import { apiPaths, REQUEST_ID_HEADER } from '@app/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REQUEST_BODY_LIMIT_BYTES } from '../src/modules/errors/index.ts';

import {
  identifiedAs,
  MEMBER_ORIGIN,
  testDatabaseUrl,
  UNREACHABLE_DATABASE_URL,
} from './support/app.ts';
import { migrateTestSchema } from './support/database.ts';
import { documentEnvironment, serviceEnvironment } from './support/environment.ts';
import type { RunningService } from './support/process.ts';
import { startService } from './support/process.ts';

// The real service, started the way `pnpm start` starts it, called over HTTP
// by the client the member app and the public site use.

const environment = {
  ...serviceEnvironment,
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
        // The profiles flag is the switch in the code, off (add-member-profiles).
        featureFlags: { newHome: true, groupChat: false, profiles: false },
        signInCodeLength: 8,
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

describe('the running service and its limits', () => {
  const PROXY_HEADER = 'X-Real-Client-Address';
  const client = {
    'X-Client-Platform': 'web',
    'X-Client-Version': '1.0.0',
    'Content-Type': 'application/json',
  };

  function check(service: RunningService, headers: Record<string, string>) {
    return fetch(`${service.baseUrl}${apiPaths.checkInvitation}`, {
      method: 'POST',
      headers: { ...client, ...headers },
      body: JSON.stringify({ invitationCode: 'not-an-invitation' }),
    });
  }

  beforeAll(() => migrateTestSchema());

  it('counts by the address in the configured header, and by no header a client can choose', async () => {
    const service = await startService({
      ...serviceEnvironment,
      TRUSTED_PROXY_HEADER: PROXY_HEADER,
      DATABASE_URL: testDatabaseUrl(),
    });
    try {
      // Twenty from one address, each claiming a different X-Forwarded-For.
      for (let made = 0; made < 20; made += 1) {
        const response = await check(service, {
          [PROXY_HEADER]: '203.0.113.7',
          'X-Forwarded-For': `198.51.100.${made}`,
        });
        expect(response.status).toBe(400);
      }
      const limited = await check(service, {
        [PROXY_HEADER]: '203.0.113.7',
        'X-Forwarded-For': '198.51.100.99',
      });
      expect(limited.status).toBe(429);
      expect(limited.headers.get('Retry-After')).toMatch(/^\d+$/);
      expect(await limited.json()).toMatchObject({ code: 'too_many_requests' });

      // Another address is not held up, whatever it claims to be.
      const other = await check(service, {
        [PROXY_HEADER]: '203.0.113.8',
        'X-Forwarded-For': '203.0.113.7',
      });
      expect(other.status).toBe(400);
    } finally {
      expect((await service.stop()).exitCode).toBe(0);
    }
  });

  it('counts a header value that is not an address in one shared bucket, and warns once per request without the value', async () => {
    const service = await startService({
      ...serviceEnvironment,
      TRUSTED_PROXY_HEADER: PROXY_HEADER,
      DATABASE_URL: testDatabaseUrl(),
    });
    try {
      // Twenty requests, each from "another" address: the same address with a
      // new port, as a proxy that passes the port along reports a caller.
      for (let made = 0; made < 18; made += 1) {
        const response = await check(service, { [PROXY_HEADER]: `203.0.113.77:${50_000 + made}` });
        expect(response.status).toBe(400);
      }
      // Text and a missing header are counted with them.
      expect((await check(service, { [PROXY_HEADER]: 'leaktest-not-an-address' })).status).toBe(
        400,
      );
      expect((await check(service, {})).status).toBe(400);
      const limited = await check(service, { [PROXY_HEADER]: '203.0.113.77:59999' });
      expect(limited.status).toBe(429);
      expect((await check(service, { [PROXY_HEADER]: '198.51.100.9:443' })).status).toBe(429);

      // A caller whose address arrives as an address is not held up, and is not warned about.
      expect((await check(service, { [PROXY_HEADER]: '203.0.113.77' })).status).toBe(400);
    } finally {
      const finished = await service.stop();
      expect(finished.exitCode).toBe(0);

      const lines = finished.stdout
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      const warnings = lines.filter((line) => line.event === 'caller_address_unusable');
      // One for each of the 22 requests without a usable address; none for the last.
      expect(warnings).toHaveLength(22);
      expect(warnings.filter((line) => line.reason === 'not_an_address')).toHaveLength(21);
      expect(warnings.filter((line) => line.reason === 'missing')).toHaveLength(1);
      for (const warning of warnings) {
        expect(warning.level).toBe('warn');
        expect(Object.keys(warning).sort()).toEqual(['event', 'level', 'reason', 'time']);
      }
      for (const text of [finished.stdout, finished.stderr]) {
        expect(text).not.toContain('203.0.113.77');
        expect(text).not.toContain('198.51.100.9');
        expect(text).not.toContain('leaktest');
      }
    }
  });

  it('serves the documents shown at sign-up when they are configured', async () => {
    const service = await startService({
      ...serviceEnvironment,
      ...documentEnvironment,
      DATABASE_URL: testDatabaseUrl(),
    });
    try {
      const response = await fetch(`${service.baseUrl}${apiPaths.config}`, { headers: client });
      expect(await response.json()).toMatchObject({
        documents: {
          terms: { version: documentEnvironment.DOCUMENT_TERMS_VERSION },
          privacyNotice: { url: documentEnvironment.DOCUMENT_PRIVACY_NOTICE_URL },
          ageDeclaration: { version: documentEnvironment.DOCUMENT_AGE_DECLARATION_VERSION },
        },
      });
    } finally {
      await service.stop();
    }
  });

  it('refuses a body larger than it is prepared to read, and keeps serving', async () => {
    const service = await startService({ ...serviceEnvironment, DATABASE_URL: testDatabaseUrl() });
    try {
      const response = await fetch(`${service.baseUrl}${apiPaths.requestSignInCode}`, {
        method: 'POST',
        headers: client,
        body: JSON.stringify({
          email: 'asha@example.com',
          padding: 'p'.repeat(REQUEST_BODY_LIMIT_BYTES * 64),
        }),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: 'invalid_request' });
      expect((await fetch(`${service.baseUrl}${apiPaths.health}`)).status).toBe(200);
    } finally {
      await service.stop();
    }
  });
});
