import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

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
import { freePort, runNode } from './support/process.ts';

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
      trustedProxyHeader: 'Fly-Client-IP',
      memberAppOrigin: 'https://member.example.test',
      memberAppUrl: 'https://member.example.test/app',
      contact: { email: 'help@example.com', replyDays: 3 },
      documents: {
        terms: { version: '2026-12-01', url: 'https://site.example.test/terms' },
        privacyNotice: { version: '2026-12-02', url: 'https://site.example.test/privacy' },
        ageDeclaration: { version: '2026-12-03' },
      },
    });
  });

  it('uses defaults for the optional variables', () => {
    const configuration = loadConfiguration(complete);
    expect(configuration.host).toBe(DEFAULT_HOST);
    expect(configuration.port).toBe(DEFAULT_PORT);
    expect(configuration.featureFlags).toEqual({});
    expect(configuration.trustedProxyHeader).toBeNull();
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
    ['SIGN_IN_CODE_KEY', 'x'.repeat(SIGN_IN_CODE_KEY_MIN_LENGTH - 1)],
    ['EMAIL_SENDER', 'smtp'],
    ['EMAIL_SENDER', 'Development'],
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
  ])('refuses an unusable %s (%s) and names it', (name, value) => {
    const error = problemsOf({ ...complete, [name]: value });
    expect(error.problems.map(({ variable }) => variable)).toEqual([name]);
    expect(error.message).toContain(`- ${name} must be `);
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
    // Present, but only as a comment: it has no value that suits every host.
    expect(readFileSync(new URL('../.env.example', import.meta.url), 'utf8')).toContain(
      '# TRUSTED_PROXY_HEADER=',
    );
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
});
