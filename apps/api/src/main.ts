// Starts the API service.
//
//   node --env-file-if-exists=.env src/main.ts
//
// Configuration is read and checked first. If a required variable is missing
// or unusable, the process prints which one and exits before it listens.
import { serve } from '@hono/node-server';

import { createApp } from './app.ts';
import { systemClock } from './modules/clock/index.ts';
import type { Configuration } from './modules/configuration/index.ts';
import { ConfigurationError, loadConfiguration } from './modules/configuration/index.ts';
import { createDatabase } from './modules/database/index.ts';
import { createLogger } from './modules/logging/index.ts';
import { defaultLimitSizes, unknownNetworkOrigin } from './modules/rate-limits/index.ts';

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
const app = createApp({
  configuration,
  logger,
  database,
  clock: systemClock,
  limits: defaultLimitSizes,
  networkOrigin: unknownNetworkOrigin,
});

const server = serve(
  { fetch: app.fetch, hostname: configuration.host, port: configuration.port },
  (address) => logger.info('listening', { port: address.port }),
);

// For example the port is already in use.
server.on('error', (error: NodeJS.ErrnoException) => {
  const { code } = error;
  logger.error('listen_failed', { reason: code ?? error.name });
  process.exit(1);
});

let stopping = false;
function stop(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info('stopping', { signal });
  server.close(() => {
    void database.close().finally(() => process.exit(0));
  });
}
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
