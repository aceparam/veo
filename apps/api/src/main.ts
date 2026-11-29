// Starts the API service.
//
//   node --env-file-if-exists=.env src/main.ts
//
// Configuration is read and checked first. If a required variable is missing
// or unusable, the process prints which one and exits before it listens.
import { Server } from 'node:http';

import { serve } from '@hono/node-server';

import { createApp } from './app.ts';
import { createBackgroundTasks } from './modules/background/index.ts';
import { systemClock } from './modules/clock/index.ts';
import type { Configuration } from './modules/configuration/index.ts';
import { ConfigurationError, loadConfiguration } from './modules/configuration/index.ts';
import { createDatabase } from './modules/database/index.ts';
import { createLogger } from './modules/logging/index.ts';
import {
  defaultLimitSizes,
  trustedHeaderOrigin,
  unknownNetworkOrigin,
} from './modules/rate-limits/index.ts';
import { createDevelopmentEmailSender } from './modules/sign-in/index.ts';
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

const configuration = readConfiguration();
const logger = createLogger();
const database = createDatabase({
  url: configuration.databaseUrl,
  onConnectionProblem: (reason) => logger.warn('database_unreachable', { reason }),
});
const background = createBackgroundTasks({ logger });
// The only sender there is yet. The configuration has already refused it
// unless the service listens on this machine alone. The sender that delivers
// is added with deployment.
const emailSenders = { development: createDevelopmentEmailSender } as const;

const app = createApp({
  configuration,
  logger,
  database,
  db: database.db,
  emailSender: emailSenders[configuration.emailSender](),
  background,
  clock: systemClock,
  limits: defaultLimitSizes,
  // The address of the client as the host reports it. With no header
  // configured, which is only allowed on this machine alone, every caller is
  // counted together.
  networkOrigin: configuration.trustedProxyHeader
    ? trustedHeaderOrigin(configuration.trustedProxyHeader)
    : unknownNetworkOrigin,
});

const server = serve(
  { fetch: app.fetch, hostname: configuration.host, port: configuration.port },
  (address) => logger.info('listening', { port: address.port }),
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

// Stops taking requests, lets work that was started after a response finish
// (an email being sent), then closes the database.
const shutDown = createShutdown({
  logger,
  stopListening,
  background,
  closeDatabase: () => database.close(),
});
const stop = (signal: string) => void shutDown(signal).finally(() => process.exit(0));
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
