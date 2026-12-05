import { describe, expect, it } from 'vitest';

import { systemClock } from '../src/modules/clock/index.ts';
import { defaultLimitSizes, unknownNetworkOrigin } from '../src/modules/rate-limits/index.ts';
import type { TestApp } from './support/app.ts';
import {
  createTestApp,
  createTestClock,
  TEST_NETWORK_ORIGIN_HEADER,
  TEST_START_TIME,
  webClient,
} from './support/app.ts';

// The API is given its clock, its limit sizes and its way of finding a
// request's network origin, so a test decides all three. No released route
// uses them yet; this route reads them the way a handler will.
const PROBE_ROUTE = '/v1/test/dependencies';

function withProbe(options: Parameters<typeof createTestApp>[0] = {}): TestApp {
  return createTestApp({
    ...options,
    extraRoutes: (app, dependencies) =>
      app.get(PROBE_ROUTE, (c) =>
        c.json({
          now: dependencies.clock().toISOString(),
          limits: dependencies.limits,
          networkOrigin: dependencies.networkOrigin(c.req.raw),
        }),
      ),
  });
}

interface Probe {
  readonly now: string;
  readonly limits: Record<string, number>;
  readonly networkOrigin: string | null;
}

async function probe(testApp: TestApp, headers: Record<string, string> = {}): Promise<Probe> {
  const response = await testApp.app.request(PROBE_ROUTE, {
    headers: { ...webClient, ...headers },
  });
  expect(response.status).toBe(200);
  return (await response.json()) as Probe;
}

describe('the clock', () => {
  it('stands still in a test, at a fixed moment, whatever the real time is', async () => {
    const testApp = withProbe();
    expect((await probe(testApp)).now).toBe(TEST_START_TIME.toISOString());
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect((await probe(testApp)).now).toBe(TEST_START_TIME.toISOString());
  });

  it('moves when the test moves it, with no waiting', async () => {
    const testApp = withProbe();
    testApp.clock.advance(10 * 60 * 1000 + 1);
    expect((await probe(testApp)).now).toBe('2026-12-01T09:10:00.001Z');

    testApp.clock.set(new Date('2027-06-01T00:00:00.000Z'));
    expect((await probe(testApp)).now).toBe('2027-06-01T00:00:00.000Z');
  });

  it('can be shared, so two APIs agree on the time', async () => {
    const clock = createTestClock(new Date('2026-12-24T18:30:00.000Z'));
    const first = withProbe({ clock });
    const second = withProbe({ clock });
    clock.advance(1000);
    expect((await probe(first)).now).toBe('2026-12-24T18:30:01.000Z');
    expect((await probe(second)).now).toBe('2026-12-24T18:30:01.000Z');
  });

  it('is the system time for the running service', () => {
    const before = Date.now();
    const now = systemClock().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});

describe('the limit sizes', () => {
  it('are five codes per address, twenty requests per network origin, five wrong attempts per code, 20 profile saves and 300 profile reads per member, and three wrong codes per address before a wait', async () => {
    expect(defaultLimitSizes).toEqual({
      codesPerAddress: 5,
      requestsPerNetworkOrigin: 20,
      wrongAttemptsPerCode: 5,
      profileSavesPerMember: 20,
      profileReadsPerMember: 300,
      wrongCodesBeforeWait: 3,
    });
    expect((await probe(withProbe())).limits).toEqual(defaultLimitSizes);
  });

  it('can be made smaller for a test, one at a time', async () => {
    const { limits } = await probe(withProbe({ limits: { codesPerAddress: 2 } }));
    expect(limits).toEqual({ ...defaultLimitSizes, codesPerAddress: 2 });
  });
});

describe('the network origin of a request', () => {
  it('is whatever the test says, per request, since a test request has no socket', async () => {
    const testApp = withProbe();
    const first = await probe(testApp, { [TEST_NETWORK_ORIGIN_HEADER]: '203.0.113.7' });
    const second = await probe(testApp, { [TEST_NETWORK_ORIGIN_HEADER]: '198.51.100.24' });
    expect(first.networkOrigin).toBe('203.0.113.7');
    expect(second.networkOrigin).toBe('198.51.100.24');
  });

  it('is unknown when the test does not say', async () => {
    expect((await probe(withProbe())).networkOrigin).toBeNull();
  });

  it('can be found another way altogether', async () => {
    const testApp = withProbe({ networkOrigin: () => '192.0.2.99' });
    expect((await probe(testApp)).networkOrigin).toBe('192.0.2.99');
  });

  it('is unknown to the running service until a trusted source for it is configured', () => {
    const request = new Request('http://127.0.0.1/v1/health', {
      headers: { 'X-Forwarded-For': '203.0.113.7', [TEST_NETWORK_ORIGIN_HEADER]: '203.0.113.7' },
    });
    expect(unknownNetworkOrigin(request)).toBeNull();
  });
});
