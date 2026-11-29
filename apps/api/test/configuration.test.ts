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
import { UNREACHABLE_DATABASE_URL } from './support/app.ts';
import { freePort, runNode } from './support/process.ts';

const complete = {
  DATABASE_URL: 'postgres://app:not-a-real-password@db.example.test:5432/app',
  CORS_ALLOWED_ORIGINS: 'https://member.example.test, https://site.example.test',
  MINIMUM_VERSION_ANDROID: '1.4.0',
  MINIMUM_VERSION_IOS: '1.2.0',
};
const requiredVariables = Object.keys(complete) as Array<keyof typeof complete>;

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
        HOST: '0.0.0.0',
        PORT: '8080',
        FEATURE_FLAGS: '{"newHome":true,"groupChat":false}',
      }),
    ).toEqual({
      host: '0.0.0.0',
      port: 8080,
      databaseUrl: complete.DATABASE_URL,
      allowedOrigins: ['https://member.example.test', 'https://site.example.test'],
      minimumVersions: { android: '1.4.0', ios: '1.2.0' },
      featureFlags: { newHome: true, groupChat: false },
    });
  });

  it('uses defaults for the optional variables', () => {
    const configuration = loadConfiguration(complete);
    expect(configuration.host).toBe(DEFAULT_HOST);
    expect(configuration.port).toBe(DEFAULT_PORT);
    expect(configuration.featureFlags).toEqual({});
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

  it('reads the database address alone for the migrate command', () => {
    expect(loadDatabaseUrl({ DATABASE_URL: complete.DATABASE_URL })).toBe(complete.DATABASE_URL);
    expect(() => loadDatabaseUrl({})).toThrow('DATABASE_URL is required but is not set');
  });
});

describe('.env.example', () => {
  const example = parseEnv(readFileSync(new URL('../.env.example', import.meta.url), 'utf8'));

  it('is a complete, valid configuration', () => {
    expect(() => loadConfiguration(example)).not.toThrow();
  });

  it('lists every variable the service reads', () => {
    for (const name of [...requiredVariables, 'HOST', 'PORT', 'FEATURE_FLAGS']) {
      expect(example).toHaveProperty(name);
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
});
