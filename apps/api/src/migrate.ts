// Applies database migrations that have not been applied yet.
//
//   node --env-file-if-exists=.env src/migrate.ts
//
// Safe to run any number of times, and succeeds when there are no migrations.
import { ConfigurationError, loadDatabaseUrl } from './modules/configuration/index.ts';
import { runMigrations } from './modules/database/index.ts';

/** What went wrong, for the person running the command, with the password removed. */
function describe(error: unknown, databaseUrl: string): string {
  const message = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause.message : '';
  const text = [message, cause].filter((part) => part !== '').join(': ');
  const password = decodeURIComponent(new URL(databaseUrl).password);
  return password === '' ? text : text.replaceAll(password, '***');
}

async function main(): Promise<void> {
  let databaseUrl: string;
  try {
    databaseUrl = loadDatabaseUrl(process.env);
  } catch (error) {
    if (!(error instanceof ConfigurationError)) throw error;
    console.error(`Migrations were not run. ${error.message}`);
    process.exitCode = 1;
    return;
  }

  try {
    await runMigrations(databaseUrl);
    console.log('Migrations are up to date.');
  } catch (error) {
    console.error(`Migrations failed: ${describe(error, databaseUrl)}`);
    console.error('Check that the database is running and that DATABASE_URL points to it.');
    process.exitCode = 1;
  }
}

await main();
