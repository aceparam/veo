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
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { apiVariables, readSettings } from '../deploy/tools/settings.mjs';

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
  });

  it('lets no container leave a copy of its memory behind when it crashes', () => {
    // In what every service is denied, which every service takes.
    assert.match(
      compose,
      /^x-confined: &confined\n(?: {2}.*\n)* {2}ulimits:\n {4}core: 0\n/m,
      'the limit is not in what every container is denied',
    );
    for (const name of ['web', 'api', 'operator', 'migrate', 'settings']) {
      assert.match(serviceOf(compose, name), /^ {4}<<: \*confined$/m, name);
      assert.doesNotMatch(serviceOf(compose, name), /ulimits:/, `${name} sets a limit of its own`);
    }
  });

  it('names every image of our own by a digest that is handed over, never by a tag', () => {
    const images = [...compose.matchAll(/^ {4}image: (.+)$/gm)].map(([, image]) => image);
    assert.equal(images.length, 5);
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
        CONTACT_EMAIL: 'help@example.com',
        CONTACT_REPLY_DAYS: '3',
      }),
    );
    assert.deepEqual(
      Object.keys(settings).filter(
        (name) => /RESEND|EMAIL_(API|URL|HOST)|_URL$/.test(name) && name !== 'MEMBER_APP_URL',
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

  it('the scripts share one ending for the database address, which the deploy script insists on', () => {
    const lib = readFileSync(path.join(directory, 'lib.sh'), 'utf8');
    assert.match(lib, /^DATABASE_AUTHORITY_IN_CONTAINERS=\/etc\/pilot\/database-ca\.crt$/m);
    assert.match(
      lib,
      /^DATABASE_PROTECTION="sslmode=verify-full&sslrootcert=\$DATABASE_AUTHORITY_IN_CONTAINERS"$/m,
    );
    // Where the arrangement puts the authority for the containers.
    assert.match(read('deploy/compose.yaml'), /target: \/etc\/pilot\/database-ca\.crt/);
    assert.match(
      readFileSync(path.join(directory, 'set-secret'), 'utf8'),
      /store "\$DATABASE_FILE" DATABASE_URL "\$\{base\}\?\$\{kept\}\$\{DATABASE_PROTECTION\}"/,
    );
    const deploy = readFileSync(path.join(directory, 'deploy.sh'), 'utf8');
    assert.match(
      deploy,
      /if ! database_address_is_protected; then\n(.*\n)?\s+note .*\n\s+fail settings/,
    );
  });

  it('the deploy script accepts from a web image exactly the settings the settings tool can make', () => {
    const lib = readFileSync(path.join(directory, 'lib.sh'), 'utf8');
    const listed = /^API_SETTING_NAMES=\(\n((?: {2}[A-Z_]+\n)+)\)$/m.exec(lib)?.[1];
    assert.ok(listed, 'lib.sh holds no list of setting names');
    const names = listed.trim().split(/\s+/);
    // Everything the tool can produce: with the document versions, and without.
    const withDocuments = apiVariables(
      readSettings({
        DOMAIN: 'example.com',
        CONTACT_EMAIL: 'help@example.com',
        CONTACT_REPLY_DAYS: '3',
        DOCUMENT_TERMS_VERSION: '1',
        DOCUMENT_PRIVACY_NOTICE_VERSION: '1',
        DOCUMENT_AGE_DECLARATION_VERSION: '1',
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
      assert.doesNotMatch(text, /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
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
        // 29, so that with a new file a day no line is older than 30 days.
        'the journal kept 30 days at the most': /^MaxRetentionSec=29day$/m,
        'a journal file a day': /^MaxFileSec=1day$/m,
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
        { name: 'build', environment: 'pilot-settings', secrets: ['CONTACT_EMAIL', 'DOMAIN'] },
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

  it('build the web image without a setting on a command line, and hold no secret of the running service', () => {
    const build = jobOf(deploy, 'build');
    assert.doesNotMatch(build, /--build-arg \w+=/);
    assert.match(build, /docker build --quiet --file deploy\/web\.Dockerfile/);
    for (const workflow of [deploy, monitor, ci]) {
      assert.doesNotMatch(workflow, /secrets\.(DATABASE_URL|SIGN_IN_CODE_KEY|RESEND_API_KEY)/);
    }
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
    assert.equal(ci.match(/docker build --file deploy\/(api|web)\.Dockerfile/g)?.length, 2);
    for (const job of ['arrangement', 'arrangement-webkit']) {
      assert.match(jobOf(ci, job), /^ {4}needs: images$/m);
      assert.match(jobOf(ci, job), /gh run download "\$GITHUB_RUN_ID" --name container-images/);
    }
    assert.match(jobOf(ci, 'arrangement'), /pnpm test:arrangement/);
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

  it('calls the domain not published, and not secret', () => {
    const rule = between('2. **The real domain', '3. **Write down what you chose');
    assert.match(rule, /\*\*not\s+published\*\*, which is less than secret/);
    assert.match(rule, /any workflow run in this repository can fetch/);
    assert.match(checklist, /\*\*Require approval for all\nexternal contributors\*\*/);
  });

  it('has a server on which the start-up did not finish destroyed, and the root password kept', () => {
    assert.match(
      checklist,
      /\*\*If the start-up did not finish\*\*[\s\S]*\*\*destroy the server\*\*[\s\S]*start again from step B/,
    );
    assert.match(checklist, /never repaired by hand/);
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
      '11. **Check that the agent is refused',
    );
    const named = (text) =>
      [...new Set([...text.matchAll(/`([A-Z][A-Z_]{3,})`/g)].map(([, name]) => name))].sort();
    assert.deepEqual(named(production), ['DEPLOY_SSH_KEY', 'SERVER_ADDRESS', 'SERVER_HOST_KEY']);
    assert.match(production, /holds these three secrets and \*\*nothing else\*\*/);
    assert.match(production, /add yourself, and nobody else/);
    assert.deepEqual(named(settings), [
      'CONTACT_EMAIL',
      'CONTACT_REPLY_DAYS',
      'DOCUMENT_AGE_DECLARATION_VERSION',
      'DOCUMENT_PRIVACY_NOTICE_VERSION',
      'DOCUMENT_TERMS_VERSION',
      'DOMAIN',
      'HSTS_MAX_AGE',
      'SERVER_ADDRESS',
    ]);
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

  it('has the founder see the agent refused three times, and stop if it is not', () => {
    const section = between(
      '### G. Two environments on GitHub',
      '### H. Let the server fetch the images',
    );
    const step = between(
      '11. **Check that the agent is refused, three times. Do not skip this.**',
      '### H.',
    );
    assert.ok(section.includes(step));
    // The three things the design names.
    assert.match(step, /1\. Change the `production` environment of this repository/);
    assert.match(step, /2\. Start the Deploy workflow on a branch other than `main`/);
    assert.match(step, /3\. Approve the deployment that is waiting for review/);
    assert.match(step, /\*\*What a refusal looks like\.\*\*/);
    assert.match(step, /\*\*What is not a refusal:\*\*/);
    assert.match(step, /\*\*If any one of the three is not refused, stop\.\*\* Do not deploy\./);
    assert.match(step, /Delete\s+the secret `DEPLOY_SSH_KEY` from `production`/);
    // The third needs a deploy that waits: it is tried before that deploy is approved.
    inOrder(
      'so it is tried at step I.4',
      '### I. The first deploy',
      'do\n   the third attempt of step G.11 now',
      '**Approve and deploy**',
    );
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
