// Runs one operator command.
//
//   node --env-file-if-exists=.env src/operator.ts <command> [...]
//
// The package scripts name each command: `pnpm --filter @app/api invite:create
// --count 3`, and so on. See README.md for all of them.
//
// A command reads DATABASE_URL, and `invite:create` also MEMBER_APP_URL and
// the three DOCUMENT_*_VERSION settings. Nothing else is read: not the
// signing key, not the sending credential. An email address or an invitation
// code comes from standard input.
//
// The profile commands also read CONTACT_EMAIL, CONTACT_REPLY_DAYS and
// PRODUCT_NAME, which the email they print is worded with, and nothing
// secret besides the database address.
//
// `members:notify` is the exception: it sends email, so a run that sends
// reads the service's whole configuration, validated exactly as the service
// validates it, and sends through the service's own sender. With --dry-run
// it reads only what the wording and the count need, and no secret.
import { systemClock } from './modules/clock/index.ts';
import {
  ConfigurationError,
  loadConfiguration,
  loadEmailDailyAllowance,
  loadNoticeWordingSettings,
  loadOperatorSettings,
} from './modules/configuration/index.ts';
import { createDatabase } from './modules/database/index.ts';
import { DEFAULT_EMAIL_DAILY_ALLOWANCE } from './modules/member-notices/index.ts';
import type {
  NoticeSettings,
  OperatorCommand,
  ProfileEmailWording,
} from './modules/operator/index.ts';
import {
  createAsk,
  invitationsForTheFounderOnly,
  isOperatorCommand,
  needsMemberAppUrl,
  profileCommands,
  runOperatorCommand,
  unknownCommandComplaint,
} from './modules/operator/index.ts';
import { createConfiguredEmailSender } from './modules/sign-in/index.ts';

interface Settings {
  readonly databaseUrl: string;
  readonly memberAppUrl: string | null;
  readonly documentVersions: Parameters<typeof invitationsForTheFounderOnly>[0];
  readonly notices: NoticeSettings | null;
  readonly emailWording: ProfileEmailWording | null;
}

function noticeSettingsFor(args: readonly string[]): Settings {
  const dryRun = args.includes('--dry-run');
  if (dryRun) {
    const wording = loadNoticeWordingSettings(process.env);
    return {
      databaseUrl: wording.databaseUrl,
      memberAppUrl: null,
      documentVersions: null,
      emailWording: null,
      notices: {
        context: {
          productName: wording.productName,
          contact: wording.contact,
          documentAddresses: wording.documents && {
            terms: wording.documents.terms.url,
            privacyNotice: wording.documents.privacyNotice.url,
          },
        },
        versions: wording.documents && {
          terms: wording.documents.terms.version,
          privacyNotice: wording.documents.privacyNotice.version,
          ageDeclaration: wording.documents.ageDeclaration.version,
        },
        sender: null,
        dailyAllowance: wording.emailDailyAllowance ?? DEFAULT_EMAIL_DAILY_ALLOWANCE,
      },
    };
  }
  const configuration = loadConfiguration(process.env);
  const { documents } = configuration;
  return {
    databaseUrl: configuration.databaseUrl,
    memberAppUrl: null,
    documentVersions: null,
    emailWording: null,
    notices: {
      context: {
        productName: configuration.productName,
        contact: configuration.contact,
        documentAddresses: documents && {
          terms: documents.terms.url,
          privacyNotice: documents.privacyNotice.url,
        },
      },
      versions: documents && {
        terms: documents.terms.version,
        privacyNotice: documents.privacyNotice.version,
        ageDeclaration: documents.ageDeclaration.version,
      },
      // The development sender would print every member's address.
      sender:
        configuration.emailSender === 'development'
          ? null
          : createConfiguredEmailSender(configuration),
      dailyAllowance: loadEmailDailyAllowance(process.env) ?? DEFAULT_EMAIL_DAILY_ALLOWANCE,
    },
  };
}

function readSettings(command: OperatorCommand, args: readonly string[]): Settings | null {
  try {
    if (command === 'members:notify') return noticeSettingsFor(args);
    if ((profileCommands as readonly string[]).includes(command)) {
      // Only what the email is worded with, besides the database: no secret.
      const wording = loadNoticeWordingSettings(process.env);
      return {
        databaseUrl: wording.databaseUrl,
        memberAppUrl: null,
        documentVersions: null,
        notices: null,
        emailWording: { productName: wording.productName, contact: wording.contact },
      };
    }
    return {
      ...loadOperatorSettings(process.env, {
        memberAppUrl: needsMemberAppUrl(command),
        documentVersions: command === 'invite:create',
      }),
      notices: null,
      emailWording: null,
    };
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

  const settings = readSettings(command, args);
  if (!settings) {
    process.exitCode = 1;
    return;
  }

  const database = createDatabase({ url: settings.databaseUrl });
  // The question goes to standard error, so that standard output holds the
  // command's answer and nothing else.
  const ask = createAsk({ input: process.stdin, prompt: process.stderr });
  try {
    process.exitCode = await runOperatorCommand(args, {
      db: database.db,
      clock: systemClock,
      memberAppUrl: settings.memberAppUrl,
      ask,
      interactive: process.stdin.isTTY === true,
      // From the configured versions and the documents' own facts and
      // versions. Only invite:create reads it.
      invitationsForTheFounderOnly: invitationsForTheFounderOnly(settings.documentVersions),
      notices: settings.notices,
      emailWording: settings.emailWording,
      print: (line) => console.log(line),
      complain: (line) => console.error(line),
    });
  } catch (error) {
    console.error(`The command failed (${reasonOf(error)}).`);
    console.error('Check that the database is running and that its migrations have been applied.');
    process.exitCode = 1;
  } finally {
    ask.release();
    await database.close();
  }
}

await main();
