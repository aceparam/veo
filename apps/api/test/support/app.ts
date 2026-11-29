import type { ClientPlatform } from '@app/contract';
import { clientIdentificationHeaders } from '@app/contract';

import type { App, AppDependencies } from '../../src/app.ts';
import { createApp } from '../../src/app.ts';
import type { Clock } from '../../src/modules/clock/index.ts';
import type { ReadinessProbe } from '../../src/modules/health/index.ts';
import { createLogger } from '../../src/modules/logging/index.ts';
import type { LimitSizes, NetworkOriginResolver } from '../../src/modules/rate-limits/index.ts';
import { defaultLimitSizes } from '../../src/modules/rate-limits/index.ts';

export { testDatabaseUrl } from './database.ts';

export const MEMBER_ORIGIN = 'https://member.example.test';
export const SITE_ORIGIN = 'https://site.example.test';

export const testConfiguration: AppDependencies['configuration'] = {
  allowedOrigins: [MEMBER_ORIGIN, SITE_ORIGIN],
  minimumVersions: { android: '1.4.0', ios: '1.2.0' },
  featureFlags: { newHome: true, groupChat: false },
};

/** Where nothing listens, so every connection is refused at once. */
export const UNREACHABLE_DATABASE_URL = 'postgres://app:unused@127.0.0.1:1/unreachable';

export const reachableDatabase: ReadinessProbe = { isReachable: () => Promise.resolve(true) };

/** The moment every test clock starts at, unless the test names another. */
export const TEST_START_TIME = new Date('2026-12-01T09:00:00.000Z');

/** A clock that stands still until the test moves it. */
export interface TestClock {
  /** Give this wherever a `Clock` is wanted. */
  readonly now: Clock;
  /** Moves the time forward by this many milliseconds. */
  advance(milliseconds: number): void;
  /** Sets the time. */
  set(time: Date): void;
}

export function createTestClock(start: Date = TEST_START_TIME): TestClock {
  let time = start.getTime();
  return {
    now: () => new Date(time),
    advance(milliseconds) {
      time += milliseconds;
    },
    set(next) {
      time = next.getTime();
    },
  };
}

/**
 * A request made with `app.request()` has no socket, so it has no address. In
 * tests the network origin is whatever this header says, which lets one test
 * act as several callers; without the header the origin is unknown.
 */
export const TEST_NETWORK_ORIGIN_HEADER = 'X-Test-Network-Origin';

export const testNetworkOrigin: NetworkOriginResolver = (request) =>
  request.headers.get(TEST_NETWORK_ORIGIN_HEADER);

/** One parsed log line. */
export type LogEntry = Record<string, unknown>;

export interface TestApp {
  /** The API with its real routes. */
  readonly app: App;
  /** What the API was built with, for a test that calls a module directly. */
  readonly dependencies: AppDependencies;
  /** The clock the API reads. It stands still until the test moves it. */
  readonly clock: TestClock;
  /** Every log line written so far, as text and parsed. */
  readonly logLines: string[];
  readonly logEntries: () => LogEntry[];
  /** The log lines of served requests only. */
  readonly requestLogs: () => LogEntry[];
}

export interface TestAppOptions {
  readonly database?: ReadinessProbe;
  readonly configuration?: Partial<AppDependencies['configuration']>;
  /** Replaces the clock, for example to share one between two APIs. Default: a new one at `TEST_START_TIME`. */
  readonly clock?: TestClock;
  /** Replaces some or all limit sizes, so a test reaches a limit in a few requests. */
  readonly limits?: Partial<LimitSizes>;
  /** Replaces how the network origin of a request is found. Default: `testNetworkOrigin`. */
  readonly networkOrigin?: NetworkOriginResolver;
  /**
   * Adds routes that exist only in the test, to exercise rules that no
   * released route triggers yet. They pass through the same steps as the real
   * routes, and are given what the API was built with.
   */
  readonly extraRoutes?: (app: App, dependencies: AppDependencies) => void;
}

export function createTestApp(options: TestAppOptions = {}): TestApp {
  const logLines: string[] = [];
  const clock = options.clock ?? createTestClock();
  const dependencies: AppDependencies = {
    configuration: { ...testConfiguration, ...options.configuration },
    logger: createLogger((line) => logLines.push(line)),
    database: options.database ?? reachableDatabase,
    clock: clock.now,
    limits: { ...defaultLimitSizes, ...options.limits },
    networkOrigin: options.networkOrigin ?? testNetworkOrigin,
  };

  const app = createApp(dependencies);
  options.extraRoutes?.(app, dependencies);

  const logEntries = () => logLines.map((line) => JSON.parse(line) as LogEntry);
  return {
    app,
    dependencies,
    clock,
    logLines,
    logEntries,
    requestLogs: () => logEntries().filter((entry) => entry.event === 'request'),
  };
}

/** The headers a client of the given platform and version sends. */
export function identifiedAs(platform: ClientPlatform, version: string): Record<string, string> {
  return clientIdentificationHeaders({ platform, version });
}

/** A current web client: identified, and never subject to the minimum version. */
export const webClient = identifiedAs('web', '1.0.0');
