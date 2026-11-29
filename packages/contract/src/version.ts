import { z } from 'zod';

const NUMERIC = '0|[1-9]\\d*';
const PRERELEASE_PART = `(?:${NUMERIC}|\\d*[A-Za-z-][0-9A-Za-z-]*)`;
const BUILD_PART = '[0-9A-Za-z-]+';

/** Semantic Versioning 2.0.0: `1.4.0`, `2.0.0-beta.1`, `1.4.0+build.7`. */
const VERSION_PATTERN = new RegExp(
  `^(${NUMERIC})\\.(${NUMERIC})\\.(${NUMERIC})` +
    `(?:-(${PRERELEASE_PART}(?:\\.${PRERELEASE_PART})*))?` +
    `(?:\\+${BUILD_PART}(?:\\.${BUILD_PART})*)?$`,
);

/** Upper bound on a version string, so a hostile header cannot make parsing expensive. */
export const MAX_VERSION_LENGTH = 64;

/** An app version as a semantic version string. */
export const versionSchema = z.string().max(MAX_VERSION_LENGTH).regex(VERSION_PATTERN).meta({
  description: 'Semantic version, for example 1.4.0.',
});

export interface ParsedVersion {
  /** Decimal digits without leading zeros. Kept as text so any size compares exactly. */
  readonly major: string;
  readonly minor: string;
  readonly patch: string;
  /** Pre-release parts, for example `['beta', '1']`. Empty for a release. */
  readonly prerelease: readonly string[];
}

/** Splits a semantic version into its parts, or returns `null` if it is not one. */
export function parseVersion(value: string): ParsedVersion | null {
  if (value.length > MAX_VERSION_LENGTH) return null;
  const match = VERSION_PATTERN.exec(value);
  if (!match) return null;
  const [, major, minor, patch, prerelease] = match;
  if (major === undefined || minor === undefined || patch === undefined) return null;
  return { major, minor, patch, prerelease: prerelease === undefined ? [] : prerelease.split('.') };
}

type Order = -1 | 0 | 1;

function order(difference: number): Order {
  if (difference < 0) return -1;
  if (difference > 0) return 1;
  return 0;
}

/** Compares two runs of decimal digits that have no leading zeros. */
function compareNumeric(a: string, b: string): Order {
  if (a.length !== b.length) return order(a.length - b.length);
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

const DIGITS_ONLY = /^\d+$/;

function comparePrerelease(a: readonly string[], b: readonly string[]): Order {
  // A release ranks above any of its pre-releases.
  if (a.length === 0 || b.length === 0) return order(b.length - a.length);

  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    const left = a[index];
    const right = b[index];
    if (left === undefined || right === undefined || left === right) continue;
    const leftIsNumeric = DIGITS_ONLY.test(left);
    const rightIsNumeric = DIGITS_ONLY.test(right);
    if (leftIsNumeric && rightIsNumeric) return compareNumeric(left, right);
    // Numeric parts rank below alphanumeric ones.
    if (leftIsNumeric !== rightIsNumeric) return leftIsNumeric ? -1 : 1;
    return left < right ? -1 : 1;
  }
  return order(a.length - b.length);
}

/**
 * Orders two semantic versions by the precedence rules of Semantic Versioning
 * 2.0.0: `-1` if `a` is older than `b`, `1` if it is newer, `0` if they rank
 * equally. Build metadata (`+...`) is ignored.
 *
 * Both arguments must already be valid versions, which is the case for any
 * value that passed `versionSchema`. Anything else is a programming error and
 * throws a `TypeError`.
 */
export function compareVersions(a: string, b: string): Order {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) {
    throw new TypeError('compareVersions needs two semantic versions');
  }
  return (
    compareNumeric(left.major, right.major) ||
    compareNumeric(left.minor, right.minor) ||
    compareNumeric(left.patch, right.patch) ||
    comparePrerelease(left.prerelease, right.prerelease)
  );
}

/** True when `version` is the same as or newer than `minimum`. */
export function isVersionAtLeast(version: string, minimum: string): boolean {
  return compareVersions(version, minimum) >= 0;
}
