// Starts the API service.
//
//   node --env-file-if-exists=.env src/main.ts
//
// Configuration is read and checked first. If a required variable is missing
// or unusable, the process prints which one and exits before it listens.
import { Server } from 'node:http';

import { serve } from '@hono/node-server';
import { PROFILES_ON } from '@app/i18n/documents';

import { createApp } from './app.ts';
import { createBackgroundTasks } from './modules/background/index.ts';
import { systemClock } from './modules/clock/index.ts';
import type { Configuration } from './modules/configuration/index.ts';
import { ConfigurationError, loadConfiguration } from './modules/configuration/index.ts';
import { createDatabase } from './modules/database/index.ts';
import { handleWhatNothingCaught } from './modules/last-resort/index.ts';
import { createLogger } from './modules/logging/index.ts';
import { profilesStartProblems } from './modules/profiles/index.ts';
import {
  defaultLimitSizes,
  trustedHeaderOrigin,
  unknownNetworkOrigin,
} from './modules/rate-limits/index.ts';
import { createPurgeSchedule, purgeStaleData } from './modules/retention/index.ts';
import type { EmailSender } from './modules/sign-in/index.ts';
import { createConfiguredEmailSender, EmailSenderLineError } from './modules/sign-in/index.ts';
import { createShutdown, stoppable } from './modules/shutdown/index.ts';

function readConfiguration(): Configuration {
  try {
    return loadConfiguration(process.env);
  } catch (error) {
    if (!(error instanceof ConfigurationError)) throw error;
    console.error(`The API cannot start. ${error.message}`);
    process.exit(1);
  }
}

/**
 * The email sender the configuration asks for. The one way building it can
 * fail is a product name or a sending address that cannot be written into a
 * "from" line; that stops the service with the reason, which repeats neither.
 * The configuration refuses such a name in PRODUCT_NAME before this, so it
 * is the catalogue's own name that would have to be at fault.
 */
function buildEmailSender(configuration: Configuration): EmailSender {
  try {
    return createConfiguredEmailSender(configuration);
  } catch (error) {
    if (!(error instanceof EmailSenderLineError)) throw error;
    console.error(`The API cannot start. ${error.name}: ${error.message}`);
    process.exit(1);
  }
}

const logger = createLogger();
// Before anything else: a failure that nothing catches is logged as a name
// and a code and ends the process. Node would otherwise print all of it, and
// a failed database statement carries an email address.
handleWhatNothingCaught({ logger });

const configuration = readConfiguration();

// Profiles are switched on in the code (PROFILES_ON); the service does not
// start with them on unless the documents in force allow it.
const profileProblems = profilesStartProblems({
  on: PROFILES_ON,
  now: systemClock(),
  documents: configuration.documents,
});
if (profileProblems.length > 0) {
  console.error(
    `The API cannot start. Profiles are switched on (PROFILES_ON in packages/i18n/src/documents/versions.ts), and: ${profileProblems.join('; ')}.`,
  );
  process.exit(1);
}
// Or for a test on this machine, which the configuration allows only with the
// development sender listening on this machine alone. Said once, so a
// developer who set it by mistake sees it.
const profilesOn = PROFILES_ON || configuration.profilesOnForLocalTests;
if (!PROFILES_ON && configuration.profilesOnForLocalTests) {
  logger.warn('profiles_on_for_local_tests', {
    reason: 'PROFILES_ON_FOR_LOCAL_TESTS is yes: profiles are on for tests on this machine only',
  });
}
const database = createDatabase({
  url: configuration.databaseUrl,
  onConnectionProblem: (reason) => logger.warn('database_unreachable', { reason }),
});
const background = createBackgroundTasks({ logger });
// Deletes what is past its time, shortly after start and every six hours,
// whether or not anyone signs in.
const purgeSchedule = createPurgeSchedule({
  purge: (now) => purgeStaleData(database.db, now),
  clock: systemClock,
  logger,
});

const app = createApp({
  configuration,
  logger,
  database,
  db: database.db,
  // The configuration has already refused the development sender unless the
  // service listens on this machine alone, and the real one without the
  // settings that make it safe.
  emailSender: buildEmailSender(configuration),
  background,
  lastPurgeAt: purgeSchedule.lastSuccessAt,
  profilesOn,
  clock: systemClock,
  limits: defaultLimitSizes,
  // The routes that request or verify a code, or confirm a deletion, answer
  // no sooner than this (decision 3 of harden-sign-in).
  answerFloor: { floorMs: configuration.signInAnswerFloorMs },
  // The address of the client as the host reports it. With no header
  // configured, which is only allowed with the development sender on this
  // machine alone, every caller is counted together.
  // A request whose header is missing or holds something that is not an
  // address is counted with all such requests, and the log says so, without
  // the value: it means the host in front is not set up as configured.
  networkOrigin: configuration.trustedProxyHeader
    ? trustedHeaderOrigin(configuration.trustedProxyHeader, (reason) =>
        logger.warn('caller_address_unusable', { reason }),
      )
    : unknownNetworkOrigin,
});

const server = serve(
  { fetch: app.fetch, hostname: configuration.host, port: configuration.port },
  (address) => {
    logger.info('listening', { port: address.port });
    purgeSchedule.start();
  },
);

// Plain HTTP is what `serve` starts unless it is told otherwise; TLS is the
// host's job.
if (!(server instanceof Server)) throw new Error('The service expects a plain HTTP server.');
// Set up before any connection arrives, so that stopping does not wait on a
// connection a client is merely holding open.
const stopListening = stoppable(server);

// For example the port is already in use.
server.on('error', (error: NodeJS.ErrnoException) => {
  const { code } = error;
  logger.error('listen_failed', { reason: code ?? error.name });
  process.exit(1);
});

// Ends the purge schedule, stops taking requests, lets work that was started
// after a response finish (an email being sent), then closes the database.
const shutDown = createShutdown({
  logger,
  stopSchedule: () => purgeSchedule.stop(),
  stopListening,
  background,
  closeDatabase: () => database.close(),
});
const stop = (signal: string) => void shutDown(signal).finally(() => process.exit(0));
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
