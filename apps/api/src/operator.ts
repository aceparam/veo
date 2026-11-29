// Runs one operator command with the service's own configuration.
//
//   node --env-file-if-exists=.env src/operator.ts <command> [...]
//
// The package scripts name each command: `pnpm --filter @app/api invite:create
// --count 3`, and so on. See README.md for all of them.
import { systemClock } from './modules/clock/index.ts';
import type { Configuration } from './modules/configuration/index.ts';
import { ConfigurationError, loadConfiguration } from './modules/configuration/index.ts';
import { createDatabase } from './modules/database/index.ts';
import { runOperatorCommand } from './modules/operator/index.ts';

function readConfiguration(): Configuration | null {
  try {
    return loadConfiguration(process.env);
  } catch (error) {
    if (!(error instanceof ConfigurationError)) throw error;
    console.error(`The command was not run. ${error.message}`);
    return null;
  }
}

/** A short reason for a failure, without the statement or its values, which may hold an address. */
function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  const code = (value: unknown) => {
    const found = (value as { code?: unknown } | null)?.code;
    return typeof found === 'string' && found !== '' ? found : undefined;
  };
  return code(error) ?? code(error.cause) ?? error.name;
}

async function main(): Promise<void> {
  const configuration = readConfiguration();
  if (!configuration) {
    process.exitCode = 1;
    return;
  }

  const database = createDatabase({ url: configuration.databaseUrl });
  try {
    process.exitCode = await runOperatorCommand(process.argv.slice(2), {
      db: database.db,
      clock: systemClock,
      memberAppUrl: configuration.memberAppUrl,
      print: (line) => console.log(line),
      complain: (line) => console.error(line),
    });
  } catch (error) {
    console.error(`The command failed (${reasonOf(error)}).`);
    console.error('Check that the database is running and that its migrations have been applied.');
    process.exitCode = 1;
  } finally {
    await database.close();
  }
}

await main();
