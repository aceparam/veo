// The deployment's settings that are not secret: the domain, how people reach
// the operator, and how long browsers are told to use HTTPS only. They are
// written once, in one file (deploy/settings.example.env shows its form), and
// everything that needs one of them takes it from here, so that the member
// app, the API and the web server cannot be given different answers (design
// decision 2).
//
//   node deploy/tools/settings.mjs build-args [file]   as `--build-arg` options for `docker build`
//   node deploy/tools/settings.mjs api-env [file]      as the API's environment, one NAME=value per line
//
// With a file, the settings are read from it. Without one they are read from
// the environment, which is how a workflow passes them from its own secrets.
// The real domain and addresses are never written in this repository.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';

/** A day. Browsers forget the instruction after this long, so a mistake costs little. */
export const DEFAULT_HSTS_MAX_AGE = 86400;

/**
 * The header in which the web server tells the API the caller's network
 * address. deploy/Caddyfile sets it; the API reads it because
 * TRUSTED_PROXY_HEADER names it. scripts/caddyfile.test.mjs fails if the two
 * ever disagree.
 */
export const CALLER_ADDRESS_HEADER = 'X-Caller-Address';

/** The names in the settings file. Nothing else is read from it. */
export const SETTING_NAMES = ['DOMAIN', 'CONTACT_EMAIL', 'CONTACT_REPLY_DAYS', 'HSTS_MAX_AGE'];

/** A setting is missing or cannot be used. The message names it and never repeats its value. */
export class SettingsError extends Error {
  constructor(problems) {
    super(
      [
        'The deployment settings are not valid:',
        ...problems.map((problem) => `- ${problem}`),
        'See deploy/settings.example.env for each setting and an example value.',
      ].join('\n'),
    );
    this.name = 'SettingsError';
  }
}

// A host name as it is written in DNS: lower-case labels of letters, digits
// and hyphens. No scheme, port, path or trailing dot.
const DOMAIN =
  /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;
// The narrow form of an email address that the API accepts everywhere.
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/**
 * Reads and checks the settings, from an object of names to values such as
 * `process.env`. A value of nothing but spaces counts as not set.
 */
export function readSettings(environment) {
  const value = (name) => environment[name]?.trim() || undefined;
  const problems = [];

  const domain = value('DOMAIN');
  if (domain === undefined) {
    problems.push('DOMAIN is not set');
  } else if (!DOMAIN.test(domain)) {
    problems.push(
      'DOMAIN must be a bare domain in lower case, such as example.com: no "https://", no port, no path',
    );
  } else if (/^(app|www)\./.test(domain)) {
    problems.push(
      'DOMAIN must be the bare domain: "app." and "www." are added to it, so it must not start with either',
    );
  }

  const contactEmail = value('CONTACT_EMAIL');
  if (contactEmail === undefined) {
    problems.push('CONTACT_EMAIL is not set');
  } else if (!EMAIL.test(contactEmail)) {
    problems.push('CONTACT_EMAIL must be an email address');
  }

  const contactReplyDays = value('CONTACT_REPLY_DAYS');
  if (contactReplyDays === undefined) {
    problems.push('CONTACT_REPLY_DAYS is not set');
  } else if (!/^[1-9][0-9]?$/.test(contactReplyDays)) {
    problems.push('CONTACT_REPLY_DAYS must be a whole number of working days from 1 to 99');
  }

  const hstsMaxAge = value('HSTS_MAX_AGE') ?? String(DEFAULT_HSTS_MAX_AGE);
  // Two years is the most any browser honours.
  if (!/^(0|[1-9][0-9]{0,7})$/.test(hstsMaxAge) || Number(hstsMaxAge) > 63_072_000) {
    problems.push('HSTS_MAX_AGE must be a whole number of seconds from 0 to 63072000 (two years)');
  }

  if (problems.length > 0) throw new SettingsError(problems);

  const memberOrigin = `https://app.${domain}`;
  return {
    domain,
    /** Where the member web app and the API are served: one origin. */
    memberOrigin,
    /** Where the public site is served. */
    siteOrigin: `https://${domain}`,
    contactEmail,
    contactReplyDays: Number(contactReplyDays),
    hstsMaxAge: Number(hstsMaxAge),
  };
}

/** The settings in a file of `NAME=value` lines. */
export function readSettingsFile(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new SettingsError([`the settings file ${file} cannot be read`]);
  }
  return readSettings(parseEnv(text));
}

/**
 * What the member web app is built with. These are the variables the app has
 * always read; this change adds none, so Android and iOS builds are untouched.
 * The API is on the app's own origin (design decision 2).
 */
export function memberBuildVariables(settings) {
  return {
    EXPO_PUBLIC_API_BASE_URL: settings.memberOrigin,
    EXPO_PUBLIC_CONTACT_EMAIL: settings.contactEmail,
    EXPO_PUBLIC_CONTACT_REPLY_DAYS: String(settings.contactReplyDays),
    // The pilot has no store listing. Set to nothing on purpose, so that a
    // value left in the environment of the machine that builds cannot get in.
    EXPO_PUBLIC_ANDROID_STORE_URL: '',
    EXPO_PUBLIC_IOS_STORE_URL: '',
  };
}

/**
 * What the API must be told so that it agrees with the member app and the web
 * server. Its secrets (the database address, the signing key, the email
 * credential) are not settings and are not here: they exist on the server
 * only.
 */
export function apiVariables(settings) {
  return {
    // The member app's origin alone. Leaving the public site out is what
    // stops a script on it from calling the API (design decision 2).
    CORS_ALLOWED_ORIGINS: settings.memberOrigin,
    MEMBER_APP_ORIGIN: settings.memberOrigin,
    MEMBER_APP_URL: settings.memberOrigin,
    CONTACT_EMAIL: settings.contactEmail,
    CONTACT_REPLY_DAYS: String(settings.contactReplyDays),
    TRUSTED_PROXY_HEADER: CALLER_ADDRESS_HEADER,
  };
}

/** What `docker build` is given for both images: the settings themselves, by name. */
export function imageBuildArguments(settings) {
  return {
    DOMAIN: settings.domain,
    CONTACT_EMAIL: settings.contactEmail,
    CONTACT_REPLY_DAYS: String(settings.contactReplyDays),
    HSTS_MAX_AGE: String(settings.hstsMaxAge),
  };
}

function main([command, file]) {
  const settings = file === undefined ? readSettings(process.env) : readSettingsFile(file);
  if (command === 'build-args') {
    for (const [name, value] of Object.entries(imageBuildArguments(settings))) {
      console.log(`--build-arg=${name}=${value}`);
    }
  } else if (command === 'api-env') {
    for (const [name, value] of Object.entries(apiVariables(settings))) {
      console.log(`${name}=${value}`);
    }
  } else {
    console.error('Usage: node deploy/tools/settings.mjs <build-args|api-env> [settings file]');
    return 2;
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof SettingsError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
