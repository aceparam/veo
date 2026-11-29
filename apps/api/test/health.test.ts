import type { AddressInfo, Socket } from 'node:net';
import { createServer } from 'node:net';

import {
  apiPaths,
  errorResponseSchema,
  healthResponseSchema,
  readinessResponseSchema,
  REQUEST_ID_HEADER,
} from '@app/contract';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabase } from '../src/modules/database/index.ts';
import { createTestApp, testDatabaseUrl, UNREACHABLE_DATABASE_URL } from './support/app.ts';

describe('with the database up', () => {
  const database = createDatabase({ url: testDatabaseUrl() });
  const { app } = createTestApp({ database });
  afterAll(() => database.close());

  it('answers GET /v1/health with 200', async () => {
    const response = await app.request(apiPaths.health);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('answers GET /v1/health/ready with 200', async () => {
    const response = await app.request(apiPaths.readiness);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ready' });
  });

  it('answers in the shapes the contract publishes', async () => {
    const health: unknown = await (await app.request(apiPaths.health)).json();
    const ready: unknown = await (await app.request(apiPaths.readiness)).json();
    expect(healthResponseSchema.safeParse(health).success).toBe(true);
    expect(readinessResponseSchema.safeParse(ready).success).toBe(true);
  });

  it('needs no client version and no sign-in for either route', async () => {
    for (const path of [apiPaths.health, apiPaths.readiness]) {
      const response = await app.request(path, { headers: {} });
      expect(response.status).toBe(200);
    }
  });

  it('stays ready over repeated checks', async () => {
    const statuses = await Promise.all(
      Array.from({ length: 20 }, async () => (await app.request(apiPaths.readiness)).status),
    );
    expect(new Set(statuses)).toEqual(new Set([200]));
  });
});

describe('with the database unreachable', () => {
  const problems: string[] = [];
  const database = createDatabase({
    url: UNREACHABLE_DATABASE_URL,
    onConnectionProblem: (reason) => problems.push(reason),
  });
  const { app, logLines } = createTestApp({ database });
  afterAll(() => database.close());

  it('answers GET /v1/health/ready with 503 not_ready in the standard shape', async () => {
    const response = await app.request(apiPaths.readiness);
    expect(response.status).toBe(503);

    const json: unknown = await response.json();
    const body = errorResponseSchema.parse(json);
    expect(body.code).toBe('not_ready');
    expect(body.requestId).toBe(response.headers.get(REQUEST_ID_HEADER));
    expect(Object.keys(json as object).sort()).toEqual(['code', 'message', 'requestId']);
  });

  it('still answers GET /v1/health with 200', async () => {
    const response = await app.request(apiPaths.health);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('gives away nothing about the database in the response', async () => {
    const text = await (await app.request(apiPaths.readiness)).text();
    expect(text).not.toContain('ECONNREFUSED');
    expect(text).not.toContain('127.0.0.1');
    expect(text).not.toContain('postgres');
  });

  it('reports the reason to the service, without the connection string', async () => {
    await app.request(apiPaths.readiness);
    expect(problems).toContain('ECONNREFUSED');
    expect(problems.join(' ')).not.toContain('unused');
    expect(logLines.join('\n')).not.toContain('unused');
  });
});

describe('with a database that does not answer in time', () => {
  it('reports not ready instead of waiting', async () => {
    // Accepts connections and never says anything.
    const silent = createServer();
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const { port } = silent.address() as AddressInfo;
    const sockets = new Set<Socket>();
    silent.on('connection', (socket) => sockets.add(socket));

    const database = createDatabase({
      url: `postgres://app:unused@127.0.0.1:${port}/silent`,
      timeoutMs: 200,
    });
    const { app } = createTestApp({ database });
    try {
      const startedAt = performance.now();
      const response = await app.request(apiPaths.readiness);
      expect(response.status).toBe(503);
      expect(performance.now() - startedAt).toBeLessThan(2000);
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => silent.close(resolve));
      await database.close();
    }
  });
});
