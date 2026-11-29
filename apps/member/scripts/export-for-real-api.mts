// Builds the web export that the integration test runs: the same build as
// `pnpm export:web`, with the address of the API the test starts compiled in.
//
//   node scripts/export-for-real-api.mts
import { exportWebForRealApi, REAL_EXPORT_DIRECTORY } from './lib/real-api-stack.mts';

try {
  await exportWebForRealApi();
  console.log(`Exported to ${REAL_EXPORT_DIRECTORY}`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
