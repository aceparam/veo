// Finds and installs oasdiff, the tool that compares two OpenAPI documents.
//
// oasdiff is a Go program and is not published to npm, so it is pinned here
// instead of in package.json. Every run checks the version, which keeps the
// result the same on every machine and in CI.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const OASDIFF_VERSION = '1.41.0';
const OASDIFF_MODULE = 'github.com/oasdiff/oasdiff';

/** Where `contract:install-tool` puts the program. Ignored by git, lint and formatting. */
export const OASDIFF_DIRECTORY = fileURLToPath(
  new URL(`../../node_modules/.cache/oasdiff/v${OASDIFF_VERSION}`, import.meta.url),
);
const INSTALLED_PATH = join(OASDIFF_DIRECTORY, 'oasdiff');

/** The comparison could not be made at all. Distinct from finding a breaking change. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

const HOW_TO_INSTALL = [
  `Install it with \`pnpm --filter @app/api contract:install-tool\` (needs Go),`,
  `or put oasdiff ${OASDIFF_VERSION} on the PATH, or set OASDIFF_BIN to its location.`,
].join(' ');

/** The version a program reports, or `null` if it cannot be run. */
function versionOf(program: string): string | null {
  try {
    const output = execFileSync(program, ['--version'], { encoding: 'utf8', stdio: 'pipe' });
    return /(\d+\.\d+\.\d+\S*)/.exec(output)?.[1] ?? '';
  } catch {
    return null;
  }
}

/**
 * The oasdiff program to use: `OASDIFF_BIN` if it is set, else the copy
 * installed by `contract:install-tool`, else `oasdiff` on the PATH. Throws a
 * `ToolError` saying how to install it when the pinned version is not there.
 */
export function locateOasdiff(environment: NodeJS.ProcessEnv = process.env): string {
  const chosen = environment.OASDIFF_BIN?.trim();
  if (chosen) {
    const version = versionOf(chosen);
    if (version === OASDIFF_VERSION) return chosen;
    const found =
      version === null
        ? 'does not point to a program that runs'
        : version === ''
          ? 'points to a program that is not oasdiff'
          : `points to oasdiff ${version}`;
    throw new ToolError(
      `OASDIFF_BIN ${found}, but oasdiff ${OASDIFF_VERSION} is required. ${HOW_TO_INSTALL}`,
    );
  }

  for (const candidate of [INSTALLED_PATH, 'oasdiff']) {
    if (versionOf(candidate) === OASDIFF_VERSION) return candidate;
  }
  throw new ToolError(`oasdiff ${OASDIFF_VERSION} was not found. ${HOW_TO_INSTALL}`);
}

/**
 * Builds the pinned version with the Go toolchain and returns where it is.
 * Go verifies the downloaded source against the public checksum database.
 */
export function installOasdiff(): string {
  if (versionOf(INSTALLED_PATH) === OASDIFF_VERSION) return INSTALLED_PATH;

  mkdirSync(OASDIFF_DIRECTORY, { recursive: true });
  try {
    execFileSync('go', ['install', `${OASDIFF_MODULE}@v${OASDIFF_VERSION}`], {
      env: { ...process.env, GOBIN: OASDIFF_DIRECTORY },
      stdio: 'inherit',
    });
  } catch (error) {
    const missing = (error as { code?: unknown }).code === 'ENOENT';
    throw new ToolError(
      missing
        ? `Go is not installed, and it is needed to build oasdiff ${OASDIFF_VERSION}. Install Go, or install that oasdiff version another way and set OASDIFF_BIN.`
        : `Building oasdiff ${OASDIFF_VERSION} failed. See the output above.`,
    );
  }
  if (versionOf(INSTALLED_PATH) !== OASDIFF_VERSION) {
    throw new ToolError(`oasdiff was built but does not report version ${OASDIFF_VERSION}.`);
  }
  return INSTALLED_PATH;
}
