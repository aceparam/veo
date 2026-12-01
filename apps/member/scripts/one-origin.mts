// Runs the one-origin browser test: brings the production arrangement up on
// this machine, runs Playwright against it, and takes it down again.
//
//   node scripts/one-origin.mts [arguments for `playwright test`]
//
// It needs a container daemon and the two images (API_IMAGE and WEB_IMAGE,
// by default app-api:ci and app-web:ci); deploy/README.md says how to build
// them, the web image under the made-up name the tests look for. Ports 80 and 443 of this machine must be free: the member app in the
// web image calls https://app.localhost, which a browser finds on this
// machine by itself.
//
// ONE_ORIGIN_KEEP=1 leaves the arrangement running afterwards, to look at.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { arrangementTool } from './lib/one-origin-stack.mts';

const MEMBER_DIRECTORY = path.join(import.meta.dirname, '..');
// This app's types give every environment variable the type `any`.
const inherited = process.env as Record<string, string | undefined>;

let status = 1;
try {
  const up = arrangementTool(['up']);
  process.stderr.write(up.stderr);
  if (up.status !== 0) throw new Error('The arrangement did not come up.');
  const { stateFile, productName, responsibleName } = JSON.parse(up.stdout) as {
    stateFile: string;
    productName: string;
    responsibleName: string;
  };

  const playwright = path.join(MEMBER_DIRECTORY, 'node_modules', '@playwright', 'test', 'cli.js');
  const tests = spawnSync(
    process.execPath,
    [playwright, 'test', '--config', 'playwright.one-origin.config.mts', ...process.argv.slice(2)],
    {
      cwd: MEMBER_DIRECTORY,
      stdio: 'inherit',
      // The web image is built under a made-up name, and the tests' wording
      // is created with it (e2e/support/wording.ts), as the app's own is.
      // The same goes for the name of the person who runs the service.
      env: {
        ...inherited,
        ONE_ORIGIN_STATE: stateFile,
        TEST_PRODUCT_NAME: productName,
        TEST_RESPONSIBLE_PERSON_NAME: responsibleName,
      } as unknown as NodeJS.ProcessEnv,
    },
  );
  status = tests.status ?? 1;
} catch (error) {
  console.error((error as Error).message);
} finally {
  if (inherited.ONE_ORIGIN_KEEP === '1') {
    console.error(
      'The arrangement is left running. Remove it with: node deploy/test/arrangement.mjs down',
    );
  } else {
    arrangementTool(['down']);
  }
}
process.exitCode = status;
