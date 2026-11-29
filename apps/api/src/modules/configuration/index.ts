import type { FeatureFlags, MinimumVersions } from '@app/contract';
import { featureFlagsSchema, versionSchema } from '@app/contract';
import { z } from 'zod';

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

const isVersion = (value: string) => versionSchema.safeParse(value).success;
const versionProblem = { error: 'must be a semantic version such as 1.4.0' };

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
});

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
