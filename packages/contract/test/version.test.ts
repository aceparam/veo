import { describe, expect, it } from 'vitest';

import { compareVersions, isVersionAtLeast, parseVersion, versionSchema } from '../src/index.ts';

describe('versionSchema', () => {
  it.each(['0.0.0', '1.4.0', '10.20.30', '1.0.0-beta.1', '1.0.0+build.5', '1.0.0-rc.1+sha.abc'])(
    'accepts %s',
    (version) => {
      expect(versionSchema.safeParse(version).success).toBe(true);
    },
  );

  it.each(['1', '1.2', '1.2.3.4', '01.2.3', '1.2.3-', '1.2.3-01', ' 1.2.3', '1.2.3 ', 'abc'])(
    'rejects %j',
    (version) => {
      expect(versionSchema.safeParse(version).success).toBe(false);
    },
  );

  it('rejects a version longer than 64 characters', () => {
    expect(versionSchema.safeParse(`1.0.0-${'a'.repeat(59)}`).success).toBe(false);
    expect(versionSchema.safeParse(`1.0.0-${'a'.repeat(58)}`).success).toBe(true);
  });
});

describe('parseVersion', () => {
  it('splits a version into its parts', () => {
    expect(parseVersion('1.20.3-beta.2+build.9')).toEqual({
      major: '1',
      minor: '20',
      patch: '3',
      prerelease: ['beta', '2'],
    });
  });

  it('returns null for anything else', () => {
    expect(parseVersion('1.2')).toBeNull();
    expect(parseVersion(`1.0.0-${'a'.repeat(80)}`)).toBeNull();
  });
});

describe('compareVersions', () => {
  it.each([
    ['1.0.0', '1.0.0', 0],
    ['1.0.0', '2.0.0', -1],
    ['2.0.0', '1.9.9', 1],
    ['1.2.0', '1.10.0', -1],
    ['1.0.9', '1.0.10', -1],
    ['1.10.0', '1.9.99', 1],
    // Numbers larger than a double can hold exactly still order correctly.
    ['1.0.9007199254740993', '1.0.9007199254740992', 1],
    // A pre-release ranks below its release.
    ['1.0.0-rc.1', '1.0.0', -1],
    ['1.0.0', '1.0.0-rc.1', 1],
    // The ordering example from the Semantic Versioning specification.
    ['1.0.0-alpha', '1.0.0-alpha.1', -1],
    ['1.0.0-alpha.1', '1.0.0-alpha.beta', -1],
    ['1.0.0-alpha.beta', '1.0.0-beta', -1],
    ['1.0.0-beta', '1.0.0-beta.2', -1],
    ['1.0.0-beta.2', '1.0.0-beta.11', -1],
    ['1.0.0-beta.11', '1.0.0-rc.1', -1],
    // Build metadata does not affect precedence.
    ['1.0.0+build.1', '1.0.0+build.2', 0],
    ['1.0.0+build.9', '1.0.1', -1],
  ] as const)('orders %s against %s as %i', (a, b, expected) => {
    expect(compareVersions(a, b)).toBe(expected);
    expect(compareVersions(b, a)).toBe(-expected + 0);
  });

  it('throws on input that is not a version, instead of guessing', () => {
    expect(() => compareVersions('1.0', '1.0.0')).toThrow(TypeError);
    expect(() => compareVersions('1.0.0', 'latest')).toThrow(TypeError);
  });
});

describe('isVersionAtLeast', () => {
  it('is true for the minimum itself and anything newer', () => {
    expect(isVersionAtLeast('1.2.0', '1.2.0')).toBe(true);
    expect(isVersionAtLeast('1.2.1', '1.2.0')).toBe(true);
    expect(isVersionAtLeast('1.1.9', '1.2.0')).toBe(false);
    expect(isVersionAtLeast('1.2.0-beta.1', '1.2.0')).toBe(false);
  });
});
