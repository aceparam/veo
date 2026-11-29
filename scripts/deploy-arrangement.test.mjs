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
    for (const name of ['operator', 'set-secret', 'deploy.sh', 'diagnose', 'redeploy']) {
      const text = readFileSync(path.join(directory, name), 'utf8');
      assert.doesNotMatch(text, /--env[ =]|(^|\s)-e [A-Z_]+=|--password[ =]/m, name);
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

  it('diagnose never prints the settings, the secrets or how a container was started', () => {
    const text = readFileSync(path.join(directory, 'diagnose'), 'utf8');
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
        'the journal kept 30 days': /^MaxRetentionSec=30day$/m,
        'a journal file a day': /^MaxFileSec=1day$/m,
        'no second copy of the log': /^ForwardToSyslog=no$/m,
        'time kept by the network': /^timedatectl set-ntp true$/m,
        'Docker from the distribution': /apt-get --yes install docker\.io docker-compose-v2 /,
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

  it('hold the deploy key in a job that has no permission, checks out nothing and runs no action', () => {
    const job = jobOf(deploy, 'deploy');
    assert.match(job, /^ {4}environment: production$/m);
    assert.match(job, /^ {4}permissions: \{\}$/m);
    assert.doesNotMatch(job, /uses:/);
    assert.match(job, /-o StrictHostKeyChecking=yes/);
    assert.match(job, /"deploy@\$SERVER_ADDRESS" "\$API_DIGEST \$WEB_DIGEST" 2> \/dev\/null/);
    // The key is in this job and in no other, in any workflow.
    assert.equal(deploy.match(/secrets\.DEPLOY_SSH_KEY/g)?.length, 1);
    assert.doesNotMatch(jobOf(deploy, 'build'), /secrets\.(DEPLOY_SSH_KEY|SERVER_)/);
    for (const other of [monitor, ci]) assert.doesNotMatch(other, /DEPLOY_SSH_KEY/);
  });

  it('pass on one line from the server, and only a line the deploy script can say', () => {
    const job = jobOf(deploy, 'deploy');
    assert.match(
      job,
      /grep --quiet --line-regexp --extended-regexp 'deploy: \(ok\|failed \\\(\[a-z-\]\+\\\)\)'/,
    );
    assert.match(job, /\[ "\$result" = "deploy: ok" \]/);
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
    // It is not given the environment whose jobs wait for an approval.
    assert.doesNotMatch(monitor, /environment: production/);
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
