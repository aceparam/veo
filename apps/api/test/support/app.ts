import type { ClientPlatform } from '@app/contract';
import { clientIdentificationHeaders } from '@app/contract';

import type { App, AppDependencies } from '../../src/app.ts';
import { createApp } from '../../src/app.ts';
import type { BackgroundTasks } from '../../src/modules/background/index.ts';
import { createBackgroundTasks } from '../../src/modules/background/index.ts';
import type { Clock } from '../../src/modules/clock/index.ts';
import type { Db } from '../../src/modules/database/index.ts';
import type { ReadinessProbe } from '../../src/modules/health/index.ts';
import { createLogger } from '../../src/modules/logging/index.ts';
import type { LimitSizes, NetworkOriginResolver } from '../../src/modules/rate-limits/index.ts';
import { defaultLimitSizes } from '../../src/modules/rate-limits/index.ts';

/**
 * For a test about something other than the growing waits after wrong codes
 * (harden-sign-in, decision 2), such as the five tries a code allows: so
 * many wrong codes are free that no wait starts.
 */
export const NO_WRONG_CODE_WAITS = { wrongCodesBeforeWait: 1_000_000 } as const;
import type { EmailMessage, EmailSender } from '../../src/modules/sign-in/index.ts';
import { fileTestDatabase } from './database.ts';

export { testDatabaseUrl } from './database.ts';

export const MEMBER_ORIGIN = 'https://member.example.test';
export const SITE_ORIGIN = 'https://site.example.test';

/**
 * A key for the tests. It is 48 characters of nothing: it protects no data
 * and was never used anywhere.
 */
export const TEST_SIGN_IN_CODE_KEY = 'test-only-key-0123456789-abcdefghijklmnopqrstuvw';

/** What the test service shows at sign-up. Three different versions, so a mix-up shows. */
export const TEST_DOCUMENTS = {
  terms: { version: '2026-12-01', url: 'https://site.example.test/terms' },
  privacyNotice: { version: '2026-12-02', url: 'https://site.example.test/privacy' },
  ageDeclaration: { version: '2026-12-03' },
} as const;

/** The agreements a person gives when they are shown `TEST_DOCUMENTS`. */
export const CURRENT_AGREEMENTS = {
  age18OrOver: TEST_DOCUMENTS.ageDeclaration.version,
  emailUse: TEST_DOCUMENTS.privacyNotice.version,
  terms: TEST_DOCUMENTS.terms.version,
} as const;

export const TEST_CONTACT = { email: 'help@example.com', replyDays: 3 } as const;

export const testConfiguration: AppDependencies['configuration'] = {
  allowedOrigins: [MEMBER_ORIGIN, SITE_ORIGIN],
  minimumVersions: { android: '1.4.0', ios: '1.2.0' },
  featureFlags: { newHome: true, groupChat: false },
  memberAppOrigin: MEMBER_ORIGIN,
  documents: TEST_DOCUMENTS,
  contact: TEST_CONTACT,
  // None given, as on a developer's machine: the message catalogue's own name.
  productName: null,
  signInCodeKey: TEST_SIGN_IN_CODE_KEY,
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

/** Stands in for the email service: it keeps what it is asked to send. */
export interface TestEmailSender extends EmailSender {
  /** Every message that was accepted, oldest first. */
  readonly sent: EmailMessage[];
  /** From now on every message is refused with this error; `null` accepts again. */
  failWith(error: Error | null): void;
  /**
   * From now on a message is not accepted until the returned function is
   * called, as with a slow email service.
   */
  hold(): () => void;
}

export function createTestEmailSender(): TestEmailSender {
  const sent: EmailMessage[] = [];
  let failure: Error | null = null;
  let held: Promise<void> | null = null;
  return {
    sent,
    async send(message) {
      if (held) await held;
      if (failure) throw failure;
      sent.push(message);
    },
    failWith(error) {
      failure = error;
    },
    hold() {
      let release: () => void = () => undefined;
      held = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        held = null;
        release();
      };
    },
  };
}

/** The work the API does after a response, which a test can hold back and wait for. */
export interface TestBackground extends BackgroundTasks {
  /** From now on, work that is handed over does not begin until `release`. */
  hold(): void;
  /** Lets held work begin, and work handed over later begin at once. */
  release(): void;
}

/** One parsed log line. */
export type LogEntry = Record<string, unknown>;

export interface TestApp {
  /** The API with its real routes. */
  readonly app: App;
  /** What the API was built with, for a test that calls a module directly. */
  readonly dependencies: AppDependencies;
  /** The clock the API reads. It stands still until the test moves it. */
  readonly clock: TestClock;
  /** What the API was asked to send by email. */
  readonly emails: TestEmailSender;
  /** The work the API does after a response. `settle` waits for it. */
  readonly background: TestBackground;
  /** Resolves when everything started after a response has finished. */
  readonly settle: () => Promise<void>;
  /** The database the API works in: this test file's schema. */
  readonly db: Db;
  /** Every log line written so far, as text and parsed. */
  readonly logLines: string[];
  readonly logEntries: () => LogEntry[];
  /** The log lines of served requests only. */
  readonly requestLogs: () => LogEntry[];
}

export interface TestAppOptions {
  readonly database?: ReadinessProbe;
  /** Replaces the database the API works in. Default: this test file's schema. */
  readonly db?: Db;
  /** Replaces the stand-in for the email service, for example to share one between two APIs. */
  readonly emails?: TestEmailSender;
  /**
   * Sends through this instead of the stand-in: the real sender, led to a
   * stub. `testApp.emails` then stays empty.
   */
  readonly emailSender?: EmailSender;
  /** Replaces the time allowed for sending an email, to see what a slow email service causes. */
  readonly emailSendTimeoutMs?: number;
  readonly configuration?: Partial<AppDependencies['configuration']>;
  /** Replaces the clock, for example to share one between two APIs. Default: a new one at `TEST_START_TIME`. */
  readonly clock?: TestClock;
  /** Replaces some or all limit sizes, so a test reaches a limit in a few requests. */
  readonly limits?: Partial<LimitSizes>;
  /** When the scheduled purge last succeeded, as the readiness route is told. Default: never yet. */
  readonly lastPurgeAt?: () => Date | null;
  /** Replaces how the network origin of a request is found. Default: `testNetworkOrigin`. */
  readonly networkOrigin?: NetworkOriginResolver;
  /**
   * Adds routes that exist only in the test, to exercise rules that no
   * released route triggers yet. They pass through the same steps as the real
   * routes, and are given what the API was built with.
   */
  readonly extraRoutes?: (app: App, dependencies: AppDependencies) => void;
  /** Switches profiles on or off. Default: as the code is, `PROFILES_ON`, which is off. */
  readonly profilesOn?: boolean;
  /** Replaces the versions of the documents the profile agreement is checked against. */
  readonly documentHistory?: AppDependencies['documentHistory'];
  /** The floor the code routes answer no sooner than. Default: none, so they answer at once. */
  readonly answerFloor?: AppDependencies['answerFloor'];
}

export function createTestApp(options: TestAppOptions = {}): TestApp {
  const logLines: string[] = [];
  const clock = options.clock ?? createTestClock();
  const logger = createLogger((line) => logLines.push(line));
  const emails = options.emails ?? createTestEmailSender();

  // The real helper. Only the moment at which work begins is the test's.
  let holding = false;
  const waiting: Array<() => void> = [];
  const tasks = createBackgroundTasks({
    logger,
    defer: (start) => (holding ? void waiting.push(start) : void setImmediate(start)),
  });
  const background: TestBackground = {
    run: (task) => tasks.run(task),
    drain: () => tasks.drain(),
    hold() {
      holding = true;
    },
    release() {
      holding = false;
      for (const start of waiting.splice(0)) start();
    },
  };

  const dependencies: AppDependencies = {
    configuration: { ...testConfiguration, ...options.configuration },
    logger,
    database: options.database ?? reachableDatabase,
    db: options.db ?? fileTestDatabase().db,
    clock: clock.now,
    limits: { ...defaultLimitSizes, ...options.limits },
    networkOrigin: options.networkOrigin ?? testNetworkOrigin,
    emailSender: options.emailSender ?? emails,
    lastPurgeAt: options.lastPurgeAt ?? (() => null),
    background,
    ...(options.emailSendTimeoutMs === undefined
      ? {}
      : { emailSendTimeoutMs: options.emailSendTimeoutMs }),
    ...(options.profilesOn === undefined ? {} : { profilesOn: options.profilesOn }),
    ...(options.documentHistory === undefined ? {} : { documentHistory: options.documentHistory }),
    ...(options.answerFloor === undefined ? {} : { answerFloor: options.answerFloor }),
  };

  const app = createApp(dependencies);
  options.extraRoutes?.(app, dependencies);

  const logEntries = () => logLines.map((line) => JSON.parse(line) as LogEntry);
  return {
    app,
    dependencies,
    clock,
    emails,
    background,
    settle: () => background.drain(),
    db: dependencies.db,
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
