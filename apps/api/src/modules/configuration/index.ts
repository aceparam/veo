import type { Documents, FeatureFlags, MinimumVersions } from '@app/contract';
import {
  documentVersionSchema,
  FEATURE_PROFILES,
  emailAddressSchema,
  featureFlagsSchema,
  versionSchema,
} from '@app/contract';
import { isCatalogueProductName, PRODUCT_NAME_RULE, productNameProblem } from '@app/i18n';
import { z } from 'zod';

import {
  DEFAULT_SIGN_IN_ANSWER_FLOOR_MS,
  SIGN_IN_ANSWER_FLOOR_MAX_MS,
  SIGN_IN_ANSWER_FLOOR_MIN_MS,
} from '../answer-floor/index.ts';
import { PLACEHOLDER_SIGN_IN_CODE_KEY, SIGN_IN_CODE_KEY_MIN_LENGTH } from '../secrets/index.ts';

/**
 * The ways the service can send email. `development` prints each message and
 * sends nothing; `resend` hands it to the email delivery service.
 */
export const emailSenderNames = ['development', 'resend'] as const;
export type EmailSenderName = (typeof emailSenderNames)[number];

/** What the `resend` sender needs. Where it sends to is not a setting. */
export interface ResendSettings {
  /** The credential the email delivery service issued. Never logged, never sent anywhere else. */
  readonly apiKey: string;
  /** The address email is sent from, at the product's own domain. */
  readonly from: string;
}

/** How to reach the operator, as every email says. */
export interface Contact {
  readonly email: string;
  /** Working days within which a reply can be expected. */
  readonly replyDays: number;
}

/** Everything the service reads from its environment, validated once at start-up. */
export interface Configuration {
  /** Address the HTTP server binds to. */
  readonly host: string;
  readonly port: number;
  /** Connection string of the Postgres database. Only this service holds it. */
  readonly databaseUrl: string;
  /** Browser origins allowed to call the API: the member web app and the public site. */
  readonly allowedOrigins: readonly string[];
  /** The oldest Android and iOS app versions still served. */
  readonly minimumVersions: MinimumVersions;
  readonly featureFlags: FeatureFlags;
  /**
   * The server secret that sign-in codes and limit counts are hashed with.
   * Never logged, never sent.
   */
  readonly signInCodeKey: string;
  /** How email is sent. There is no default. */
  readonly emailSender: EmailSenderName;
  /** The settings of the `resend` sender. `null` with any other sender. */
  readonly resend: ResendSettings | null;
  /**
   * The request header in which the host reports the client's address, or
   * `null` when none is configured, which is only allowed with the
   * development sender while the service listens on this machine alone.
   */
  readonly trustedProxyHeader: string | null;
  /**
   * The one browser origin that may make signed-in requests: the member web
   * app. It is also one of `allowedOrigins`.
   */
  readonly memberAppOrigin: string;
  /** Where the member web app is served, with no trailing slash. Invitation links start with it. */
  readonly memberAppUrl: string;
  readonly contact: Contact;
  /**
   * The product's display name as the deployment gave it: the name emails
   * are sent under and the name in their text. `null` when none is
   * configured, which is only allowed with the development sender: the
   * message catalogue's own name, a codename, is then used.
   */
  readonly productName: string | null;
  /**
   * What a person is shown at sign-up, each at its current version, or `null`
   * when none is configured: sign-up is then unavailable.
   */
  readonly documents: Documents | null;
  /**
   * True only when `PROFILES_ON_FOR_LOCAL_TESTS` is `yes`: profiles are on
   * for this run although `PROFILES_ON` in the code is off, and whatever the
   * documents say. It exists for the member app's integration test, which
   * starts the real API on this machine. It is refused with any sender but
   * the development one, which is itself refused unless the service listens
   * on this machine alone, so no deployment can be started with it: the
   * container image listens on every address and sends real email.
   */
  readonly profilesOnForLocalTests: boolean;
  /**
   * How long, in milliseconds, the routes that request or verify a code, or
   * confirm a deletion, take at the least to answer (decision 3 of
   * `harden-sign-in`). `SIGN_IN_ANSWER_FLOOR_MS`, from 100 to 3000; 500
   * when it is not set.
   */
  readonly signInAnswerFloorMs: number;
}

export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 3001;

export interface ConfigurationProblem {
  readonly variable: string;
  readonly problem: string;
}

/**
 * The environment is missing a value or holds one that cannot be used.
 *
 * The message names each variable at fault and says what is expected. It
 * never repeats a value, because a value may be a credential.
 */
export class ConfigurationError extends Error {
  readonly problems: readonly ConfigurationProblem[];

  constructor(problems: readonly ConfigurationProblem[]) {
    super(
      [
        'The environment configuration is not valid:',
        ...problems.map(({ variable, problem }) => `- ${variable} ${problem}`),
        'See .env.example for every variable and an example value.',
      ].join('\n'),
    );
    this.name = 'ConfigurationError';
    this.problems = problems;
  }
}

const required = () => z.string({ error: 'is required but is not set' });

function isPostgresUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const { protocol } = new URL(value);
  return protocol === 'postgres:' || protocol === 'postgresql:';
}

/** True for `https://app.example.test`; false for anything with a path, query or trailing slash. */
function isOrigin(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
}

/** True for an `http` or `https` address. */
function isWebAddress(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const { protocol } = new URL(value);
  return protocol === 'http:' || protocol === 'https:';
}

/**
 * True for a web address that text can be added to: no query, no fragment and
 * no user name. An invitation link is this address, a path and the code.
 */
function isPlainWebAddress(value: string): boolean {
  if (!isWebAddress(value) || value.includes('?') || value.includes('#')) return false;
  const url = new URL(value);
  return url.username === '' && url.password === '';
}

/**
 * Whether a listening address is reachable from this machine alone. Settings
 * that would be dangerous on a reachable server are allowed only then. This
 * is decided from the address and from nothing else: not from `NODE_ENV`, and
 * not from any other variable that says what kind of environment this is.
 */
export function listensOnlyLocally(host: string): boolean {
  const name = host.toLowerCase();
  return name === 'localhost' || name === '::1' || /^127(\.\d{1,3}){3}$/.test(name);
}

const isVersion = (value: string) => versionSchema.safeParse(value).success;
const versionProblem = { error: 'must be a semantic version such as 1.4.0' };

const documentVersion = () =>
  z.string().refine((value) => documentVersionSchema.safeParse(value).success, {
    error: 'must be a version of 1 to 64 characters, such as 2026-12-01',
  });
const documentAddress = () =>
  z.string().refine(isWebAddress, {
    error: 'must be the address the document can be read at, such as https://example.test/terms',
  });

const databaseUrlSchema = required().refine(isPostgresUrl, {
  error: 'must be a Postgres connection string that starts with postgres://',
});

const memberAppUrlSchema = required()
  .refine(isPlainWebAddress, {
    error:
      'must be the address of the member web app, such as https://app.example.test, with no query and no fragment',
  })
  .transform((value) => value.replace(/\/+$/, ''));

const environmentSchema = z.object({
  HOST: z.string().default(DEFAULT_HOST),
  PORT: z
    .string()
    .default(String(DEFAULT_PORT))
    .refine((value) => /^\d{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65535, {
      error: 'must be a whole number from 1 to 65535',
    })
    .transform(Number),
  DATABASE_URL: databaseUrlSchema,
  CORS_ALLOWED_ORIGINS: required()
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin !== ''),
    )
    .refine((origins) => origins.length > 0 && origins.every(isOrigin), {
      error:
        'must be a comma-separated list of origins such as https://app.example.test, each with no path and no trailing slash',
    }),
  MINIMUM_VERSION_ANDROID: required().refine(isVersion, versionProblem),
  MINIMUM_VERSION_IOS: required().refine(isVersion, versionProblem),
  FEATURE_FLAGS: z
    .string()
    .default('{}')
    .transform((value, context) => {
      let json: unknown;
      try {
        json = JSON.parse(value);
      } catch {
        json = undefined;
      }
      const flags = featureFlagsSchema.safeParse(json);
      if (flags.success && Object.hasOwn(flags.data, FEATURE_PROFILES)) {
        context.addIssue({
          code: 'custom',
          message: `must be a JSON object of flag names that does not name "${FEATURE_PROFILES}": that switch is PROFILES_ON in the code, which the service reports itself`,
        });
        return z.NEVER;
      }
      if (flags.success) return flags.data;
      context.addIssue({
        code: 'custom',
        message:
          'must be a JSON object of flag names to true or false, for example {"exampleFlag":false}',
      });
      return z.NEVER;
    }),
  SIGN_IN_CODE_KEY: required().refine((value) => value.length >= SIGN_IN_CODE_KEY_MIN_LENGTH, {
    error: `must be at least ${SIGN_IN_CODE_KEY_MIN_LENGTH} characters of random text, for example from "openssl rand -base64 48"`,
  }),
  EMAIL_SENDER: z.enum(emailSenderNames, {
    error: (issue) =>
      issue.input === undefined
        ? 'is required but is not set'
        : `must be one of: ${emailSenderNames.join(', ')}`,
  }),
  RESEND_API_KEY: z
    .string()
    .regex(/^[\x21-\x7e]{8,200}$/, {
      error:
        'must be the credential exactly as the email delivery service shows it: 8 to 200 characters with no spaces',
    })
    .optional(),
  EMAIL_FROM: z
    .string()
    .refine((value) => emailAddressSchema.safeParse(value).success, {
      error: 'must be one email address, such as signin@example.com, with no name around it',
    })
    .transform((value) => emailAddressSchema.parse(value))
    .optional(),
  TRUSTED_PROXY_HEADER: z
    .string()
    .regex(/^[A-Za-z0-9-]{1,64}$/, {
      error: 'must be the name of one request header, such as X-Caller-Address',
    })
    .optional(),
  MEMBER_APP_ORIGIN: required().refine(isOrigin, {
    error:
      'must be one origin such as https://app.example.test, with no path and no trailing slash',
  }),
  MEMBER_APP_URL: memberAppUrlSchema,
  CONTACT_EMAIL: required().refine((value) => emailAddressSchema.safeParse(value).success, {
    error: 'must be an email address',
  }),
  CONTACT_REPLY_DAYS: required()
    .refine((value) => /^[1-9]\d{0,1}$/.test(value), {
      error: 'must be a whole number of working days from 1 to 99',
    })
    .transform(Number),
  PRODUCT_NAME: z
    .string()
    .refine((value) => productNameProblem(value) === null, { error: PRODUCT_NAME_RULE })
    .optional(),
  DOCUMENT_TERMS_VERSION: documentVersion().optional(),
  DOCUMENT_TERMS_URL: documentAddress().optional(),
  DOCUMENT_PRIVACY_NOTICE_VERSION: documentVersion().optional(),
  DOCUMENT_PRIVACY_NOTICE_URL: documentAddress().optional(),
  DOCUMENT_AGE_DECLARATION_VERSION: documentVersion().optional(),
  SIGN_IN_ANSWER_FLOOR_MS: z
    .string()
    .refine(
      (value) =>
        /^[1-9]\d{2,3}$/.test(value) &&
        Number(value) >= SIGN_IN_ANSWER_FLOOR_MIN_MS &&
        Number(value) <= SIGN_IN_ANSWER_FLOOR_MAX_MS,
      {
        error: `must be a whole number of milliseconds from ${SIGN_IN_ANSWER_FLOOR_MIN_MS} to ${SIGN_IN_ANSWER_FLOOR_MAX_MS}`,
      },
    )
    .transform(Number)
    .optional(),
  // Test-only: see `Configuration.profilesOnForLocalTests`.
  PROFILES_ON_FOR_LOCAL_TESTS: z
    .enum(['yes', 'no'], { error: 'must be "yes" or "no", and is for tests on this machine only' })
    .optional(),
  // Not settings of this service: Node and the database driver read these
  // two themselves. They are looked at so that a real sender can refuse them.
  NODE_TLS_REJECT_UNAUTHORIZED: z.string().optional(),
  PGSSLMODE: z.string().optional(),
});

/** The five variables that describe the documents. They are set together or not at all. */
const documentVariables = [
  'DOCUMENT_TERMS_VERSION',
  'DOCUMENT_TERMS_URL',
  'DOCUMENT_PRIVACY_NOTICE_VERSION',
  'DOCUMENT_PRIVACY_NOTICE_URL',
  'DOCUMENT_AGE_DECLARATION_VERSION',
] as const;

const NOT_ON_A_REACHABLE_ADDRESS =
  'HOST is an address other machines can reach (anything but 127.0.0.1, ::1 or localhost)';
const WITH_A_REAL_SENDER = 'EMAIL_SENDER is not "development" (whatever HOST is)';

/**
 * Values of `sslmode` under which the database's certificate is not checked,
 * here or in the driver's next major version, or no encryption is asked for
 * by name. `PGSSLMODE` is held to the same list: the driver reads it when
 * the address says nothing.
 */
const UNVERIFIED_SSL_MODES = ['disable', 'allow', 'prefer', 'no-verify'];

/** Whether a database address asks for a connection whose certificate is not checked. */
function skipsCertificateCheck(databaseUrl: string): boolean {
  const parameters = new URL(databaseUrl).searchParams;
  const said = (name: string) => parameters.getAll(name).map((value) => value.trim().toLowerCase());
  return (
    said('sslmode').some((mode) => UNVERIFIED_SSL_MODES.includes(mode)) ||
    // The driver also reads the mode from a parameter called `ssl`.
    said('ssl').some((mode) => UNVERIFIED_SSL_MODES.includes(mode)) ||
    // Makes `sslmode=require` mean what it means to libpq: no check of the certificate.
    said('uselibpqcompat').includes('true')
  );
}

/**
 * Whether a database address asks, in so many words, for an encrypted
 * connection whose certificate is checked fully: `sslmode=verify-full`, and
 * no other `sslmode` beside it. An address that says nothing is not one: the
 * driver would then connect without encryption to a database that let it.
 */
function asksForFullCertificateCheck(databaseUrl: string): boolean {
  const modes = new URL(databaseUrl).searchParams.getAll('sslmode');
  return modes.length > 0 && modes.every((mode) => mode === 'verify-full');
}

/**
 * The rules that involve more than one variable. They are checked once every
 * variable is usable on its own.
 *
 * Two things decide how strict they are. With the development sender, the
 * listening address does: on this machine alone, the placeholder key and a
 * missing caller's-address header are allowed. With any other sender nothing
 * is allowed, whatever the listening address: a service behind a proxy or a
 * tunnel listens on this machine and is reachable all the same.
 */
function problemsBetween(values: z.infer<typeof environmentSchema>): ConfigurationProblem[] {
  const problems: ConfigurationProblem[] = [];
  const realSender = values.EMAIL_SENDER !== 'development';
  const reachable = !listensOnlyLocally(values.HOST);

  if (realSender || reachable) {
    const when = realSender ? WITH_A_REAL_SENDER : NOT_ON_A_REACHABLE_ADDRESS;
    if (values.SIGN_IN_CODE_KEY === PLACEHOLDER_SIGN_IN_CODE_KEY) {
      problems.push({
        variable: 'SIGN_IN_CODE_KEY',
        problem: `must not be the placeholder from .env.example, which is public, when ${when}`,
      });
    }
    if (!realSender) {
      problems.push({
        variable: 'EMAIL_SENDER',
        problem: `must not be "development", which prints every sign-in code to standard output, when ${when}`,
      });
    }
    if (values.TRUSTED_PROXY_HEADER === undefined) {
      problems.push({
        variable: 'TRUSTED_PROXY_HEADER',
        problem: `is required when ${when}: without it every caller would share one limit`,
      });
    }
  }

  // Profiles switched on for a test, past the code's switch and the
  // documents: only with the sender that sends nothing, which the rules above
  // already allow only while the service listens on this machine alone.
  if (values.PROFILES_ON_FOR_LOCAL_TESTS === 'yes' && (realSender || reachable)) {
    problems.push({
      variable: 'PROFILES_ON_FOR_LOCAL_TESTS',
      problem: `must not be "yes" when ${realSender ? WITH_A_REAL_SENDER : NOT_ON_A_REACHABLE_ADDRESS}: it switches profiles on whatever the documents in force say, for tests on this machine only`,
    });
  }

  if (values.EMAIL_SENDER === 'resend') {
    for (const variable of ['RESEND_API_KEY', 'EMAIL_FROM'] as const) {
      if (values[variable] === undefined) {
        problems.push({ variable, problem: 'is required when EMAIL_SENDER is "resend"' });
      }
    }
  }

  if (realSender) {
    // A service that sends real email is a deployment, and a deployment runs
    // under its own name: never under the catalogue's, which is a codename.
    if (values.PRODUCT_NAME === undefined) {
      problems.push({
        variable: 'PRODUCT_NAME',
        problem: `is required when ${WITH_A_REAL_SENDER}: it is the name emails are sent under, and the name in the message catalogue is a codename`,
      });
    } else if (isCatalogueProductName(values.PRODUCT_NAME)) {
      problems.push({
        variable: 'PRODUCT_NAME',
        problem: `must not be, or contain as a word, the name in the message catalogue, which is a codename, when ${WITH_A_REAL_SENDER}`,
      });
    }
    if (skipsCertificateCheck(values.DATABASE_URL)) {
      problems.push({
        variable: 'DATABASE_URL',
        problem: `must not switch off the check of the database's certificate (sslmode or ssl set to disable, allow, prefer or no-verify, or uselibpqcompat=true) when ${WITH_A_REAL_SENDER}. Use sslmode=verify-full`,
      });
    } else if (!asksForFullCertificateCheck(values.DATABASE_URL)) {
      // Not enough to switch nothing off: the address has to ask for the
      // check by name, or a database that accepts unencrypted connections
      // would be given one.
      problems.push({
        variable: 'DATABASE_URL',
        problem: `must say sslmode=verify-full, and nothing else for sslmode, so that the connection is encrypted and the database's certificate is checked, when ${WITH_A_REAL_SENDER}`,
      });
    }
    if (UNVERIFIED_SSL_MODES.includes(values.PGSSLMODE?.toLowerCase() ?? '')) {
      problems.push({
        variable: 'PGSSLMODE',
        problem: `must not be disable, allow, prefer or no-verify, which switch off the check of the database's certificate, when ${WITH_A_REAL_SENDER}`,
      });
    }
    if (values.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
      problems.push({
        variable: 'NODE_TLS_REJECT_UNAUTHORIZED',
        problem: `must not be 0, which switches off certificate checking for every connection the service makes, when ${WITH_A_REAL_SENDER}`,
      });
    }
  }

  if (!values.CORS_ALLOWED_ORIGINS.includes(values.MEMBER_APP_ORIGIN)) {
    problems.push({
      variable: 'MEMBER_APP_ORIGIN',
      problem: 'must also be listed in CORS_ALLOWED_ORIGINS',
    });
  }
  if (new URL(values.MEMBER_APP_URL).origin !== values.MEMBER_APP_ORIGIN) {
    problems.push({
      variable: 'MEMBER_APP_URL',
      problem: 'must be an address on MEMBER_APP_ORIGIN',
    });
  }

  const documentsSet = documentVariables.filter((name) => values[name] !== undefined);
  if (documentsSet.length > 0 && documentsSet.length < documentVariables.length) {
    for (const name of documentVariables.filter((variable) => values[variable] === undefined)) {
      problems.push({
        variable: name,
        problem:
          'is required because another DOCUMENT_ variable is set: set all five, or none to make sign-up unavailable',
      });
    }
  }
  return problems;
}

function documentsOf(values: z.infer<typeof environmentSchema>): Documents | null {
  const {
    DOCUMENT_TERMS_VERSION: termsVersion,
    DOCUMENT_TERMS_URL: termsUrl,
    DOCUMENT_PRIVACY_NOTICE_VERSION: privacyNoticeVersion,
    DOCUMENT_PRIVACY_NOTICE_URL: privacyNoticeUrl,
    DOCUMENT_AGE_DECLARATION_VERSION: ageDeclarationVersion,
  } = values;
  if (
    termsVersion === undefined ||
    termsUrl === undefined ||
    privacyNoticeVersion === undefined ||
    privacyNoticeUrl === undefined ||
    ageDeclarationVersion === undefined
  ) {
    return null;
  }
  return {
    terms: { version: termsVersion, url: termsUrl },
    privacyNotice: { version: privacyNoticeVersion, url: privacyNoticeUrl },
    ageDeclaration: { version: ageDeclarationVersion },
  };
}

type Environment = Readonly<Record<string, string | undefined>>;

/** Keeps only the named variables. A variable set to nothing but spaces counts as not set. */
function pick(environment: Environment, names: readonly string[]): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const name of names) {
    const value = environment[name]?.trim();
    if (value) picked[name] = value;
  }
  return picked;
}

function problemsOf(error: z.ZodError): ConfigurationProblem[] {
  return error.issues.map((issue) => ({
    variable: String(issue.path[0]),
    problem: issue.message,
  }));
}

/**
 * Reads and validates the service configuration, normally from `process.env`.
 * Throws a `ConfigurationError` naming every variable that is missing or
 * unusable, so that the service stops before it starts listening.
 */
export function loadConfiguration(environment: Environment): Configuration {
  const parsed = environmentSchema.safeParse(
    pick(environment, Object.keys(environmentSchema.shape)),
  );
  if (!parsed.success) throw new ConfigurationError(problemsOf(parsed.error));

  const values = parsed.data;
  const between = problemsBetween(values);
  if (between.length > 0) throw new ConfigurationError(between);

  return {
    host: values.HOST,
    port: values.PORT,
    databaseUrl: values.DATABASE_URL,
    allowedOrigins: values.CORS_ALLOWED_ORIGINS,
    minimumVersions: {
      android: values.MINIMUM_VERSION_ANDROID,
      ios: values.MINIMUM_VERSION_IOS,
    },
    featureFlags: values.FEATURE_FLAGS,
    signInCodeKey: values.SIGN_IN_CODE_KEY,
    emailSender: values.EMAIL_SENDER,
    resend:
      values.EMAIL_SENDER === 'resend' &&
      values.RESEND_API_KEY !== undefined &&
      values.EMAIL_FROM !== undefined
        ? { apiKey: values.RESEND_API_KEY, from: values.EMAIL_FROM }
        : null,
    trustedProxyHeader: values.TRUSTED_PROXY_HEADER ?? null,
    memberAppOrigin: values.MEMBER_APP_ORIGIN,
    memberAppUrl: values.MEMBER_APP_URL,
    contact: { email: values.CONTACT_EMAIL, replyDays: values.CONTACT_REPLY_DAYS },
    productName: values.PRODUCT_NAME ?? null,
    documents: documentsOf(values),
    profilesOnForLocalTests: values.PROFILES_ON_FOR_LOCAL_TESTS === 'yes',
    signInAnswerFloorMs: values.SIGN_IN_ANSWER_FLOOR_MS ?? DEFAULT_SIGN_IN_ANSWER_FLOOR_MS,
  };
}

/**
 * The one value the `migrate` command needs, validated the same way. It is
 * all that command reads, so it can run where no other secret is present.
 */
export function loadDatabaseUrl(environment: Environment): string {
  return loadOperatorSettings(environment, { memberAppUrl: false }).databaseUrl;
}

/** What the operator's commands read from the environment. */
export interface OperatorSettings {
  readonly databaseUrl: string;
  /**
   * Where the member web app is served, with no trailing slash, for the
   * command that prints invitation links. `null` for every other command,
   * which does not read it.
   */
  readonly memberAppUrl: string | null;
  /**
   * The three versions of what a person agrees to, as the service is
   * configured with them, for the command that creates invitations: it
   * makes one only for the founder while any is a draft. `null` when none is
   * configured, or the command does not read them.
   */
  readonly documentVersions: {
    readonly terms: string;
    readonly privacyNotice: string;
    readonly ageDeclaration: string;
  } | null;
}

/**
 * Reads what one operator command needs, and nothing else. Every command
 * needs the database address. Only the command that prints invitation links
 * also needs the address of the member web app, and reads the three
 * document versions. None needs the signing key, the sending credential or
 * anything else the service holds, so a command can run in a place that
 * was given no other secret. Each value is validated as the service
 * validates it.
 */
export function loadOperatorSettings(
  environment: Environment,
  needs: { readonly memberAppUrl: boolean; readonly documentVersions?: boolean },
): OperatorSettings {
  const versions = needs.documentVersions === true;
  const versionNames = [
    'DOCUMENT_TERMS_VERSION',
    'DOCUMENT_PRIVACY_NOTICE_VERSION',
    'DOCUMENT_AGE_DECLARATION_VERSION',
  ] as const;
  const parsed = z
    .object({
      DATABASE_URL: databaseUrlSchema,
      // Not looked at, whatever it holds, by a command that does not need it.
      MEMBER_APP_URL: needs.memberAppUrl ? memberAppUrlSchema : z.string().optional(),
      DOCUMENT_TERMS_VERSION: versions ? documentVersion().optional() : z.string().optional(),
      DOCUMENT_PRIVACY_NOTICE_VERSION: versions
        ? documentVersion().optional()
        : z.string().optional(),
      DOCUMENT_AGE_DECLARATION_VERSION: versions
        ? documentVersion().optional()
        : z.string().optional(),
    })
    .safeParse(pick(environment, ['DATABASE_URL', 'MEMBER_APP_URL', ...versionNames]));
  if (!parsed.success) throw new ConfigurationError(problemsOf(parsed.error));
  const values = parsed.data;
  let documentVersions: OperatorSettings['documentVersions'] = null;
  if (versions) {
    const set = versionNames.filter((name) => values[name] !== undefined);
    if (set.length > 0 && set.length < versionNames.length) {
      throw new ConfigurationError(
        versionNames
          .filter((name) => values[name] === undefined)
          .map((variable) => ({
            variable,
            problem: 'is required because another DOCUMENT_ version is set: set all three, or none',
          })),
      );
    }
    if (
      values.DOCUMENT_TERMS_VERSION !== undefined &&
      values.DOCUMENT_PRIVACY_NOTICE_VERSION !== undefined &&
      values.DOCUMENT_AGE_DECLARATION_VERSION !== undefined
    ) {
      documentVersions = {
        terms: values.DOCUMENT_TERMS_VERSION,
        privacyNotice: values.DOCUMENT_PRIVACY_NOTICE_VERSION,
        ageDeclaration: values.DOCUMENT_AGE_DECLARATION_VERSION,
      };
    }
  }
  return {
    databaseUrl: values.DATABASE_URL,
    memberAppUrl: needs.memberAppUrl ? (values.MEMBER_APP_URL ?? null) : null,
    documentVersions,
  };
}

/** What `members:notify` reads for a dry run: the wording's settings, and no secret. */
export interface NoticeWordingSettings {
  readonly databaseUrl: string;
  readonly contact: Contact;
  readonly productName: string | null;
  readonly documents: Documents | null;
  /** The most emails a day: `EMAIL_DAILY_ALLOWANCE`, or `null` for the default. */
  readonly emailDailyAllowance: number | null;
}

const emailDailyAllowanceSchema = z
  .string()
  .refine((value) => /^[1-9]\d{0,4}$/.test(value), {
    error: 'must be a whole number of emails a day, from 1 to 99999',
  })
  .transform(Number)
  .optional();

/**
 * Reads what `members:notify` needs to word a notice and count its
 * recipients, validated as the service validates it: the database address,
 * the contact address and reply time, the product name and the documents.
 * No secret: a dry run can be made where none was given. A run that sends
 * reads the service's whole configuration with `loadConfiguration`, and the
 * daily allowance with `loadEmailDailyAllowance`.
 */
export function loadNoticeWordingSettings(environment: Environment): NoticeWordingSettings {
  const schema = environmentSchema.pick({
    DATABASE_URL: true,
    CONTACT_EMAIL: true,
    CONTACT_REPLY_DAYS: true,
    PRODUCT_NAME: true,
    DOCUMENT_TERMS_VERSION: true,
    DOCUMENT_TERMS_URL: true,
    DOCUMENT_PRIVACY_NOTICE_VERSION: true,
    DOCUMENT_PRIVACY_NOTICE_URL: true,
    DOCUMENT_AGE_DECLARATION_VERSION: true,
  });
  const parsed = schema.safeParse(pick(environment, Object.keys(schema.shape)));
  if (!parsed.success) throw new ConfigurationError(problemsOf(parsed.error));
  const values = parsed.data;
  const documentsSet = documentVariables.filter((name) => values[name] !== undefined);
  if (documentsSet.length > 0 && documentsSet.length < documentVariables.length) {
    throw new ConfigurationError(
      documentVariables
        .filter((variable) => values[variable] === undefined)
        .map((variable) => ({
          variable,
          problem:
            'is required because another DOCUMENT_ variable is set: set all five, or none to make sign-up unavailable',
        })),
    );
  }
  return {
    databaseUrl: values.DATABASE_URL,
    contact: { email: values.CONTACT_EMAIL, replyDays: values.CONTACT_REPLY_DAYS },
    productName: values.PRODUCT_NAME ?? null,
    documents: documentsOf(values as z.infer<typeof environmentSchema>),
    emailDailyAllowance: loadEmailDailyAllowance(environment),
  };
}

/** `EMAIL_DAILY_ALLOWANCE`, validated, or `null` when it is not set. */
export function loadEmailDailyAllowance(environment: Environment): number | null {
  const parsed = z
    .object({ EMAIL_DAILY_ALLOWANCE: emailDailyAllowanceSchema })
    .safeParse(pick(environment, ['EMAIL_DAILY_ALLOWANCE']));
  if (!parsed.success) throw new ConfigurationError(problemsOf(parsed.error));
  return parsed.data.EMAIL_DAILY_ALLOWANCE ?? null;
}
