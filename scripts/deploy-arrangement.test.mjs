// Tests of what can be read from the text alone of the container arrangement
// (deploy/compose*.yaml), the server's scripts (deploy/server), the deploy
// and monitoring workflows and the provisioning checklist: tasks 3.5, 3.6,
// 5.1, 5.3 and 6.1 of deploy-invite-only-pilot. They need no container and
// run with `pnpm test`.
//
// What these files do when they run is tested with real containers, by
// deploy/test/arrangement.test.mjs and deploy/test/monitor.test.mjs. The
// start-up script and the two workflows cannot run anywhere before the
// server exists, so for them this file is all there is.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { apiVariables, readSettings, SETTING_NAMES } from '../deploy/tools/settings.mjs';
import { documentVersionVariables } from '../packages/i18n/src/documents/versions.ts';
import { en } from '../packages/i18n/src/en.ts';
import { productNameProblem } from '../packages/i18n/src/product-name.ts';

const root = path.join(import.meta.dirname, '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');

/** The text of one service of a compose file: from its name to the next one. */
function serviceOf(compose, name) {
  const lines = compose.split('\n');
  const start = lines.indexOf(`  ${name}:`);
  assert.notEqual(start, -1, `no service called ${name}`);
  const length = lines
    .slice(start + 1)
    .findIndex((line) => /^ {0,2}[a-z#]/.test(line) && !line.startsWith('   '));
  return lines.slice(start, length === -1 ? undefined : start + 1 + length).join('\n');
}

describe('the container arrangement the server runs', () => {
  const compose = read('deploy/compose.yaml');
  const api = serviceOf(compose, 'api');
  const web = serviceOf(compose, 'web');

  it('publishes the two web ports, over TCP and IPv4, and nothing else', () => {
    const published = [...compose.matchAll(/^\s+- ([0-9.]+:\d+:\d+\/\w+)$/gm)].map(
      ([, port]) => port,
    );
    assert.deepEqual(published, ['0.0.0.0:80:80/tcp', '0.0.0.0:443:443/tcp']);
    assert.equal(compose.match(/^\s+ports:/gm)?.length, 1);
    assert.match(web, /^ {4}ports:/m);
  });

  it('gives the API no port, no host network and thirty seconds to stop', () => {
    assert.doesNotMatch(api, /ports:|network_mode|expose:/);
    assert.match(api, /^ {4}stop_grace_period: 30s$/m);
    assert.match(api, /\/v1\/health\/ready/);
  });

  it('sends the long-running containers to the journal and stores nothing of a one-off command', () => {
    for (const service of [api, web]) assert.match(service, /logging:\n {6}driver: journald/);
    for (const name of ['operator', 'migrate', 'settings']) {
      const service = serviceOf(compose, name);
      assert.match(service, /logging:\n {6}driver: none/, name);
      assert.match(service, /profiles:\n {6}- one-off/, name);
    }
    // The one-off container that sends notices: its output is the record of
    // each run, which the journal keeps, under a tag of its own.
    const notifier = serviceOf(compose, 'notifier');
    assert.match(notifier, /profiles:\n {6}- one-off/);
    assert.match(
      notifier,
      /logging:\n {6}driver: journald\n {6}options:\n {8}tag: \$\{COMPOSE_PROJECT_NAME\}-notices/,
    );
  });

  it('runs one command, and only one, with the sending credential beside the API: members:notify', () => {
    const notifier = serviceOf(compose, 'notifier');
    assert.match(
      notifier,
      /entrypoint:\n {6}- node\n {6}- src\/operator\.ts\n {6}- members:notify\n/,
    );
    assert.match(
      notifier,
      /env_file:\n {6}- \$\{PILOT_STATE:-\/var\/lib\/pilot\}\/api-settings\.env\n {6}- \$\{PILOT_ETC:-\/etc\/pilot\}\/database\.env\n {6}- \$\{PILOT_ETC:-\/etc\/pilot\}\/api\.env\n/,
    );
    // No other service but the API is given the secrets' file.
    for (const name of ['web', 'operator', 'migrate', 'settings']) {
      assert.doesNotMatch(serviceOf(compose, name), /\/api\.env/, name);
    }
    // The wrapper starts it only after the dry run and the typed word.
    const operator = read('deploy/server/operator');
    const shown = operator.indexOf('given | run members:notify "${options[@]}" --dry-run');
    const asked = operator.indexOf("ask 'Type SEND in capital letters");
    const sent = operator.indexOf('given | notify "${options[@]}" "${confirmations[@]}"');
    assert.match(operator, /confirmations=\(--confirmed\)\n/);
    // A new wording is sent only after AGAIN, or --new-wording where nobody is asked.
    assert.match(operator, /\[\[ "\$REPLY_LINE" != AGAIN \]\]/);
    assert.ok(shown !== -1 && shown < asked && asked < sent, 'shown, then asked, then sent');
    assert.match(operator, /\[\[ "\$REPLY_LINE" != SEND \]\]/);
    // And nothing typed after the command reaches it but a fixed word, a
    // date or a name of plain letters and digits.
    assert.doesNotMatch(operator, /^\s*--confirmed\)/m, 'the operator cannot type --confirmed');
  });

  it('lets no container leave a copy of its memory behind when it crashes', () => {
    // In what every service is denied, which every service takes.
    assert.match(
      compose,
      /^x-confined: &confined\n(?: {2}.*\n)* {2}ulimits:\n {4}core: 0\n/m,
      'the limit is not in what every container is denied',
    );
    for (const name of ['web', 'api', 'operator', 'notifier', 'migrate', 'settings']) {
      assert.match(serviceOf(compose, name), /^ {4}<<: \*confined$/m, name);
      assert.doesNotMatch(serviceOf(compose, name), /ulimits:/, `${name} sets a limit of its own`);
    }
  });

  it('names every image of our own by a digest that is handed over, never by a tag', () => {
    const images = [...compose.matchAll(/^ {4}image: (.+)$/gm)].map(([, image]) => image);
    assert.equal(images.length, 6);
    for (const image of images) {
      assert.match(image, /^ghcr\.io\/[a-z0-9-]+\/pilot-(api|web)@\$\{(API|WEB)_DIGEST:\?[^}]+\}$/);
    }
  });

  it('holds no setting and no secret: the API is given three files', () => {
    assert.doesNotMatch(compose, /^\s+environment:/m);
    assert.doesNotMatch(compose, /DATABASE_URL=|SIGN_IN_CODE_KEY=|RESEND_API_KEY=|postgres:\/\//);
    assert.match(
      api,
      /env_file:\n {6}- \$\{PILOT_STATE:-\/var\/lib\/pilot\}\/api-settings\.env\n {6}- \$\{PILOT_ETC:-\/etc\/pilot\}\/database\.env\n {6}- \$\{PILOT_ETC:-\/etc\/pilot\}\/api\.env\n/,
    );
    // The commands are given the database address, and not the other secrets.
    assert.doesNotMatch(serviceOf(compose, 'operator'), /\/api\.env/);
    assert.match(
      serviceOf(compose, 'migrate'),
      /env_file:\n {6}- \$\{PILOT_ETC:-\/etc\/pilot\}\/database\.env\n {4}\S/,
    );
    assert.doesNotMatch(serviceOf(compose, 'settings'), /env_file/);
  });

  it('never switches off certificate checking, in the server arrangement or in the one for the checks', () => {
    for (const file of [
      'deploy/compose.yaml',
      'deploy/compose.ci.yaml',
      'deploy/compose.no-journal.yaml',
    ]) {
      assert.doesNotMatch(
        read(file),
        /NODE_TLS_REJECT_UNAUTHORIZED|PGSSLMODE|sslmode=(disable|allow|prefer|no-verify)/,
        file,
      );
    }
  });

  it('leaves the email service where it is: only the checks have something else under its name', () => {
    const said = compose
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');
    assert.doesNotMatch(said, /resend/i);
    assert.match(read('deploy/compose.ci.yaml'), /aliases:\n\s+- api\.resend\.com/);
    // And no setting of the API could move it.
    const settings = apiVariables(
      readSettings({
        DOMAIN: 'example.com',
        PRODUCT_NAME: 'Example Name',
        RESPONSIBLE_PERSON_NAME: 'Asha Example Person',
        RESPONSIBLE_PERSON_CITY: 'Example City',
        CONTACT_EMAIL: 'help@example.com',
        CONTACT_REPLY_DAYS: '3',
      }),
    );
    // (The addresses of the app and of the two documents' pages are where
    // people are sent, not where email goes.)
    assert.deepEqual(
      Object.keys(settings).filter(
        (name) =>
          /RESEND|EMAIL_(API|URL|HOST)|_URL$/.test(name) &&
          !['MEMBER_APP_URL', 'DOCUMENT_TERMS_URL', 'DOCUMENT_PRIVACY_NOTICE_URL'].includes(name),
      ),
      [],
    );
  });

  it('is laid under by the two other files only where a run is not the server', () => {
    assert.match(read('deploy/compose.ci.yaml'), /NEVER on the server/);
    assert.match(read('deploy/compose.no-journal.yaml'), /NEVER on the\n# server/);
    // The script that deploys on the server uses the one file.
    assert.match(
      read('deploy/server/lib.sh'),
      /COMPOSE_FILE="\$\{PILOT_COMPOSE_FILE:-\/opt\/pilot\/compose\.yaml\}"/,
    );
  });
});

describe("the server's scripts", () => {
  const directory = path.join(root, 'deploy', 'server');
  const scripts = readdirSync(directory);

  it('are all there', () => {
    assert.deepEqual(scripts.sort(), [
      'deploy-gate',
      'deploy.sh',
      'diagnose',
      'install.sh',
      'lib.sh',
      'new-deploy-key',
      'operator',
      'prepare-database',
      'redeploy',
      'set-secret',
      'start-up.sh',
      'stop',
      'update-files',
    ]);
  });

  for (const name of scripts) {
    const text = readFileSync(path.join(directory, name), 'utf8');
    it(`${name} is a bash script that stops at the first failure and evaluates no text`, () => {
      assert.match(text, /^#!\/usr\/bin\/env bash\n/);
      if (name !== 'lib.sh') {
        assert.match(text, /^set -euo pipefail$/m);
        assert.ok(statSync(path.join(directory, name)).mode & 0o100, 'is not executable');
      }
      assert.doesNotMatch(text, /^\s*eval\s|\beval "|\$\(eval/m);
      const checked = spawnSync('bash', ['-n', path.join(directory, name)], { encoding: 'utf8' });
      assert.equal(checked.status, 0, checked.stderr);
      // Installed by install.sh, or it would never reach the server.
      if (!['install.sh', 'start-up.sh', 'lib.sh'].includes(name)) {
        assert.match(
          readFileSync(path.join(directory, 'install.sh'), 'utf8'),
          new RegExp(`\\b${name.replace('.', '\\.')}\\b`),
        );
      }
    });
  }

  it('never put a secret on a command line, in an option or in the environment of a command', () => {
    for (const name of [
      'operator',
      'set-secret',
      'deploy.sh',
      'diagnose',
      'redeploy',
      'stop',
      'prepare-database',
    ]) {
      const text = readFileSync(path.join(directory, name), 'utf8');
      assert.doesNotMatch(text, /--env[ =]|(^|\s)-e [A-Z_]+=|--password[ =]|PGPASSWORD/m, name);
      assert.doesNotMatch(
        text,
        /docker (run|exec)[^\n]*\$(SECRET|REPLY_LINE|address|url|credential|key)\b/,
        name,
      );
    }
    // What the operator types reaches the command on standard input.
    const operator = readFileSync(path.join(directory, 'operator'), 'utf8');
    assert.match(operator, /printf '%s\\n' "\$address" \| run "\$command"/);
    assert.match(operator, /printf '%s\\n' "\$REPLY_LINE" \| run "\$command"/);
  });

  it('the operator wrapper takes an invitation label at a question, never after the command', () => {
    const operator = readFileSync(path.join(directory, 'operator'), 'utf8');
    // `--label` is followed by nothing: one word is taken from the command line.
    assert.match(operator, /--label\)\n\s+wants_label=1\n\s+shift\n/);
    assert.doesNotMatch(operator, /--label\) \[\[ \$# -ge 2/);
    assert.match(operator, /NEVER A PERSON'"'"'S NAME/);
  });

  it('the operator wrapper records an invitation made under the founder-only gate with fixed words and the count alone', () => {
    const operator = readFileSync(path.join(directory, 'operator'), 'utf8');
    const lines = operator.split('\n');
    const logged = lines.findIndex((line) => line.includes('founder_only_invitation'));
    assert.notEqual(logged, -1);
    const record = lines.slice(logged, logged + 2).join('\n');
    assert.match(record, /systemd-cat --identifier="\$\{COMPOSE_PROJECT_NAME\}-invitations"/);
    // The count, checked as a number from 1 to 50 when it was read, and one
    // of two fixed words; never the label, a code or a link.
    assert.match(
      record,
      /printf '\{"event":"founder_only_invitation","count":%s,"saidBy":"%s"\}\\n' "\$count_given" "\$said"/,
    );
    assert.doesNotMatch(record, /label|code|link|REPLY_LINE/i);
    assert.match(
      operator,
      /if \[\[ "\$founder_only" -eq 1 \]\]; then said=option; else said=word; fi/,
    );
    // Asked first, with nothing on standard input, and only a fixed answer is taken.
    assert.match(operator, /gate="\$\(run invite:create --gate < \/dev\/null\)"/);
    assert.match(operator, /'founder-only: yes'\) gated=1 ;;/);
    // And the wrapper lets nobody type --gate.
    assert.doesNotMatch(operator, /^\s*--gate\)/m);
  });

  it('the operator wrapper takes only the kinds of notice that exist, and the reason of the end of the pilot', () => {
    const operator = readFileSync(path.join(directory, 'operator'), 'utf8');
    assert.doesNotMatch(operator, /email-service-change|retention-change/);
    assert.match(
      operator,
      /\^\(document-change\|name-change\|company-takeover\|pilot-ending\|restore\|breach\|rules-reminder\)\$/,
    );
    assert.match(operator, /\^\(safety\|law\|company-failed\|pilot-cannot-continue\)\$/);
  });

  it('the operator wrapper takes the profile commands with the reasons the API takes, the address on standard input, a word first, and records the action and reason alone', () => {
    const operator = readFileSync(path.join(directory, 'operator'), 'utf8');
    // The reasons are the API's list, with hyphens; hiding also takes under-review.
    const schema = read('apps/api/src/modules/profiles/schema.ts');
    const listed = /export const removalReasons = \[([^\]]*)\]/.exec(schema)?.[1] ?? '';
    const reasons = [...listed.matchAll(/'([a-z_]+)'/g)].map(([, name]) =>
      name.replaceAll('_', '-'),
    );
    assert.ok(reasons.length >= 8);
    assert.match(operator, new RegExp(`^ {4}reasons='${reasons.join('\\|')}'$`, 'm'));
    assert.match(
      operator,
      /if \[\[ "\$command" == profile:hide \]\]; then reasons="\$reasons\|under-review"; fi/,
    );
    assert.match(
      operator,
      /\[\[ \$# -eq 2 && "\$1" == --reason && "\$2" =~ \^\(\$reasons\)\$ \]\] \|\| usage/,
    );
    // The address is asked for, then the word, and only then is the command run.
    const asked = operator.indexOf(
      `ask "Email address of the account, or the profile's address: "`,
    );
    const word = operator.indexOf('ask "Type $word in capital letters');
    const ran = operator.indexOf(
      `printf '%s\\n' "$target" | run "$command" "\${options[@]}" --confirmed`,
    );
    assert.ok(asked !== -1 && asked < word && word < ran);
    assert.match(operator, /if \[\[ "\$REPLY_LINE" != "\$word" \]\]; then/);
    // The journal line: fixed words and the checked reason, or the count.
    assert.match(operator, /systemd-cat --identifier="\$\{COMPOSE_PROJECT_NAME\}-profiles"/);
    const records = operator.split('\n').filter((line) => line.includes('journal_profiles "'));
    assert.equal(records.length, 3);
    for (const line of records) assert.doesNotMatch(line, /target|REPLY_LINE|address/);
    assert.match(operator, /'\{"event":"%s","reason":"%s"\}' "\$action" "\$profile_reason"/);
    assert.match(
      operator,
      /'\{"event":"profile_agreements_cleared","count":%s\}' "\$\{BASH_REMATCH\[1\]\}"/,
    );
    assert.match(operator, /if \[\[ "\$REPLY_LINE" != CLEAR \]\]; then/);
  });

  it('the operator wrapper clears every wait only after the word, with nothing typed after it, and records the count alone', () => {
    const operator = readFileSync(path.join(directory, 'operator'), 'utf8');
    assert.match(operator, /^ {2}waits:clear-all\) needs=waits ;;$/m);
    const branch = /^ {2}waits\)\n([\s\S]*?)^ {4};;$/m.exec(operator)?.[1] ?? '';
    const asked = branch.indexOf("ask 'Type CLEAR in capital letters");
    const stopped = branch.indexOf('if [[ "$REPLY_LINE" != CLEAR ]]; then');
    const ran = branch.indexOf('run "$command" --confirmed < /dev/null');
    assert.ok(asked !== -1 && asked < stopped && stopped < ran, 'the word is asked for first');
    // The journal line: fixed words and the count read back, nothing else.
    assert.match(
      branch,
      /'\{"event":"wrong_code_waits_cleared","count":%s\}\\n' "\$\{BASH_REMATCH\[1\]\}"/,
    );
    assert.match(branch, /systemd-cat --identifier="\$\{COMPOSE_PROJECT_NAME\}-sign-in"/);
    assert.doesNotMatch(branch, /address"|target|SIGN_IN_CODE_KEY/);
  });

  it('the scripts share one ending for the database address, which the deploy script insists on', () => {
    const lib = readFileSync(path.join(directory, 'lib.sh'), 'utf8');
    assert.match(lib, /^DATABASE_AUTHORITY_IN_CONTAINERS=\/etc\/pilot\/database-ca\.crt$/m);
    assert.match(
      lib,
      /^DATABASE_PROTECTION="sslmode=verify-full&sslrootcert=\$DATABASE_AUTHORITY_IN_CONTAINERS"$/m,
    );
    // Where the arrangement puts the authority for the containers.
    assert.match(read('deploy/compose.yaml'), /target: \/etc\/pilot\/database-ca\.crt/);
    // set-secret stores what came before the "?" and that ending, and
    // nothing of what followed the "?"; it writes the file whole.
    const setSecret = readFileSync(path.join(directory, 'set-secret'), 'utf8');
    assert.match(
      setSecret,
      /printf "DATABASE_URL='%s'\\n" "\$\{base\}\?\$\{DATABASE_PROTECTION\}" \| write_file "\$DATABASE_FILE" 0600/,
    );
    assert.match(setSecret, /^ {2}base="\$\{url%%\\\?\*\}"$/m);
    assert.doesNotMatch(setSecret, /\$\{kept\}|store "\$DATABASE_FILE"/);
    // One check of the stored file, in the file all the scripts read, and
    // every script that hands the address to a container, or uses it, asks.
    assert.equal(lib.match(/^database_address_is_protected\(\) \{$/gm)?.length, 1);
    const deploy = readFileSync(path.join(directory, 'deploy.sh'), 'utf8');
    assert.match(
      deploy,
      /if ! database_address_is_protected; then\n(.*\n)?\s+note .*\n\s+fail settings/,
    );
    const operator = readFileSync(path.join(directory, 'operator'), 'utf8');
    assert.match(
      operator,
      /if ! database_address_is_protected; then\n\s+echo "REFUSED: [^\n]*Nothing was run\.[^\n]*" >&2\n\s+exit 1\nfi/,
    );
    // ... before it asks for anything or starts a container.
    const refusedAt = operator.indexOf('if ! database_address_is_protected; then');
    for (const later of [
      "ask 'A label",
      "ask 'Invitation code",
      "ask 'Email address",
      'run "$command"',
    ]) {
      const at = operator.indexOf(later);
      assert.ok(at !== -1 && refusedAt < at, `the operator wrapper reaches \`${later}\` first`);
    }
    assert.match(
      readFileSync(path.join(directory, 'prepare-database'), 'utf8'),
      /^if ! database_address_is_protected \|\|$/m,
    );
    for (const name of ['deploy.sh', 'operator', 'prepare-database', 'set-secret', 'stop']) {
      assert.doesNotMatch(
        readFileSync(path.join(directory, name), 'utf8'),
        /^database_address_is_protected\(\)|^STORABLE=/m,
        `${name} has a check of its own`,
      );
    }
  });

  /** Runs a few lines of bash after reading lib.sh, with the secrets' directory somewhere else. */
  const withLib = (etc, lines, ...args) =>
    spawnSync(
      'bash',
      ['-c', `source "$1"\n${lines}`, 'test', path.join(directory, 'lib.sh'), ...args],
      {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, PILOT_ETC: etc, PILOT_STATE: etc },
      },
    );

  it('the check of the stored database address takes one line as set-secret writes it, and nothing else', () => {
    const etc = mkdtempSync(path.join(tmpdir(), 'pilot-stored-address-'));
    const accepts = (text) => {
      writeFileSync(path.join(etc, 'database.env'), text);
      const result = withLib(etc, 'database_address_is_protected');
      // It never prints: the file holds a secret.
      assert.equal(`${result.stdout}${result.stderr}`, '', JSON.stringify(text));
      return result.status === 0;
    };
    try {
      const base = 'postgresql://app:planted-pass@db.example.com:25060/app';
      const ending = '?sslmode=verify-full&sslrootcert=/etc/pilot/database-ca.crt';
      const good = `DATABASE_URL='${base}${ending}'\n`;
      for (const text of [
        good,
        good.trimEnd(),
        `${good}\n`,
        `\n${good}`,
        good.replace('postgresql://', 'postgres://'),
        good.replace('planted-pass', 'pl%40nted%3Apass~._-+,'),
      ]) {
        assert.equal(accepts(text), true, JSON.stringify(text));
      }
      for (const text of [
        '',
        '\n',
        `${good}${good}`,
        `${good}DATABASE_URL='${base}'\n`,
        `${good} DATABASE_URL='${base}'\n`,
        `${good}\tDATABASE_URL='${base}'\n`,
        `${good}export DATABASE_URL='${base}'\n`,
        `${good}NODE_OPTIONS=--require=/tmp/planted.js\n`,
        `${good}# a note\n`,
        `${good} \n`,
        ` ${good}`,
        `export ${good}`,
        `DATABASE_URL=${base}${ending}\n`,
        `DATABASE_URL="${base}${ending}"\n`,
        `DATABASE_URL='${base}'\n`,
        `DATABASE_URL='${base}?'\n`,
        `DATABASE_URL='${base}?sslmode=verify-full'\n`,
        `DATABASE_URL='${base}?sslmode=require&sslrootcert=/etc/pilot/database-ca.crt'\n`,
        `DATABASE_URL='${base}${ending}&sslmode=require'\n`,
        `DATABASE_URL='${base}${ending}&'\n`,
        `DATABASE_URL='${base}?user=doadmin&${ending.slice(1)}'\n`,
        `DATABASE_URL='${base}?password=other&${ending.slice(1)}'\n`,
        `DATABASE_URL='${base}?host=elsewhere.example&${ending.slice(1)}'\n`,
        `DATABASE_URL='${base}?port=1&${ending.slice(1)}'\n`,
        `DATABASE_URL='${base}?x${ending}'\n`,
        `DATABASE_URL='${base}#${ending}'\n`,
        `DATABASE_URL='${base}${ending}#'\n`,
        `DATABASE_URL='${base.replace('planted-pass', 'planted\\x41pass')}${ending}'\n`,
        `DATABASE_URL='${base.replace('planted-pass', 'planted$pass')}${ending}'\n`,
        `DATABASE_URL='${base.replace('planted-pass', "planted'pass")}${ending}'\n`,
        `DATABASE_URL='${base.replace('planted-pass', 'planted pass')}${ending}'\n`,
        `DATABASE_URL='mysql://app:planted-pass@db.example.com/app${ending}'\n`,
        `DATABASE_URL='${base}${ending}'\r\n`,
        `DATABASE_URL='${base}${ending}' # a note\n`,
        // A NUL byte, which bash drops from the line it looks at: the file
        // would read as the good one, and hold something else.
        `DATABASE_URL='${base}${ending}'\0\n`,
        `DATABASE_URL='${base}\0${ending}'\n`,
        `\0${good}`,
        `${good}\0`,
      ]) {
        assert.equal(accepts(text), false, JSON.stringify(text));
      }
      // No file at all is not a protected address either.
      rmSync(path.join(etc, 'database.env'));
      assert.notEqual(withLib(etc, 'database_address_is_protected').status, 0);
    } finally {
      rmSync(etc, { recursive: true, force: true });
    }
  });

  it('set-secret stores no character the check of the stored address refuses', () => {
    const lib = readFileSync(path.join(directory, 'lib.sh'), 'utf8');
    assert.match(lib, /^STORABLE='\^\[A-Za-z0-9\._~:\/@%\+,=\?&_-\]\+\$'$/m);
    const setSecret = readFileSync(path.join(directory, 'set-secret'), 'utf8');
    assert.match(setSecret, /if \[\[ ! "\$url" =~ \$STORABLE \]\]; then/);
    assert.match(lib, /\[\[ "\$value" =~ \$STORABLE \]\] \|\| return 1/);
  });

  it('the deploy script accepts from a web image exactly the settings the settings tool can make', () => {
    const lib = readFileSync(path.join(directory, 'lib.sh'), 'utf8');
    const listed = /^API_SETTING_NAMES=\(\n((?: {2}[A-Z_]+\n)+)\)$/m.exec(lib)?.[1];
    assert.ok(listed, 'lib.sh holds no list of setting names');
    const names = listed.trim().split(/\s+/);
    // Everything the tool can produce: the document versions are always there.
    const withDocuments = apiVariables(
      readSettings({
        DOMAIN: 'example.com',
        PRODUCT_NAME: 'Example Name',
        RESPONSIBLE_PERSON_NAME: 'Asha Example Person',
        RESPONSIBLE_PERSON_CITY: 'Example City',
        CONTACT_EMAIL: 'help@example.com',
        CONTACT_REPLY_DAYS: '3',
      }),
    );
    assert.deepEqual([...names].sort(), Object.keys(withDocuments).sort());
    assert.equal(new Set(names).size, names.length);
    // None of them is a name that means something to Node or to a shell.
    for (const name of names) {
      assert.doesNotMatch(
        name,
        /^(NODE_|PATH$|HOST$|PORT$|LD_|HOME$|PG|DATABASE_|SIGN_IN_|RESEND_)/,
      );
    }
    assert.match(
      readFileSync(path.join(directory, 'deploy.sh'), 'utf8'),
      /for name in "\$\{API_SETTING_NAMES\[@\]\}"; do/,
    );
    assert.ok(names.includes('PRODUCT_NAME'), 'the server does not know the setting PRODUCT_NAME');
    // The name and city of the person who runs the service are compiled into
    // the pages and are not the API's to know: the server is never handed
    // either, so a line that named one would be a setting it does not know.
    for (const name of ['RESPONSIBLE_PERSON_NAME', 'RESPONSIBLE_PERSON_CITY']) {
      assert.ok(!names.includes(name), `the server is told ${name}`);
      assert.doesNotMatch(readFileSync(path.join(directory, 'lib.sh'), 'utf8'), new RegExp(name));
    }
  });

  it('the deploy script takes the product name a web image hands over as words and nothing else, by the rule the build and the API use', () => {
    // The two patterns a line of a web image's settings is held to: one for
    // the name, the only value that may hold a space, and one for the rest.
    const script = readFileSync(path.join(directory, 'deploy.sh'), 'utf8');
    const forTheName =
      /^ {4}if \[\[ "\$line" == PRODUCT_NAME=\* \]\]; then\n {6}\[\[ "\$line" =~ (.+) \]\] \|\| return 1\n {4}else\n {6}\[\[ "\$line" =~ (.+) \]\] \|\| return 1\n {4}fi$/m.exec(
        script,
      );
    assert.ok(forTheName, 'deploy.sh no longer checks the lines of the settings this way');
    const [, namePattern, otherPattern] = forTheName;
    // No other value may hold a space, a quote, a `$` or a `#`.
    assert.equal(otherPattern, '^[A-Z][A-Z0-9_]*=[A-Za-z0-9._~:/@%+,=-]*$');

    // Tried with bash itself, as the server does, a line at a time.
    const accepted = (line) =>
      spawnSync('bash', ['-c', `[[ "$1" =~ ${namePattern} ]]`, 'bash', line]).status === 0;
    const names = [
      'Example',
      'Example Name',
      'Example-Name 2',
      'A'.repeat(30),
      '',
      ' ',
      ' Example',
      'Example ',
      'Example  Name',
      'Example--Name',
      '-Example',
      'Example - Name',
      'Example$HOME',
      'Example `id`',
      'Example #1',
      "Example's",
      'Example "Name"',
      'Example\\Name',
      'Example=Name',
      'Example;Name',
      'Ex\u00e4mple',
      'Example\tName',
    ];
    for (const name of names) {
      assert.equal(
        accepted(`PRODUCT_NAME=${name}`),
        productNameProblem(name) !== 'characters',
        JSON.stringify(name),
      );
    }
    // The pattern is for that one name only.
    assert.equal(accepted('NODE_OPTIONS=Example Name'), false);
    assert.equal(accepted('PRODUCT_NAME=Example Name\nNODE_OPTIONS=x'), false);
  });

  it('the deploy script holds every line a web image hands over to the rule, the last one too, and writes out the lines it checked', () => {
    const script = readFileSync(path.join(directory, 'deploy.sh'), 'utf8');
    const check = /^CHECKED_SETTINGS=\(\)\ncheck_settings\(\) \{\n[\s\S]*?\n\}\n/m.exec(
      script,
    )?.[0];
    assert.ok(check, 'deploy.sh has no function that checks the settings');
    const work = mkdtempSync(path.join(tmpdir(), 'pilot-settings-check-'));
    const file = path.join(work, 'printed');
    // The function itself, after lib.sh, with the script's `note` printing
    // where this test can read it. Prints the lines it kept, each ended.
    const checked = (text) => {
      writeFileSync(file, text);
      const result = withLib(
        work,
        `note() { printf 'NOTE %s\\n' "$*" >&2; }\n${check}check_settings "$2" || exit 1\nprintf '%s\\n' "\${CHECKED_SETTINGS[@]}"`,
        file,
      );
      return { kept: result.status === 0 ? result.stdout : null, said: result.stderr };
    };
    try {
      const good =
        'MEMBER_APP_ORIGIN=https://app.example.com\nPRODUCT_NAME=Example Name\nEMAIL_SENDER=resend\nCONTACT_REPLY_DAYS=3\n';
      assert.deepEqual(checked(good), { kept: good, said: '' });
      // No line end after the last line: it is checked like the others, and
      // what is kept ends every line.
      assert.deepEqual(checked(good.trimEnd()), { kept: good, said: '' });
      assert.deepEqual(checked('EMAIL_SENDER=resend'), { kept: 'EMAIL_SENDER=resend\n', said: '' });

      // A last line without a line end is no way past the list of names ...
      for (const [name, line] of [
        ['NODE_OPTIONS', 'NODE_OPTIONS=--inspect=0.0.0.0:9229'],
        ['HOST', 'HOST=0.0.0.0'],
        ['DATABASE_URL', 'DATABASE_URL=postgres://planted@elsewhere/app'],
      ]) {
        for (const text of [`${good}${line}`, line, `${good}${line}\n`]) {
          const { kept, said } = checked(text);
          assert.equal(kept, null, JSON.stringify(text));
          // The name is noted for the founder, and never the value.
          assert.equal(
            said,
            `NOTE the web image holds a setting this server does not know: ${name}\n`,
            JSON.stringify(text),
          );
        }
      }
      // ... nor past the rule for a value.
      for (const line of [
        'PRODUCT_NAME=Example  Name',
        'PRODUCT_NAME=Example $(id)',
        'CONTACT_EMAIL=help@example.com # planted',
        'CONTACT_EMAIL="help@example.com"',
        'export EMAIL_SENDER=resend',
        'EMAIL_SENDER',
        ' EMAIL_SENDER=resend',
      ]) {
        for (const text of [`${good}${line}`, `${good}${line}\n`]) {
          assert.deepEqual(checked(text), { kept: null, said: '' }, JSON.stringify(text));
        }
      }
      // An empty line, or one of spaces, is not a setting; nor is no line at all.
      for (const text of ['', '\n', `\n${good}`, `${good}\n`, `${good} \n`, `${good}\t`]) {
        assert.deepEqual(checked(text), { kept: null, said: '' }, JSON.stringify(text));
      }
      // A NUL byte, which bash drops from the line it looks at, and a
      // carriage return: the file is refused whole, wherever the byte is.
      for (const text of [
        good.replace('resend', 'res\0end'),
        good.replace('EMAIL_SENDER', 'EMAIL\0_SENDER'),
        `${good}\0`,
        `\0${good}`,
        `${good}NODE_OPTIONS=--inspect\0`,
        good.replaceAll('\n', '\r\n'),
        `${good.trimEnd()}\r`,
        `${good}EMAIL_SENDER=res\rend\n`,
      ]) {
        assert.deepEqual(
          checked(text),
          {
            kept: null,
            said: "NOTE the web image's settings hold a NUL byte or a carriage return\n",
          },
          JSON.stringify(text),
        );
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }

    // What becomes the API's environment is those lines written out again,
    // never the file the image printed, which is removed however the check
    // ends.
    const extract = /^extract_settings\(\) \{\n[\s\S]*?\n\}\n/m.exec(script)?.[0];
    assert.ok(extract, 'deploy.sh has no function that reads the settings out of the image');
    assert.match(extract, /compose run --rm --no-deps -T settings > "\$printed" /);
    assert.match(extract, /&&\n\s+check_settings "\$printed"; then/);
    assert.match(
      extract,
      /\n {2}printf '%s\\n' "\$\{CHECKED_SETTINGS\[@\]\}" \| write_file "\$found" 0644\n\}\n$/,
    );
    assert.ok(
      extract.indexOf('rm -f "$printed"\n') < extract.indexOf('[[ "$checked" -eq 1 ]] || return 1'),
    );
    assert.doesNotMatch(extract, /\b(mv|cp|cat|install)\b/);
    // And the one place that puts the file in use takes the checked one.
    assert.equal(script.match(/\bmv -f [^\n]*SETTINGS_FILE[^\n]*/g)?.length, 1);
    assert.match(script, /^ {2}mv -f "\$SETTINGS_FILE\.found" "\$SETTINGS_FILE" \|\| return 2$/m);
    assert.doesNotMatch(script, /SETTINGS_FILE\.printed" "\$SETTINGS_FILE"/);
  });

  it('the scripts read letters and bytes the same way whatever language the server is set to', () => {
    const lib = readFileSync(path.join(directory, 'lib.sh'), 'utf8');
    // Before anything else the file does.
    const code = lib.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
    assert.equal(code[0], 'export LC_ALL=C');
    const result = spawnSync(
      'bash',
      [
        '-c',
        'source "$1"\nprintf \'%s|\' "$LC_ALL"\nenv | grep "^LC_ALL="',
        'test',
        path.join(directory, 'lib.sh'),
      ],
      {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          LC_ALL: 'tr_TR.UTF-8',
          LANG: 'tr_TR.UTF-8',
          LC_CTYPE: 'tr_TR.UTF-8',
        },
      },
    );
    assert.equal(result.stdout, 'C|LC_ALL=C\n', result.stderr);
    // Every script that decides something with a pattern reads lib.sh first.
    for (const name of [
      'deploy.sh',
      'operator',
      'set-secret',
      'prepare-database',
      'diagnose',
      'redeploy',
      'stop',
    ]) {
      assert.match(
        readFileSync(path.join(directory, name), 'utf8'),
        /^source "\$\(dirname "\$\(readlink -f "\$\{BASH_SOURCE\[0\]\}"\)"\)\/lib\.sh"$/m,
        name,
      );
    }
  });

  it('a last line without a line end is a line to everything that reads a stored file', () => {
    const etc = mkdtempSync(path.join(tmpdir(), 'pilot-last-line-'));
    const file = path.join(etc, 'api.env');
    try {
      // What diagnose blanks out is what value_of returns.
      writeFileSync(file, "SIGN_IN_CODE_KEY='planted-key'\nRESEND_API_KEY='planted-credential'");
      const read = (name) => withLib(etc, `value_of "$SECRETS_FILE" ${name}`).stdout;
      assert.equal(read('SIGN_IN_CODE_KEY'), 'planted-key');
      assert.equal(read('RESEND_API_KEY'), 'planted-credential');

      // set-secret: a secret on such a line is set, and is kept when the
      // other one is stored.
      const setSecret = readFileSync(path.join(directory, 'set-secret'), 'utf8');
      const functions = ['is_set', 'store'].map((name) => {
        const text = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, 'm').exec(
          setSecret,
        )?.[0];
        assert.ok(text, `set-secret has no function ${name}`);
        return text;
      });
      const withFunctions = (lines) => withLib(etc, `${functions.join('')}${lines}`);
      assert.equal(withFunctions('is_set "$SECRETS_FILE" RESEND_API_KEY').status, 0);
      assert.equal(withFunctions('is_set "$SECRETS_FILE" SIGN_IN_CODE_KEY').status, 0);
      assert.notEqual(withFunctions('is_set "$SECRETS_FILE" DATABASE_URL').status, 0);
      const stored = withFunctions('store "$SECRETS_FILE" SIGN_IN_CODE_KEY new-key');
      assert.equal(stored.status, 0, stored.stderr);
      assert.equal(
        readFileSync(file, 'utf8'),
        "RESEND_API_KEY='planted-credential'\nSIGN_IN_CODE_KEY='new-key'\n",
      );
    } finally {
      rmSync(etc, { recursive: true, force: true });
    }
  });

  it('the deploy script finishes what it began when the login that asked for it is lost', () => {
    const text = readFileSync(path.join(directory, 'deploy.sh'), 'utf8');
    assert.match(text, /^trap '' HUP$/m);
    assert.ok(text.indexOf("trap '' HUP") < text.indexOf('main "$@"'));
  });

  it('prepare-database runs two fixed statements as the administrator, and nothing else', () => {
    const text = readFileSync(path.join(directory, 'prepare-database'), 'utf8');
    const code = text
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');
    // The two statements, once, with the names quoted.
    assert.equal(code.match(/GRANT /g)?.length, 2);
    assert.match(
      code,
      /printf 'GRANT CREATE ON DATABASE "%s" TO "%s";\\nGRANT USAGE, CREATE ON SCHEMA public TO "%s";\\n' \\\n\s+"\$database" "\$service_user" "\$service_user" \|\n\s+ask_database "\$administrator" "\$work\/administrator"/,
    );
    assert.doesNotMatch(code, /ALTER |GRANT ALL|CREATEDB|OWNER|DROP |CREATE ROLE|SUPERUSER/);
    // As the administrator it does that and nothing more: every other use of
    // the connection is as the service's own user.
    assert.equal(code.match(/ask_database "\$administrator"/g)?.length, 1);
    // It reaches the database with psql, and never starts a container or a migration.
    assert.doesNotMatch(code, /docker|compose|migrate/);
    // Full verification against the stored authority, on every connection.
    assert.match(code, /PGSSLMODE=verify-full PGSSLROOTCERT="\$DATABASE_AUTHORITY"/);
    assert.doesNotMatch(
      code,
      /sslmode=(disable|allow|prefer|require|no-verify)|PGSSLMODE=(?!verify-full)/,
    );
    // The password: a hidden prompt, a file in memory, removed however it ends.
    assert.match(code, /IFS= read -r -s -p "The password of the database's administrator/);
    assert.match(
      code,
      /work="\$\(umask 077 && mktemp -d \/dev\/shm\/pilot-database\.X+\)"\ntrap 'rm -rf "\$work"' EXIT/,
    );
    assert.match(code, /--no-password/);
    // What the database says is thrown away.
    assert.match(code, /--set ON_ERROR_STOP=1 --file - 2> \/dev\/null/);
    // It ends by sending the founder to reset the password.
    assert.match(code, /NOW RESET THE ADMINISTRATOR'S PASSWORD/);
    // And refuses the administrator as the service's user.
    assert.match(code, /"\$service_user" == "\$administrator" \|\| "\$service_user" == doadmin/);
  });

  it('prepare-database reads no backslash in a stored name or password as the start of another character', () => {
    const text = readFileSync(path.join(directory, 'prepare-database'), 'utf8');
    const decoded = /^decoded\(\) \{\n[\s\S]*?\n\}\n/m.exec(text)?.[0];
    assert.ok(decoded, 'prepare-database has no function that decodes');
    const decode = (value) => {
      const result = spawnSync('bash', ['-c', `${decoded}decoded "$1"`, 'test', value], {
        encoding: 'utf8',
      });
      return result.status === 0 ? result.stdout : null;
    };
    // "%" and two hexadecimal digits, and nothing else, stand for a character.
    assert.equal(decode('plain_name'), 'plain_name');
    assert.equal(decode('p%40ss%3Aw%2Fd'), 'p@ss:w/d');
    assert.equal(decode('100%25'), '100%');
    // A backslash written as its code is a backslash, and is decoded once.
    assert.equal(decode('a%5Cx41b'), 'a\\x41b');
    for (const refused of [
      'a\\x41b',
      'a\\101b',
      'a\\nb',
      'a\\\\b',
      '\\c',
      'a\\',
      '%4',
      '%zz',
      'a%',
    ]) {
      assert.equal(decode(refused), null, refused);
    }
    // What a run that was killed left in memory is removed before a new directory is made.
    const removes = text.indexOf('\nrm -rf -- /dev/shm/pilot-database.*\n');
    assert.ok(removes !== -1 && removes < text.indexOf('mktemp -d /dev/shm/pilot-database.'));
  });

  it('update-files installs only a commit on the main branch, after showing what changes and asking', () => {
    const text = readFileSync(path.join(directory, 'update-files'), 'utf8');
    const fetch = text.indexOf('fetch --quiet origin refs/heads/main');
    const ancestor = text.indexOf('merge-base --is-ancestor "$commit" FETCH_HEAD');
    const shown = text.indexOf(
      'diff --stat "$installed" "$commit" -- deploy/compose.yaml deploy/server',
    );
    const asked = text.indexOf('Type INSTALL in capital letters');
    const checkout = text.indexOf('checkout --quiet --detach "$commit"');
    for (const [what, at] of Object.entries({ fetch, ancestor, shown, asked, checkout })) {
      assert.notEqual(at, -1, what);
    }
    assert.ok(fetch < ancestor && ancestor < shown && shown < asked && asked < checkout);
    // Nothing is fetched by the identifier it was given: only the main branch.
    assert.doesNotMatch(text, /fetch[^\n]*"\$(1|commit)"/);
  });

  it('diagnose never prints the settings, the secrets or how a container was started', () => {
    // What it runs, without its comments, which name what must never be pasted.
    const text = readFileSync(path.join(directory, 'diagnose'), 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');
    assert.doesNotMatch(text, /docker inspect(?![^\n]*--format)/);
    assert.doesNotMatch(text, /\.Config\.Env|compose config|printenv|\benv\b(?! bash)/);
    for (const file of ['SECRETS_FILE', 'DATABASE_FILE', 'SETTINGS_FILE']) {
      // Each is read to know what to blank out, and by nothing else.
      const uses = [...text.matchAll(new RegExp(`.*\\$${file}.*`, 'g'))].map(([line]) =>
        line.trim(),
      );
      assert.ok(uses.length > 0, file);
      for (const use of uses) assert.match(use, /^(hide|url=|origin=)/, use);
    }
    assert.match(text, /report 2>&1 \| blank_out$/m);
    // The three settings that are written nowhere in the repository are
    // blanked out of everything it prints, whatever their length: the
    // contact address, the domain and the name the product runs under.
    assert.match(text, /^ {2}hide_always "\$\(value_of "\$SETTINGS_FILE" CONTACT_EMAIL\)"$/m);
    assert.match(text, /^ {2}hide_name "\$\(value_of "\$SETTINGS_FILE" PRODUCT_NAME\)"$/m);
    assert.match(text, /^ {2}hide_always "\$origin"$/m);
    // Of the journal as a whole it prints a size and a date, each only in
    // the form it must have, and never a line.
    const journal = /^journal_size_and_age\(\) \{\n[\s\S]*?\n\}\n/m.exec(text)?.[0];
    assert.ok(journal, 'diagnose says nothing about the journal as a whole');
    assert.deepEqual(
      [...journal.matchAll(/^\s*(echo|printf)\b.*$/gm)].map(([line]) => line.trim()),
      [
        'echo "the system journal takes up: $size"',
        'echo "the oldest line in the system journal is from: $oldest"',
      ],
    );
    assert.match(journal, /size="\$\{BASH_REMATCH\[1\]\}"\n {2}else\n {4}size='could not be read'/);
    assert.match(
      journal,
      /oldest="\$\{BASH_REMATCH\[1\]\}"\n {2}else\n {4}oldest='could not be read'/,
    );
  });

  it('diagnose blanks the product name as written, in small letters and in capitals, and no word of it alone', () => {
    const text = readFileSync(path.join(directory, 'diagnose'), 'utf8');
    const filter = /^# --- The filter -+\n([\s\S]*?)^# --- What is collected/m.exec(text)?.[1];
    assert.ok(filter, 'diagnose has no filter');
    const state = mkdtempSync(path.join(tmpdir(), 'pilot-blanking-'));
    const blanked = (settings, lines) => {
      writeFileSync(path.join(state, 'api-settings.env'), settings);
      const result = spawnSync(
        'bash',
        [
          '-c',
          `source "$1"\n${filter}collect_what_to_hide\nblank_out`,
          'test',
          path.join(directory, 'lib.sh'),
        ],
        {
          encoding: 'utf8',
          input: lines,
          env: { PATH: process.env.PATH, PILOT_ETC: state, PILOT_STATE: state },
        },
      );
      assert.equal(result.status, 0, result.stderr);
      return result.stdout;
    };
    try {
      const settings =
        'MEMBER_APP_ORIGIN=https://app.qxzy.example\nPRODUCT_NAME=Qxzy Name\nCONTACT_EMAIL=help@qxzy.example\n';
      assert.equal(
        blanked(
          settings,
          'Sign in to Qxzy Name today\n' +
            'sign in to qxzy name today\n' +
            'SIGN IN TO QXZY NAME TODAY\n' +
            // Whole, and before the name: nothing of the domain is left over.
            'asked for app.qxzy.example by help@qxzy.example\n' +
            // A word of the name alone is an ordinary word, and stays.
            'the name of a setting; Name: none; qxzy alone\n' +
            'a last line with Qxzy Name and no line end',
        ),
        'Sign in to [hidden] today\n' +
          'sign in to [hidden] today\n' +
          'SIGN IN TO [hidden] TODAY\n' +
          'asked for app.[hidden] by [hidden]\n' +
          'the name of a setting; Name: none; qxzy alone\n' +
          'a last line with [hidden] and no line end\n',
      );
      // A name of one word, and one that is in small letters already.
      assert.equal(
        blanked('PRODUCT_NAME=Qxzy\n', 'Qxzy qxzy QXZY qXzY\n'),
        '[hidden] [hidden] [hidden] qXzY\n',
      );
      assert.equal(
        blanked('PRODUCT_NAME=qxzy 2', 'qxzy 2, QXZY 2, Qxzy 2\n'),
        '[hidden], [hidden], Qxzy 2\n',
      );
      // A name that is the domain's first word: the domain goes whole, and
      // none of it is left standing beside a blank.
      assert.equal(
        blanked(
          'MEMBER_APP_ORIGIN=https://app.qxzy.example\nPRODUCT_NAME=Qxzy\n',
          'app.qxzy.example and Qxzy\n',
        ),
        'app.[hidden] and [hidden]\n',
      );
      // No name at all blanks nothing.
      assert.equal(blanked('CONTACT_REPLY_DAYS=2\n', 'a line as it is\n'), 'a line as it is\n');
    } finally {
      rmSync(state, { recursive: true, force: true });
    }
  });

  it('the deploy script says one line and keeps every detail on the server', () => {
    const text = readFileSync(path.join(directory, 'deploy.sh'), 'utf8');
    // Everything it prints goes through `finish`, or is the fallback of the same form.
    const printed = [...text.matchAll(/^\s*(echo|printf)\b.*$/gm)]
      .map(([line]) => line.trim())
      .filter((line) => !/>> ?"\$LOG_FILE"|\| write_file/.test(line));
    assert.deepEqual(printed, ['echo "$1"']);
    assert.match(
      text,
      /trap 'if \[\[ "\$REPORTED" -eq 0 \]\]; then echo "deploy: failed \(internal\)"; fi' EXIT/,
    );
    assert.match(text, /exec 2>> "\$LOG_FILE"/);
    assert.match(text, /\(umask 077 && : > "\$LOG_FILE"\)/);
  });

  describe('the start-up script', () => {
    const text = readFileSync(path.join(directory, 'start-up.sh'), 'utf8');

    it('holds no secret, no real name and no address', () => {
      assert.doesNotMatch(
        text,
        /DATABASE_URL|SIGN_IN_CODE_KEY|RESEND_API_KEY|password\s*=|BEGIN [A-Z ]*PRIVATE KEY|ssh-(ed25519|rsa) AAAA/i,
      );
      assert.match(text, /^REPOSITORY_URL="https:\/\/github\.com\/OWNER\/REPOSITORY"$/m);
      assert.match(text, /^COMMIT="0{40}"$/m);
      // The one network address in it is this machine's own name for itself,
      // where the SSH server is asked what it would do for a login from there.
      assert.deepEqual(
        [...new Set(text.match(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g) ?? [])],
        ['127.0.0.1'],
      );
      assert.equal(text.match(/127\.0\.0\.1/g)?.length, 1);
      assert.match(text, /sshd -T -C "user=\$who,host=localhost,addr=127\.0\.0\.1"/);
      // It refuses to run with the two placeholders left as they are.
      assert.match(text, /REPOSITORY_URL at the top of this script was not filled in/);
      assert.match(text, /COMMIT at the top of this script was not filled in/);
    });

    it('says plainly that it has never run', () => {
      assert.match(text, /THIS SCRIPT HAS NEVER RUN ON A SERVER/);
    });

    it('sets up what design decisions 3, 7 and 8 ask of the server', () => {
      for (const [what, pattern] of Object.entries({
        'no password login': /^PasswordAuthentication no$/m,
        'no keyboard-interactive login': /^KbdInteractiveAuthentication no$/m,
        'no root login': /^PermitRootLogin no$/m,
        'only the two users': /^AllowUsers admin deploy$/m,
        'the deploy user tied to one command':
          /^Match User deploy\n {4}AuthorizedKeysFile \/etc\/ssh\/pilot-deploy-keys\n {4}ForceCommand \/opt\/pilot\/bin\/deploy-gate$/m,
        'the deploy user may run one script as root':
          /^deploy ALL=\(root\) NOPASSWD: \/opt\/pilot\/bin\/deploy\.sh$/m,
        'the sshd configuration is checked before it is used': /^sshd -t$/m,
        'the sudo rules are checked': /^visudo --check/m,
        'automatic security updates': /APT::Periodic::Unattended-Upgrade "1";/,
        'a restart window': /Unattended-Upgrade::Automatic-Reboot-Time "21:30";/,
        'a swap file of 1 GB': /fallocate --length 1G \/swapfile/,
        'IPv6 off': /net\.ipv6\.conf\.all\.disable_ipv6 = 1/,
        // 179, so that with a new file a day no line is older than 180 days.
        'the journal kept 180 days at the most': /^MaxRetentionSec=179day$/m,
        'a journal file a day': /^MaxFileSec=1day$/m,
        // Without it the journal keeps 100 files, which is 100 days.
        'room for a file a day for all of those days': /^SystemMaxFiles=1000$/m,
        'space for them': /^SystemMaxUse=8G$/m,
        'no second copy of the log': /^ForwardToSyslog=no$/m,
        'time kept by the network': /^timedatectl set-ntp true$/m,
        'Docker from the distribution': /^apt --yes install docker\.io docker-compose-v2 /m,
        'psql, for prepare-database': /^apt --yes install .* postgresql-client$/m,
        'waiting for another program that installs packages':
          /^apt\(\) \{\n {2}apt-get -o DPkg::Lock::Timeout=300 "\$@"\n\}$/m,
        'the deploy user can forward nothing':
          /^Match User deploy\n(?: {4}.*\n)* {4}DisableForwarding yes$/m,
        'the founder is not user number 1000, which the containers use':
          /^ {2}adduser --disabled-password --gecos '' --uid 2001 admin$/m,
        'no shell history': /^unset HISTFILE$/m,
        'no history of what is typed into psql':
          /^unset HISTFILE\nexport LESSHISTFILE=-\nexport PSQL_HISTORY=\/dev\/null\nSETTINGS$/m,
        'the founder may not set a variable for a command run with sudo':
          /^admin ALL=\(ALL\) NOPASSWD: NOSETENV: ALL$/m,
        'the crash collector cannot be started': /^systemctl mask apport\.service /m,
        'a crash is handed to a program that throws it away':
          /^kernel\.core_pattern = \|\/bin\/false$/m,
        'no container may write a crash dump': /"core": \{ "Name": "core", "Hard": 0, "Soft": 0 \}/,
        'only a commit on the main branch is installed':
          /fetch --quiet origin refs\/heads\/main\nif ! git -C \/opt\/pilot\/src merge-base --is-ancestor "\$COMMIT" FETCH_HEAD/,
        'containers survive a Docker restart': /"live-restore": true/,
        "the server's files from the repository": /\/opt\/pilot\/src\/deploy\/server\/install\.sh/,
      })) {
        assert.match(text, pattern, what);
      }
      // One period for the journal, and it is the founder's 180 days: the
      // setting, with a day taken off for whole files, and what is said of it.
      assert.deepEqual(text.match(/^MaxRetentionSec=.*$/gm), ['MaxRetentionSec=179day']);
      assert.match(text, /nothing older than 180 days/);
      assert.match(text, /No log line is kept longer than 180 days/);
      assert.doesNotMatch(text, /\b(29|30)[ -]days?\b|29day|30day/);
      // Enough files for the period: more than one a day, as the comment works out.
      const files = Number(/^SystemMaxFiles=(\d+)$/m.exec(text)?.[1]);
      assert.ok(files >= 2 * 180, 'the journal may keep too few files for 180 days');
      // No other package source, and nothing piped from the network into a shell.
      assert.doesNotMatch(
        text,
        /add-apt-repository|sources\.list|curl[^\n]*\|\s*(ba)?sh|wget[^\n]*\|\s*(ba)?sh/,
      );
    });

    it('locks logging in down before anything that can fail, and asks the SSH server what it will really do', () => {
      const code = text
        .split('\n')
        .filter((line) => !line.trim().startsWith('#'))
        .join('\n');
      const at = (needle) => {
        const index = code.indexOf(needle);
        assert.notEqual(index, -1, `"${needle}" is not in the script`);
        return index;
      };
      const locked = at('systemctl restart ssh');
      // The users, the sudo rules and the SSH server's settings come first ...
      for (const before of [
        'adduser --disabled-password',
        'visudo --check',
        "cat > /etc/ssh/sshd_config.d/00-pilot.conf <<'SETTINGS'",
        'sshd -t\nassert_logging_in_is_locked',
      ]) {
        assert.ok(at(before) < locked, `"${before}" comes after SSH is restarted`);
      }
      // ... and everything that reaches for the network, or can fail for a
      // reason of its own, comes after.
      for (const after of [
        '\napt update',
        '\napt --yes upgrade',
        '\napt --yes install',
        'timedatectl',
        'fallocate',
        'systemctl restart systemd-journald',
        'systemctl restart docker',
        'git -C /opt/pilot/src fetch',
      ]) {
        assert.ok(locked < at(after), `"${after.trim()}" comes before SSH is locked down`);
      }
      // Nothing installs a package except through the function that waits for the lock.
      assert.equal(code.match(/apt-get /g)?.length, 1);
      // What the SSH server itself reports, not what a file says.
      assert.match(code, /effective="\$\(sshd -T\)"/);
      for (const setting of ['passwordauthentication no', 'permitrootlogin no']) {
        assert.match(
          code,
          new RegExp(`grep --quiet --line-regexp '${setting}' <<< "\\$effective"`),
        );
      }
      // Asked twice: before SSH is restarted, and at the very end, after the updates.
      assert.equal(code.match(/^assert_logging_in_is_locked$/gm)?.length, 2);
      assert.ok(at('\napt --yes upgrade') < code.lastIndexOf('\nassert_logging_in_is_locked'));
    });

    /** A function of the script, by its name: its text, to be run by itself. */
    const functionOf = (name) => {
      const found = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, 'm').exec(text)?.[0];
      assert.ok(found, `the start-up script has no function ${name}`);
      return found;
    };
    /**
     * Runs one function of the script by itself, with stand-ins in front of
     * the programs it calls. The script as a whole cannot run here; this is
     * as near as these checks get to it.
     */
    const runFunction = (name, standIns) => {
      const bin = mkdtempSync(path.join(tmpdir(), 'pilot-start-up-'));
      try {
        for (const [program, body] of Object.entries(standIns)) {
          writeFileSync(path.join(bin, program), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
        }
        const result = spawnSync(
          'bash',
          ['-c', `set -euo pipefail\n${functionOf(name)}${name}\n`],
          {
            encoding: 'utf8',
            env: { PATH: `${bin}:${process.env.PATH}` },
          },
        );
        return { status: result.status, output: `${result.stdout}${result.stderr}` };
      } finally {
        rmSync(bin, { recursive: true, force: true });
      }
    };

    it('asks the SSH server what it would do for root and for the founder too, not only in general', () => {
      // A stand-in for the SSH server: locked in general, and whatever is
      // given for a login the question names (`-C user=...`).
      const locked =
        'passwordauthentication no\npermitrootlogin no\nkbdinteractiveauthentication no';
      const sshd = (special = {}) =>
        [
          'case "$*" in',
          ...Object.entries(special).map(
            ([user, answer]) =>
              `  "-T -C user=${user},host=localhost,addr=127.0.0.1") printf '%s\\n' '${answer.replaceAll('\n', "' '")}' ;;`,
          ),
          `  "-T" | "-T -C user=root,host=localhost,addr=127.0.0.1" | "-T -C user=admin,host=localhost,addr=127.0.0.1") printf '%s\\n' '${locked.replaceAll('\n', "' '")}' ;;`,
          '  *) echo "asked something else: $*" >&2; exit 64 ;;',
          'esac',
        ].join('\n');
      const assertion = (special) =>
        runFunction('assert_logging_in_is_locked', { sshd: sshd(special) });

      assert.deepEqual(assertion(), { status: 0, output: '' });
      // A rule for one user alone, which the general answer does not show.
      for (const [user, answer] of [
        ['root', locked.replace('permitrootlogin no', 'permitrootlogin yes')],
        ['root', locked.replace('permitrootlogin no', 'permitrootlogin without-password')],
        ['root', locked.replace('passwordauthentication no', 'passwordauthentication yes')],
        ['admin', locked.replace('passwordauthentication no', 'passwordauthentication yes')],
        [
          'admin',
          locked.replace('kbdinteractiveauthentication no', 'kbdinteractiveauthentication yes'),
        ],
        ['admin', 'passwordauthentication no\npermitrootlogin no'],
      ]) {
        const result = assertion({ [user]: answer });
        assert.equal(result.status, 1, `${user}: ${answer}`);
        assert.equal(
          result.output,
          'LOGGING IN IS NOT LOCKED DOWN: the SSH server would still accept a password or root. Destroy this server.\n',
        );
      }
      // And it stops when the SSH server cannot be asked at all.
      assert.notEqual(
        runFunction('assert_logging_in_is_locked', { sshd: 'echo "no answer" >&2; exit 255' })
          .status,
        0,
      );
    });

    it('makes the directory the SSH server needs before it asks it anything', () => {
      const code = text
        .split('\n')
        .filter((line) => !line.trim().startsWith('#'))
        .join('\n');
      // Each time the server's settings are checked, the directory is made first.
      assert.equal(code.match(/^sshd -t$/gm)?.length, 2);
      assert.equal(
        code.match(
          /^install --directory --mode 0755 \/run\/sshd\nsshd -t\nassert_logging_in_is_locked$/gm,
        )?.length,
        2,
      );
      // And nothing asks the SSH server anything outside those two places.
      assert.equal(code.match(/\bsshd -[tT]/g)?.length, 4);
    });

    it('stops when any account at all has the number the containers run as, and removes no account', () => {
      const none = runFunction('assert_no_account_has_number_1000', {
        getent: '[ "$*" = "passwd 1000" ] || exit 64; exit 2',
      });
      assert.deepEqual(none, { status: 0, output: '' });
      const one = runFunction('assert_no_account_has_number_1000', {
        getent:
          '[ "$*" = "passwd 1000" ] || exit 64; echo "ubuntu:x:1000:1000:Ubuntu:/home/ubuntu:/bin/bash"',
      });
      assert.equal(one.status, 1);
      assert.match(
        one.output,
        /^AN ACCOUNT OF THIS SERVER HAS THE NUMBER 1000, which the programs inside the containers run as: ubuntu\. Nothing was removed\. .* Destroy this server\.\n$/,
      );
      const code = text
        .split('\n')
        .filter((line) => !line.trim().startsWith('#'))
        .join('\n');
      // Looked at once, after logging in is locked: a server on which the
      // script stops here is not left open to a password.
      assert.equal(code.match(/^assert_no_account_has_number_1000$/gm)?.length, 1);
      assert.ok(
        code.indexOf('systemctl restart ssh') <
          code.indexOf('\nassert_no_account_has_number_1000\n'),
      );
      assert.ok(
        code.indexOf('\nassert_no_account_has_number_1000\n') < code.indexOf('\napt update'),
      );
      // No account is ever removed or renumbered by this script.
      assert.doesNotMatch(code, /\b(userdel|deluser|usermod|groupdel|delgroup)\b/);
      // The founder's own number is still not the one a first user would get.
      assert.doesNotMatch(code, /--uid 1000\b/);
    });

    it("writes Docker's settings as JSON that can be read", () => {
      const settings =
        /cat > \/etc\/docker\/daemon\.json <<'SETTINGS'\n([\s\S]*?)\nSETTINGS\n/.exec(text)?.[1];
      assert.ok(settings, 'no settings for Docker');
      assert.deepEqual(JSON.parse(settings), {
        'live-restore': true,
        'log-driver': 'journald',
        ipv6: false,
        'default-ulimits': { core: { Name: 'core', Hard: 0, Soft: 0 } },
      });
    });

    it('ties the deploy key to the deploy script alone', () => {
      const key = readFileSync(path.join(directory, 'new-deploy-key'), 'utf8');
      assert.match(key, /printf 'restrict,command="%s" %s\\n' "\$GATE"/);
      assert.match(key, /^GATE=\/opt\/pilot\/bin\/deploy-gate$/m);
      assert.match(key, /^KEYS_FILE=\/etc\/ssh\/pilot-deploy-keys$/m);
    });
  });
});

describe('the workflows', () => {
  const deploy = read('.github/workflows/deploy.yml');
  const monitor = read('.github/workflows/monitor.yml');
  const ci = read('.github/workflows/ci.yml');
  const jobOf = (workflow, name) => {
    const lines = workflow.split('\n');
    const start = lines.indexOf(`  ${name}:`);
    assert.notEqual(start, -1, name);
    const length = lines.slice(start + 1).findIndex((line) => /^ {2}[a-z#]/.test(line));
    return lines.slice(start, length === -1 ? undefined : start + 1 + length).join('\n');
  };

  it('pin every action to a commit', () => {
    for (const [name, workflow] of Object.entries({ deploy, monitor, ci })) {
      const used = [...workflow.matchAll(/^\s+(?:- )?uses: (\S+)/gm)].map(([, action]) => action);
      for (const action of used) {
        if (action.startsWith('./')) continue;
        assert.match(action, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `${name}: ${action}`);
      }
    }
  });

  it('deploy only by hand, and say so that nothing else starts it', () => {
    assert.match(deploy, /^on:\n {2}workflow_dispatch:\n\n/m);
    assert.doesNotMatch(deploy, /^\s+(push|pull_request|schedule|workflow_run|workflow_call):/m);
    assert.match(deploy, /^permissions: \{\}$/m);
  });

  it('deploy only the head of main, and only when its checks passed', () => {
    const gate = jobOf(deploy, 'gate');
    assert.match(gate, /"\$GITHUB_REF" != "refs\/heads\/main"/);
    assert.match(gate, /branches\/main" --jq \.commit\.sha/);
    assert.match(
      gate,
      /workflows\/ci\.yml\/runs\?head_sha=\$GITHUB_SHA&branch=main&event=push&status=success/,
    );
    assert.doesNotMatch(gate, /environment:|secrets\./);
    assert.match(jobOf(deploy, 'build'), /^ {4}needs: gate$/m);
    assert.match(jobOf(deploy, 'deploy'), /^ {4}needs: build$/m);
  });

  /** Every job of a workflow: its name, the environment it names (or null) and the secrets it reads. */
  const jobsOf = (workflow) => {
    const body = workflow.slice(workflow.indexOf('\njobs:\n'));
    return [...body.matchAll(/^ {2}([a-z][a-z0-9-]*):$/gm)].map(([, name]) => {
      const job = jobOf(workflow, name);
      const environment =
        /^ {4}environment: (\S+)$/m.exec(job)?.[1] ??
        /^ {4}environment:\n {6}name: (\S+)$/m.exec(job)?.[1] ??
        null;
      // An environment that is not one plain name would hide which one it is.
      assert.equal(
        job.match(/^ {4}environment:/gm)?.length ?? 0,
        environment === null ? 0 : 1,
        name,
      );
      const secrets = [
        ...new Set([...job.matchAll(/secrets\.([A-Za-z_]+)/g)].map(([, secret]) => secret)),
      ].sort();
      return { name, environment, secrets, text: job };
    });
  };

  it('use two environments: the one with the key for the deploy job alone, the other for the settings', () => {
    assert.deepEqual(
      jobsOf(deploy).map(({ name, environment, secrets }) => ({ name, environment, secrets })),
      [
        { name: 'gate', environment: null, secrets: [] },
        // The settings, with no key and nobody to wait for. It checks out the
        // repository and runs its code, so it is never inside `production`.
        {
          name: 'build',
          environment: 'pilot-settings',
          secrets: [
            'CONTACT_EMAIL',
            'DOMAIN',
            'PRODUCT_NAME',
            'RESPONSIBLE_PERSON_CITY',
            'RESPONSIBLE_PERSON_NAME',
          ],
        },
        {
          name: 'deploy',
          environment: 'production',
          secrets: ['DEPLOY_SSH_KEY', 'SERVER_ADDRESS', 'SERVER_HOST_KEY'],
        },
      ],
    );
    assert.deepEqual(
      jobsOf(monitor).map(({ name, environment, secrets }) => ({ name, environment, secrets })),
      [{ name: 'check', environment: 'pilot-settings', secrets: ['DOMAIN', 'SERVER_ADDRESS'] }],
    );
    // `production` is named once, in all the workflows there are, and no
    // other job anywhere reads one of its three secrets by a name that could
    // only be its own.
    const workflows = readdirSync(path.join(root, '.github', 'workflows')).map((file) =>
      read(`.github/workflows/${file}`),
    );
    assert.ok(workflows.length >= 4);
    assert.equal(
      workflows.flatMap(
        (workflow) => workflow.match(/^\s*(?:environment|name): production$/gm) ?? [],
      ).length,
      1,
    );
    for (const workflow of workflows) {
      for (const job of jobsOf(workflow)) {
        if (job.environment === 'production') continue;
        assert.doesNotMatch(job.text, /DEPLOY_SSH_KEY|SERVER_HOST_KEY/, job.name);
        // A secret is read by name, never all of them at once.
        assert.doesNotMatch(job.text, /toJSON\(secrets\)|secrets\[|secrets: inherit/, job.name);
      }
    }
    // Nothing the workflow reads decides the environment: it is written out.
    for (const workflow of workflows) {
      assert.doesNotMatch(workflow, /environment:\s*\$\{\{/);
    }
  });

  it('hold the deploy key in a job that has no permission, checks out nothing and runs no action', () => {
    const job = jobOf(deploy, 'deploy');
    assert.match(job, /^ {4}environment: production$/m);
    assert.match(job, /^ {4}permissions: \{\}$/m);
    assert.doesNotMatch(job, /uses:/);
    assert.doesNotMatch(job, /checkout|git clone|git fetch|npm |pnpm |node /);
    // One step, and it is the commands written in the workflow.
    assert.equal(job.match(/^ {6}- /gm)?.length, 1);
    assert.match(job, /-o StrictHostKeyChecking=yes/);
    assert.match(job, /"deploy@\$SERVER_ADDRESS" "\$API_DIGEST \$WEB_DIGEST" 2> \/dev\/null/);
    // The key is in this job and in no other, in any workflow.
    assert.equal(deploy.match(/secrets\.DEPLOY_SSH_KEY/g)?.length, 1);
    for (const other of [monitor, ci]) assert.doesNotMatch(other, /DEPLOY_SSH_KEY/);
  });

  it('is approved once: only the job that touches the server waits for the founder', () => {
    assert.equal(deploy.match(/^ {4}environment: production$/gm)?.length, 1);
    assert.match(jobOf(deploy, 'build'), /^ {4}environment: pilot-settings$/m);
    assert.match(deploy, /So a deploy is approved ONCE/);
  });

  it('stop, before the key is touched, when the run is no longer for the head of main', () => {
    const job = jobOf(deploy, 'deploy');
    const asked = job.indexOf(
      'head="$(git ls-remote "https://github.com/$GITHUB_REPOSITORY" refs/heads/main 2> /dev/null | cut -f 1)" || head=\'\'',
    );
    const stopped = job.indexOf('if [ "$head" != "$GITHUB_SHA" ]; then');
    const key = job.indexOf('"$DEPLOY_SSH_KEY" >');
    const login = job.indexOf('ssh -T');
    for (const at of [asked, stopped, key, login]) assert.notEqual(at, -1);
    assert.ok(asked < stopped && stopped < key && key < login);
    assert.match(
      job.slice(stopped, key),
      /echo "deploy: failed \(not-the-head-of-main\)"\n(.*\n)?\s+exit 1/,
    );
    // Asked without a token: this job has none.
    assert.doesNotMatch(job, /GH_TOKEN|github\.token|secrets\.GITHUB_TOKEN/);
  });

  it('pass on one line from the server, and only when all of what it said is a line the deploy script can say', () => {
    const job = jobOf(deploy, 'deploy');
    const test =
      /if \[\[ "\$result" =~ (\S+(?:\\ \S+)*) \]\]; then\n\s+echo "\$result"\n\s+else\n\s+echo "deploy: failed \(no-answer\)"/.exec(
        job,
      );
    assert.ok(test, 'the answer is not matched as a whole');
    assert.match(job, /\[ "\$result" = "deploy: ok" \]/);
    assert.doesNotMatch(job, /grep --quiet --line-regexp/);
    // The same test, run by the same shell, on what a server could say.
    const passesOn = (answer) =>
      spawnSync('bash', ['-c', `[[ "$1" =~ ${test[1]} ]]`, 'test', answer]).status === 0;
    for (const said of [
      'deploy: ok',
      'deploy: failed (migration)',
      'deploy: failed (not-ready-previous-restored)',
    ]) {
      assert.equal(passesOn(said), true, said);
    }
    for (const said of [
      '',
      'deploy: ok\nand a second line',
      'a first line\ndeploy: ok',
      'deploy: failed (migration)\npostgres://app:secret@host/app',
      'deploy: failed (Key (email)=(a@example.com))',
      'deploy: ok ',
      ' deploy: ok',
    ]) {
      assert.equal(passesOn(said), false, JSON.stringify(said));
    }
  });

  // Task 6.1 of add-terms-and-privacy-notice: the versions of the documents
  // come from the text in the commit an image is built from, in CI as in a
  // deploy. A workflow that passed one would either repeat it or contradict
  // it, and the second stops the build.
  it('pass no document version to an image build: the build takes them from the text', () => {
    const workflows = readdirSync(path.join(root, '.github', 'workflows')).map((file) => ({
      file,
      text: read(`.github/workflows/${file}`),
    }));
    for (const { file, text } of workflows) {
      const mentions = text
        .split('\n')
        .filter((line) => /DOCUMENT_/.test(line) && !line.trim().startsWith('#'));
      assert.deepEqual(mentions, [], file);
    }
    for (const name of Object.keys(documentVersionVariables())) {
      assert.ok(!SETTING_NAMES.includes(name), name);
    }
  });

  it('build the web image without a setting on a command line, and hold no secret of the running service', () => {
    const build = jobOf(deploy, 'build');
    assert.doesNotMatch(build, /--build-arg \w+=/);
    assert.match(build, /docker build --quiet --provenance=false --file deploy\/web\.Dockerfile/);
    for (const workflow of [deploy, monitor, ci]) {
      assert.doesNotMatch(workflow, /secrets\.(DATABASE_URL|SIGN_IN_CODE_KEY|RESEND_API_KEY)/);
    }
  });

  // The name the product runs under is written nowhere in the repository,
  // and must not reach a public log beside the codename. So it is a secret
  // of the settings environment, which GitHub blanks in logs; one job reads
  // it; and that job hands it on by its name alone.
  it('hand the product name to the job that builds the images, from a secret, by name, and to nothing else', () => {
    const workflows = readdirSync(path.join(root, '.github', 'workflows')).map((file) => ({
      file,
      text: read(`.github/workflows/${file}`),
    }));
    assert.ok(workflows.length >= 4);

    // Read from `secrets`, once, in the `build` job of the deploy workflow.
    const readers = workflows.flatMap(({ file, text }) =>
      jobsOf(text)
        .filter((job) => /(secrets|vars)\.PRODUCT_NAME\b/.test(job.text))
        .map((job) => `${file}: ${job.name}`),
    );
    assert.deepEqual(readers, ['deploy.yml: build']);
    for (const { file, text } of workflows) {
      assert.doesNotMatch(text, /vars\.PRODUCT_NAME/, `${file} reads the name from a variable`);
      assert.doesNotMatch(text, /secrets\[|toJSON\(secrets\)|secrets: inherit/, file);
    }
    assert.equal(deploy.match(/\$\{\{ secrets\.PRODUCT_NAME \}\}/g)?.length, 1);

    // In that job it is the environment of the one step that builds the web
    // image, and a build argument given by name: never a value on a command
    // line, never printed.
    const build = jobOf(deploy, 'build');
    const uses = build
      .split('\n')
      .filter((line) => /PRODUCT_NAME/.test(line) && !line.trim().startsWith('#'))
      .map((line) => line.trim());
    assert.deepEqual(uses, [
      'PRODUCT_NAME: ${{ secrets.PRODUCT_NAME }}',
      '--build-arg PRODUCT_NAME',
    ]);
    const step = build.slice(build.indexOf('- name: Build the web image'));
    assert.match(step, /^ {10}PRODUCT_NAME: \$\{\{ secrets\.PRODUCT_NAME \}\}$/m);
    assert.ok(
      step.indexOf('PRODUCT_NAME: ${{') < step.indexOf('- name: Publish the images'),
      'the name is not in the environment of the step that builds the web image',
    );
    assert.doesNotMatch(build, /\$\{?PRODUCT_NAME|echo[^\n]*PRODUCT/);
    // The other jobs of that workflow, and the monitoring workflow, never see it.
    for (const job of ['gate', 'deploy']) assert.doesNotMatch(jobOf(deploy, job), /PRODUCT_NAME/);
    assert.doesNotMatch(monitor, /PRODUCT_NAME/);
    assert.doesNotMatch(read('deploy/monitor/check.mjs'), /PRODUCT_NAME|productName/);

    // Everywhere else the name is either absent, which means the message
    // catalogue's own, or the made-up one the checks' images are built with.
    for (const { file, text } of workflows) {
      if (file === 'deploy.yml') continue;
      const mentions = text
        .split('\n')
        .filter((line) => /PRODUCT_NAME/.test(line) && !line.trim().startsWith('#'))
        .map((line) => line.trim());
      assert.deepEqual(
        mentions,
        file === 'ci.yml' ? ['--build-arg "PRODUCT_NAME=Pilot Name"'] : [],
        file,
      );
    }
    assert.match(jobOf(ci, 'images'), /--build-arg "PRODUCT_NAME=Pilot Name"/);
    // The made-up name is what the arrangement's tests look for, is a name a
    // build accepts, and has nothing of the codename in it.
    assert.match(
      read('deploy/test/lib/arrangement.mjs'),
      /^export const PRODUCT_NAME = 'Pilot Name';$/m,
    );
    assert.equal(
      readSettings({
        DOMAIN: 'localhost',
        PRODUCT_NAME: 'Pilot Name',
        RESPONSIBLE_PERSON_NAME: 'Asha Example Person',
        RESPONSIBLE_PERSON_CITY: 'Example City',
        CONTACT_EMAIL: 'help@example.com',
        CONTACT_REPLY_DAYS: '2',
      }).productName,
      'Pilot Name',
    );
    assert.doesNotMatch('Pilot Name', new RegExp(en['product.name'], 'i'));
  });

  // The name and city of the person who runs the service are written nowhere
  // in the repository either, and must not reach a public log. They are
  // handled exactly as the product's name is: secrets of the settings
  // environment, read by the one job that builds the images, handed on by
  // name. Unlike the product's name they go no further than the build: the
  // API, the server and the monitoring check are never told.
  it('hand the name and city of the person responsible to the job that builds the images, from secrets, by name, and to nothing else', () => {
    const workflows = readdirSync(path.join(root, '.github', 'workflows')).map((file) => ({
      file,
      text: read(`.github/workflows/${file}`),
    }));
    assert.ok(workflows.length >= 4);
    const build = jobOf(deploy, 'build');
    const step = build.slice(build.indexOf('- name: Build the web image'));

    for (const name of ['RESPONSIBLE_PERSON_NAME', 'RESPONSIBLE_PERSON_CITY']) {
      // Read from `secrets`, once, in the `build` job of the deploy workflow.
      const readers = workflows.flatMap(({ file, text }) =>
        jobsOf(text)
          .filter((job) => new RegExp(`(secrets|vars)\\.${name}\\b`).test(job.text))
          .map((job) => `${file}: ${job.name}`),
      );
      assert.deepEqual(readers, ['deploy.yml: build'], name);
      for (const { file, text } of workflows) {
        assert.doesNotMatch(
          text,
          new RegExp(`vars\\.${name}`),
          `${file} reads ${name} from a variable`,
        );
      }
      assert.equal(deploy.match(new RegExp(`\\$\\{\\{ secrets\\.${name} \\}\\}`, 'g'))?.length, 1);

      // In that job it is the environment of the one step that builds the
      // web image, and a build argument given by name: never a value on a
      // command line, never printed.
      const uses = build
        .split('\n')
        .filter((line) => line.includes(name) && !line.trim().startsWith('#'))
        .map((line) => line.trim());
      assert.deepEqual(uses, [`${name}: \${{ secrets.${name} }}`, `--build-arg ${name}`], name);
      assert.match(step, new RegExp(`^ {10}${name}: \\$\\{\\{ secrets\\.${name} \\}\\}$`, 'm'));
      assert.ok(
        step.indexOf(`${name}: \${{`) < step.indexOf('- name: Publish the images'),
        `${name} is not in the environment of the step that builds the web image`,
      );
      assert.doesNotMatch(build, new RegExp(`\\$\\{?${name}|echo[^\\n]*RESPONSIBLE`));
      // The other jobs of that workflow, and the monitoring workflow, never see it.
      for (const job of ['gate', 'deploy']) {
        assert.doesNotMatch(jobOf(deploy, job), new RegExp(name), `${job} names ${name}`);
      }
      assert.doesNotMatch(monitor, new RegExp(name));
      assert.doesNotMatch(read('deploy/monitor/check.mjs'), /RESPONSIBLE_PERSON|responsibleName/);
      // The web image is told it by a build argument of that name.
      assert.match(read('deploy/web.Dockerfile'), new RegExp(`^ARG ${name}$`, 'm'));
    }

    // Everywhere else each is either absent, which means a placeholder in
    // square brackets, or the made-up value the checks' images are built with.
    const madeUp = {
      RESPONSIBLE_PERSON_NAME: 'Asha Example Person',
      RESPONSIBLE_PERSON_CITY: 'Example City',
    };
    for (const { file, text } of workflows) {
      if (file === 'deploy.yml') continue;
      const mentions = text
        .split('\n')
        .filter((line) => /RESPONSIBLE_PERSON/.test(line) && !line.trim().startsWith('#'))
        .map((line) => line.trim());
      assert.deepEqual(
        mentions,
        file === 'ci.yml'
          ? Object.entries(madeUp).map(([name, value]) => `--build-arg "${name}=${value}"`)
          : [],
        file,
      );
    }
    // The made-up name is the one the arrangement's tests look for on the
    // sign-up screen, and both are values a build accepts.
    assert.match(
      read('deploy/test/lib/arrangement.mjs'),
      /^export const RESPONSIBLE_PERSON_NAME = 'Asha Example Person';$/m,
    );
    const settings = readSettings({
      DOMAIN: 'localhost',
      PRODUCT_NAME: 'Pilot Name',
      ...madeUp,
      CONTACT_EMAIL: 'help@example.com',
      CONTACT_REPLY_DAYS: '2',
    });
    assert.equal(settings.responsibleName, madeUp.RESPONSIBLE_PERSON_NAME);
    assert.equal(settings.responsibleCity, madeUp.RESPONSIBLE_PERSON_CITY);
    // Neither is among what the API is told.
    assert.deepEqual(
      Object.keys(apiVariables(settings)).filter((name) => /RESPONSIBLE/.test(name)),
      [],
    );
  });

  // The security review of the name and city settings, 2026-11-30: an image
  // build can attach a provenance attestation, which records the build's
  // arguments and goes to the registry with the image. Every image build in
  // a workflow switches it off.
  it('attach no provenance record to any image they build', () => {
    const workflows = readdirSync(path.join(root, '.github', 'workflows')).map((file) => ({
      file,
      text: read(`.github/workflows/${file}`),
    }));
    let builds = 0;
    for (const { file, text } of workflows) {
      for (const [command] of text.matchAll(/docker build\b[^\n]*/g)) {
        builds += 1;
        assert.match(
          command,
          /^docker build (--quiet )?--provenance=false /,
          `${file}: ${command}`,
        );
      }
      assert.doesNotMatch(text, /docker buildx|--attest|--sbom|provenance=(true|mode)/, file);
    }
    // The two images in each of the deploy workflow and CI.
    assert.equal(builds, 4);
    assert.equal(
      jobOf(deploy, 'build').match(/docker build --quiet --provenance=false /g)?.length,
      2,
    );
  });

  // Task 4.1 of add-terms-and-privacy-notice. CI builds its web image for
  // checks, with made-up settings, so that its site shows the terms and the
  // privacy notice as drafts; the deploy workflow never says what its image
  // is for, so it is always a deployment's, which publishes them or stops.
  it("build a deployment's web image in the deploy workflow, and an image for checks only in CI", () => {
    const workflows = readdirSync(path.join(root, '.github', 'workflows')).map((file) => ({
      file,
      text: read(`.github/workflows/${file}`),
    }));
    for (const { file, text } of workflows) {
      const mentions = text
        .split('\n')
        .filter((line) => /WEB_IMAGE_PURPOSE/.test(line) && !line.trim().startsWith('#'))
        .map((line) => line.trim());
      assert.deepEqual(
        mentions,
        file === 'ci.yml' ? ['--build-arg WEB_IMAGE_PURPOSE=checks'] : [],
        file,
      );
    }
    assert.match(jobOf(ci, 'images'), /^ {10}--build-arg WEB_IMAGE_PURPOSE=checks$/m);
    // Nothing in the deploy workflow can choose another purpose: not a
    // build argument, not a variable or secret of that name, not an input.
    const commands = deploy
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');
    assert.doesNotMatch(commands, /PURPOSE|=checks\b/);
    assert.doesNotMatch(deploy, /--build-arg-file|--build-arg \$|BUILD_ARGS/);
    // The image's own default is a deployment's, and the settings a deploy
    // is given cannot hold a purpose.
    assert.match(read('deploy/web.Dockerfile'), /^ARG WEB_IMAGE_PURPOSE=deployment$/m);
    assert.equal(read('deploy/web.Dockerfile').match(/WEB_IMAGE_PURPOSE/g)?.length, 2);
    assert.ok(!SETTING_NAMES.includes('WEB_IMAGE_PURPOSE'));
    assert.doesNotMatch(read('deploy/settings.example.env'), /PURPOSE/);
    // CI's image is built for a name no browser elsewhere can reach, which
    // is the only kind an image for checks may have.
    assert.match(jobOf(ci, 'images'), /^ {10}--build-arg DOMAIN=localhost$/m);
    // And real exports under names with an apostrophe and a letter outside
    // ASCII, with a deployment's site export that must stop, run in CI.
    assert.match(jobOf(ci, 'tests'), /^ {8}run: pnpm test:exports$/m);
    assert.match(
      read('package.json'),
      /"test:exports": "node --test [^"]*deploy\/test\/exports\.test\.mjs"/,
    );
  });

  it('publish the images where the server arrangement looks for them', () => {
    const build = jobOf(deploy, 'build');
    assert.match(build, /registry="ghcr\.io\/\$\{GITHUB_REPOSITORY_OWNER,,\}"/);
    assert.match(
      build,
      /grep --quiet --fixed-strings "image: \$registry\/\$image@" deploy\/compose\.yaml/,
    );
    for (const image of ['pilot-api', 'pilot-web']) {
      assert.match(
        read('deploy/compose.yaml'),
        new RegExp(`image: ghcr\\.io/[a-z0-9-]+/${image}@`),
      );
    }
  });

  it('monitor on a schedule with the limits written in the checks, and nothing until it is switched on', () => {
    assert.match(monitor, /- cron: '7,22,37,52 \* \* \* \*'/);
    assert.match(monitor, /^ {4}if: \$\{\{ vars\.MONITORING == 'on' \}\}$/m);
    // No option: an option could loosen a limit.
    assert.match(
      monitor,
      /^ {10}node deploy\/monitor\/check\.mjs > "\$RUNNER_TEMP\/checks\.txt"$/m,
    );
    assert.equal(monitor.match(/check\.mjs/g)?.filter(Boolean).length >= 1, true);
    assert.doesNotMatch(monitor, /check\.mjs[^\n]*--/);
    assert.match(monitor, /--assignee "\$FOUNDER"/);
    assert.match(monitor, /^ {6}issues: write$/m);
    // It is not given the environment whose job waits for an approval and holds the key.
    assert.doesNotMatch(monitor, /environment: production/);
    assert.match(monitor, /^ {4}environment: pilot-settings$/m);
  });

  it('run the arrangement and the journey on the images the images job built, once', () => {
    assert.equal(
      ci.match(/docker build --provenance=false --file deploy\/(api|web)\.Dockerfile/g)?.length,
      2,
    );
    for (const job of ['arrangement', 'arrangement-webkit']) {
      assert.match(jobOf(ci, job), /^ {4}needs: images$/m);
      assert.match(jobOf(ci, job), /gh run download "\$GITHUB_RUN_ID" --name container-images/);
    }
    assert.match(jobOf(ci, 'arrangement'), /pnpm test:arrangement/);
    // On the runner, which has a system journal, the tests about the
    // journal fail when none is found; they are never passed over there. The
    // variable has to get through `sudo`, and the tests have to read it.
    assert.match(
      jobOf(ci, 'arrangement'),
      /^ {8}env:\n {10}ARRANGEMENT_REQUIRE_JOURNAL: '1'\n {8}run: pnpm test:arrangement$/m,
    );
    assert.match(read('deploy/test/as-root.mjs'), /^ {2}'ARRANGEMENT_REQUIRE_JOURNAL',$/m);
    const tests = read('deploy/test/arrangement.test.mjs');
    assert.match(
      tests,
      /assert\.notEqual\(\n\s+process\.env\.ARRANGEMENT_REQUIRE_JOURNAL,\n\s+'1',/,
    );
    assert.equal(tests.match(/\bt\.skip\(/g)?.length, 1, 'a test is skipped some other way');
    // Its definition, and the seven tests about the journal: the API's lines,
    // their outliving the container, the record of a notice's run, the
    // record of a breach notice's run with its former members, the record
    // of an invitation made under the founder-only gate, the records of
    // the profile commands, and the record of waits:clear-all.
    assert.equal(tests.match(/\bwithoutAJournal\(/g)?.length, 8);
    assert.match(jobOf(ci, 'arrangement'), /pnpm --filter @app\/member test:one-origin$/m);
    assert.match(jobOf(ci, 'arrangement-webkit'), /PLAYWRIGHT_WEBKIT: '1'/);
  });
});

describe("the founder's provisioning checklist", () => {
  const checklist = read('deploy/PROVISIONING.md');

  it('says plainly that nobody has followed it and that the start-up script has never run', () => {
    assert.match(checklist, /\*\*Nobody has followed this list yet\.\*\*/);
    assert.match(checklist, /has never run on a server/);
  });

  it('covers every thing the founder has to set up', () => {
    for (const [what, pattern] of Object.entries({
      'the database in the India region': /PostgreSQL.*version \*\*16\*\*[\s\S]*Bangalore/,
      "the database's own role and database":
        /add a user called `app`[\s\S]*add a database called `app`/,
      'the server as the only trusted source': /Trusted sources[\s\S]*It must be the only entry/,
      "the database's own logging": /how long the database's own logs\s+are kept/,
      'the server from the start-up script':
        /deploy\/server\/start-up\.sh[\s\S]*REPOSITORY_URL=[\s\S]*COMMIT=/,
      'a reserved address': /Assign\s+Reserved IP/,
      'the firewall admitting three ports': /port `22`[\s\S]*port `80`[\s\S]*port `443`/,
      'A records for the three names':
        /\| A +\| `@` +\|[\s\S]*\| A +\| `app` +\|[\s\S]*\| A +\| `www` +\|/,
      'CAA for one issuer': /\| CAA +\| `@` +\|.*`letsencrypt\.org`/,
      'no wildcard certificates': /`issuewild`\), value `;`/,
      'SPF that fails everything else': /`v=spf1 -all`[\s\S]*type `-all` in its place/,
      DKIM: /`resend\._domainkey`/,
      'DMARC at none first': /`v=DMARC1; p=none;`/,
      'records not proxied': /\*\*Proxy status: DNS only\*\*/,
      'a short lifetime': /\*\*TTL: 5 min\*\*/,
      'no IPv6 record and no wildcard': /any \*\*AAAA\*\* record, any record with the name `\*`/,
      "the database's authority on the server": /sudo tee \/etc\/pilot\/database-ca\.crt/,
      'the connection over the private network, as the app role':
        /network \*\*VPC network\*\*[\s\S]*user \*\*app\*\*, database \*\*app\*\*/,
      'secrets entered on the server only': /sudo pilot-set-secret/,
      'the production environment limited to main':
        /Name: `production`[\s\S]*type `main`\. No other rule/,
      'the founder as the only reviewer': /add yourself, and nobody else/,
      'administrator bypass off':
        /Untick \*\*Allow administrators to bypass configured protection rules\*\*/,
      'the deploy key and the host key as its secrets': /`DEPLOY_SSH_KEY`[\s\S]*`SERVER_HOST_KEY`/,
      'the domain and the contact address as its secrets':
        /\| `DOMAIN` +\|[\s\S]*\| `CONTACT_EMAIL` +\|[\s\S]*\| `SERVER_ADDRESS` +\|/,
      'no runtime secret in GitHub': /No secret of the running service is entered in GitHub/,
      'private images, and how the server fetches them':
        /each marked\s+\*\*Private\*\*[\s\S]*cannot be made private again/,
      'a token that can only read images': /Tick exactly one box: \*\*read:packages\*\*/,
    })) {
      assert.match(checklist, pattern, what);
    }
  });

  /** The text of the checklist from one heading (or bold opening) to another. */
  const between = (from, to) => {
    const start = checklist.indexOf(from);
    const end = checklist.indexOf(to, start + from.length);
    assert.ok(start !== -1 && end !== -1, `"${from}" … "${to}" is not in the checklist`);
    return checklist.slice(start, end);
  };
  const inOrder = (...parts) => {
    let at = -1;
    for (const part of parts) {
      const found = checklist.indexOf(part, at + 1);
      assert.notEqual(found, -1, `"${part}" is missing, or comes too early`);
      at = found;
    }
  };

  it("has the service's user given its two rights by the script, after the secrets and before the first deploy, and the administrator's password reset", () => {
    assert.doesNotMatch(checklist, /Not decided yet/);
    inOrder(
      'sudo tee /etc/pilot/database-ca.crt',
      'type `sudo pilot-set-secret`',
      'sudo pilot-prepare-database\n',
      'It answers `PREPARED`',
      "**Reset the administrator's password, now.**",
      '**Reset password**',
      'type `sudo pilot-prepare-database` once more',
      '`ALREADY PREPARED` and asks for nothing',
      'sudo pilot-new-deploy-key',
      '**Run workflow**',
    );
    // The password is typed at the script's question and nowhere else, and is in the table of secrets.
    assert.match(
      checklist,
      /\| The database administrator's password +\|.*`sudo pilot-prepare-database`, once/,
    );
    assert.match(
      checklist,
      /Do not work around that step by using the\nadministrator, `doadmin`, for the service/,
    );
    assert.match(checklist, /\| The date the administrator's password was reset \(F\.8\) +\|/);
  });

  it('warns off the edition of the database on which the helper refuses, in the words the helper uses', () => {
    const step = between('2. Engine: **PostgreSQL**', '3. Region:');
    assert.match(step, /choose the standard one, not \*\*Advanced\*\*/);
    // The line it quotes is the one the script prints.
    const refusal =
      /echo "(REFUSED: the user the service signs in as can create users or databases[^"]*)" >&2/.exec(
        read('deploy/server/prepare-database'),
      )?.[1];
    assert.ok(refusal, 'prepare-database no longer prints that refusal');
    assert.ok(
      step.includes(`\`${refusal}\``),
      'the checklist does not quote the refusal as printed',
    );
  });

  it("records what the database's own log is set to write", () => {
    const step = between('8. **Logs and queries**', '### B. The server');
    for (const setting of ['log_min_duration_statement', 'log_statement', 'log_error_verbosity']) {
      assert.match(step, new RegExp(`\`${setting}\``), setting);
      assert.match(
        checklist,
        new RegExp(`\\| \`${setting}\` \\(step F\\.7`),
        `${setting} in the table`,
      );
    }
    assert.match(step, /\*\*must be off\*\*, which is shown as `-1`/);
  });

  it('names everything that must never be pasted, not only the files of secrets', () => {
    const rule = between('1. **A secret is typed in one place only', '2. **The real domain');
    for (const forbidden of [
      '`/etc/pilot`',
      '`docker inspect`',
      '`docker compose config`',
      '`/proc/<a number>/environ`',
    ]) {
      assert.ok(rule.includes(forbidden), forbidden);
    }
    assert.match(rule, /an agent included, may well ask for one/);
    assert.match(checklist, /Never paste at the prompt that\nends in `\$`/);
  });

  it('keeps the name the product runs under out of the repository, with the domain', () => {
    const rule = between('2. **The real domain', '3. **Write down what you chose');
    assert.match(rule, /2\. \*\*The real domain, the name the product runs under,/);
    assert.match(rule, /never\s+written in the repository/);
    assert.match(rule, /commit\s+message/);
    // No name but made-up ones, and the codename as the codename, is in the checklist.
    assert.doesNotMatch(checklist, new RegExp(`\\b${en['product.name']}\\b`));
  });

  it('calls the domain not published, and not secret', () => {
    const rule = between('2. **The real domain', '3. **Write down what you chose');
    assert.match(rule, /\*\*not\s+published\*\*, which is less than secret/);
    assert.match(rule, /any workflow run in this repository can\s+fetch/);
    assert.match(checklist, /\*\*Require approval for all\nexternal contributors\*\*/);
  });

  it('has a server on which the start-up did not finish destroyed, and the root password kept', () => {
    assert.match(
      checklist,
      /\*\*If the start-up did not finish\*\*[\s\S]*\*\*destroy the server\*\*[\s\S]*start again from step B/,
    );
    assert.match(checklist, /never repaired by hand/);
    // The one way of stopping that making the server again does not cure,
    // named by the words the script prints.
    const stopped = /echo "(AN ACCOUNT OF THIS SERVER HAS THE NUMBER 1000), which/.exec(
      read('deploy/server/start-up.sh'),
    )?.[1];
    assert.ok(stopped, 'the start-up script no longer prints that line');
    assert.ok(
      between('> **If the start-up did not finish**', '> **If the console cannot log in').includes(
        `a line starting \`${stopped}\``,
      ),
      'the checklist does not name the line as printed',
    );
    const password = between('7. Authentication:', '8. Leave **backups**');
    assert.match(password, /\*\*keep it there\*\*/);
    assert.match(password, /\*\*Recovery Console\*\* asks for it/);
    assert.doesNotMatch(checklist, /It is\s+never used/);
    // And the founder looks at what the script asserted.
    assert.match(
      checklist,
      /sudo sshd -T \| grep -E '\^\(passwordauthentication\|permitrootlogin\) '/,
    );
  });

  it('sets up two environments: the key and nothing else in one, the settings in the other, and each as the workflows name it', () => {
    const production = between(
      '**The environment `production`.**',
      '**The environment `pilot-settings`.**',
    );
    const settings = between(
      '**The environment `pilot-settings`.**',
      '### H. Let the server fetch the images',
    );
    const named = (text) =>
      [...new Set([...text.matchAll(/`([A-Z][A-Z_]{3,})`/g)].map(([, name]) => name))].sort();
    // (`TEST` is the secret the agent is asked to add, and must fail to.)
    assert.deepEqual(named(production), [
      'DEPLOY_SSH_KEY',
      'SERVER_ADDRESS',
      'SERVER_HOST_KEY',
      'TEST',
    ]);
    assert.match(production, /add a secret to it called `TEST`/);
    assert.match(production, /has no secret called `TEST`/);
    assert.match(production, /holds these three secrets and \*\*nothing else\*\*/);
    assert.match(production, /add yourself, and nobody else/);
    assert.deepEqual(named(settings), [
      'CONTACT_EMAIL',
      'CONTACT_REPLY_DAYS',
      'DOMAIN',
      'HSTS_MAX_AGE',
      'PRODUCT_NAME',
      'RESPONSIBLE_PERSON_CITY',
      'RESPONSIBLE_PERSON_NAME',
      'SERVER_ADDRESS',
    ]);
    // The name is a secret there, not a variable: GitHub shows a variable's
    // value in a log, and blanks a secret's.
    const secrets = settings.slice(
      settings.indexOf('**environment secrets**'),
      settings.indexOf('**Environment variables**'),
    );
    assert.match(secrets, /^ {4}\| `PRODUCT_NAME` +\|/m);
    assert.doesNotMatch(
      settings.slice(settings.indexOf('**Environment variables**')),
      /PRODUCT_NAME/,
    );
    // So are the founder's own name and city, for the same reason; and the
    // checklist asks for no home address anywhere.
    for (const name of ['RESPONSIBLE_PERSON_NAME', 'RESPONSIBLE_PERSON_CITY']) {
      assert.match(secrets, new RegExp(`^ {4}\\| \`${name}\` +\\|`, 'm'), name);
      assert.doesNotMatch(
        settings.slice(settings.indexOf('**Environment variables**')),
        new RegExp(name),
      );
    }
    assert.match(settings, /\*\*each is typed here and nowhere else\*\*/);
    assert.match(settings, /No home address is entered\s+anywhere/);
    // The founder enters no document version: each deploy takes them from
    // the text (task 6.1 of add-terms-and-privacy-notice), and the step says so.
    for (const name of Object.keys(documentVersionVariables())) {
      assert.doesNotMatch(settings, new RegExp(name), name);
    }
    assert.match(
      settings,
      /\*\*The versions of the terms, the privacy notice and the age declaration\s+are not entered anywhere\.\*\*/,
    );
    assert.match(settings, /typed here and\s+nowhere\s+else/);
    assert.match(settings, /rule `main`\. \*\*No\*\* required reviewers/);
    // Monitoring needs the server's address too, and is told where it lives.
    assert.match(settings, /`SERVER_ADDRESS` is entered twice on purpose/);
    assert.match(settings, /The monitoring check must never be given `production`/);
    // The names are the ones the workflows use, and there is no third environment.
    const used = new Set();
    for (const file of ['.github/workflows/deploy.yml', '.github/workflows/monitor.yml']) {
      for (const [, name] of read(file).matchAll(/^ {4}environment: (\S+)$/gm)) used.add(name);
    }
    assert.deepEqual([...used].sort(), ['pilot-settings', 'production']);
    for (const name of used) assert.match(checklist, new RegExp(`Name: \`${name}\``), name);
    assert.doesNotMatch(checklist, /`monitoring` environment|name `monitoring`/);
  });

  it('has the founder see the agent refused three times, twice of them before the deploy key exists, and stop if it is not', () => {
    const section = between(
      '### G. Two environments on GitHub',
      '### H. Let the server fetch the images',
    );
    // The two attempts that need no waiting deploy: after the rules of
    // `production` are saved, and before the key is made.
    const step = between(
      '6. **Check that the agent is refused, twice, before the deploy key exists.\n   Do not skip this.**',
      "7. In the server's console type `sudo pilot-new-deploy-key`",
    );
    assert.ok(section.includes(step));
    inOrder(
      '**The environment `production`.**',
      'Untick **Allow administrators to bypass configured protection rules**',
      '5. Press **Save protection rules**.',
      '6. **Check that the agent is refused, twice, before the deploy key exists.',
      '1. Change the `production` environment of this repository',
      '2. Start the Deploy workflow on a branch other than `main`',
      "7. In the server's console type `sudo pilot-new-deploy-key`",
      'name `DEPLOY_SSH_KEY`',
      '**The environment `pilot-settings`.**',
    );
    // The deploy key is named nowhere in the checklist before those two attempts.
    assert.ok(
      checklist.indexOf('sudo pilot-new-deploy-key`. It prints two') > checklist.indexOf(step),
    );
    assert.equal(checklist.match(/name `DEPLOY_SSH_KEY`, value:/g)?.length, 1);
    assert.match(step, /> 1\. Change the `production` environment of this repository/);
    assert.match(step, /> 2\. Start the Deploy workflow on a branch other than `main`/);
    assert.doesNotMatch(step, /> 3\. /);
    assert.match(step, /\*\*What a refusal looks like\.\*\*/);
    assert.match(step, /\*\*What is not a refusal:\*\*/);
    // Not refused: stop, and the key is never entered.
    assert.match(
      step,
      /\*\*If either of the two is not refused, stop\.\*\* Do not go on to step 7:\n\s+the deploy key is not made and not entered\./,
    );
    // The third is announced here, and the check is repeated when the agent's access changes.
    assert.match(
      step,
      /It is tried at step I\.4,\n\s+\*\*before you approve your first deploy\*\*/,
    );
    assert.match(
      step,
      /\*\*This check is not done once and for all\.\*\* Repeat all three attempts\n\s+whenever what the agent may do on GitHub changes/,
    );

    // The third needs a deploy that waits: it is tried before that deploy is
    // approved, and there the key exists, so there it is deleted.
    const third = between('4. **Still before you approve:**', '5. Press **Review deployments**');
    inOrder(
      '### I. The first deploy',
      '**Before you approve, check the\n   images are private.**',
      'do\n   the third attempt of step G.6 now',
      '> approve the deployment that is waiting for review in the newest Deploy',
      '**If it is not refused, stop.** Do not approve anything.',
      '**Approve and deploy**',
    );
    assert.match(third, /the run must still be waiting for you afterwards/);
    assert.match(
      third,
      /\*\*If it is not refused, stop\.\*\* Do not approve anything\. Delete the\n\s+secret `DEPLOY_SSH_KEY` from `production`/,
    );
    // Three attempts in all, and the same three the runbook repeats.
    const runbook = read('deploy/RUNBOOK.md');
    assert.match(runbook, /checklist steps G\.6 and I\.4/);
    // Every step of the checklist that another file names is the step it means.
    for (const [file, references] of Object.entries({
      'deploy/RUNBOOK.md': {
        'G.6': /checklist steps G\.6 and I\.4/,
        'G.7': /\*\*G\.7\*\*: `sudo pilot-new-deploy-key`/,
        'G.10': /checklist step G\.10\)/,
        'G.10 and G.11': /checklist steps G\.10 and G\.11/,
      },
      'deploy/PROVISIONING.md': {
        'G.10': /`pilot-settings` \(step G\.10\)/,
      },
    })) {
      const text = read(file);
      for (const [what, pattern] of Object.entries(references)) {
        assert.match(text, pattern, `${file}: ${what}`);
      }
      // And nothing names a step by a number it had before.
      assert.doesNotMatch(
        text.replace(/checklist steps G\.10 and G\.11/g, ''),
        /G\.(8|9|11)\b/,
        file,
      );
    }
    for (const [number, opening] of Object.entries({
      7: "In the server's console type `sudo pilot-new-deploy-key`",
      10: 'Six **environment secrets**:',
      11: 'Under **Environment variables** (not secrets)',
    })) {
      assert.ok(section.includes(`\n${number}. ${opening}`), `step G.${number}`);
    }
  });

  it('has a deploy approved once, after the images were seen to be private', () => {
    const deploy = between('### I. The first deploy', '### J. Switch monitoring on');
    assert.match(deploy, /A deploy is approved \*\*once\*\*/);
    assert.doesNotMatch(deploy, /second time|Approve\s+again/);
    assert.equal(deploy.match(/\*\*Approve and deploy\*\*/g)?.length, 1);
    inOrder(
      '### I. The first deploy',
      '**Before you approve, check the\n   images are private.**',
      'each marked **Private**',
      'do not approve: cancel the run',
      '**Approve and deploy**',
      '`deploy: ok`',
    );
    // What each way of failing means, including the two that are new.
    for (const kind of ['not-the-head-of-main', 'pull', 'migration', 'settings']) {
      assert.match(deploy, new RegExp(`^- \`${kind}\`: `, 'm'), kind);
    }
  });

  it('names every secret and variable the two workflows read, and no other', () => {
    const wanted = new Set();
    for (const file of ['.github/workflows/deploy.yml', '.github/workflows/monitor.yml']) {
      for (const [, name] of read(file).matchAll(/\$\{\{ (?:secrets|vars)\.([A-Z_]+)/g))
        wanted.add(name);
    }
    // Optional, with defaults that hold until a mobile build is released.
    for (const optional of ['MINIMUM_VERSION_ANDROID', 'MINIMUM_VERSION_IOS', 'FOUNDER_LOGIN']) {
      wanted.delete(optional);
    }
    assert.ok(wanted.size >= 11, [...wanted].join(' '));
    // No document version: each deploy takes them from the text.
    assert.ok(![...wanted].some((name) => name.startsWith('DOCUMENT_')), [...wanted].join(' '));
    assert.ok(wanted.has('PRODUCT_NAME'));
    assert.ok(wanted.has('RESPONSIBLE_PERSON_NAME'));
    assert.ok(wanted.has('RESPONSIBLE_PERSON_CITY'));
    for (const name of wanted) assert.match(checklist, new RegExp(`\`${name}\``), name);
  });

  it('holds no secret, no real domain and no address', () => {
    assert.doesNotMatch(checklist, /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    assert.doesNotMatch(
      checklist,
      /re_[A-Za-z0-9]{8,}|dop_v1_|ghp_[A-Za-z0-9]{10,}|postgres(ql)?:\/\/\S+@/,
    );
    // Every host named is a vendor's or a tool's, never the product's own.
    const hosts = new Set(
      [...checklist.matchAll(/https?:\/\/([a-z0-9.-]+)/g)].map(([, host]) => host),
    );
    assert.deepEqual([...hosts].sort(), ['app.', 'dnschecker.org', 'github.com']);
  });
});
