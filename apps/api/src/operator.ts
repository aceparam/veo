// Runs one operator command.
//
//   node --env-file-if-exists=.env src/operator.ts <command> [...]
//
// The package scripts name each command: `pnpm --filter @app/api invite:create
// --count 3`, and so on. See README.md for all of them.
//
// A command reads DATABASE_URL, and `invite:create` also MEMBER_APP_URL.
// Nothing else is read: not the signing key, not the sending credential. An
// email address or an invitation code comes from standard input.
import { systemClock } from './modules/clock/index.ts';
import type { OperatorSettings } from './modules/configuration/index.ts';
import { ConfigurationError, loadOperatorSettings } from './modules/configuration/index.ts';
import { createDatabase } from './modules/database/index.ts';
import type { OperatorCommand } from './modules/operator/index.ts';
import {
  createAsk,
  isOperatorCommand,
  needsMemberAppUrl,
  runOperatorCommand,
  unknownCommandComplaint,
} from './modules/operator/index.ts';

function readSettings(command: OperatorCommand): OperatorSettings | null {
  try {
    return loadOperatorSettings(process.env, { memberAppUrl: needsMemberAppUrl(command) });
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
  const args = process.argv.slice(2);
  const [command] = args;
  // Before anything is read or connected to: a mistyped command needs no settings.
  if (!isOperatorCommand(command)) {
    for (const line of unknownCommandComplaint(command)) console.error(line);
    process.exitCode = 1;
    return;
  }

  const settings = readSettings(command);
  if (!settings) {
    process.exitCode = 1;
    return;
  }

  const database = createDatabase({ url: settings.databaseUrl });
  try {
    process.exitCode = await runOperatorCommand(args, {
      db: database.db,
      clock: systemClock,
      memberAppUrl: settings.memberAppUrl,
      // The question goes to standard error, so that standard output holds
      // the command's answer and nothing else.
      ask: createAsk({ input: process.stdin, prompt: process.stderr }),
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
