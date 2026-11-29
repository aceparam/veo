import type { Documents, FeatureFlags, MinimumVersions } from '@app/contract';
import {
  documentVersionSchema,
  emailAddressSchema,
  featureFlagsSchema,
  versionSchema,
} from '@app/contract';
import { z } from 'zod';

import { PLACEHOLDER_SIGN_IN_CODE_KEY, SIGN_IN_CODE_KEY_MIN_LENGTH } from '../secrets/index.ts';

/** The ways the service can send email. The production sender is added with deployment. */
export const emailSenderNames = ['development'] as const;
export type EmailSenderName = (typeof emailSenderNames)[number];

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
  /**
   * The request header in which the host reports the client's address, or
   * `null` when none is configured, which is only allowed while the service
   * listens on this machine alone.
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
   * What a person is shown at sign-up, each at its current version, or `null`
   * when none is configured: sign-up is then unavailable.
   */
  readonly documents: Documents | null;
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
  TRUSTED_PROXY_HEADER: z
    .string()
    .regex(/^[A-Za-z0-9-]{1,64}$/, {
      error: 'must be the name of one request header, such as Fly-Client-IP',
    })
    .optional(),
  MEMBER_APP_ORIGIN: required().refine(isOrigin, {
    error:
      'must be one origin such as https://app.example.test, with no path and no trailing slash',
  }),
  MEMBER_APP_URL: required()
    .refine(isPlainWebAddress, {
      error:
        'must be the address of the member web app, such as https://app.example.test, with no query and no fragment',
    })
    .transform((value) => value.replace(/\/+$/, '')),
  CONTACT_EMAIL: required().refine((value) => emailAddressSchema.safeParse(value).success, {
    error: 'must be an email address',
  }),
  CONTACT_REPLY_DAYS: required()
    .refine((value) => /^[1-9]\d{0,1}$/.test(value), {
      error: 'must be a whole number of working days from 1 to 99',
    })
    .transform(Number),
  DOCUMENT_TERMS_VERSION: documentVersion().optional(),
  DOCUMENT_TERMS_URL: documentAddress().optional(),
  DOCUMENT_PRIVACY_NOTICE_VERSION: documentVersion().optional(),
  DOCUMENT_PRIVACY_NOTICE_URL: documentAddress().optional(),
  DOCUMENT_AGE_DECLARATION_VERSION: documentVersion().optional(),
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

/**
 * The rules that involve more than one variable. They are checked once every
 * variable is usable on its own.
 */
function problemsBetween(values: z.infer<typeof environmentSchema>): ConfigurationProblem[] {
  const problems: ConfigurationProblem[] = [];

  if (!listensOnlyLocally(values.HOST)) {
    if (values.SIGN_IN_CODE_KEY === PLACEHOLDER_SIGN_IN_CODE_KEY) {
      problems.push({
        variable: 'SIGN_IN_CODE_KEY',
        problem: `must not be the placeholder from .env.example, which is public, when ${NOT_ON_A_REACHABLE_ADDRESS}`,
      });
    }
    if (values.EMAIL_SENDER === 'development') {
      problems.push({
        variable: 'EMAIL_SENDER',
        problem: `must not be "development", which prints every sign-in code to standard output, when ${NOT_ON_A_REACHABLE_ADDRESS}`,
      });
    }
    if (values.TRUSTED_PROXY_HEADER === undefined) {
      problems.push({
        variable: 'TRUSTED_PROXY_HEADER',
        problem: `is required when ${NOT_ON_A_REACHABLE_ADDRESS}: without it every caller would share one limit`,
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
    trustedProxyHeader: values.TRUSTED_PROXY_HEADER ?? null,
    memberAppOrigin: values.MEMBER_APP_ORIGIN,
    memberAppUrl: values.MEMBER_APP_URL,
    contact: { email: values.CONTACT_EMAIL, replyDays: values.CONTACT_REPLY_DAYS },
    documents: documentsOf(values),
  };
}

/** The one value the `migrate` command needs, validated the same way. */
export function loadDatabaseUrl(environment: Environment): string {
  const parsed = z
    .object({ DATABASE_URL: databaseUrlSchema })
    .safeParse(pick(environment, ['DATABASE_URL']));
  if (!parsed.success) throw new ConfigurationError(problemsOf(parsed.error));
  return parsed.data.DATABASE_URL;
}
