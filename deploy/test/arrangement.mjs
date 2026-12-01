// The production arrangement on this machine, from the command line: for a
// look by hand, and for the member app's one-origin browser test, which
// drives it through these commands (apps/member/scripts/lib/one-origin-stack.mts).
//
//   node deploy/test/arrangement.mjs up        builds nothing: starts both images, a database
//                                              and the email stand-in, and deploys with the
//                                              server's own deploy script
//   node deploy/test/arrangement.mjs describe  how to reach it, as JSON
//   node deploy/test/arrangement.mjs down      removes everything `up` made
//
//   ... invite                  creates an invitation with the operator wrapper; prints {link, code}
//   ... compose -- <arguments>  Docker Compose on the arrangement
//   ... log web|api             everything that container has written
//   ... redeploy current        the server's redeploy script
//
// Every command takes `--name <name>` (default "one-origin"); `up` also takes
// `--http-port` and `--https-port`, the ports of this machine that lead to
// the web server (default 80 and 443). It needs the two images; the top of
// images.test.mjs gives the commands, and API_IMAGE and WEB_IMAGE name them.
//
// The server's scripts run as root, so this puts `sudo` in front of itself
// when it is run as anybody else.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

import {
  bringUp,
  compose,
  describeArrangement,
  logOf,
  script,
  scriptOnTerminal,
  takeDown,
} from './lib/arrangement.mjs';

if (process.getuid?.() !== 0) {
  const passedOn = [
    'PATH',
    'API_IMAGE',
    'WEB_IMAGE',
    'ARRANGEMENT_DIRECTORY',
    'ARRANGEMENT_JOURNAL',
  ]
    .filter((name) => process.env[name] !== undefined)
    .map((name) => `${name}=${process.env[name]}`);
  const again = spawnSync(
    'sudo',
    ['--non-interactive', 'env', ...passedOn, process.execPath, ...process.argv.slice(1)],
    { stdio: 'inherit' },
  );
  process.exit(again.status ?? 1);
}

const [command, ...rest] = process.argv.slice(2);
const dashes = rest.indexOf('--');
const own = dashes === -1 ? rest : rest.slice(0, dashes);
const passed = dashes === -1 ? [] : rest.slice(dashes + 1);
const option = (name, fallback) => {
  const at = own.indexOf(`--${name}`);
  return at === -1 ? fallback : own[at + 1];
};
const positional = own.filter(
  (value, index) => !value.startsWith('--') && !own[index - 1]?.startsWith('--'),
);

const arrangement = describeArrangement({
  name: option('name', 'one-origin'),
  httpPort: Number(option('http-port', '80')),
  httpsPort: Number(option('https-port', '443')),
});

function requireRunning() {
  if (!existsSync(arrangement.stateFile)) {
    console.error(`No arrangement named "${arrangement.name}" is up. Start it with "up".`);
    process.exit(1);
  }
}

switch (command) {
  case 'up': {
    const running = await bringUp(arrangement);
    console.log(JSON.stringify({ ...running, stateFile: arrangement.stateFile }, null, 2));
    if (!arrangement.journal) {
      console.error(
        'This machine has no system journal: the API logs to its container, and a log line does not outlive a deploy here.',
      );
    }
    break;
  }
  case 'describe':
    requireRunning();
    console.log(readFileSync(arrangement.stateFile, 'utf8'));
    break;
  case 'down':
    takeDown(arrangement);
    break;
  case 'invite': {
    requireRunning();
    // On a terminal of its own, as the operator runs it: it refuses anything
    // else. The label is typed at the wrapper's question, not after the command.
    const { status, output } = scriptOnTerminal(
      arrangement,
      'operator',
      ['invite:create', '--count', '1', '--label', '--founder-only'],
      ['one-origin'],
    );
    const link = /^Link: (\S+)$/m.exec(output)?.[1];
    const code = /^Code: (\S+)$/m.exec(output)?.[1];
    if (status !== 0 || link === undefined || code === undefined) {
      console.error('The operator wrapper printed no "Link:" and "Code:" lines.');
      process.exit(1);
    }
    console.log(JSON.stringify({ link, code }));
    break;
  }
  case 'compose': {
    requireRunning();
    const result = compose(arrangement, passed);
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr);
    process.exit(result.status ?? 1);
    break;
  }
  case 'log':
    requireRunning();
    process.stdout.write(`${logOf(arrangement, positional[0] === 'web' ? 'web' : 'api')}\n`);
    break;
  case 'redeploy': {
    requireRunning();
    const result = script(arrangement, 'redeploy', [positional[0] ?? 'current']);
    process.stdout.write(result.output);
    process.exit(result.status ?? 1);
    break;
  }
  default:
    console.error(
      'Usage: node deploy/test/arrangement.mjs up|describe|down|invite|compose|log|redeploy [--name <name>]',
    );
    process.exit(2);
}
