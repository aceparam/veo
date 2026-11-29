// Installs the pinned version of oasdiff for the contract compatibility check.
//
//   node scripts/install-oasdiff.ts
//
// Needs the Go toolchain. Does nothing if the right version is already there.
import { installOasdiff, OASDIFF_VERSION, ToolError } from './contract-check/tool.ts';

try {
  console.log(`oasdiff ${OASDIFF_VERSION} is installed at ${installOasdiff()}`);
} catch (error) {
  if (!(error instanceof ToolError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
