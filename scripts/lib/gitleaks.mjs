// Finds and installs gitleaks, the tool the secret scan uses.
//
// gitleaks is a Go program and is not published to npm, so it is pinned here
// instead of in package.json, the same way apps/api pins oasdiff.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export const GITLEAKS_VERSION = '8.30.1';
const GITLEAKS_MODULE = 'github.com/zricethezav/gitleaks/v8';

/** Where `pnpm secrets:install-tool` puts the program. Ignored by git, lint and formatting. */
export const GITLEAKS_DIRECTORY = path.join(
  import.meta.dirname,
  '..',
  '..',
  'node_modules',
  '.cache',
  'gitleaks',
  `v${GITLEAKS_VERSION}`,
);
const INSTALLED_PATH = path.join(GITLEAKS_DIRECTORY, 'gitleaks');

/** The scan could not be made at all. Distinct from finding a secret. */
export class ToolError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ToolError';
  }
}

const HOW_TO_INSTALL =
  `Install it with \`pnpm secrets:install-tool\` (needs Go), ` +
  `or put a gitleaks ${GITLEAKS_VERSION} release on the PATH, or set GITLEAKS_BIN to its location.`;

/**
 * What `gitleaks version` prints, or `null` if the program cannot be run. A
 * released binary prints its version number. One built with `go install`
 * prints a fixed sentence instead, which is why a copy built here is trusted
 * by the versioned directory it was built into.
 */
function versionOf(program) {
  try {
    return execFileSync(program, ['version'], { encoding: 'utf8', stdio: 'pipe' }).trim();
  } catch {
    return null;
  }
}

const isPinned = (reported) => reported?.replace(/^v/, '') === GITLEAKS_VERSION;

/**
 * The gitleaks program to use: `GITLEAKS_BIN` if it is set, else the copy
 * built by `pnpm secrets:install-tool`, else `gitleaks` on the PATH. Throws a
 * `ToolError` saying how to install it when the pinned version is not there.
 */
export function locateGitleaks(environment = process.env) {
  const chosen = environment.GITLEAKS_BIN?.trim();
  if (chosen) {
    const reported = versionOf(chosen);
    if (isPinned(reported)) return chosen;
    const found =
      reported === null
        ? 'does not point to a program that runs'
        : `points to a program that reports its version as "${reported}"`;
    throw new ToolError(
      `GITLEAKS_BIN ${found}, but gitleaks ${GITLEAKS_VERSION} is required. ${HOW_TO_INSTALL}`,
    );
  }
  if (versionOf(INSTALLED_PATH) !== null) return INSTALLED_PATH;
  if (isPinned(versionOf('gitleaks'))) return 'gitleaks';
  throw new ToolError(`gitleaks ${GITLEAKS_VERSION} was not found. ${HOW_TO_INSTALL}`);
}

/**
 * Builds the pinned version with the Go toolchain and returns where it is.
 * Go verifies the downloaded source against the public checksum database.
 */
export function installGitleaks() {
  if (versionOf(INSTALLED_PATH) !== null) return INSTALLED_PATH;

  mkdirSync(GITLEAKS_DIRECTORY, { recursive: true });
  try {
    execFileSync('go', ['install', `${GITLEAKS_MODULE}@v${GITLEAKS_VERSION}`], {
      env: { ...process.env, GOBIN: GITLEAKS_DIRECTORY },
      stdio: 'inherit',
    });
  } catch (error) {
    throw new ToolError(
      error.code === 'ENOENT'
        ? `Go is not installed, and it is needed to build gitleaks ${GITLEAKS_VERSION}. Install Go, or download that gitleaks release and set GITLEAKS_BIN.`
        : `Building gitleaks ${GITLEAKS_VERSION} failed. See the output above.`,
    );
  }
  if (versionOf(INSTALLED_PATH) === null) {
    throw new ToolError('gitleaks was built but does not run.');
  }
  return INSTALLED_PATH;
}
