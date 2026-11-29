// Serves the web export built for the integration test, gzip-compressed, until
// it is stopped.
//
//   node scripts/serve-export.mts
import {
  REAL_EXPORT_DIRECTORY,
  REAL_WEB_ORIGIN,
  REAL_WEB_PORT,
  serveExport,
  stopServer,
} from './lib/real-api-stack.mts';

try {
  const server = await serveExport(REAL_EXPORT_DIRECTORY, REAL_WEB_PORT);
  console.log(`Serving ${REAL_EXPORT_DIRECTORY} at ${REAL_WEB_ORIGIN}`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => void stopServer(server).then(() => process.exit(0)));
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
