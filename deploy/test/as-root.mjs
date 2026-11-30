// Runs test files with `node --test` as root, which the tests of the
// arrangement need because the server's scripts run as root. It puts `sudo`
// in front when it is run as anybody else, and passes on only what the tests
// read from the environment.
//
//   node deploy/test/as-root.mjs <test file>...
import { spawnSync } from 'node:child_process';

const files = process.argv.slice(2);
const test = [process.execPath, '--test', '--test-concurrency=1', ...files];
const passedOn = [
  'PATH',
  'API_IMAGE',
  'WEB_IMAGE',
  'ARRANGEMENT_DIRECTORY',
  'ARRANGEMENT_JOURNAL',
  'ARRANGEMENT_REQUIRE_JOURNAL',
  'TMPDIR',
]
  .filter((name) => process.env[name] !== undefined)
  .map((name) => `${name}=${process.env[name]}`);
const [command, ...args] =
  process.getuid?.() === 0 ? test : ['sudo', '--non-interactive', 'env', ...passedOn, ...test];
process.exitCode = spawnSync(command, args, { stdio: 'inherit' }).status ?? 1;
