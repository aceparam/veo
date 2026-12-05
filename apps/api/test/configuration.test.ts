import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { en } from '@app/i18n';
import { describe, expect, it } from 'vitest';

import {
  ConfigurationError,
  DEFAULT_HOST,
  DEFAULT_PORT,
  loadConfiguration,
  loadDatabaseUrl,
} from '../src/modules/configuration/index.ts';
import {
  PLACEHOLDER_SIGN_IN_CODE_KEY,
  SIGN_IN_CODE_KEY_MIN_LENGTH,
} from '../src/modules/secrets/index.ts';
import { UNREACHABLE_DATABASE_URL } from './support/app.ts';
import { documentEnvironment, TEST_SIGN_IN_CODE_KEY } from './support/environment.ts';
import { freePort, runNode, startService } from './support/process.ts';

const complete = {
  DATABASE_URL: 'postgres://app:not-a-real-password@db.example.test:5432/app',
  CORS_ALLOWED_ORIGINS: 'https://member.example.test, https://site.example.test',
  MINIMUM_VERSION_ANDROID: '1.4.0',
  MINIMUM_VERSION_IOS: '1.2.0',
  SIGN_IN_CODE_KEY: TEST_SIGN_IN_CODE_KEY,
  EMAIL_SENDER: 'development',
  MEMBER_APP_ORIGIN: 'https://member.example.test',
  MEMBER_APP_URL: 'https://member.example.test',
  CONTACT_EMAIL: 'help@example.com',
  CONTACT_REPLY_DAYS: '3',
};
const requiredVariables = Object.keys(complete) as Array<keyof typeof complete>;

/** What a server other machines can reach is configured with, apart from its email sender. */
const reachable = {
  ...complete,
  HOST: '0.0.0.0',
  TRUSTED_PROXY_HEADER: 'X-Real-Client-Address',
};

function without(name: keyof typeof complete): Record<string, string> {
  const { [name]: _removed, ...rest } = complete;
  return rest;
}

function problemsOf(environment: Record<string, string | undefined>): ConfigurationError {
  try {
    loadConfiguration(environment);
  } catch (error) {
    if (error instanceof ConfigurationError) return error;
    throw error;
  }
  throw new Error('expected the configuration to be refused');
}

describe('environment configuration', () => {
  it('reads a complete environment', () => {
    expect(
      loadConfiguration({
        ...complete,
        ...documentEnvironment,
        HOST: '127.0.0.1',
        PORT: '8080',
        FEATURE_FLAGS: '{"newHome":true,"groupChat":false}',
        TRUSTED_PROXY_HEADER: 'Fly-Client-IP',
        MEMBER_APP_URL: 'https://member.example.test/app/',
      }),
    ).toEqual({
      host: '127.0.0.1',
      port: 8080,
      databaseUrl: complete.DATABASE_URL,
      allowedOrigins: ['https://member.example.test', 'https://site.example.test'],
      minimumVersions: { android: '1.4.0', ios: '1.2.0' },
      featureFlags: { newHome: true, groupChat: false },
      signInCodeKey: TEST_SIGN_IN_CODE_KEY,
      emailSender: 'development',
      resend: null,
      trustedProxyHeader: 'Fly-Client-IP',
      memberAppOrigin: 'https://member.example.test',
      memberAppUrl: 'https://member.example.test/app',
      contact: { email: 'help@example.com', replyDays: 3 },
      productName: null,
      documents: {
        terms: { version: '2026-12-01', url: 'https://site.example.test/terms' },
        privacyNotice: { version: '2026-12-02', url: 'https://site.example.test/privacy' },
        ageDeclaration: { version: '2026-12-03' },
      },
      profilesOnForLocalTests: false,
      signInAnswerFloorMs: 500,
    });
  });

  it('uses defaults for the optional variables', () => {
    const configuration = loadConfiguration(complete);
    expect(configuration.host).toBe(DEFAULT_HOST);
    expect(configuration.port).toBe(DEFAULT_PORT);
    expect(configuration.featureFlags).toEqual({});
    expect(configuration.trustedProxyHeader).toBeNull();
    expect(configuration.productName).toBeNull();
    expect(configuration.documents).toBeNull();
  });

  it.each(requiredVariables)('refuses to load without %s and names it', (name) => {
    const error = problemsOf(without(name));
    expect(error.problems).toEqual([{ variable: name, problem: 'is required but is not set' }]);
    expect(error.message).toContain(`${name} is required but is not set`);
  });

  it('treats a variable that is set to nothing as not set', () => {
    const error = problemsOf({ ...complete, DATABASE_URL: '   ' });
    expect(error.message).toContain('DATABASE_URL is required but is not set');
  });

  it('names every missing variable at once', () => {
    const error = problemsOf({});
    expect(error.problems.map(({ variable }) => variable).sort()).toEqual(
      [...requiredVariables].sort(),
    );
  });

  it.each([
    ['DATABASE_URL', 'https://db.example.test/app'],
    ['DATABASE_URL', 'not a url'],
    ['CORS_ALLOWED_ORIGINS', 'https://member.example.test/'],
    ['CORS_ALLOWED_ORIGINS', 'https://member.example.test/app'],
    ['CORS_ALLOWED_ORIGINS', 'member.example.test'],
    ['CORS_ALLOWED_ORIGINS', '*'],
    ['CORS_ALLOWED_ORIGINS', ' , '],
    ['MINIMUM_VERSION_ANDROID', '1.4'],
    ['MINIMUM_VERSION_IOS', 'latest'],
    ['PORT', '0'],
    ['PORT', '70000'],
    ['PORT', 'http'],
    ['FEATURE_FLAGS', 'newHome'],
    ['FEATURE_FLAGS', '{"newHome":"yes"}'],
    ['FEATURE_FLAGS', '["newHome"]'],
    // The profiles switch is in the code (add-member-profiles, decision 6).
    ['FEATURE_FLAGS', '{"profiles":true}'],
    ['FEATURE_FLAGS', '{"profiles":false}'],
    ['SIGN_IN_CODE_KEY', 'x'.repeat(SIGN_IN_CODE_KEY_MIN_LENGTH - 1)],
    ['EMAIL_SENDER', 'smtp'],
    ['EMAIL_SENDER', 'Development'],
    ['EMAIL_SENDER', 'Resend'],
    ['RESEND_API_KEY', 'short'],
    ['RESEND_API_KEY', 'a credential with spaces in it'],
    ['RESEND_API_KEY', 'x'.repeat(201)],
    ['EMAIL_FROM', 'not an address'],
    ['EMAIL_FROM', 'Sign in <signin@example.com>'],
    ['EMAIL_FROM', 'signin@example.com,other@example.com'],
    ['TRUSTED_PROXY_HEADER', 'X Forwarded For'],
    ['TRUSTED_PROXY_HEADER', 'X-Client: 1'],
    ['MEMBER_APP_ORIGIN', 'https://member.example.test/'],
    ['MEMBER_APP_ORIGIN', 'https://member.example.test,https://site.example.test'],
    ['MEMBER_APP_URL', 'member.example.test'],
    ['MEMBER_APP_URL', 'https://member.example.test/#invitation'],
    ['MEMBER_APP_URL', 'https://member.example.test/?from=email'],
    ['MEMBER_APP_URL', 'https://site.example.test/app'],
    ['CONTACT_EMAIL', 'not an address'],
    ['CONTACT_REPLY_DAYS', '0'],
    ['CONTACT_REPLY_DAYS', 'soon'],
    ['CONTACT_REPLY_DAYS', '2.5'],
    ['SIGN_IN_ANSWER_FLOOR_MS', '99'],
    ['SIGN_IN_ANSWER_FLOOR_MS', '3001'],
    ['SIGN_IN_ANSWER_FLOOR_MS', '0'],
    ['SIGN_IN_ANSWER_FLOOR_MS', '500ms'],
    ['SIGN_IN_ANSWER_FLOOR_MS', '0500'],
    ['SIGN_IN_ANSWER_FLOOR_MS', '-500'],
  ])('refuses an unusable %s (%s) and names it', (name, value) => {
    const error = problemsOf({ ...complete, [name]: value });
    expect(error.problems.map(({ variable }) => variable)).toEqual([name]);
    expect(error.message).toContain(`- ${name} must be `);
  });

  it('holds the code routes to a floor of 500 ms unless SIGN_IN_ANSWER_FLOOR_MS says 100 to 3000', () => {
    expect(loadConfiguration(complete).signInAnswerFloorMs).toBe(500);
    for (const value of ['100', '800', '3000']) {
      expect(
        loadConfiguration({ ...complete, SIGN_IN_ANSWER_FLOOR_MS: value }).signInAnswerFloorMs,
      ).toBe(Number(value));
    }
  });

  it('never repeats a value in the message, because a value may be a credential', () => {
    const error = problemsOf({
      ...complete,
      DATABASE_URL: 'mysql://app:hunter2-not-real@db.example.test/app',
    });
    expect(error.message).toContain('DATABASE_URL');
    expect(error.message).not.toContain('hunter2-not-real');
    expect(error.message).not.toContain('db.example.test');
  });

  it('never repeats the sign-in code key, whatever is wrong with it', () => {
    const short = 'short-but-secret-looking';
    expect(problemsOf({ ...complete, SIGN_IN_CODE_KEY: short }).message).not.toContain(short);
    const error = problemsOf({ ...reachable, SIGN_IN_CODE_KEY: PLACEHOLDER_SIGN_IN_CODE_KEY });
    expect(error.message).not.toContain(PLACEHOLDER_SIGN_IN_CODE_KEY);
  });

  it('reads the database address alone for the migrate command', () => {
    expect(loadDatabaseUrl({ DATABASE_URL: complete.DATABASE_URL })).toBe(complete.DATABASE_URL);
    expect(() => loadDatabaseUrl({})).toThrow('DATABASE_URL is required but is not set');
  });
});

describe('the sign-in code key', () => {
  it('is required, with no default', () => {
    expect(problemsOf(without('SIGN_IN_CODE_KEY')).problems).toEqual([
      { variable: 'SIGN_IN_CODE_KEY', problem: 'is required but is not set' },
    ]);
  });

  it('is refused when it is shorter than 32 characters, by name', () => {
    const error = problemsOf({ ...complete, SIGN_IN_CODE_KEY: 'a'.repeat(31) });
    expect(error.message).toContain('- SIGN_IN_CODE_KEY must be at least 32 characters');
    expect(() =>
      loadConfiguration({ ...complete, SIGN_IN_CODE_KEY: 'a'.repeat(32) }),
    ).not.toThrow();
  });

  it.each(['127.0.0.1', '127.0.0.2', '::1', 'localhost', 'LOCALHOST'])(
    'may be the public placeholder while the service listens on %s, this machine alone',
    (host) => {
      const configuration = loadConfiguration({
        ...complete,
        HOST: host,
        SIGN_IN_CODE_KEY: PLACEHOLDER_SIGN_IN_CODE_KEY,
      });
      expect(configuration.signInCodeKey).toBe(PLACEHOLDER_SIGN_IN_CODE_KEY);
    },
  );

  it.each([
    '0.0.0.0',
    '::',
    '192.168.1.20',
    '10.0.0.5',
    'api.example.test',
    '127.0.0.1.example.test',
  ])('may not be the public placeholder while the service listens on %s', (host) => {
    const error = problemsOf({
      ...reachable,
      HOST: host,
      EMAIL_SENDER: 'development',
      SIGN_IN_CODE_KEY: PLACEHOLDER_SIGN_IN_CODE_KEY,
    });
    expect(error.problems.map(({ variable }) => variable)).toContain('SIGN_IN_CODE_KEY');
    expect(error.message).toContain('- SIGN_IN_CODE_KEY must not be the placeholder');
  });
});

describe('the name the product runs under', () => {
  it('is not asked for with the development sender: the catalogue\u2019s own name is then used', () => {
    const configuration = loadConfiguration(complete);
    expect(configuration.emailSender).toBe('development');
    expect(configuration.productName).toBeNull();
  });

  it('may be given with the development sender, the catalogue\u2019s own included, and is still held to its form', () => {
    expect(loadConfiguration({ ...complete, PRODUCT_NAME: 'Example Name' }).productName).toBe(
      'Example Name',
    );
    expect(loadConfiguration({ ...complete, PRODUCT_NAME: en['product.name'] }).productName).toBe(
      en['product.name'],
    );
    const error = problemsOf({ ...complete, PRODUCT_NAME: 'Example, Name' });
    expect(error.problems.map(({ variable }) => variable)).toEqual(['PRODUCT_NAME']);
    expect(error.message).not.toContain('Example');
  });

  it('is read from PRODUCT_NAME and from no other variable', () => {
    const decoys = Object.fromEntries(
      ['APP_NAME', 'EXPO_PUBLIC_PRODUCT_NAME', 'EMAIL_FROM_NAME', 'SENDER_NAME'].map((name) => [
        name,
        'Someone Else',
      ]),
    );
    expect(loadConfiguration({ ...complete, ...decoys }).productName).toBeNull();
  });
});

describe('the email sender', () => {
  it('is required and has no default', () => {
    const error = problemsOf(without('EMAIL_SENDER'));
    expect(error.problems).toEqual([
      { variable: 'EMAIL_SENDER', problem: 'is required but is not set' },
    ]);
  });

  it('is not chosen by NODE_ENV when it is missing', () => {
    for (const nodeEnv of ['development', 'test', 'production']) {
      const error = problemsOf({ ...without('EMAIL_SENDER'), NODE_ENV: nodeEnv });
      expect(error.message).toContain('EMAIL_SENDER is required but is not set');
    }
  });

  it.each(['0.0.0.0', '::', '192.168.1.20', 'api.example.test'])(
    'may not be the development sender while the service listens on %s, whatever NODE_ENV says',
    (host) => {
      for (const nodeEnv of [undefined, 'development', 'test', 'production', 'local']) {
        const error = problemsOf({ ...reachable, HOST: host, NODE_ENV: nodeEnv });
        expect(error.problems.map(({ variable }) => variable)).toEqual(['EMAIL_SENDER']);
        expect(error.message).toContain('- EMAIL_SENDER must not be "development"');
      }
    },
  );

  it.each(['127.0.0.1', '::1', 'localhost'])(
    'may be the development sender while the service listens on %s, whatever NODE_ENV says',
    (host) => {
      for (const nodeEnv of [undefined, 'development', 'production']) {
        const configuration = loadConfiguration({ ...complete, HOST: host, NODE_ENV: nodeEnv });
        expect(configuration.emailSender).toBe('development');
      }
    },
  );
});

/** What the deployed service is configured with: the real sender and everything it requires. */
const deployed = {
  ...complete,
  EMAIL_SENDER: 'resend',
  RESEND_API_KEY: 'test-only-sending-credential-opens-nothing',
  EMAIL_FROM: 'signin@example.com',
  // Made up. A deployment says its own name; the catalogue's is a codename.
  PRODUCT_NAME: 'Example Name',
  TRUSTED_PROXY_HEADER: 'X-Caller-Address',
  DATABASE_URL: 'postgres://app:not-a-real-password@db.example.test:5432/app?sslmode=verify-full',
};

/** Every listening address, because with a real sender the address decides nothing. */
const anyHost = ['127.0.0.1', '::1', 'localhost', '0.0.0.0', '10.0.0.5', 'api.example.test'];

describe('a real email sender', () => {
  it.each(anyHost)('loads with everything it requires, listening on %s', (host) => {
    const configuration = loadConfiguration({ ...deployed, HOST: host });
    expect(configuration.emailSender).toBe('resend');
    expect(configuration.resend).toEqual({
      apiKey: 'test-only-sending-credential-opens-nothing',
      from: 'signin@example.com',
    });
    expect(configuration.trustedProxyHeader).toBe('X-Caller-Address');
    expect(configuration.productName).toBe('Example Name');
  });

  it.each(anyHost)('refuses to go without a name of its own, listening on %s, by name', (host) => {
    const { PRODUCT_NAME: _removed, ...rest } = deployed;
    for (const nothing of [{}, { PRODUCT_NAME: '' }, { PRODUCT_NAME: '   ' }]) {
      const error = problemsOf({ ...rest, ...nothing, HOST: host });
      expect(error.problems.map(({ variable }) => variable)).toEqual(['PRODUCT_NAME']);
      expect(error.message).toContain(
        '- PRODUCT_NAME is required when EMAIL_SENDER is not "development"',
      );
    }
  });

  it('refuses the name in the message catalogue, which is a codename, in any letter case and as one of the words, without repeating it', () => {
    const name = en['product.name'];
    for (const said of [
      name,
      name.toLowerCase(),
      name.toUpperCase(),
      `${name} Club`,
      `Club-${name.toLowerCase()}`,
    ]) {
      const error = problemsOf({ ...deployed, PRODUCT_NAME: said });
      expect(error.problems.map(({ variable }) => variable)).toEqual(['PRODUCT_NAME']);
      expect(error.message).toContain(
        '- PRODUCT_NAME must not be, or contain as a word, the name in the message catalogue',
      );
      expect(error.message).not.toMatch(new RegExp(`\\b${name}\\b`, 'i'));
      expect(error.message).not.toContain('Club');
    }
    // A word that merely holds those letters is another word.
    expect(loadConfiguration({ ...deployed, PRODUCT_NAME: `${name}x` }).productName).toBe(
      `${name}x`,
    );
  });

  it.each([
    ['a comma', 'Example, Name'],
    ['a quotation mark', 'Example "Name"'],
    ['an angle bracket', 'Example <mallory@example.net>'],
    ['a line break', 'Example\nName'],
    ['an underscore', 'Example_Name'],
    ['a full stop', 'Example.com'],
    ['two spaces together', 'Example  Name'],
    ['two hyphens together', 'Example--Name'],
    ['an accented letter', 'Ex\u00e4mple'],
    ['more than 30 characters', 'A'.repeat(31)],
  ])('refuses a name with %s, by name and without repeating it', (_what, name) => {
    const error = problemsOf({ ...deployed, PRODUCT_NAME: name });
    expect(error.problems).toEqual([
      {
        variable: 'PRODUCT_NAME',
        problem:
          'may hold only unaccented letters and digits, in words joined by single spaces or single hyphens, and at most 30 characters',
      },
    ]);
    expect(error.message).not.toContain(name);
    expect(error.message).not.toContain('mallory');
  });

  it('takes a name of letters, digits, single spaces and single hyphens, up to 30 characters', () => {
    for (const name of ['Example', 'Example Name', 'Example-Name 2', 'A'.repeat(30)]) {
      expect(loadConfiguration({ ...deployed, PRODUCT_NAME: name }).productName).toBe(name);
    }
    expect(loadConfiguration({ ...deployed, PRODUCT_NAME: '  Example Name ' }).productName).toBe(
      'Example Name',
    );
  });

  it.each(anyHost)('refuses the example signing key, listening on %s, by name', (host) => {
    const error = problemsOf({
      ...deployed,
      HOST: host,
      SIGN_IN_CODE_KEY: PLACEHOLDER_SIGN_IN_CODE_KEY,
    });
    expect(error.problems.map(({ variable }) => variable)).toEqual(['SIGN_IN_CODE_KEY']);
    expect(error.message).toContain('- SIGN_IN_CODE_KEY must not be the placeholder');
    expect(error.message).not.toContain(PLACEHOLDER_SIGN_IN_CODE_KEY);
  });

  it.each(anyHost)(
    'refuses to go without the caller’s-address header, listening on %s, by name',
    (host) => {
      const { TRUSTED_PROXY_HEADER: _removed, ...rest } = deployed;
      const error = problemsOf({ ...rest, HOST: host });
      expect(error.problems.map(({ variable }) => variable)).toEqual(['TRUSTED_PROXY_HEADER']);
      expect(error.message).toContain(
        '- TRUSTED_PROXY_HEADER is required when EMAIL_SENDER is not "development"',
      );
    },
  );

  it.each(['RESEND_API_KEY', 'EMAIL_FROM'] as const)(
    'refuses to go without %s, by name',
    (name) => {
      const { [name]: _removed, ...rest } = deployed;
      for (const host of anyHost) {
        const error = problemsOf({ ...rest, HOST: host });
        expect(error.problems).toEqual([
          { variable: name, problem: 'is required when EMAIL_SENDER is "resend"' },
        ]);
      }
    },
  );

  it('names everything that is missing at once', () => {
    const error = problemsOf({
      ...complete,
      EMAIL_SENDER: 'resend',
      SIGN_IN_CODE_KEY: PLACEHOLDER_SIGN_IN_CODE_KEY,
      DATABASE_URL: `${complete.DATABASE_URL}?sslmode=no-verify`,
      NODE_TLS_REJECT_UNAUTHORIZED: '0',
      PGSSLMODE: 'no-verify',
    });
    expect(error.problems.map(({ variable }) => variable)).toEqual([
      'SIGN_IN_CODE_KEY',
      'TRUSTED_PROXY_HEADER',
      'RESEND_API_KEY',
      'EMAIL_FROM',
      'PRODUCT_NAME',
      'DATABASE_URL',
      'PGSSLMODE',
      'NODE_TLS_REJECT_UNAUTHORIZED',
    ]);
  });

  it.each([
    'sslmode=disable',
    'sslmode=no-verify',
    'sslmode=allow',
    'sslmode=prefer',
    'sslmode=NO-VERIFY',
    'sslmode=Disable',
    'sslmode=verify-full&sslmode=no-verify',
    'sslmode=no-verify&sslmode=verify-full',
    'uselibpqcompat=true',
    'sslmode=require&uselibpqcompat=true',
    'uselibpqcompat=true&sslmode=verify-full',
    'uselibpqcompat=TRUE&sslmode=require',
    'ssl=no-verify',
    'application_name=api&sslmode=prefer',
  ])('refuses a database address that says %s, by name', (parameters) => {
    for (const host of anyHost) {
      const error = problemsOf({
        ...deployed,
        HOST: host,
        DATABASE_URL: `postgres://app:not-a-real-password@db.example.test:5432/app?${parameters}`,
      });
      expect(error.problems.map(({ variable }) => variable)).toEqual(['DATABASE_URL']);
      expect(error.message).toContain(
        "- DATABASE_URL must not switch off the check of the database's certificate",
      );
      expect(error.message).toContain('Use sslmode=verify-full');
      // The address holds the database password: none of it is repeated.
      expect(error.message).not.toContain('not-a-real-password');
      expect(error.message).not.toContain('db.example.test');
    }
  });

  it.each([
    'sslmode=verify-full',
    'sslmode=verify-full&sslrootcert=/etc/app/database-ca.crt',
    'uselibpqcompat=false&sslmode=verify-full',
    'application_name=api&sslmode=verify-full',
    'sslmode=verify-full&sslmode=verify-full',
  ])('accepts a database address that says %s', (parameters) => {
    expect(() =>
      loadConfiguration({
        ...deployed,
        DATABASE_URL: `postgres://app:not-a-real-password@db.example.test:5432/app?${parameters}`,
      }),
    ).not.toThrow();
  });

  // Not switching the check off is not enough: the address has to ask for
  // it. The driver connects without encryption when the address says nothing.
  it.each([
    ['nothing after the name of the database', ''],
    ['nothing about how the connection is protected', '?application_name=api'],
    [
      'sslmode=require, which a later version of the driver will take to mean less',
      '?sslmode=require',
    ],
    ['sslmode=verify-ca', '?sslmode=verify-ca'],
    ['sslmode with nothing after it', '?sslmode='],
    ['the name in capital letters, which the driver does not read', '?SSLMODE=verify-full'],
    ['the value in capital letters', '?sslmode=VERIFY-FULL'],
    ['a second sslmode that is not verify-full', '?sslmode=verify-full&sslmode=require'],
    ['ssl=true and no sslmode', '?ssl=true'],
    ['only the authority, and no sslmode', '?sslrootcert=/etc/app/database-ca.crt'],
  ])('refuses a database address that says %s, by name', (_what, parameters) => {
    for (const host of anyHost) {
      const error = problemsOf({
        ...deployed,
        HOST: host,
        DATABASE_URL: `postgres://app:not-a-real-password@db.example.test:5432/app${parameters}`,
      });
      expect(error.problems.map(({ variable }) => variable)).toEqual(['DATABASE_URL']);
      expect(error.message).toContain('- DATABASE_URL must say sslmode=verify-full');
      // The address holds the database password: none of it is repeated.
      expect(error.message).not.toContain('not-a-real-password');
      expect(error.message).not.toContain('db.example.test');
    }
  });

  it('says one thing about a database address, not two: an address that switches the check off is refused for that', () => {
    const error = problemsOf({
      ...deployed,
      DATABASE_URL: 'postgres://app:not-a-real-password@db.example.test:5432/app?sslmode=prefer',
    });
    expect(error.problems).toHaveLength(1);
    expect(error.message).toContain('must not switch off the check');
    expect(error.message).not.toContain('must say sslmode=verify-full');
  });

  it('asks nothing of the database address with the development sender, which the local database needs', () => {
    expect(() => loadConfiguration({ ...complete })).not.toThrow();
    expect(() =>
      loadConfiguration({ ...complete, DATABASE_URL: `${complete.DATABASE_URL}?sslmode=require` }),
    ).not.toThrow();
  });

  it.each(['disable', 'no-verify', 'allow', 'prefer', 'NO-VERIFY'])(
    'refuses PGSSLMODE=%s, which the database driver reads when the address says nothing, by name',
    (mode) => {
      const error = problemsOf({ ...deployed, PGSSLMODE: mode });
      expect(error.problems.map(({ variable }) => variable)).toEqual(['PGSSLMODE']);
      expect(error.message).toContain(
        '- PGSSLMODE must not be disable, allow, prefer or no-verify',
      );
    },
  );

  it.each(['verify-full', 'require', 'verify-ca'])('accepts PGSSLMODE=%s', (mode) => {
    expect(() => loadConfiguration({ ...deployed, PGSSLMODE: mode })).not.toThrow();
  });

  it.each(anyHost)(
    'refuses certificate checking switched off for the whole process, listening on %s, by name',
    (host) => {
      const error = problemsOf({ ...deployed, HOST: host, NODE_TLS_REJECT_UNAUTHORIZED: '0' });
      expect(error.problems.map(({ variable }) => variable)).toEqual([
        'NODE_TLS_REJECT_UNAUTHORIZED',
      ]);
      expect(error.message).toContain('- NODE_TLS_REJECT_UNAUTHORIZED must not be 0');
    },
  );

  it('accepts NODE_TLS_REJECT_UNAUTHORIZED when it leaves certificate checking on', () => {
    expect(() =>
      loadConfiguration({ ...deployed, NODE_TLS_REJECT_UNAUTHORIZED: '1' }),
    ).not.toThrow();
  });

  it('is not made safe, or unsafe, by NODE_ENV', () => {
    for (const nodeEnv of ['development', 'test', 'production']) {
      const { TRUSTED_PROXY_HEADER: _removed, ...rest } = deployed;
      expect(
        problemsOf({ ...rest, NODE_ENV: nodeEnv }).problems.map(({ variable }) => variable),
      ).toEqual(['TRUSTED_PROXY_HEADER']);
      expect(() => loadConfiguration({ ...deployed, NODE_ENV: nodeEnv })).not.toThrow();
    }
  });

  it('never repeats the sending credential, whatever is wrong', () => {
    const credential = 'a credential with spaces in it';
    expect(problemsOf({ ...deployed, RESEND_API_KEY: credential }).message).not.toContain(
      credential,
    );
    const { TRUSTED_PROXY_HEADER: _removed, ...rest } = deployed;
    expect(problemsOf(rest).message).not.toContain(deployed.RESEND_API_KEY);
  });

  it('has no setting for where email is sent: an address given under any name changes nothing', () => {
    const decoys = {
      RESEND_API_URL: 'https://elsewhere.example.test/emails',
      RESEND_BASE_URL: 'https://elsewhere.example.test',
      EMAIL_API_URL: 'https://elsewhere.example.test/emails',
    };
    expect(loadConfiguration({ ...deployed, ...decoys })).toEqual(loadConfiguration(deployed));
    expect(JSON.stringify(loadConfiguration({ ...deployed, ...decoys }))).not.toContain(
      'elsewhere',
    );
  });
});

describe('the development sender, whose rules a real sender did not change', () => {
  it('needs no sending credential and no sending address, and ignores them when they are set', () => {
    expect(loadConfiguration(complete).resend).toBeNull();
    const configuration = loadConfiguration({
      ...complete,
      RESEND_API_KEY: deployed.RESEND_API_KEY,
      EMAIL_FROM: deployed.EMAIL_FROM,
    });
    expect(configuration.emailSender).toBe('development');
    expect(configuration.resend).toBeNull();
  });

  it.each(['127.0.0.1', '::1', 'localhost'])(
    'still allows, on %s, the example key, no caller’s-address header and a local database without encryption',
    (host) => {
      const configuration = loadConfiguration({
        ...complete,
        HOST: host,
        SIGN_IN_CODE_KEY: PLACEHOLDER_SIGN_IN_CODE_KEY,
        DATABASE_URL: 'postgres://app:local-dev-only@127.0.0.1:5432/app_dev?sslmode=disable',
        PGSSLMODE: 'disable',
        NODE_TLS_REJECT_UNAUTHORIZED: '0',
      });
      expect(configuration.signInCodeKey).toBe(PLACEHOLDER_SIGN_IN_CODE_KEY);
      expect(configuration.trustedProxyHeader).toBeNull();
    },
  );

  it.each(['0.0.0.0', '::', '192.168.1.20', 'api.example.test'])(
    'is still refused on %s with exactly the three problems it had, worded as before',
    (host) => {
      const error = problemsOf({
        ...complete,
        HOST: host,
        SIGN_IN_CODE_KEY: PLACEHOLDER_SIGN_IN_CODE_KEY,
      });
      const when =
        'HOST is an address other machines can reach (anything but 127.0.0.1, ::1 or localhost)';
      expect(error.problems).toEqual([
        {
          variable: 'SIGN_IN_CODE_KEY',
          problem: `must not be the placeholder from .env.example, which is public, when ${when}`,
        },
        {
          variable: 'EMAIL_SENDER',
          problem: `must not be "development", which prints every sign-in code to standard output, when ${when}`,
        },
        {
          variable: 'TRUSTED_PROXY_HEADER',
          problem: `is required when ${when}: without it every caller would share one limit`,
        },
      ]);
    },
  );
});

describe('profiles switched on for a test on this machine (PROFILES_ON_FOR_LOCAL_TESTS)', () => {
  it('is off unless it says yes', () => {
    expect(loadConfiguration(complete).profilesOnForLocalTests).toBe(false);
    expect(
      loadConfiguration({ ...complete, PROFILES_ON_FOR_LOCAL_TESTS: 'no' }).profilesOnForLocalTests,
    ).toBe(false);
    expect(
      loadConfiguration({ ...complete, PROFILES_ON_FOR_LOCAL_TESTS: 'yes' })
        .profilesOnForLocalTests,
    ).toBe(true);
  });

  it('takes nothing but yes or no', () => {
    expect(
      problemsOf({ ...complete, PROFILES_ON_FOR_LOCAL_TESTS: 'true' }).problems.map(
        ({ variable }) => variable,
      ),
    ).toEqual(['PROFILES_ON_FOR_LOCAL_TESTS']);
  });

  it.each(anyHost)('is refused with a real sender, listening on %s', (host) => {
    const error = problemsOf({ ...deployed, HOST: host, PROFILES_ON_FOR_LOCAL_TESTS: 'yes' });
    expect(error.problems.map(({ variable }) => variable)).toEqual(['PROFILES_ON_FOR_LOCAL_TESTS']);
    expect(error.message).toContain('PROFILES_ON_FOR_LOCAL_TESTS must not be "yes"');
  });

  it('is refused on an address other machines can reach, as the container image listens on', () => {
    const error = problemsOf({ ...reachable, PROFILES_ON_FOR_LOCAL_TESTS: 'yes' });
    expect(error.problems.map(({ variable }) => variable)).toContain('PROFILES_ON_FOR_LOCAL_TESTS');
  });

  it('is not made acceptable by NODE_ENV', () => {
    const error = problemsOf({ ...deployed, NODE_ENV: 'test', PROFILES_ON_FOR_LOCAL_TESTS: 'yes' });
    expect(error.problems.map(({ variable }) => variable)).toEqual(['PROFILES_ON_FOR_LOCAL_TESTS']);
  });
});

describe('the header that reports the address of the client', () => {
  it('is not needed while the service listens on this machine alone', () => {
    expect(loadConfiguration(complete).trustedProxyHeader).toBeNull();
  });

  it('is used when it is set, also on this machine', () => {
    const configuration = loadConfiguration({ ...complete, TRUSTED_PROXY_HEADER: 'Fly-Client-IP' });
    expect(configuration.trustedProxyHeader).toBe('Fly-Client-IP');
  });

  it.each(['0.0.0.0', '192.168.1.20', 'api.example.test'])(
    'is required while the service listens on %s, by name',
    (host) => {
      const { TRUSTED_PROXY_HEADER: _removed, ...rest } = reachable;
      const error = problemsOf({ ...rest, HOST: host });
      expect(error.problems.map(({ variable }) => variable)).toContain('TRUSTED_PROXY_HEADER');
      expect(error.message).toContain('- TRUSTED_PROXY_HEADER is required when HOST');
    },
  );
});

describe('the member web app', () => {
  it('must be one of the origins allowed to call the API', () => {
    const error = problemsOf({ ...complete, CORS_ALLOWED_ORIGINS: 'https://site.example.test' });
    expect(error.problems).toEqual([
      { variable: 'MEMBER_APP_ORIGIN', problem: 'must also be listed in CORS_ALLOWED_ORIGINS' },
    ]);
  });

  it('is served at an address on its own origin, kept without a trailing slash', () => {
    expect(
      loadConfiguration({ ...complete, MEMBER_APP_URL: 'https://member.example.test/app//' })
        .memberAppUrl,
    ).toBe('https://member.example.test/app');
    expect(
      problemsOf({ ...complete, MEMBER_APP_URL: 'https://site.example.test' }).problems,
    ).toEqual([{ variable: 'MEMBER_APP_URL', problem: 'must be an address on MEMBER_APP_ORIGIN' }]);
  });
});

describe('the documents shown at sign-up', () => {
  const names = Object.keys(documentEnvironment) as Array<keyof typeof documentEnvironment>;

  it('are absent when none of their variables is set', () => {
    expect(loadConfiguration(complete).documents).toBeNull();
  });

  it.each(names)('are refused when only %s is missing, which is named', (name) => {
    const { [name]: _removed, ...rest } = documentEnvironment;
    const error = problemsOf({ ...complete, ...rest });
    expect(error.problems.map(({ variable }) => variable)).toEqual([name]);
  });

  it.each([
    ['DOCUMENT_TERMS_VERSION', 'v'.repeat(65)],
    ['DOCUMENT_TERMS_URL', 'site.example.test/terms'],
    ['DOCUMENT_PRIVACY_NOTICE_URL', 'ftp://site.example.test/privacy'],
  ])('are refused with an unusable %s', (name, value) => {
    const error = problemsOf({ ...complete, ...documentEnvironment, [name]: value });
    expect(error.problems.map(({ variable }) => variable)).toEqual([name]);
  });
});

describe('.env.example', () => {
  const example = parseEnv(readFileSync(new URL('../.env.example', import.meta.url), 'utf8'));

  it('is a complete, valid configuration', () => {
    expect(() => loadConfiguration(example)).not.toThrow();
  });

  it('lists every variable the service reads', () => {
    for (const name of [
      ...requiredVariables,
      ...Object.keys(documentEnvironment),
      'HOST',
      'PORT',
      'FEATURE_FLAGS',
    ]) {
      expect(example).toHaveProperty(name);
    }
    // Present, but only as comments: the header has no value that suits
    // every host, and the real sender's three settings belong to no local
    // file. The name a deployment runs under is written nowhere in the
    // repository at all.
    const text = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
    for (const name of ['TRUSTED_PROXY_HEADER', 'RESEND_API_KEY', 'EMAIL_FROM', 'PRODUCT_NAME']) {
      expect(text).toMatch(new RegExp(`^# ${name}=$`, 'm'));
      expect(example).not.toHaveProperty(name);
    }
  });

  it('names both senders, and holds no sending credential', () => {
    const text = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
    expect(example.EMAIL_SENDER).toBe('development');
    expect(text).toContain('"resend"');
    // Nothing in the form of the delivery service's credential.
    expect(text).not.toMatch(/\bre_[A-Za-z0-9_]{8,}/);
  });

  it('gives the sign-in code key the public placeholder, which only a local service accepts', () => {
    expect(example.SIGN_IN_CODE_KEY).toBe(PLACEHOLDER_SIGN_IN_CODE_KEY);
    expect(example.HOST).toBe('127.0.0.1');
    expect(() => loadConfiguration({ ...example, HOST: '0.0.0.0' })).toThrow(ConfigurationError);
  });

  it('uses addresses that belong to nobody', () => {
    expect(example.CONTACT_EMAIL).toMatch(/@example\.com$/);
    for (const name of ['MEMBER_APP_ORIGIN', 'MEMBER_APP_URL', 'DOCUMENT_TERMS_URL']) {
      expect(new URL(example[name] ?? '').hostname).toBe('localhost');
    }
  });

  it('points only at this machine, so it cannot hold a real credential', () => {
    for (const name of ['DATABASE_URL', 'TEST_DATABASE_URL']) {
      expect(new URL(example[name] ?? '').hostname).toBe('127.0.0.1');
    }
  });
});

/** An address where nothing listens, written the way a deployed service's address must be. */
const UNREACHABLE_AND_CHECKED = `${UNREACHABLE_DATABASE_URL}?sslmode=verify-full`;

describe('start-up', () => {
  it.each(requiredVariables)(
    'stops with a message naming %s when it is missing, and does not listen',
    async (name) => {
      const port = await freePort();
      const finished = await runNode('src/main.ts', {
        ...without(name),
        ...(name === 'DATABASE_URL' ? {} : { DATABASE_URL: UNREACHABLE_DATABASE_URL }),
        PORT: String(port),
      });

      expect(finished.exitCode).toBe(1);
      expect(finished.stderr).toContain('The API cannot start.');
      expect(finished.stderr).toContain(`${name} is required but is not set`);
      expect(finished.stdout).not.toContain('listening');
      await expect(fetch(`http://127.0.0.1:${port}/v1/health`)).rejects.toThrow();
    },
  );

  it.each([
    [
      'a sign-in code key that is too short',
      { SIGN_IN_CODE_KEY: 'too-short' },
      'SIGN_IN_CODE_KEY must be at least 32 characters',
    ],
    [
      'the placeholder key on an address other machines can reach',
      {
        HOST: '0.0.0.0',
        TRUSTED_PROXY_HEADER: 'X-Real-Client-Address',
        SIGN_IN_CODE_KEY: PLACEHOLDER_SIGN_IN_CODE_KEY,
      },
      'SIGN_IN_CODE_KEY must not be the placeholder',
    ],
    [
      'the development email sender on an address other machines can reach, with NODE_ENV saying development',
      { HOST: '0.0.0.0', TRUSTED_PROXY_HEADER: 'X-Real-Client-Address', NODE_ENV: 'development' },
      'EMAIL_SENDER must not be "development"',
    ],
    [
      'the development email sender on an address other machines can reach, with NODE_ENV saying test',
      { HOST: '0.0.0.0', TRUSTED_PROXY_HEADER: 'X-Real-Client-Address', NODE_ENV: 'test' },
      'EMAIL_SENDER must not be "development"',
    ],
    [
      'no header for the address of the client on an address other machines can reach',
      { HOST: '0.0.0.0' },
      'TRUSTED_PROXY_HEADER is required',
    ],
  ])('stops with %s, and does not listen', async (_name, changes, message) => {
    const port = await freePort();
    const finished = await runNode('src/main.ts', {
      ...complete,
      DATABASE_URL: UNREACHABLE_DATABASE_URL,
      PORT: String(port),
      ...changes,
    });

    expect(finished.exitCode).toBe(1);
    expect(finished.stderr).toContain('The API cannot start.');
    expect(finished.stderr).toContain(message);
    expect(finished.stdout).not.toContain('listening');
    expect(finished.stdout + finished.stderr).not.toContain(PLACEHOLDER_SIGN_IN_CODE_KEY);
    await expect(fetch(`http://127.0.0.1:${port}/v1/health`)).rejects.toThrow();
  });

  it.each([
    [
      'the example signing key',
      { SIGN_IN_CODE_KEY: PLACEHOLDER_SIGN_IN_CODE_KEY },
      'SIGN_IN_CODE_KEY must not be the placeholder',
    ],
    [
      'no header for the address of the caller',
      { TRUSTED_PROXY_HEADER: '' },
      'TRUSTED_PROXY_HEADER is required when EMAIL_SENDER is not "development"',
    ],
    [
      'no sending credential',
      { RESEND_API_KEY: '' },
      'RESEND_API_KEY is required when EMAIL_SENDER is "resend"',
    ],
    [
      'no sending address',
      { EMAIL_FROM: '' },
      'EMAIL_FROM is required when EMAIL_SENDER is "resend"',
    ],
    [
      'a database address that skips certificate verification',
      { DATABASE_URL: `${UNREACHABLE_DATABASE_URL}?sslmode=no-verify` },
      "DATABASE_URL must not switch off the check of the database's certificate",
    ],
    [
      'a database address that asks for no encryption',
      { DATABASE_URL: `${UNREACHABLE_DATABASE_URL}?sslmode=disable` },
      "DATABASE_URL must not switch off the check of the database's certificate",
    ],
    [
      'a database address that makes "require" mean "do not verify"',
      { DATABASE_URL: `${UNREACHABLE_DATABASE_URL}?sslmode=require&uselibpqcompat=true` },
      "DATABASE_URL must not switch off the check of the database's certificate",
    ],
    [
      'a database address that does not ask for the certificate to be checked',
      { DATABASE_URL: UNREACHABLE_DATABASE_URL },
      'DATABASE_URL must say sslmode=verify-full',
    ],
    [
      'a database address that asks for encryption and not for the full check',
      { DATABASE_URL: `${UNREACHABLE_DATABASE_URL}?sslmode=require` },
      'DATABASE_URL must say sslmode=verify-full',
    ],
    [
      'certificate verification switched off for the database driver',
      { PGSSLMODE: 'no-verify' },
      'PGSSLMODE must not be disable, allow, prefer or no-verify',
    ],
    [
      'certificate checking switched off for the process',
      { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
      'NODE_TLS_REJECT_UNAUTHORIZED must not be 0',
    ],
  ])(
    'with the real sender, stops with %s, and does not listen, on this machine alone or not',
    async (_name, changes, message) => {
      for (const host of ['127.0.0.1', '0.0.0.0']) {
        const port = await freePort();
        const finished = await runNode(
          'src/main.ts',
          {
            ...deployed,
            DATABASE_URL: UNREACHABLE_AND_CHECKED,
            HOST: host,
            PORT: String(port),
            ...changes,
          },
          [],
          { killAfterMs: 10_000 },
        );

        expect(finished.exitCode, host).toBe(1);
        expect(finished.stderr).toContain('The API cannot start.');
        expect(finished.stderr).toContain(message);
        // That one thing, and nothing else, is what is wrong.
        expect(finished.stderr.match(/^- /gm)).toHaveLength(1);
        expect(finished.stdout).not.toContain('listening');
        const everything = finished.stdout + finished.stderr;
        expect(everything).not.toContain(PLACEHOLDER_SIGN_IN_CODE_KEY);
        expect(everything).not.toContain(deployed.RESEND_API_KEY);
        expect(everything).not.toContain('unused@');
        await expect(fetch(`http://127.0.0.1:${port}/v1/health`)).rejects.toThrow();
      }
    },
  );

  it('with PROFILES_ON_FOR_LOCAL_TESTS on this machine, starts with profiles on, and says so once', async () => {
    const service = await startService({
      ...complete,
      DATABASE_URL: UNREACHABLE_DATABASE_URL,
      PROFILES_ON_FOR_LOCAL_TESTS: 'yes',
    });
    try {
      const config = await fetch(`${service.baseUrl}/v1/config`, {
        headers: { 'X-Client-Platform': 'android', 'X-Client-Version': '9.9.9' },
      });
      expect(await config.json()).toMatchObject({ featureFlags: { profiles: true } });
    } finally {
      const finished = await service.stop();
      expect(finished.stdout.match(/profiles_on_for_local_tests/g)).toHaveLength(1);
    }
  });

  it('with PROFILES_ON_FOR_LOCAL_TESTS and a real sender, stops before it listens', async () => {
    const port = await freePort();
    const finished = await runNode('src/main.ts', {
      ...deployed,
      DATABASE_URL: UNREACHABLE_AND_CHECKED,
      PROFILES_ON_FOR_LOCAL_TESTS: 'yes',
      PORT: String(port),
    });
    expect(finished.exitCode).toBe(1);
    expect(finished.stderr).toContain('PROFILES_ON_FOR_LOCAL_TESTS must not be "yes"');
    expect(finished.stdout).not.toContain('listening');
  });

  it('with the real sender and everything it requires, starts and answers', async () => {
    const service = await startService({ ...deployed, DATABASE_URL: UNREACHABLE_AND_CHECKED });
    try {
      expect((await fetch(`${service.baseUrl}/v1/health`)).status).toBe(200);
    } finally {
      const finished = await service.stop();
      expect(finished.exitCode).toBe(0);
      expect(finished.stdout + finished.stderr).not.toContain(deployed.RESEND_API_KEY);
    }
  });
});
