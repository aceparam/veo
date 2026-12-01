// The deployment's settings that are not secret: the domain, the name the
// product runs under, the name and city of the person who runs it, how
// people reach the operator, how long browsers are told to use HTTPS only,
// the oldest app versions still served and the versions of the documents a
// person agrees to.
// They are written once, in one file (deploy/settings.example.env shows its
// form), and everything that needs one of them takes it from here, so that
// the member app, the API and the web server cannot be given different
// answers (design decision 2).
//
//   node deploy/tools/settings.mjs build-args [file]   as `--build-arg` options for `docker build`
//   node deploy/tools/settings.mjs api-env [file]      as the API's environment, one NAME=value per line
//
// With a file, the settings are read from it. Without one they are read from
// the environment, which is how a workflow passes them from its own secrets.
// The real domain, name and addresses are never written in this repository.
//
// TO ADD A SETTING THAT IS COMPILED INTO THE PAGES, as the product's name
// (`PRODUCT_NAME`) and the name and city of the person responsible
// (`RESPONSIBLE_PERSON_NAME`, `RESPONSIBLE_PERSON_CITY`) are: name it in
// SETTING_NAMES, check it in `readSettings` without ever repeating its
// value, hand it to the exports in `wordingBuildVariables`, to the image
// build in `imageBuildArguments` and, if the API says it too, to the API in
// `apiVariables` and in the server's list (deploy/server/lib.sh). The tool
// tests then name every other place that must follow: the example file, an
// `ARG` line in deploy/web.Dockerfile, the `build` job of deploy.yml.
//
// The API is told the product's name, which its emails say, and NOT the
// name or city of the person responsible: no email says either, so neither
// is in `api-env` or on the server at all.
//
// `api-env` is everything the API is told that is not a secret. The web image
// build writes it into the image (deploy/web.Dockerfile), and the server
// gives that file to the API's container (deploy/compose.yaml), so the API
// that runs beside a web image always agrees with the member app inside it.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';

// The rule for a product name, and the catalogue's own name, come from the
// wording package itself, which the API reads them from too. Node runs its
// TypeScript sources as they are.
import {
  isCatalogueProductName,
  PRODUCT_NAME_RULE,
  PRODUCT_NAME_SETTING,
  productNameProblem,
} from '../../packages/i18n/src/product-name.ts';
// And so does the rule for the name and city of the person responsible,
// which the code that renders the documents and the sign-up screen applies
// too: a value accepted here is never shown there as a placeholder.
import {
  RESPONSIBLE_PERSON_CITY_PLACEHOLDER,
  RESPONSIBLE_PERSON_CITY_SETTING,
  RESPONSIBLE_PERSON_DETAIL_RULE,
  RESPONSIBLE_PERSON_NAME_PLACEHOLDER,
  RESPONSIBLE_PERSON_NAME_SETTING,
  responsiblePersonDetailProblem,
} from '../../packages/i18n/src/responsible-person.ts';

/** A day. Browsers forget the instruction after this long, so a mistake costs little. */
export const DEFAULT_HSTS_MAX_AGE = 86400;

/**
 * The header in which the web server tells the API the caller's network
 * address. deploy/Caddyfile sets it; the API reads it because
 * TRUSTED_PROXY_HEADER names it. scripts/caddyfile.test.mjs fails if the two
 * ever disagree.
 */
export const CALLER_ADDRESS_HEADER = 'X-Caller-Address';

/**
 * The oldest Android and iOS app versions the API serves, when the settings
 * do not say. No mobile build has been released, so this is the version every
 * build so far carries.
 */
export const DEFAULT_MINIMUM_VERSION = '0.1.0';

/** The local part of the address sign-in email is sent from (design decision 11). */
export const SENDING_ADDRESS_NAME = 'signin';

/** Where the public site serves the two documents a person agrees to. */
export const DOCUMENT_PATHS = { terms: '/terms', privacyNotice: '/privacy' };

/** The three document versions. All of them are set, or none: without them nobody can sign up. */
export const DOCUMENT_VERSION_NAMES = [
  'DOCUMENT_TERMS_VERSION',
  'DOCUMENT_PRIVACY_NOTICE_VERSION',
  'DOCUMENT_AGE_DECLARATION_VERSION',
];

/** The names in the settings file. Nothing else is read from it. */
export const SETTING_NAMES = [
  'DOMAIN',
  PRODUCT_NAME_SETTING,
  RESPONSIBLE_PERSON_NAME_SETTING,
  RESPONSIBLE_PERSON_CITY_SETTING,
  'CONTACT_EMAIL',
  'CONTACT_REPLY_DAYS',
  'HSTS_MAX_AGE',
  'MINIMUM_VERSION_ANDROID',
  'MINIMUM_VERSION_IOS',
  ...DOCUMENT_VERSION_NAMES,
];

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
// A semantic version without anything after the three numbers.
const VERSION = /^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$/;
// A document's version: a short label such as 2026-12-01 or draft-1. Narrower
// than the API's own rule on purpose, so that a value can be written into a
// file of NAME=value lines as it is.
const DOCUMENT_VERSION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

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

  // The name the deployment runs under. The message catalogue's own name is a
  // codename and the default of every other build; a deployment must say its
  // own. The value is never repeated: in the public repository's logs it
  // would tie the name to the codename.
  const productName = value(PRODUCT_NAME_SETTING);
  if (productName === undefined) {
    problems.push(
      `${PRODUCT_NAME_SETTING} is not set: a deployment runs under a name of its own, never under the name in the message catalogue`,
    );
  } else if (productNameProblem(productName) !== null) {
    problems.push(`${PRODUCT_NAME_SETTING} ${PRODUCT_NAME_RULE}`);
  } else if (isCatalogueProductName(productName)) {
    problems.push(
      `${PRODUCT_NAME_SETTING} must not be, or contain as a word, the name in the message catalogue, which is a codename`,
    );
  }

  // The person who runs the service: the full legal name, and the city in
  // India where that person is based. The terms and the privacy notice name
  // both, and the sign-up screen names the person. A deployment says them:
  // a build without either would show a placeholder in square brackets
  // where a person is about to agree to something. Neither value is ever
  // repeated: this repository and its logs must not hold them.
  const responsiblePerson = {};
  for (const [detail, name, placeholder] of [
    ['name', RESPONSIBLE_PERSON_NAME_SETTING, RESPONSIBLE_PERSON_NAME_PLACEHOLDER],
    ['city', RESPONSIBLE_PERSON_CITY_SETTING, RESPONSIBLE_PERSON_CITY_PLACEHOLDER],
  ]) {
    const given = value(name);
    if (given === undefined) {
      problems.push(
        `${name} is not set: a deployment names the person who runs the service, and would show the placeholder ${placeholder} without it`,
      );
    } else if (responsiblePersonDetailProblem(given) !== null) {
      problems.push(`${name} ${RESPONSIBLE_PERSON_DETAIL_RULE}`);
    }
    responsiblePerson[detail] = given;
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

  const minimumVersions = {};
  for (const [platform, name] of [
    ['android', 'MINIMUM_VERSION_ANDROID'],
    ['ios', 'MINIMUM_VERSION_IOS'],
  ]) {
    minimumVersions[platform] = value(name) ?? DEFAULT_MINIMUM_VERSION;
    if (!VERSION.test(minimumVersions[platform])) {
      problems.push(`${name} must be a version of three numbers, such as 1.4.0`);
    }
  }

  const [termsVersion, privacyNoticeVersion, ageDeclarationVersion] =
    DOCUMENT_VERSION_NAMES.map(value);
  const documentVersionsSet = DOCUMENT_VERSION_NAMES.filter((name) => value(name) !== undefined);
  for (const name of documentVersionsSet) {
    if (!DOCUMENT_VERSION.test(value(name))) {
      problems.push(
        `${name} must be a version of 1 to 64 letters, digits, dots and hyphens, such as 2026-12-01`,
      );
    }
  }
  if (
    documentVersionsSet.length > 0 &&
    documentVersionsSet.length < DOCUMENT_VERSION_NAMES.length
  ) {
    for (const name of DOCUMENT_VERSION_NAMES.filter((each) => value(each) === undefined)) {
      problems.push(
        `${name} is not set, and another document version is: set all three, or none to leave sign-up unavailable`,
      );
    }
  }

  if (problems.length > 0) throw new SettingsError(problems);

  const memberOrigin = `https://app.${domain}`;
  const siteOrigin = `https://${domain}`;
  return {
    domain,
    /** Where the member web app and the API are served: one origin. */
    memberOrigin,
    /** Where the public site is served. */
    siteOrigin,
    /** The name the product runs under here: on every page, and as the sender of its email. */
    productName,
    /** The full legal name of the person who runs the service, and the city in India where they are based. */
    responsibleName: responsiblePerson.name,
    responsibleCity: responsiblePerson.city,
    contactEmail,
    contactReplyDays: Number(contactReplyDays),
    hstsMaxAge: Number(hstsMaxAge),
    /** The address sign-in email is sent from, at the product's own domain. */
    emailFrom: `${SENDING_ADDRESS_NAME}@${domain}`,
    minimumVersions,
    /**
     * What a person agrees to at sign-up, or `null`: then the API serves no
     * documents and nobody can sign up, which is how the service stays
     * closed until the documents exist.
     */
    documents:
      documentVersionsSet.length === 0
        ? null
        : {
            terms: { version: termsVersion, url: `${siteOrigin}${DOCUMENT_PATHS.terms}` },
            privacyNotice: {
              version: privacyNoticeVersion,
              url: `${siteOrigin}${DOCUMENT_PATHS.privacyNotice}`,
            },
            ageDeclaration: { version: ageDeclarationVersion },
          },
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
 * What both exports are built with besides their own variables: the values
 * the wording is filled with. Each export reads them from the environment
 * of its build (apps/site/src/wording.ts, apps/member/app.config.ts). The
 * product's name is given to the API too, below, so the pages, the screens
 * and the emails cannot say different names. The name and city of the
 * person responsible are for the exports alone: the member app's sign-up
 * screen says the name, and the terms and the privacy notice say both. None
 * is an `EXPO_PUBLIC_` variable.
 */
export function wordingBuildVariables(settings) {
  return {
    [PRODUCT_NAME_SETTING]: settings.productName,
    [RESPONSIBLE_PERSON_NAME_SETTING]: settings.responsibleName,
    [RESPONSIBLE_PERSON_CITY_SETTING]: settings.responsibleCity,
  };
}

/**
 * Everything the API is told that is not a secret, so that it agrees with the
 * member app and the web server. Its secrets (the database address, the
 * signing key, the email credential) are not settings and are not here: they
 * exist on the server only, and nothing here can be used to reach or read
 * anything.
 *
 * Every value is one that `readSettings` has checked to hold no quote, `$`
 * or `#`, and no space except the single spaces between the words of the
 * product's name, so each can be written as `NAME=value` and read back
 * unchanged by anything that reads such lines.
 */
export function apiVariables(settings) {
  const { documents } = settings;
  return {
    // The member app's origin alone. Leaving the public site out is what
    // stops a script on it from calling the API (design decision 2).
    CORS_ALLOWED_ORIGINS: settings.memberOrigin,
    MEMBER_APP_ORIGIN: settings.memberOrigin,
    MEMBER_APP_URL: settings.memberOrigin,
    // The name emails are sent under and say: the one on the pages. Of the
    // wording's values this is the only one the API is told: no email names
    // the person responsible, so that name and city never reach the server.
    [PRODUCT_NAME_SETTING]: settings.productName,
    CONTACT_EMAIL: settings.contactEmail,
    CONTACT_REPLY_DAYS: String(settings.contactReplyDays),
    TRUSTED_PROXY_HEADER: CALLER_ADDRESS_HEADER,
    // The real sender, which makes every start-up guard apply (design
    // decision 6). The image could not start with the other one anyway.
    EMAIL_SENDER: 'resend',
    EMAIL_FROM: settings.emailFrom,
    MINIMUM_VERSION_ANDROID: settings.minimumVersions.android,
    MINIMUM_VERSION_IOS: settings.minimumVersions.ios,
    // All five, or none: the API refuses a part of them.
    ...(documents === null
      ? {}
      : {
          DOCUMENT_TERMS_VERSION: documents.terms.version,
          DOCUMENT_TERMS_URL: documents.terms.url,
          DOCUMENT_PRIVACY_NOTICE_VERSION: documents.privacyNotice.version,
          DOCUMENT_PRIVACY_NOTICE_URL: documents.privacyNotice.url,
          DOCUMENT_AGE_DECLARATION_VERSION: documents.ageDeclaration.version,
        }),
  };
}

/**
 * What `docker build` is given for the web image: the settings themselves, by
 * name. A setting that was left out is left out here too. The `build-args`
 * command prints one to a line, and a line can hold a space (a name of two
 * words), so read them a line at a time; deploy/README.md shows how. No
 * value can hold a line break, a double quotation mark, a backslash, `$`,
 * `#` or `=`: `readSettings` has refused any that does. The name or city
 * of the person responsible may hold an apostrophe, which is why a line is
 * taken whole and never handed to a shell to split.
 */
export function imageBuildArguments(settings) {
  const { documents } = settings;
  return {
    DOMAIN: settings.domain,
    ...wordingBuildVariables(settings),
    CONTACT_EMAIL: settings.contactEmail,
    CONTACT_REPLY_DAYS: String(settings.contactReplyDays),
    HSTS_MAX_AGE: String(settings.hstsMaxAge),
    MINIMUM_VERSION_ANDROID: settings.minimumVersions.android,
    MINIMUM_VERSION_IOS: settings.minimumVersions.ios,
    ...(documents === null
      ? {}
      : {
          DOCUMENT_TERMS_VERSION: documents.terms.version,
          DOCUMENT_PRIVACY_NOTICE_VERSION: documents.privacyNotice.version,
          DOCUMENT_AGE_DECLARATION_VERSION: documents.ageDeclaration.version,
        }),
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
