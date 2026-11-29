// Installs the pinned version of gitleaks for the secret scan.
//
//   node scripts/install-gitleaks.mjs      (or: pnpm secrets:install-tool)
//
// Needs the Go toolchain. Does nothing if the right version is already there.
import { GITLEAKS_VERSION, installGitleaks, ToolError } from './lib/gitleaks.mjs';

try {
  console.log(`gitleaks ${GITLEAKS_VERSION} is installed at ${installGitleaks()}`);
} catch (error) {
  if (!(error instanceof ToolError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
