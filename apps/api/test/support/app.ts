import type { ClientPlatform } from '@app/contract';
import { clientIdentificationHeaders } from '@app/contract';

import type { App, AppDependencies } from '../../src/app.ts';
import { createApp } from '../../src/app.ts';
import type { ReadinessProbe } from '../../src/modules/health/index.ts';
import { createLogger } from '../../src/modules/logging/index.ts';

export const MEMBER_ORIGIN = 'https://member.example.test';
export const SITE_ORIGIN = 'https://site.example.test';

export const testConfiguration: AppDependencies['configuration'] = {
  allowedOrigins: [MEMBER_ORIGIN, SITE_ORIGIN],
  minimumVersions: { android: '1.4.0', ios: '1.2.0' },
  featureFlags: { newHome: true, groupChat: false },
};

/** Where nothing listens, so every connection is refused at once. */
export const UNREACHABLE_DATABASE_URL = 'postgres://app:unused@127.0.0.1:1/unreachable';

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set');
  return url;
}

export const reachableDatabase: ReadinessProbe = { isReachable: () => Promise.resolve(true) };

/** One parsed log line. */
export type LogEntry = Record<string, unknown>;

export interface TestApp {
  /** The API with its real routes. */
  readonly app: App;
  /** Every log line written so far, as text and parsed. */
  readonly logLines: string[];
  readonly logEntries: () => LogEntry[];
  /** The log lines of served requests only. */
  readonly requestLogs: () => LogEntry[];
}

export interface TestAppOptions {
  readonly database?: ReadinessProbe;
  readonly configuration?: Partial<AppDependencies['configuration']>;
  /**
   * Adds routes that exist only in the test, to exercise rules that no
   * released route triggers yet. They pass through the same steps as the real
   * routes.
   */
  readonly extraRoutes?: (app: App) => void;
}

export function createTestApp(options: TestAppOptions = {}): TestApp {
  const logLines: string[] = [];
  const dependencies: AppDependencies = {
    configuration: { ...testConfiguration, ...options.configuration },
    logger: createLogger((line) => logLines.push(line)),
    database: options.database ?? reachableDatabase,
  };

  const app = createApp(dependencies);
  options.extraRoutes?.(app);

  const logEntries = () => logLines.map((line) => JSON.parse(line) as LogEntry);
  return {
    app,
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
