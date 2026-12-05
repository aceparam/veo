// Tests of the production arrangement as a whole (tasks 3.5, 3.6, 4.2 and 5.3
// of deploy-invite-only-pilot): the container arrangement of
// deploy/compose.yaml, the server's scripts in deploy/server, the rule about
// the caller's network address, and deploying and going back.
//
// They run the real thing: both images, pulled and run by digest from a
// registry started for the run; the server's own deploy script, operator
// wrapper, set-secret and diagnose; a database that only accepts encrypted
// connections; and a stand-in for the email service that the API reaches
// under the service's real name (deploy/compose.ci.yaml). They need a
// container daemon, `openssl`, `script` (util-linux), and root, because the
// server's scripts run as root:
//
//   sudo env "PATH=$PATH" node --test deploy/test/arrangement.test.mjs
//
// `pnpm test:arrangement` is that command; it leaves out `sudo` when it is
// already root. The images are app-api:ci and app-web:ci unless API_IMAGE and
// WEB_IMAGE name others; the top of images.test.mjs says how to build them.
// The web image must be built under the name "Pilot Name", which these tests
// look for on the pages and in the emails. It hands the API the versions of
// the documents held with their text, so that people can sign up.
//
// WHAT IS NOT PROVED HERE. The journal's 180-day limit is a setting of the
// server (deploy/server/start-up.sh), and nothing here waits 180 days. On a
// machine without a system journal the three tests about it (the API's lines,
// their outliving the container, and the record of a run of members:notify)
// say so and are skipped; with ARRANGEMENT_REQUIRE_JOURNAL=1, which CI sets,
// they fail instead.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { en } from '../../packages/i18n/src/en.ts';
import { readableTextOf } from '../tools/check-export.mjs';
import {
  addressOf,
  API_REPOSITORY,
  apiEvents,
  bringUp,
  buildVariant,
  CLIENT,
  codeIn,
  commandLine,
  compose,
  containerOf,
  currentPair,
  describeArrangement,
  emailsTo,
  emailWindow,
  environmentOf,
  fromInsideTheNetwork,
  logOf,
  MEMBER_NAME,
  MEMBER_ORIGIN,
  must,
  onTerminal,
  prepareDatabase,
  PRODUCT_NAME,
  RESPONSIBLE_PERSON_NAME,
  publish,
  readDeployLog,
  request,
  REPOSITORY,
  requireRoot,
  run,
  script,
  scriptOnTerminal,
  servedCertificate,
  SERVER_SCRIPTS,
  SITE_NAME,
  sleep,
  storedCertificate,
  takeDown,
  until,
  WEB_REPOSITORY,
  WWW_NAME,
} from './lib/arrangement.mjs';

requireRoot();

// A name of its own for each run, so that what an earlier run left in the
// journal is not taken for this one's.
const arrangement = describeArrangement({
  name: `checks-${randomBytes(3).toString('hex')}`,
  httpPort: 8480,
  httpsPort: 8443,
});
const scratch = path.join(tmpdir(), `pilot-checks-${randomBytes(4).toString('hex')}`);
let running;

/**
 * The address the checks' API sends from. An image built for the domain
 * "localhost" would send from "signin@localhost", which the API does not
 * take for an address, so deploy/compose.ci.yaml gives it this one.
 */
const SENDING_ADDRESS = 'signin@example.com';

/** A new address for each use, under a domain reserved for examples: nobody's mailbox. */
const randomAddress = () => `arrangement-${randomUUID()}@example.com`;

const json = (value) => ({
  headers: { ...CLIENT, 'Content-Type': 'application/json', Origin: MEMBER_ORIGIN },
  body: JSON.stringify(value),
});

/**
 * Creates one invitation through the operator wrapper, on a terminal, and
 * returns its code. The documents are drafts, so it is for the founder
 * alone, which --founder-only says (task 5.2); the gate itself is tested
 * below.
 */
function createInvitation() {
  // The label is typed at the wrapper's question, never after the command.
  const { status, output } = scriptOnTerminal(
    arrangement,
    'operator',
    ['invite:create', '--count', '1', '--label', '--founder-only'],
    ['arrangement-test'],
  );
  assert.equal(status, 0, output);
  const code = /^Code: (\S+)$/m.exec(output)?.[1];
  assert.ok(code, `invite:create printed no code:\n${output}`);
  assert.match(output, new RegExp(`^Link: ${MEMBER_ORIGIN}/invitation#${code}$`, 'm'));
  return code;
}

async function emailNumber(address, number) {
  await until(`email number ${number} to the address of this test`, async () => {
    return (await emailsTo(running, address)).length >= number;
  });
  return (await emailsTo(running, address))[number - 1];
}

/**
 * Signs a new person up over HTTP, the way the member web app does: an
 * invitation, a code by email, a session in a cookie. Returns the address,
 * the invitation code and the cookie.
 */
async function signUp() {
  const address = randomAddress();
  const invitation = createInvitation();
  const config = await request(running, { path: '/v1/config', headers: CLIENT });
  assert.equal(config.status, 200, config.text);
  const { documents } = config.json;
  assert.ok(
    documents,
    'The API serves no documents, so nobody can sign up. Build the web image from this checkout: it hands the API the versions held with the text.',
  );

  const asked = await request(running, {
    method: 'POST',
    path: '/v1/sign-in/codes',
    ...json({
      email: address,
      signUp: {
        invitationCode: invitation,
        agreements: {
          age18OrOver: documents.ageDeclaration.version,
          emailUse: documents.privacyNotice.version,
          terms: documents.terms.version,
        },
      },
    }),
  });
  assert.equal(asked.status, 202, asked.text);
  const email = await emailNumber(address, 1);
  const verified = await request(running, {
    method: 'POST',
    path: '/v1/sign-in/sessions',
    ...json({ email: address, code: codeIn(email) }),
  });
  assert.equal(verified.status, 200, verified.text);
  const cookie = (verified.headers['set-cookie'] ?? [])
    .map((line) => line.split(';')[0])
    .find((pair) => pair.startsWith('__Host-session='));
  assert.ok(cookie, 'No session cookie was set.');
  return { address, invitation, cookie, email };
}

/** Reads the account with a session cookie and no Origin header, as a browser reads on its own origin. */
async function accountWith(cookie) {
  return request(running, { path: '/v1/account', headers: { ...CLIENT, Cookie: cookie } });
}

/**
 * One statement on the arrangement's database, through the database
 * container's own socket. The statement goes in on standard input, so that an
 * address in it is in no list of running programs and in nothing Docker
 * writes down, which these tests search.
 */
function sql(statement, { user = 'app', database = 'app' } = {}) {
  const result = run(
    'docker',
    [
      'exec',
      '--interactive',
      containerOf(arrangement, 'postgres'),
      'psql',
      '--username',
      user,
      '--dbname',
      database,
      '--tuples-only',
      '--no-align',
      '--quiet',
      '--file',
      '-',
    ],
    { input: `${statement};\n` },
  );
  assert.equal(result.status, 0, result.output);
  return result.stdout.trim();
}

function inspect(container, format) {
  return must('docker', ['inspect', '--format', format, container]);
}

/**
 * What a test about the journal does on a machine that has none: it is
 * skipped, with the reason. Where the machine is known to have one (CI says
 * so with ARRANGEMENT_REQUIRE_JOURNAL=1), finding none is a failure, so that
 * the tests are never passed over in silence there.
 */
function withoutAJournal(t, why) {
  assert.notEqual(
    process.env.ARRANGEMENT_REQUIRE_JOURNAL,
    '1',
    'ARRANGEMENT_REQUIRE_JOURNAL=1 says this machine has a system journal, and none was found (/run/systemd/journal/socket and journalctl). Nothing about the journal was tested.',
  );
  t.skip(why);
}

before(async () => {
  mkdirSync(scratch, { recursive: true });
  running = await bringUp(arrangement);
});

after(() => {
  takeDown(arrangement);
  rmSync(scratch, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
describe('the container arrangement', () => {
  it('runs the images by digest, pulled from a registry, as the deploy script left them', () => {
    const pair = currentPair(arrangement);
    assert.deepEqual(pair, running.digests);
    assert.equal(
      inspect(containerOf(arrangement, 'api'), '{{.Config.Image}}'),
      `${API_REPOSITORY}@${pair.api}`,
    );
    assert.equal(
      inspect(containerOf(arrangement, 'web'), '{{.Config.Image}}'),
      `${WEB_REPOSITORY}@${pair.web}`,
    );
  });

  it('publishes the web ports and no port of the API', () => {
    const api = containerOf(arrangement, 'api');
    assert.equal(must('docker', ['port', api]), '');
    assert.equal(inspect(api, '{{json .HostConfig.PortBindings}}'), '{}');
    const published = must('docker', ['port', containerOf(arrangement, 'web')])
      .split('\n')
      .sort();
    // In this arrangement on this machine alone; on the server, on every address.
    assert.deepEqual(published, ['443/tcp -> 127.0.0.1:8443', '80/tcp -> 127.0.0.1:8480']);
  });

  it("does not answer on the API's port from outside the containers' network", async () => {
    const apiAddress = addressOf(arrangement, 'api');
    const connects = (host) =>
      new Promise((resolve) => {
        const socket = net.connect({ host, port: 3001, timeout: 3000 });
        socket.on('connect', () => resolve(true) || socket.destroy());
        socket.on('timeout', () => resolve(false) || socket.destroy());
        socket.on('error', () => resolve(false));
      });
    // On no address of this machine.
    const own = Object.values(networkInterfaces())
      .flat()
      .filter((entry) => entry.family === 'IPv4')
      .map((entry) => entry.address)
      // The addresses this machine has inside Docker's own networks lead into them.
      .filter((address) => !address.startsWith(apiAddress.split('.').slice(0, 2).join('.')));
    assert.ok(own.includes('127.0.0.1'));
    for (const address of own) {
      assert.equal(await connects(address), false, `port 3001 answers on ${address}`);
    }

    const probe = (network) =>
      run('docker', [
        'run',
        '--rm',
        '--network',
        network,
        '--log-driver',
        'none',
        `${API_REPOSITORY}@${currentPair(arrangement).api}`,
        'node',
        '--input-type=module',
        '--eval',
        `const answer = await fetch('http://${apiAddress}:3001/v1/health', { signal: AbortSignal.timeout(4000) }); console.log('answered', answer.status);`,
      ]);
    // From a container on another network of this machine: nothing.
    assert.doesNotMatch(probe('bridge').output, /answered/);
    // From inside its own network it does answer, so the probe is a real one.
    assert.match(probe(`${arrangement.project}_default`).output, /answered 200/);
  });

  it('confines both containers, and gives the API thirty seconds to stop', () => {
    for (const service of ['api', 'web']) {
      const container = containerOf(arrangement, service);
      assert.equal(inspect(container, '{{.HostConfig.ReadonlyRootfs}}'), 'true', service);
      assert.equal(inspect(container, '{{json .HostConfig.CapDrop}}'), '["ALL"]', service);
      assert.match(
        inspect(container, '{{json .HostConfig.SecurityOpt}}'),
        /no-new-privileges/,
        service,
      );
      assert.equal(
        inspect(container, '{{.HostConfig.RestartPolicy.Name}}'),
        'unless-stopped',
        service,
      );
    }
    // Neither may leave a copy of its memory behind when it crashes.
    for (const service of ['api', 'web']) {
      assert.deepEqual(
        JSON.parse(inspect(containerOf(arrangement, service), '{{json .HostConfig.Ulimits}}')),
        [{ Name: 'core', Hard: 0, Soft: 0 }],
        service,
      );
      const limit = run('docker', [
        'exec',
        containerOf(arrangement, service),
        'sh',
        '-c',
        'grep "Max core file size" /proc/1/limits',
      ]);
      assert.match(limit.stdout, /^Max core file size\s+0\s+0\s/, service);
    }
    // Nor may a container that runs one command: asked of a program inside each.
    for (const service of ['operator', 'notifier', 'migrate', 'settings']) {
      const limit = compose(arrangement, [
        '--profile',
        'one-off',
        'run',
        '--rm',
        '--no-deps',
        '-T',
        '--entrypoint',
        'sh',
        service,
        '-c',
        'grep "Max core file size" /proc/self/limits',
      ]);
      assert.match(limit.stdout, /^Max core file size\s+0\s+0\s/, `${service}: ${limit.output}`);
    }
    assert.equal(inspect(containerOf(arrangement, 'api'), '{{.Config.StopTimeout}}'), '30');
    assert.equal(inspect(containerOf(arrangement, 'api'), '{{.State.Health.Status}}'), 'healthy');
  });

  it('gives the API its secrets and the one-off containers only the database address', () => {
    const variables = (service) =>
      Object.keys(
        JSON.parse(
          compose(arrangement, ['--profile', 'one-off', 'config', '--format', 'json']).stdout,
        ).services[service].environment ?? {},
      );
    const api = variables('api');
    for (const name of [
      'DATABASE_URL',
      'SIGN_IN_CODE_KEY',
      'RESEND_API_KEY',
      'TRUSTED_PROXY_HEADER',
    ]) {
      assert.ok(api.includes(name), `the API is not given ${name}`);
    }
    assert.deepEqual(variables('migrate'), ['DATABASE_URL']);
    const operator = variables('operator');
    assert.ok(operator.includes('DATABASE_URL') && operator.includes('MEMBER_APP_URL'));
    assert.ok(!operator.includes('SIGN_IN_CODE_KEY') && !operator.includes('RESEND_API_KEY'));
    // The one that sends notices sends through the API's sender, with its credential.
    const notifier = variables('notifier');
    for (const name of ['DATABASE_URL', 'RESEND_API_KEY', 'EMAIL_SENDER', 'PRODUCT_NAME']) {
      assert.ok(notifier.includes(name), `the notifier is not given ${name}`);
    }
    assert.deepEqual(variables('settings'), []);
  });

  it('connects to the database with its certificate checked, and the database refuses anything unencrypted', () => {
    const address = readFileSync(path.join(arrangement.etc, 'database.env'), 'utf8');
    assert.match(address, /[?&]sslmode=verify-full&sslrootcert=\/etc\/pilot\/database-ca\.crt'\n$/);
    // The API is ready, so that connection works. One without encryption does not.
    const plain = fromInsideTheNetwork(
      arrangement,
      running,
      `import pg from 'pg';
       const client = new pg.Client({ connectionString: 'postgres://app:${running.databasePassword}@postgres:5432/app', ssl: false });
       try { await client.connect(); console.log('connected'); await client.end(); } catch (error) { console.log('refused', error.code); }`,
    );
    assert.match(plain.output, /refused 28000/, plain.output);
  });

  it('writes Caddy and the API to the system journal, and nothing an operator command prints anywhere', (t) => {
    const logging = (service) =>
      JSON.parse(
        compose(arrangement, ['--profile', 'one-off', 'config', '--format', 'json']).stdout,
      ).services[service].logging;
    for (const service of ['operator', 'migrate', 'settings']) {
      assert.deepEqual(logging(service), { driver: 'none' }, service);
    }
    if (!arrangement.journal) {
      withoutAJournal(t, 'This machine has no system journal: the API logs to its container here.');
      return;
    }
    // What the notifier prints is the record of each run of members:notify.
    assert.deepEqual(logging('notifier'), {
      driver: 'journald',
      options: { tag: `${arrangement.project}-notices` },
    });
    for (const service of ['api', 'web']) {
      assert.deepEqual(logging(service), {
        driver: 'journald',
        options: { tag: `${arrangement.project}-${service}` },
      });
      assert.equal(
        inspect(containerOf(arrangement, service), '{{.HostConfig.LogConfig.Type}}'),
        'journald',
      );
    }
  });

  it("keeps the API's log lines when the API container is replaced", async (t) => {
    if (!arrangement.journal) {
      withoutAJournal(
        t,
        'This machine has no system journal. With the log kept beside the container, a line does not outlive the container: that is the reason the server uses the journal.',
      );
      return;
    }
    const answer = await request(running, { path: '/v1/no-such-route', headers: CLIENT });
    assert.equal(answer.status, 404);
    const { requestId } = answer.json;
    const lineOf = () => apiEvents(arrangement).find((entry) => entry.requestId === requestId);
    await until('the request to be in the journal', () => lineOf() !== undefined);

    const before = containerOf(arrangement, 'api');
    const replaced = compose(arrangement, ['up', '--detach', '--wait', '--force-recreate', 'api']);
    assert.equal(replaced.status, 0, replaced.output);
    assert.notEqual(containerOf(arrangement, 'api'), before, 'the container was not replaced');
    assert.equal(run('docker', ['inspect', before]).status, 1, 'the old container still exists');

    // The operator finds a failed request by the identifier the person was shown.
    assert.deepEqual(
      { route: lineOf()?.route, status: lineOf()?.status },
      { route: 'unmatched', status: 404 },
    );
    // And the new container writes to the same place.
    await until(
      'the new container to log',
      () => apiEvents(arrangement).filter((entry) => entry.event === 'listening').length >= 2,
    );
  });
});

// ---------------------------------------------------------------------------
describe("the database, as its host leaves it and as the server's script prepares it", () => {
  const asAdministrator = { user: 'doadmin' };
  const etcFor = (name, address) => {
    const etc = path.join(scratch, name);
    mkdirSync(etc, { recursive: true });
    cpSync(path.join(arrangement.etc, 'database-ca.crt'), path.join(etc, 'database-ca.crt'));
    writeFileSync(
      path.join(etc, 'database.env'),
      `DATABASE_URL='${address}?sslmode=verify-full&sslrootcert=/etc/pilot/database-ca.crt'\n`,
      { mode: 0o600 },
    );
    return { PILOT_ETC: etc };
  };
  /** Nothing the script made in memory is left behind. */
  const nothingLeftInMemory = () =>
    assert.deepEqual(
      readdirSync('/dev/shm').filter((name) => name.startsWith('pilot-database.')),
      [],
    );

  it("stands for a managed database: the administrator is no superuser, and the service's user owns nothing and is nobody special", () => {
    // What a managed host gives its administrator: it may create users and
    // databases, and owns the database. So what follows proves that no more
    // than that is needed to give the service's user its two rights.
    assert.equal(
      sql(
        "select rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, rolreplication from pg_roles where rolname = 'doadmin'",
      ),
      'f|t|t|f|f',
    );
    assert.equal(
      sql(
        "select rolsuper, rolcreaterole, rolcreatedb, rolbypassrls from pg_roles where rolname = 'app'",
      ),
      'f|f|f|f',
    );
    assert.equal(
      sql("select pg_get_userbyid(datdba) from pg_database where datname = 'app'"),
      'doadmin',
    );
    assert.notEqual(
      sql("select pg_get_userbyid(nspowner) from pg_namespace where nspname = 'public'"),
      'app',
    );
    // Not a member of any other user either.
    assert.equal(sql("select count(*) from pg_auth_members where member = 'app'::regrole"), '0');
  });

  it('stopped the first deploy at the migrations until the script had run, and then let it through', () => {
    // What bringing the arrangement up did, in order: a deploy, the script, a deploy.
    assert.equal(running.preparation.deployBefore, 'deploy: failed (migration)');
    assert.match(running.preparation.helper, /^PREPARED: /m);
    assert.match(running.preparation.helper, /NOW RESET THE ADMINISTRATOR'S PASSWORD/);
    for (const secret of [running.administratorPassword, running.databasePassword]) {
      assert.ok(!running.preparation.helper.includes(secret), 'the script showed a password');
    }
    assert.deepEqual(currentPair(arrangement), running.digests);
  });

  it("gave the service's user two rights and nothing else, and it owns what it then created", () => {
    // Exactly what was granted: CREATE on the database, USAGE and CREATE on the schema.
    assert.match(
      sql("select datacl::text from pg_database where datname = 'app'"),
      /[{,]app=C\/doadmin[,}]/,
    );
    assert.match(
      sql("select nspacl::text from pg_namespace where nspname = 'public'"),
      /[{,]app=UC\/[a-z_]+[,}]/,
    );
    // Still not the owner, still nobody special.
    assert.equal(
      sql("select pg_get_userbyid(datdba) from pg_database where datname = 'app'"),
      'doadmin',
    );
    assert.equal(
      sql("select rolsuper, rolcreaterole, rolcreatedb from pg_roles where rolname = 'app'"),
      'f|f|f',
    );
    // The migrations ran as the service's user: every table is its own.
    assert.ok(Number(sql("select count(*) from pg_tables where schemaname = 'public'")) >= 8);
    assert.equal(
      sql(
        "select count(*) from pg_tables where schemaname in ('public', 'drizzle') and tableowner <> 'app'",
      ),
      '0',
    );
  });

  it('asks for nothing, and changes nothing, when run again', () => {
    const before = sql("select datacl::text from pg_database where datname = 'app'");
    // Whatever is on its standard input is not read.
    const again = prepareDatabase(arrangement, { input: 'not-read-at-all\n' });
    assert.equal(again.status, 0, again.output);
    assert.match(
      again.output,
      /^ALREADY PREPARED: .* Nothing was asked for and nothing was changed\.$/m,
    );
    assert.doesNotMatch(again.output, /password/i);
    assert.equal(sql("select datacl::text from pg_database where datname = 'app'"), before);
    nothingLeftInMemory();
  });

  it('removes what a run that was killed left in memory', () => {
    // A run that is killed outright cannot tidy up after itself. What it
    // leaves is a directory with a password file in it.
    const left = '/dev/shm/pilot-database.left-by-a-killed-run';
    mkdirSync(left, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(left, 'administrator'), 'planted-leftover-password\n', { mode: 0o600 });
    try {
      const again = prepareDatabase(arrangement);
      assert.equal(again.status, 0, again.output);
      assert.match(again.output, /^ALREADY PREPARED: /m);
      assert.ok(!existsSync(left), 'the directory of a killed run is still there');
      nothingLeftInMemory();
    } finally {
      rmSync(left, { recursive: true, force: true });
    }
  });

  it("says what the database's own log is set to write, for the founder's table", () => {
    const again = prepareDatabase(arrangement);
    assert.match(again.output, /^ {2}log_min_duration_statement = -1$/m);
    assert.match(again.output, /^ {2}log_statement = none$/m);
    assert.match(again.output, /^ {2}log_error_verbosity = default$/m);
  });

  it('with a wrong password changes nothing and shows nothing, and with the right one prepares a database from scratch', async () => {
    // A second database, as the host's control panel would make it.
    sql('create database second_database', asAdministrator);
    const second = etcFor(
      'etc-second',
      `postgres://app:${running.databasePassword}@postgres:5432/second_database`,
    );
    const mayCreate = () =>
      sql("select has_database_privilege('app', 'second_database', 'CREATE')", asAdministrator);
    assert.equal(mayCreate(), 'f');

    const wrong = prepareDatabase(arrangement, {
      input: 'planted-wrong-password\n',
      environment: second,
    });
    assert.equal(wrong.status, 1, wrong.output);
    assert.match(wrong.output, /COULD NOT SIGN IN as "doadmin"/);
    assert.match(wrong.output, /Nothing was changed/);
    assert.ok(!wrong.output.includes('planted-wrong-password'));
    assert.equal(mayCreate(), 'f');
    nothingLeftInMemory();

    // Nothing at all at the question: it stops.
    const nothing = prepareDatabase(arrangement, { input: '\n', environment: second });
    assert.equal(nothing.status, 1);
    assert.match(nothing.output, /Nothing was entered\. Nothing was changed\./);

    // On a terminal, as the founder runs it: a wrong password, the question
    // again, the right password. Every program running on this machine is
    // written down meanwhile.
    const sampler = run('sh', [
      '-c',
      `(for sample in $(seq 1 1500); do ps -eo args; sleep 0.02; done) > "${scratch}/prepare-processes" 2>/dev/null & echo $!`,
    ]);
    let typed;
    try {
      typed = await onTerminal(
        commandLine(['bash', path.join(SERVER_SCRIPTS, 'prepare-database')]),
        environmentOf(arrangement, {
          ...second,
          PILOT_DATABASE_ADDRESS: addressOf(arrangement, 'postgres'),
        }),
        [
          { wait: /not shown while you paste\): /, type: 'planted-second-wrong-password' },
          {
            wait: /Paste the password again[\s\S]*not shown while you paste\): /,
            type: `  ${running.administratorPassword}  `,
          },
        ],
        { timeoutMs: 60_000 },
      );
    } finally {
      run('kill', [sampler.stdout.trim()]);
    }
    assert.equal(typed.status, 0, typed.output);
    assert.equal(typed.typed, 2, typed.output);
    assert.match(typed.output, /^PREPARED: /m);
    assert.match(typed.output, /NOW RESET THE ADMINISTRATOR'S PASSWORD/);
    for (const secret of [
      running.administratorPassword,
      running.databasePassword,
      'planted-second-wrong-password',
    ]) {
      assert.ok(!typed.output.includes(secret), 'a password was shown on the terminal');
    }
    assert.equal(mayCreate(), 't');
    assert.equal(
      sql("select has_schema_privilege('app', 'public', 'CREATE')", {
        ...asAdministrator,
        database: 'second_database',
      }),
      't',
    );
    nothingLeftInMemory();

    // No list of running programs held a password: not the administrator's,
    // not the service's own, which the script also signs in with.
    const processes = readFileSync(path.join(scratch, 'prepare-processes'), 'utf8');
    assert.match(processes, /psql --no-psqlrc --no-password /, 'the sampler never saw psql run');
    for (const secret of [running.administratorPassword, running.databasePassword]) {
      assert.ok(!processes.includes(secret), 'a list of running programs held a password');
    }
    // Nor the journal, where there is one.
    if (arrangement.journal) {
      const journal = must('journalctl', [
        '--since',
        '-10min',
        '--output',
        'json',
        '--no-pager',
        '--quiet',
      ]);
      assert.ok(!journal.includes(running.administratorPassword), 'the journal holds the password');
    }
  });

  it('refuses when the service is set up to sign in as the administrator, or as a user that can make users', () => {
    for (const [what, environment] of [
      [
        'the administrator by name',
        etcFor(
          'etc-administrator',
          `postgres://doadmin:${running.administratorPassword}@postgres:5432/app`,
        ),
      ],
      [
        'the administrator under the name given',
        [
          etcFor('etc-named', `postgres://app:${running.databasePassword}@postgres:5432/app`),
          ['--administrator', 'app'],
        ],
      ],
    ]) {
      const [variables, args] = Array.isArray(environment) ? environment : [environment, []];
      const refused = prepareDatabase(arrangement, {
        args,
        input: `${running.administratorPassword}\n`,
        environment: variables,
      });
      assert.equal(refused.status, 1, `${what}: ${refused.output}`);
      assert.match(refused.output, /^REFUSED: .* Nothing was changed\.$/m, what);
    }
    // A user that can create users, whatever it is called.
    sql(
      "create role powerful login createrole password 'planted-powerful-password'",
      asAdministrator,
    );
    try {
      const refused = prepareDatabase(arrangement, {
        input: `${running.administratorPassword}\n`,
        environment: etcFor(
          'etc-powerful',
          'postgres://powerful:planted-powerful-password@postgres:5432/app',
        ),
      });
      assert.equal(refused.status, 1, refused.output);
      assert.match(refused.output, /^REFUSED: the user the service signs in as can create users/m);
      assert.match(refused.output, /Nothing was asked for and nothing was changed/);
    } finally {
      sql('drop role powerful', asAdministrator);
    }
  });

  it('signs in to nothing whose certificate is not from the stored authority, and asks for nothing then', () => {
    const environment = etcFor(
      'etc-other-authority',
      `postgres://app:${running.databasePassword}@postgres:5432/app`,
    );
    // Another authority: the one the email stand-in's certificate is from.
    cpSync(
      path.join(arrangement.ci, 'email-authority.crt'),
      path.join(environment.PILOT_ETC, 'database-ca.crt'),
    );
    const refused = prepareDatabase(arrangement, {
      input: `${running.administratorPassword}\n`,
      environment,
    });
    assert.equal(refused.status, 1, refused.output);
    assert.match(refused.output, /^COULD NOT SIGN IN to the database as the service's own user/m);
    assert.match(refused.output, /Nothing was asked for and nothing was changed/);
    // And a name the certificate is not for, at the same address.
    const otherName = prepareDatabase(arrangement, {
      input: `${running.administratorPassword}\n`,
      environment: etcFor(
        'etc-other-name',
        `postgres://app:${running.databasePassword}@database.example:5432/app`,
      ),
    });
    assert.equal(otherName.status, 1, otherName.output);
    assert.match(otherName.output, /^COULD NOT SIGN IN to the database as the service's own user/m);
  });

  it('refuses a stored address it did not write, and a name that is not a plain name, without repeating either', () => {
    const ending = '?sslmode=verify-full&sslrootcert=/etc/pilot/database-ca.crt';
    const notWritten =
      /^The stored connection string is not in the form "pilot-set-secret" writes\./m;
    const notPlain =
      /^The stored connection string names a user or a database that is not a plain name/m;
    for (const [address, reason] of [
      [`postgres://app:${running.databasePassword}@postgres:5432/app?sslmode=require`, notWritten],
      [`postgres://app:${running.databasePassword}@postgres:5432/app`, notWritten],
      [
        `postgres://app:${running.databasePassword}@postgres:5432/app?sslmode=verify-full`,
        notWritten,
      ],
      // Written the way set-secret writes, so that it is the name that is refused.
      [`postgres://App%22%3B:${running.databasePassword}@postgres:5432/app${ending}`, notPlain],
      [`postgres://app:${running.databasePassword}@postgres:5432/app%22%3Bdrop${ending}`, notPlain],
    ]) {
      const etc = path.join(scratch, 'etc-odd');
      mkdirSync(etc, { recursive: true });
      cpSync(path.join(arrangement.etc, 'database-ca.crt'), path.join(etc, 'database-ca.crt'));
      writeFileSync(path.join(etc, 'database.env'), `DATABASE_URL='${address}'\n`, { mode: 0o600 });
      const refused = prepareDatabase(arrangement, {
        input: `${running.administratorPassword}\n`,
        environment: { PILOT_ETC: etc },
      });
      assert.equal(refused.status, 1, refused.output);
      assert.match(refused.output, reason);
      assert.match(refused.output, /Nothing was changed/);
      assert.ok(!refused.output.includes(running.databasePassword));
      assert.doesNotMatch(refused.output, /App|drop|postgres:\/\//);
    }
    const badName = prepareDatabase(arrangement, { args: ['--administrator', 'do"admin'] });
    assert.equal(badName.status, 2);
    assert.ok(!badName.output.includes('do"admin'));
  });

  it('is trusted by the API through the stored address alone: the authority the API trusts for everything else is another one', () => {
    const stored = readFileSync(path.join(arrangement.etc, 'database-ca.crt'), 'utf8');
    const forEmail = readFileSync(path.join(arrangement.ci, 'email-authority.crt'), 'utf8');
    assert.notEqual(stored, forEmail);
    assert.equal(stored, readFileSync(path.join(arrangement.ci, 'database-authority.crt'), 'utf8'));
    const api = containerOf(arrangement, 'api');
    assert.match(
      inspect(api, '{{json .Config.Env}}'),
      /"NODE_EXTRA_CA_CERTS=\/etc\/ci\/email-authority\.crt"/,
    );
    assert.equal(
      must('docker', ['exec', api, 'cat', '/etc/ci/email-authority.crt']).trim(),
      forEmail.trim(),
    );
    // With what the API's process trusts by itself, the database's
    // certificate is not accepted; with the authority the address names, it is.
    const attempt = (address) =>
      run(
        'docker',
        [
          'exec',
          '--interactive',
          api,
          'node',
          '--input-type=module',
          '--eval',
          `import pg from 'pg';
         let address = '';
         for await (const chunk of process.stdin) address += chunk;
         const client = new pg.Client({ connectionString: address.trim() });
         try { await client.connect(); console.log('connected'); await client.end(); } catch (error) { console.log('refused', error.code); }`,
        ],
        { input: `${address}\n` },
      );
    const base = `postgres://app:${running.databasePassword}@postgres:5432/app?sslmode=verify-full`;
    assert.match(
      attempt(base).output,
      /refused (SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT_LOCALLY)/,
    );
    assert.match(attempt(`${base}&sslrootcert=/etc/pilot/database-ca.crt`).output, /connected/);
  });
});

// ---------------------------------------------------------------------------
describe("the caller's network address", () => {
  const forged = (index) => ({
    'X-Caller-Address': `198.51.100.${index}`,
    'X-Forwarded-For': `203.0.113.${index}, 192.0.2.${index}`,
    'X-Real-IP': `192.0.2.${100 + index}`,
    Forwarded: `for=198.51.100.${200 - index};proto=https`,
  });
  const check = (index) =>
    request(running, {
      method: 'POST',
      path: '/v1/invitations/check',
      headers: { ...CLIENT, 'Content-Type': 'application/json', ...forged(index) },
      // Well formed, and no invitation: each is judged, and so each is counted.
      body: JSON.stringify({ invitationCode: randomBytes(32).toString('base64url') }),
    });

  it('counts 21 calls from one address as one caller, whatever addresses they claim, and a second address separately', async () => {
    // Each on a connection of its own, each claiming to be somebody else in
    // the dedicated header and in the three headers commonly used for it.
    const answers = [];
    for (let index = 1; index <= 21; index += 1) {
      const answer = await check(index);
      answers.push(`${answer.status} ${answer.json.code}`);
    }
    assert.deepEqual(
      answers.slice(0, 20),
      Array(20).fill('400 invitation_not_valid'),
      'the first 20 are judged on the invitation',
    );
    assert.equal(answers[20], '429 too_many_requests', 'the 21st is refused as too many');

    // At that moment, a caller on another network address is not refused.
    const other = fromInsideTheNetwork(
      arrangement,
      running,
      `const answer = await fetch('${MEMBER_ORIGIN}/v1/invitations/check', {
         method: 'POST',
         headers: { 'X-Client-Platform': 'web', 'X-Client-Version': '0.1.0', 'Content-Type': 'application/json' },
         body: JSON.stringify({ invitationCode: '${'A'.repeat(43)}' }),
       });
       console.log('status', answer.status, (await answer.json()).code);`,
    );
    assert.match(other.output, /status 400 invitation_not_valid/, other.output);
    // And the first caller still is.
    const again = await check(22);
    assert.equal(again.status, 429);
    assert.equal(again.json.code, 'too_many_requests');

    // The API was told an address every time: no request fell into the shared count.
    assert.equal(
      apiEvents(arrangement).filter((entry) => entry.event === 'caller_address_unusable').length,
      0,
    );
  });

  it("does not answer for the API on the public site's name", async () => {
    for (const route of ['/v1/health', '/v1/health/ready', '/v1/config']) {
      const answer = await request(running, { name: SITE_NAME, path: route, headers: CLIENT });
      assert.equal(answer.status, 404, route);
      assert.match(answer.headers['content-type'], /^text\/html/, route);
      assert.doesNotMatch(answer.text, /"status"/, route);
    }
    const www = await request(running, { name: WWW_NAME, path: '/v1/health' });
    assert.equal(www.status, 301);
    assert.equal(www.headers.location, `https://${SITE_NAME}/v1/health`);
  });

  it('gives a page on the public site no permission to call the API', async () => {
    const preflight = (origin) =>
      request(running, {
        method: 'OPTIONS',
        path: '/v1/config',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'x-client-platform,x-client-version',
        },
      });
    for (const origin of [
      `https://${SITE_NAME}`,
      `https://${WWW_NAME}`,
      'https://elsewhere.example',
    ]) {
      const answer = await preflight(origin);
      assert.equal(answer.headers['access-control-allow-origin'], undefined, origin);
      assert.equal(answer.headers['access-control-allow-credentials'], undefined, origin);
    }
    // The member app's own origin is the one that would be told yes.
    assert.equal(
      (await preflight(MEMBER_ORIGIN)).headers['access-control-allow-origin'],
      MEMBER_ORIGIN,
    );
  });

  it('redirects plain HTTP, sending nothing else', async () => {
    const plain = (name) =>
      new Promise((resolve, reject) => {
        http
          .get(
            {
              host: running.webAddress,
              port: 80,
              path: '/account?x=1',
              headers: { Host: name, Cookie: '__Host-session=must-not-be-used' },
              agent: false,
            },
            (response) => {
              let text = '';
              response.on('data', (chunk) => (text += chunk));
              response.on('end', () =>
                resolve({ status: response.statusCode, headers: response.headers, text }),
              );
            },
          )
          .on('error', reject);
      });
    for (const name of [MEMBER_NAME, SITE_NAME, WWW_NAME]) {
      const answer = await plain(name);
      assert.equal(answer.status, 308, name);
      assert.equal(answer.headers.location, `https://${name}/account?x=1`, name);
      assert.equal(answer.headers['set-cookie'], undefined, name);
      assert.equal(answer.text, '', name);
    }
  });

  it('forbids every other page to frame the member app', async () => {
    for (const route of ['/', '/account', '/no-such-screen']) {
      const answer = await request(running, { path: route });
      assert.equal(answer.headers['x-frame-options'], 'DENY', route);
      assert.match(
        answer.headers['content-security-policy'],
        /(^|; )frame-ancestors 'none'($|;)/,
        route,
      );
    }
  });

  it('writes down nothing about a caller while the API is stopped', async () => {
    const cookie = `planted-cookie-${randomBytes(8).toString('hex')}`;
    const agent = `PlantedAgent/${randomBytes(4).toString('hex')}`;
    const route = `/v1/planted-${randomBytes(4).toString('hex')}/account`;
    const source = must('docker', [
      'network',
      'inspect',
      '--format',
      '{{(index .IPAM.Config 0).Gateway}}',
      `${arrangement.project}_default`,
    ]);

    const stopped = compose(arrangement, ['stop', 'api']);
    assert.equal(stopped.status, 0, stopped.output);
    try {
      const started = Date.now();
      const answer = await request(running, {
        path: `${route}?email=planted@example.com`,
        headers: { ...CLIENT, Cookie: `__Host-session=${cookie}`, 'User-Agent': agent },
      });
      // Held for about eight seconds, then the web server's own error.
      assert.equal(answer.status, 502);
      assert.ok(Date.now() - started >= 7000, 'the request was not held');
      assert.equal(answer.headers['x-content-type-options'], 'nosniff');

      await sleep(1000);
      const written = logOf(arrangement, 'web');
      assert.ok(written.split('\n').length >= 5, 'the web server has written nothing at all');
      for (const [what, value] of Object.entries({
        "the caller's address": source,
        'the cookie': cookie,
        'the user agent': agent,
        'the requested address': route,
        'the query': 'planted@example.com',
      })) {
        assert.ok(!written.includes(value), `what the web server wrote holds ${what}`);
      }
    } finally {
      const back = compose(arrangement, ['up', '--detach', '--wait', 'api']);
      assert.equal(back.status, 0, back.output);
    }
  });
});

// ---------------------------------------------------------------------------
describe("the operator's tools", () => {
  const operator = path.join(SERVER_SCRIPTS, 'operator');
  const started = new Date();
  let person;

  /**
   * An interactive shell, as the operator has. `exchanges` are what the
   * operator types and what they wait to see before typing it. Returns what
   * appeared on the terminal, and the shell's history file afterwards.
   */
  async function inAShell(name, exchanges) {
    const history = path.join(scratch, `${name}.history`);
    const result = await onTerminal(
      'bash --norc --noprofile -i',
      environmentOf(arrangement, { HISTFILE: history, HISTCONTROL: '', PS1: 'at-the-prompt> ' }),
      [...exchanges, { wait: /at-the-prompt> /, type: 'exit' }],
    );
    assert.equal(
      result.typed,
      exchanges.length + 1,
      `the session stopped early:\n${result.output}`,
    );
    return {
      output: result.output,
      history: existsSync(history) ? readFileSync(history, 'utf8') : '',
    };
  }
  const atThePrompt = (line) => ({ wait: /at-the-prompt> /, type: line });

  /** Every file under a directory that was written since these tests began and holds the text. */
  function writtenSince(directory, text) {
    const found = run('sh', [
      '-c',
      'find "$1" -xdev -type f -newermt "$2" -print0 2>/dev/null | xargs -0 --no-run-if-empty grep --files-with-matches --fixed-strings --binary-files=text -e "$3" 2>/dev/null; true',
      'search',
      directory,
      started.toISOString(),
      text,
    ]);
    return found.stdout.split('\n').filter(Boolean);
  }

  before(async () => {
    person = await signUp();
  });

  it('refuses to print an invitation anywhere but on a terminal', () => {
    const piped = script(arrangement, 'operator', ['invite:create', '--count', '1']);
    assert.equal(piped.status, 1);
    assert.match(piped.output, /only runs with its output on a terminal/);
    assert.doesNotMatch(piped.output, /Link:|Code:/);
  });

  it('takes a count of 1 to 50 for invitations, and starts nothing for any other', () => {
    // A stand-in for Docker that only notes that it was called: the wrapper
    // must refuse these by itself, before it starts a container.
    const stand = path.join(scratch, 'no-docker');
    const called = path.join(stand, 'called');
    mkdirSync(stand, { recursive: true });
    writeFileSync(path.join(stand, 'docker'), `#!/bin/sh\necho called >> "${called}"\n`, {
      mode: 0o755,
    });
    const environment = { PATH: `${stand}:${arrangement.environment.PATH}` };
    for (const args of [
      ['invite:create'],
      ['invite:create', '--label'],
      ['invite:create', '--count', '0'],
      ['invite:create', '--count', '51'],
      ['invite:create', '--count', '99'],
      ['invite:create', '--count', '007'],
      ['invite:create', '--count', '-1'],
      ['invite:create', '--count', 'three'],
    ]) {
      const refused = script(arrangement, 'operator', args, { environment });
      assert.equal(refused.status, 2, `${args.join(' ')}: ${refused.output}`);
      assert.equal(refused.output, '--count must be a whole number from 1 to 50.\n');
    }
    assert.ok(!existsSync(called), 'a container was started for a count that is refused');
    // The largest count is taken: it gets as far as the next refusal, which
    // is that this is not a terminal.
    const most = script(arrangement, 'operator', ['invite:create', '--count', '50'], {
      environment,
    });
    assert.equal(most.status, 1, most.output);
    assert.match(most.output, /only runs with its output on a terminal/);
    assert.ok(!existsSync(called));
    // And the list of commands says that the count is not optional.
    const usage = script(arrangement, 'operator', []);
    assert.equal(usage.status, 2);
    assert.match(
      usage.output,
      /^ {2}pilot-operator invite:create --count N \[--label\] \[--founder-only\] +N is 1 to 50$/m,
    );
    assert.doesNotMatch(usage.output, /\[--count/);
  });

  it('refuses an address or a code typed after a command, without repeating it', () => {
    for (const [command, value] of [
      ['account:suspend', person.address],
      ['account:delete', person.address],
      ['invite:revoke', person.invitation],
      ['data:purge', '--force'],
      ['members:count', person.address],
    ]) {
      const refused = script(arrangement, 'operator', [command, value]);
      assert.equal(refused.status, 2, command);
      assert.ok(!refused.output.includes(value), `${command} repeated what was typed`);
    }
    assert.equal(script(arrangement, 'operator', ['no:such-command']).status, 2);
    // The account is untouched.
    assert.equal(sql(`select status from member where email = '${person.address}'`), 'active');
  });

  it("asks for an invitation's label, and never takes one after the command", async () => {
    // Typed after the command, a label would be in the history and in the
    // system's record of what was run with sudo. It is refused, unrepeated.
    for (const args of [
      ['invite:create', '--label', 'asha-rao'],
      ['invite:create', '--count', '1', '--label', 'asha-rao'],
      ['invite:create', '--label=asha-rao'],
    ]) {
      const refused = scriptOnTerminal(arrangement, 'operator', args);
      assert.equal(refused.status, 2, args.join(' '));
      assert.ok(!refused.output.includes('asha-rao'), 'the refusal repeats the label');
      assert.doesNotMatch(refused.output, /Code:|Link:/);
    }
    assert.equal(sql("select count(*) from invitation where label = 'asha-rao'"), '0');

    // Asked for, it says what a label must not be; one that is not a label
    // is asked for again, and the one that is reaches the invitation.
    const session = await inAShell('label', [
      atThePrompt(`bash ${operator} invite:create --count 1 --label`),
      { wait: /NEVER A PERSON'S NAME[^\n]*: /, type: 'Asha Rao' },
      { wait: /Type it again[\s\S]*NEVER A PERSON'S NAME[^\n]*: /, type: '  pilot-7  ' },
      // The documents are drafts: the invitation is for the founder (task 5.2).
      { wait: /Type FOUNDER in capital letters[^\n]*: /, type: 'FOUNDER' },
    ]);
    const code = /^Code: (\S+)$/m.exec(session.output)?.[1];
    assert.ok(code, session.output);
    assert.equal(sql("select count(*) from invitation where label = 'pilot-7'"), '1');
    assert.equal(sql("select count(*) from invitation where label ilike '%asha%'"), '0');
    // The history holds the command, and neither label.
    assert.match(session.history, /invite:create --count 1 --label\n/);
    assert.doesNotMatch(session.history, /pilot-7|Asha/);
    // With no label asked for, there is no question.
    const plain = scriptOnTerminal(arrangement, 'operator', [
      'invite:create',
      '--count',
      '1',
      '--founder-only',
    ]);
    assert.equal(plain.status, 0, plain.output);
    assert.doesNotMatch(plain.output, /label/i);
  });

  it('must be run as root', () => {
    // On the server the scripts are in /opt/pilot/bin, which anybody can
    // read. The copy of the repository these tests run from may be somewhere
    // another user cannot even look into (a home directory, on a CI runner),
    // so the scripts are put where the server has them: in a directory of
    // root's that everybody can read.
    const installed = path.join(scratch, 'as-installed');
    cpSync(SERVER_SCRIPTS, installed, { recursive: true });
    for (const directory of [scratch, installed]) chmodSync(directory, 0o755);
    const asNobody = (name, ...args) =>
      run(
        'setpriv',
        [
          '--reuid=65534',
          '--regid=65534',
          '--clear-groups',
          'bash',
          path.join(installed, name),
          ...args,
        ],
        { env: environmentOf(arrangement) },
      );
    // The user it is run as can read the script: it is the script that refuses.
    assert.equal(
      run('setpriv', [
        '--reuid=65534',
        '--regid=65534',
        '--clear-groups',
        'test',
        '-r',
        path.join(installed, 'operator'),
      ]).status,
      0,
      'the scripts are not where another user can read them',
    );
    for (const [name, ...args] of [
      ['operator', 'data:purge'],
      ['set-secret'],
      ['diagnose'],
      ['redeploy', 'current'],
      ['stop', 'all'],
      ['prepare-database'],
      ['update-files', '0'.repeat(40)],
      ['new-deploy-key'],
    ]) {
      const refused = asNobody(name, ...args);
      assert.equal(refused.status, 1, `${name}: ${refused.output}`);
      assert.match(refused.output, /must be run as root/, name);
    }
    const deploy = asNobody('deploy.sh', running.digests.api, running.digests.web);
    assert.equal(deploy.output, 'deploy: failed (not-root)\n');
  });

  it('counts the accounts and the open invitations, numbers only, without a terminal and without changing anything', () => {
    const accounts = Number(sql('select count(*) from member'));
    const suspended = Number(sql("select count(*) from member where status = 'suspended'"));
    const open = Number(
      sql(
        'select count(*) from invitation where used_at is null and revoked_at is null and expires_at > now()',
      ),
    );
    assert.ok(accounts >= 1, 'the person signed up before');
    const before = sql(
      "select string_agg(id::text || status, ',' order by id) from member union all select string_agg(id::text || coalesce(revoked_at::text, '') || coalesce(used_at::text, ''), ',' order by id) from invitation",
    );
    const counted = script(arrangement, 'operator', ['members:count']);
    assert.equal(counted.status, 0, counted.output);
    const total = accounts + open + 1;
    const profiles = Number(sql('select count(*) from profile'));
    const hidden = Number(sql('select count(*) from profile where hidden_at is not null'));
    assert.equal(
      counted.output,
      [
        `Accounts: ${accounts}, of which suspended: ${suspended}. Suspended accounts and the founder\u2019s own count.`,
        `Open invitations: ${open}. These were created in the last 14 days and are not used, revoked or expired.`,
        `Accounts, plus open invitations, plus the one about to be created: ${total}. The limit is 11: ten members besides the founder, and the founder\u2019s own account.`,
        total <= 11
          ? 'One more invitation fits the limit.'
          : 'One more invitation does NOT fit the limit. Do not create it.',
        `Profiles: ${profiles}, of which hidden: ${hidden}.`,
        '',
      ].join('\n'),
    );
    assert.ok(!counted.output.includes(person.address));
    assert.doesNotMatch(counted.output, /@|[0-9a-f]{8}-[0-9a-f]{4}/);
    assert.equal(
      sql(
        "select string_agg(id::text || status, ',' order by id) from member union all select string_agg(id::text || coalesce(revoked_at::text, '') || coalesce(used_at::text, ''), ',' order by id) from invitation",
      ),
      before,
    );
    // The list of commands names it, taking nothing.
    assert.match(script(arrangement, 'operator', []).output, /^ {2}pilot-operator members:count$/m);
  });

  it('asks before deleting an account, and deletes nothing without the word', () => {
    const stopped = script(arrangement, 'operator', ['account:delete'], {
      input: `${person.address}\nyes\n`,
    });
    assert.equal(stopped.status, 1);
    assert.match(stopped.output, /Nothing was deleted/);
    assert.equal(sql(`select count(*) from member where email = '${person.address}'`), '1');
  });

  it('makes an invitation only for the founder while the documents are drafts: asked on a terminal, refused when nobody can be asked, and recorded in the journal', async (t) => {
    const before = sql('select count(*) from invitation');
    // On a terminal: the command explains, and asks for the word.
    const stopped = await inAShell('founder-stopped', [
      atThePrompt(`bash ${operator} invite:create --count 1`),
      { wait: /Type FOUNDER in capital letters[^\n]*: /, type: 'founder' },
    ]);
    assert.match(stopped.output, /only the founder may use an invitation now/);
    assert.match(stopped.output, /Stopped\. Nothing was created\./);
    assert.doesNotMatch(stopped.output, /^Code: /m);
    assert.equal(sql('select count(*) from invitation'), before);

    const created = await inAShell('founder-created', [
      atThePrompt(`bash ${operator} invite:create --count 1`),
      { wait: /Type FOUNDER in capital letters[^\n]*: /, type: 'FOUNDER' },
    ]);
    assert.match(created.output, /^Code: \S+$/m);
    assert.equal(Number(sql('select count(*) from invitation')), Number(before) + 1);

    // More than one at a time is refused, even for the founder.
    const many = scriptOnTerminal(arrangement, 'operator', [
      'invite:create',
      '--count',
      '2',
      '--founder-only',
    ]);
    assert.equal(many.status, 1, many.output);
    assert.match(many.output, /makes one invitation at a time: use --count 1/);

    // Standard input piped, output on a terminal: nobody can be asked, so it
    // is refused without --founder-only, and made with it.
    const piped = await onTerminal(
      `bash ${operator} invite:create --count 1 < /dev/null`,
      environmentOf(arrangement),
      [],
    );
    assert.equal(piped.status, 1, piped.output);
    assert.match(piped.output, /Nobody is at a terminal to be asked/);
    assert.doesNotMatch(piped.output, /^Code: /m);
    const flagged = await onTerminal(
      `bash ${operator} invite:create --count 1 --founder-only < /dev/null`,
      environmentOf(arrangement),
      [],
    );
    assert.equal(flagged.status, 0, flagged.output);
    assert.match(flagged.output, /^Code: \S+$/m);
    assert.equal(Number(sql('select count(*) from invitation')), Number(before) + 2);

    // Each invitation made under the gate leaves one line in the journal:
    // the event, the count and how the founder said so, never a code.
    if (!arrangement.journal) {
      withoutAJournal(
        t,
        'This machine has no system journal: the record of an invitation is not kept here.',
      );
      return;
    }
    const codes = [created.output, flagged.output].map(
      (output) => /^Code: (\S+)$/m.exec(output)?.[1],
    );
    let lines = [];
    await until('the records of the two invitations in the journal', () => {
      lines = run('journalctl', [
        '--quiet',
        '--no-pager',
        '--output',
        'cat',
        '--identifier',
        `${arrangement.project}-invitations`,
      ])
        .stdout.split('\n')
        .filter((line) => line.includes('"event":"founder_only_invitation"'));
      return lines.length >= 2;
    });
    const records = lines.map((line) => JSON.parse(line));
    assert.ok(records.some((record) => record.saidBy === 'word' && record.count === 1));
    assert.ok(records.some((record) => record.saidBy === 'option' && record.count === 1));
    for (const line of lines) {
      for (const code of codes) assert.ok(code && !line.includes(code), 'the record holds a code');
      assert.ok(!line.includes('arrangement-test'), 'the record holds a label');
    }
  });

  it('sends every member one notice through pilot-operator, suspended members included, after showing it and the word SEND', async (t) => {
    // Two more members, one of them suspended.
    const first = await signUp();
    const second = await signUp();
    const suspended = script(arrangement, 'operator', ['account:suspend'], {
      input: `${second.address}\n`,
    });
    assert.equal(suspended.status, 0, suspended.output);

    // The end of the pilot: a change to a document announces the configured
    // version, which is a draft here, and is refused (apps/api's tests).
    const date = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const args = ['members:notify', '--kind', 'pilot-ending', '--date', date];
    const subject = `The ${PRODUCT_NAME} pilot is ending`;
    const withSubject = async (address) =>
      (await emailsTo(running, address)).filter((email) => email.subject === subject);

    // Shown, and not sent without the word.
    const stopped = script(arrangement, 'operator', args, { input: 'yes\n' });
    assert.equal(stopped.status, 1, stopped.output);
    assert.match(stopped.output, new RegExp(`Subject: ${subject}`));
    assert.match(stopped.output, /Dry run: nothing is sent/);
    assert.match(stopped.output, /Stopped\. Nothing was sent\./);
    assert.deepEqual(await withSubject(first.address), []);

    const members = sql('select email from member').split('\n').filter(Boolean);
    assert.ok(members.includes(first.address) && members.includes(second.address));
    const sent = script(arrangement, 'operator', args, { input: 'SEND\n' });
    assert.equal(sent.status, 0, sent.output);
    assert.match(
      sent.output,
      new RegExp(`Sent: ${String(members.length)}\\. Not sent: 0\\. No answer, so not known: 0\\.`),
    );
    for (const address of members) {
      const received = await withSubject(address);
      assert.equal(received.length, 1, 'a member did not receive exactly one');
      assert.deepEqual(received[0].to, [address]);
      assert.match(received[0].from, new RegExp(`^${PRODUCT_NAME} <`));
    }
    // Nothing the wrapper or the command printed names a member.
    for (const address of members) {
      assert.ok(!sent.output.includes(address) && !stopped.output.includes(address));
    }

    // Run again: nobody is written to twice.
    const again = script(arrangement, 'operator', args, { input: 'SEND\n' });
    assert.match(
      again.output,
      /Nothing to send: every member this notice is for has been sent it\./,
    );
    for (const address of members) assert.equal((await withSubject(address)).length, 1);

    // The same notice in other words (here a reason for coming sooner, as a
    // changed message or setting would): the dry run says so, and the wrapper
    // refuses to send it where nobody can be asked, unless told --new-wording.
    const reworded = [...args, '--sooner', 'law'];
    const shown = script(arrangement, 'operator', [...reworded, '--dry-run'], { input: '' });
    assert.equal(shown.status, 0, shown.output);
    assert.match(
      shown.output,
      new RegExp(
        `already run in other words\\. It reached ${String(members.length)} members; for 0 it is not known`,
      ),
    );
    const refused = script(arrangement, 'operator', reworded, { input: 'SEND\n' });
    assert.equal(refused.status, 1, refused.output);
    assert.match(refused.output, /Refused: the same notice went out before in other words/);
    for (const address of members) assert.equal((await withSubject(address)).length, 1);
    const resent = script(arrangement, 'operator', [...reworded, '--new-wording'], {
      input: 'SEND\n',
    });
    assert.equal(resent.status, 0, resent.output);
    for (const address of members) {
      assert.equal((await withSubject(address)).length, 2);
      assert.ok(![shown, refused, resent].some((result) => result.output.includes(address)));
    }

    // The record of the run is in the system journal, with no address.
    if (!arrangement.journal) {
      withoutAJournal(
        t,
        'This machine has no system journal: the record of a run is not kept here.',
      );
      return;
    }
    const journal = await (async () => {
      let found = '';
      await until('the record of the run in the journal', () => {
        found = run('journalctl', [
          '--quiet',
          '--no-pager',
          '--output',
          'cat',
          '--identifier',
          `${arrangement.project}-notices`,
        ]).stdout;
        return found.includes('member_notice_run');
      });
      return found;
    })();
    const record = JSON.parse(
      journal.split('\n').find((line) => line.includes('"event":"member_notice_run"')) ?? '{}',
    );
    assert.equal(record.kind, 'pilot-ending');
    assert.equal(record.date, date);
    assert.equal(record.sent, members.length);
    for (const address of members) assert.ok(!journal.includes(address));
    assert.ok(!journal.includes(PRODUCT_NAME), 'the record names the product');
  });

  it('sends a breach notice to every member and, in words of their own, to every former member whose closed-account record is kept', async (t) => {
    const leaving = await signUp();
    const deleted = script(arrangement, 'operator', ['account:delete'], {
      input: `${leaving.address}\nDELETE\n`,
    });
    assert.equal(deleted.status, 0, deleted.output);
    const members = sql('select email from member').split('\n').filter(Boolean);
    assert.ok(!members.includes(leaving.address));
    const today = new Date().toISOString().slice(0, 10);
    const lines = [
      'a copy of the database may have been readable by others for a day.',
      'We have closed it and replaced every key.',
    ];
    const sent = script(
      arrangement,
      'operator',
      ['members:notify', '--kind', 'breach', '--date', today],
      {
        input: `${lines.join('\n')}\nSEND\n`,
      },
    );
    assert.equal(sent.status, 0, sent.output);
    assert.match(sent.output, /in words of their own: [1-9]/);
    assert.match(
      sent.output,
      /To former members: sent: [1-9]\d*\. Not sent: 0\. No answer, so not known: 0\./,
    );
    const breachSubject = 'Something went wrong with the details we hold';
    const received = (await emailsTo(running, leaving.address)).filter(
      (email) => email.subject === breachSubject,
    );
    assert.equal(received.length, 1, 'the former member did not receive exactly one');
    assert.deepEqual(received[0].to, [leaving.address]);
    assert.match(received[0].text, /^This is a message to every member and former member/);
    for (const address of members) {
      const theirs = (await emailsTo(running, address)).filter(
        (email) => email.subject === breachSubject,
      );
      assert.equal(theirs.length, 1, 'a member did not receive exactly one');
      assert.match(theirs[0].text, /^This is a message to every member, not to you alone\./);
    }
    for (const address of [...members, leaving.address]) {
      assert.ok(!sent.output.includes(address), 'the output names somebody');
    }
    for (const line of lines)
      assert.ok(
        !sent.output
          .split('\n')
          .some((printed) => printed.startsWith('{') && printed.includes(line)),
      );

    if (!arrangement.journal) {
      withoutAJournal(
        t,
        'This machine has no system journal: the record of a run is not kept here.',
      );
      return;
    }
    let journal = '';
    await until('the record of the breach run in the journal', () => {
      journal = run('journalctl', [
        '--quiet',
        '--no-pager',
        '--output',
        'cat',
        '--identifier',
        `${arrangement.project}-notices`,
      ]).stdout;
      return journal.includes('"kind":"breach"');
    });
    const record = JSON.parse(
      journal.split('\n').find((line) => line.includes('"kind":"breach"')) ?? '{}',
    );
    assert.ok(record.formerSent >= 1);
    assert.equal(record.formerFailed, 0);
    assert.ok(!journal.includes(leaving.address));
    for (const line of lines)
      assert.ok(!journal.includes(line), 'the record holds a typed sentence');
  });

  /**
   * A profile for a new member, written straight into the database: the
   * deployed API has profiles off, so it saves none (add-member-profiles,
   * decision 6). Returns the member, the profile's id and its address.
   */
  async function withProfile(displayName) {
    const member = await signUp();
    const id = sql(
      `insert into profile (member_id, display_name, role, created_at, updated_at)
         select id, '${displayName}', 'Arrangementmarker Role', now(), now() from member where email = '${member.address}'
         returning id`,
    )
      .split('\n')
      .find((line) => /^[0-9a-f-]{36}$/.test(line.trim()))
      ?.trim();
    assert.ok(id, 'no profile was made');
    sql(
      `insert into agreement (member_id, kind, version, accepted_at)
         select id, 'profile_shown_to_members', '{"terms":"x","privacyNotice":"y"}', now() from member where email = '${member.address}'`,
    );
    return { member, id, address: `${MEMBER_ORIGIN}/members/${id}` };
  }

  /**
   * Deletes the accounts these tests made, so that the pilot's limit still
   * leaves room for the invitations of the tests after them.
   */
  function forget(...members) {
    for (const member of members) sql(`delete from member where email = '${member.address}'`);
  }

  /** The lines the wrapper wrote to the journal about profiles. */
  async function profileRecords(t, expected) {
    if (!arrangement.journal) {
      withoutAJournal(
        t,
        'This machine has no system journal: the record of a profile command is not kept here.',
      );
      return null;
    }
    let lines = [];
    await until('the records of the profile commands in the journal', () => {
      lines = run('journalctl', [
        '--quiet',
        '--no-pager',
        '--output',
        'cat',
        '--identifier',
        `${arrangement.project}-profiles`,
      ])
        .stdout.split('\n')
        .filter(Boolean);
      return lines.length >= expected;
    });
    return lines;
  }

  it("answers a profile's address, without a session, with a page that holds nothing of the profile (task 3.6)", async (t) => {
    const { id, address, member } = await withProfile('Arrangementmarker Pagename');
    t.after(() => forget(member));
    for (const cookie of [undefined, member.cookie]) {
      const page = await request(running, {
        path: `/members/${id}`,
        headers: cookie === undefined ? {} : { Cookie: cookie },
      });
      assert.equal(page.status, 200);
      assert.match(page.headers['content-type'], /^text\/html/);
      assert.equal(page.headers['cache-control'], 'no-cache');
      assert.doesNotMatch(page.text, /arrangementmarker/i);
      assert.ok(!page.text.includes(id), 'the page names the profile');
      assert.ok(!page.text.includes(member.address));
    }
    // Every profile's address gets the same page, whether or not it exists.
    const unknown = await request(running, {
      path: '/members/00000000-0000-4000-8000-000000000000',
    });
    const known = await request(running, { path: new URL(address).pathname });
    assert.equal(unknown.status, 200);
    assert.equal(unknown.text, known.text);
  });

  it('hides, shows, removes and deletes a profile through pilot-operator, after the address and a word, and records the action and the reason alone', async (t) => {
    const name = 'Arrangementmarker Operatorname';
    const first = await withProfile(name);
    const second = await withProfile(`${name} two`);
    t.after(() => forget(first.member, second.member));
    const hiddenAt = () =>
      sql(`select hidden_at is not null from profile where id = '${first.id}'`).trim();
    // The hold on the member that hiding sets and showing lifts.
    const held = () =>
      sql(
        `select count(*) from profile_hold h join profile p on p.member_id = h.member_id where p.id = '${first.id}'`,
      ).trim();

    // A wrong word changes nothing; a reason that is not on the list starts nothing.
    const stopped = script(arrangement, 'operator', ['profile:hide', '--reason', 'under-review'], {
      input: `${first.member.address}\nhide\n`,
    });
    assert.equal(stopped.status, 1, stopped.output);
    assert.match(stopped.output, /Stopped\. Nothing was changed\./);
    assert.equal(hiddenAt(), 'f');
    for (const args of [
      ['profile:remove', '--reason', 'at-member-request'],
      ['profile:remove', '--reason', 'under-review'],
      ['profile:remove'],
      ['profile:show', first.member.address],
      ['profile:hide', '--reason', 'under-review', '--confirmed'],
      ['profiles:clear-agreements', '--confirmed'],
    ]) {
      const refused = script(arrangement, 'operator', args, { input: 'CLEAR\n' });
      assert.equal(refused.status, 2, `${args.join(' ')}: ${refused.output}`);
      assert.ok(!refused.output.includes(first.member.address));
    }

    const hidden = script(arrangement, 'operator', ['profile:hide', '--reason', 'under-review'], {
      input: `${first.member.address}\nHIDE\n`,
    });
    assert.equal(hidden.status, 0, hidden.output);
    assert.match(hidden.output, /Subject: We have hidden your profile for now/);
    assert.equal(hiddenAt(), 't');
    assert.equal(held(), '1');

    const shown = script(arrangement, 'operator', ['profile:show'], {
      input: `${first.address}\nSHOW\n`,
    });
    assert.equal(shown.status, 0, shown.output);
    assert.equal(hiddenAt(), 'f');
    assert.equal(held(), '0');
    // Given the profile's address, it says where to send the email, below a
    // warning not to paste what it printed anywhere.
    assert.match(
      shown.output,
      new RegExp(
        `^Do not paste this output anywhere; it holds a member's email address\\.\\r?\\nTo: ${first.member.address}$`,
        'm',
      ),
    );

    const removed = script(
      arrangement,
      'operator',
      ['profile:remove', '--reason', 'presents-as-someone-else'],
      { input: `${first.address}\nREMOVE\n` },
    );
    assert.equal(removed.status, 0, removed.output);
    assert.match(removed.output, /"do not pretend to be someone else"/);
    assert.equal(sql(`select count(*) from profile where id = '${first.id}'`).trim(), '0');
    assert.equal(
      sql(`select reason from removed_profile where display_name = '${name}'`).trim(),
      'presents_as_someone_else',
    );

    const deleted = script(arrangement, 'operator', ['profile:delete'], {
      input: `${second.member.address}\nDELETE\n`,
    });
    assert.equal(deleted.status, 0, deleted.output);
    assert.equal(sql(`select count(*) from profile where id = '${second.id}'`).trim(), '0');
    assert.equal(
      sql(`select count(*) from removed_profile where display_name = '${name} two'`).trim(),
      '0',
    );

    const third = await withProfile(`${name} three`);
    t.after(() => forget(third.member));
    const cleared = script(arrangement, 'operator', ['profiles:clear-agreements'], {
      input: 'CLEAR\n',
    });
    assert.equal(cleared.status, 0, cleared.output);
    assert.match(cleared.output, /^Profile agreements cleared: [1-9]\d*\.$/m);
    assert.equal(
      sql(`select count(*) from agreement where kind = 'profile_shown_to_members'`).trim(),
      '0',
    );
    assert.equal(sql(`select count(*) from profile where id = '${third.id}'`).trim(), '1');

    // Nothing any of them printed holds what a profile says.
    for (const result of [stopped, hidden, shown, removed, deleted, cleared]) {
      assert.doesNotMatch(result.output, /arrangementmarker/i);
    }
    const records = await profileRecords(t, 5);
    if (records === null) return;
    const events = records.map((line) => JSON.parse(line));
    assert.deepEqual(
      events.slice(-5).map(({ event, reason }) => [event, reason]),
      [
        ['profile_hidden', 'under-review'],
        ['profile_shown', undefined],
        ['profile_removed', 'presents-as-someone-else'],
        ['profile_deleted_on_request', undefined],
        ['profile_agreements_cleared', undefined],
      ],
    );
    assert.ok(events.at(-1).count >= 1);
    const journal = records.join('\n');
    for (const secret of [first.member.address, second.member.address, first.id, second.id]) {
      assert.ok(!journal.includes(secret), 'the journal holds an address or an id');
    }
    assert.doesNotMatch(journal, /arrangementmarker/i);
  });

  it('clears every wait after wrong codes through pilot-operator, after the word, and records the count alone (harden-sign-in)', async (t) => {
    // Two counts of wrong codes, as the API stores them, for no real address.
    sql(
      `insert into code_failure (key, started_at, failures, next_try_at) values ('arrangement-a', now(), 3, now() + interval '1 minute'), ('arrangement-b', now(), 1, null)`,
    );
    for (const args of [
      ['waits:clear-all', '--confirmed'],
      ['waits:clear-all', 'someone@example.com'],
    ]) {
      const refused = script(arrangement, 'operator', args, { input: 'CLEAR\n' });
      assert.equal(refused.status, 2, `${args.join(' ')}: ${refused.output}`);
      assert.ok(!refused.output.includes('someone@example.com'));
    }
    const stopped = script(arrangement, 'operator', ['waits:clear-all'], { input: 'clear\n' });
    assert.equal(stopped.status, 1, stopped.output);
    assert.match(stopped.output, /Stopped\. Nothing was changed\./);
    assert.equal(sql('select count(*) from code_failure').trim(), '2');

    const cleared = script(arrangement, 'operator', ['waits:clear-all'], { input: 'CLEAR\n' });
    assert.equal(cleared.status, 0, cleared.output);
    assert.match(cleared.output, /^Waits cleared: 2\.$/m);
    assert.equal(sql('select count(*) from code_failure').trim(), '0');

    if (!arrangement.journal) {
      withoutAJournal(
        t,
        'This machine has no system journal: the record of waits:clear-all is not kept here.',
      );
      return;
    }
    let lines = [];
    await until('the record of waits:clear-all in the journal', () => {
      lines = run('journalctl', [
        '--quiet',
        '--no-pager',
        '--output',
        'cat',
        '--identifier',
        `${arrangement.project}-sign-in`,
      ])
        .stdout.split('\n')
        .filter(Boolean);
      return lines.length >= 1;
    });
    assert.deepEqual(JSON.parse(lines.at(-1)), { event: 'wrong_code_waits_cleared', count: 2 });
  });

  it('creates and revokes an invitation, suspends and deletes an account, and leaves the address and the codes nowhere', async () => {
    // Every program running on this machine, written down twenty times a
    // second for as long as the commands run (two minutes at the most).
    const sampler = run('sh', [
      '-c',
      `(for sample in $(seq 1 2400); do ps -eo args; sleep 0.05; done) > "${scratch}/processes" 2>/dev/null & echo $!`,
    ]);
    const samplerPid = sampler.stdout.trim();
    let invitation;
    try {
      // A session at a prompt: an invitation is created, and shown.
      const first = await inAShell('first', [
        atThePrompt(`bash ${operator} invite:create --count 1`),
        { wait: /Type FOUNDER in capital letters[^\n]*: /, type: 'FOUNDER' },
      ]);
      invitation = /^Code: (\S+)$/m.exec(first.output)?.[1];
      assert.ok(invitation, first.output);
      assert.match(first.history, /invite:create --count 1/);
      assert.ok(!first.history.includes(invitation), 'the history holds the invitation code');

      // Another: it is revoked, then the account is suspended and deleted.
      // Each value is typed at the wrapper's question, not after a command.
      const second = await inAShell('second', [
        atThePrompt(`bash ${operator} invite:revoke`),
        { wait: /Invitation code or link[^\n]*: /, type: invitation },
        atThePrompt(`bash ${operator} account:suspend`),
        { wait: /Email address of the account: /, type: person.address },
        atThePrompt(`bash ${operator} account:delete`),
        { wait: /Email address of the account: /, type: person.address },
        { wait: /Type DELETE in capital letters[^\n]*: /, type: 'DELETE' },
      ]);
      assert.match(second.output, /Invitation code or link/);
      assert.match(second.output, /Email address of the account/);
      assert.match(second.output, /Type DELETE in capital letters/);
      assert.match(
        second.history,
        /invite:revoke\n(.*\n)*.*account:suspend\n(.*\n)*.*account:delete\n/,
      );
      assert.ok(!second.history.includes(person.address), 'the history holds the address');
      assert.ok(!second.history.includes(invitation), 'the history holds the invitation code');
      // The code is not shown while it is typed, and no command repeats the address.
      assert.ok(
        !second.output.includes(invitation),
        'the invitation code was shown as it was typed',
      );
      assert.equal(
        second.output.split(person.address).length - 1,
        2,
        'the address appears other than as typed',
      );
    } finally {
      run('kill', [samplerPid]);
    }

    // Each of them did what it says.
    // (Asked from a caller that has not used up its allowance, as this
    // machine has above. The code reaches it on standard input: anything
    // else about a container is something Docker writes down, and this test
    // is about to search what Docker wrote.)
    const check = fromInsideTheNetwork(
      arrangement,
      running,
      `let typed = '';
       for await (const chunk of process.stdin) typed += chunk;
       const answer = await fetch('${MEMBER_ORIGIN}/v1/invitations/check', {
         method: 'POST',
         headers: { 'X-Client-Platform': 'web', 'X-Client-Version': '0.1.0', 'Content-Type': 'application/json' },
         body: JSON.stringify({ invitationCode: typed.trim() }),
       });
       console.log('status', answer.status, (await answer.json()).code);`,
      { input: `${invitation}\n` },
    );
    assert.match(
      check.output,
      /status 400 invitation_not_valid/,
      'the revoked invitation still works',
    );
    assert.equal(sql(`select count(*) from member where email = '${person.address}'`), '0');
    assert.equal(sql(`select count(*) from closed_account where email = '${person.address}'`), '1');
    assert.equal((await accountWith(person.cookie)).status, 401);

    // No list of running programs ever held the address or a code.
    const processes = readFileSync(path.join(scratch, 'processes'), 'utf8');
    assert.match(processes, /operator account:suspend/, 'the sampler never saw the wrapper run');
    assert.match(processes, /docker compose .* operator account:delete/);
    for (const value of [person.address, person.invitation, invitation]) {
      assert.ok(!processes.includes(value), 'a list of running programs held an address or a code');
    }

    // Nor does anything the two containers wrote, nor the journal as a whole.
    for (const service of ['api', 'web']) {
      const written = logOf(arrangement, service);
      for (const value of [person.address, person.invitation, invitation, codeIn(person.email)]) {
        assert.ok(!written.includes(value), `the ${service} log holds an address or a code`);
      }
    }
    if (arrangement.journal) {
      const journal = must('journalctl', [
        '--since',
        `@${Math.floor(started.getTime() / 1000)}`,
        '--output',
        'json',
        '--no-pager',
        '--quiet',
      ]);
      assert.ok(journal.split('\n').length > 10, 'the journal is empty');
      for (const value of [person.address, person.invitation, invitation]) {
        assert.ok(!journal.includes(value), 'the journal holds an address or a code');
      }
    }

    // Nor anything Docker stores. Every file under its data directory that
    // was written since these tests began is searched.
    const dockerData = must('docker', ['info', '--format', '{{.DockerRootDir}}']);
    const databaseFiles = inspect(
      containerOf(arrangement, 'postgres'),
      '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Source}}{{end}}{{end}}',
    );
    assert.ok(
      databaseFiles.startsWith(dockerData),
      'the database keeps its files somewhere unexpected',
    );
    for (const [which, code] of [
      ['the invitation the person joined with', person.invitation],
      ['the invitation that was created and revoked', invitation],
    ]) {
      assert.deepEqual(writtenSince(dockerData, code), [], `${which} is stored on disk`);
    }
    const holdingTheAddress = writtenSince(dockerData, person.address);
    // The database holds it, as the record of the closed account, which
    // shows the search finds what is there. Nothing else does.
    assert.ok(holdingTheAddress.length > 0, 'the search found nothing, not even in the database');
    assert.deepEqual(
      holdingTheAddress.filter((file) => !file.startsWith(databaseFiles)),
      [],
      'the address is stored outside the database',
    );
  });

  describe('set-secret', () => {
    const etc = path.join(scratch, 'secrets-etc');
    const environment = { PILOT_ETC: etc };
    const stored = (file) => readFileSync(path.join(etc, file), 'utf8');
    const good = 'postgresql://app:planted-pass-word@db.example.com:25060/app?sslmode=require';
    const goodDatabase =
      'postgresql://app:second-planted-pass@db.example.com:25060/app?sslmode=require';

    before(() => {
      mkdirSync(etc, { recursive: true });
      // The database's authority has to be in place first.
      must('cp', [
        path.join(arrangement.etc, 'database-ca.crt'),
        path.join(etc, 'database-ca.crt'),
      ]);
    });

    it('makes the signing key itself, takes the other two unseen, and writes files only root can read', () => {
      const credential = `re_planted_${randomBytes(8).toString('hex')}`;
      const first = script(arrangement, 'set-secret', [], {
        input: `${good}\n${credential}\n`,
        environment,
      });
      assert.equal(first.status, 0, first.output);

      for (const file of ['api.env', 'database.env']) {
        const { mode, uid } = statSync(path.join(etc, file));
        assert.equal(mode & 0o777, 0o600, file);
        assert.equal(uid, 0, file);
      }
      assert.equal(statSync(etc).mode & 0o777, 0o700);
      // Nothing half-written is left beside them.
      assert.deepEqual(readdirSync(etc).sort(), ['api.env', 'database-ca.crt', 'database.env']);

      const key = /^SIGN_IN_CODE_KEY='([A-Za-z0-9_-]{64})'$/m.exec(stored('api.env'))?.[1];
      assert.ok(key, 'no signing key of 64 characters was stored');
      assert.match(stored('api.env'), new RegExp(`^RESEND_API_KEY='${credential}'$`, 'm'));
      // The connection string as given, with the certificate check made full.
      assert.equal(
        stored('database.env'),
        "DATABASE_URL='postgresql://app:planted-pass-word@db.example.com:25060/app?sslmode=verify-full&sslrootcert=/etc/pilot/database-ca.crt'\n",
      );
      // It shows none of them.
      for (const value of [key, credential, 'planted-pass-word', 'db.example.com']) {
        assert.ok(!first.output.includes(value), 'set-secret showed a value');
      }
    });

    it('shows nothing that is typed at its prompt', async () => {
      // On a terminal, as the operator runs it. This one replaces the
      // credential of the arrangement itself, which a later test takes into
      // the running service.
      const credential = `re_typed_${randomBytes(8).toString('hex')}`;
      const typed = await onTerminal(
        commandLine(['bash', path.join(SERVER_SCRIPTS, 'set-secret'), 'RESEND_API_KEY']),
        environmentOf(arrangement),
        [{ wait: /not shown while you paste\): /, type: credential }],
      );
      assert.equal(typed.status, 0, typed.output);
      assert.match(typed.output, /not shown while you paste/);
      assert.ok(!typed.output.includes(credential), 'the credential was shown as it was typed');
      assert.match(
        readFileSync(path.join(arrangement.etc, 'api.env'), 'utf8'),
        new RegExp(`^RESEND_API_KEY='${credential}'$`, 'm'),
      );
    });

    it('asks again after a value it refuses, so that what is pasted next meets a question and not the shell', async () => {
      // The founder pastes something wrong, reads why, and pastes again.
      // Had the script ended at the first refusal, the second paste would
      // have landed at the shell's prompt: on the screen, and run as a command.
      const credential = `re_second_${randomBytes(8).toString('hex')}`;
      const bad = 'postgres://pasted:at-the-wrong-question@db.example.com/app';
      const session = await inAShell('set-secret', [
        atThePrompt(
          `PILOT_ETC=${etc} bash ${path.join(SERVER_SCRIPTS, 'set-secret')} RESEND_API_KEY`,
        ),
        { wait: /not shown while you paste\): /, type: bad },
        { wait: /Paste it again[\s\S]*not shown while you paste\): /, type: `  ${credential}\t ` },
      ]);
      assert.match(session.output, /RESEND_API_KEY: that is not a credential/);
      assert.match(session.output, /RESEND_API_KEY: stored\./);
      // Neither was shown, neither is in the history, and nothing was run by the shell.
      for (const value of [bad, credential, 'at-the-wrong-question']) {
        assert.ok(!session.output.includes(value), 'a pasted value was shown');
        assert.ok(!session.history.includes(value), 'a pasted value is in the history');
      }
      assert.doesNotMatch(session.output, /command not found|No such file or directory/);
      // The second one is what is stored, without the spaces around it.
      assert.match(stored('api.env'), new RegExp(`^RESEND_API_KEY='${credential}'$`, 'm'));

      // The same for the connection string: refused, asked again, stored.
      const second = await inAShell('set-secret-database', [
        atThePrompt(
          `PILOT_ETC=${etc} bash ${path.join(SERVER_SCRIPTS, 'set-secret')} DATABASE_URL`,
        ),
        {
          wait: /not shown while you paste\): /,
          type: 'postgres://app:pasted-pw@db.example.com/app?sslmode=disable',
        },
        { wait: /Paste it again[\s\S]*not shown while you paste\): /, type: ` ${goodDatabase} ` },
      ]);
      assert.match(second.output, /DATABASE_URL: stored\./);
      for (const value of ['pasted-pw', 'second-planted-pass', 'db.example.com']) {
        assert.ok(!second.output.includes(value), 'a pasted value was shown');
        assert.ok(!second.history.includes(value), 'a pasted value is in the history');
      }
      assert.equal(
        stored('database.env'),
        "DATABASE_URL='postgresql://app:second-planted-pass@db.example.com:25060/app?sslmode=verify-full&sslrootcert=/etc/pilot/database-ca.crt'\n",
      );
    });

    it('gives up on an empty line, and when there is nothing more to read, changing nothing', () => {
      const before = stored('api.env');
      for (const input of ['\n', '', '   \n', 'not a credential\n', 'not a credential\n\n']) {
        const result = script(arrangement, 'set-secret', ['RESEND_API_KEY'], {
          input,
          environment,
        });
        assert.equal(result.status, 1, JSON.stringify(input));
        assert.match(result.output, /RESEND_API_KEY: nothing was entered\. Nothing was changed\./);
        assert.equal(stored('api.env'), before);
      }
    });

    it('does not ask for the connection string at all while the authority certificate is missing', () => {
      const empty = path.join(scratch, 'secrets-without-authority');
      mkdirSync(empty, { recursive: true });
      const alone = script(arrangement, 'set-secret', ['DATABASE_URL'], {
        input: `${good}\n`,
        environment: { PILOT_ETC: empty },
      });
      assert.equal(alone.status, 1);
      assert.match(alone.output, /STOP, AND DO NOT PASTE THE CONNECTION STRING/);
      assert.match(alone.output, /Nothing was asked for and nothing was changed/);
      assert.doesNotMatch(alone.output, /not shown while you paste/);
      assert.ok(!existsSync(path.join(empty, 'database.env')));

      // Setting everything at once: the connection string is skipped, and
      // the question after it is still asked, so that a paste meets a
      // question. A connection string pasted there is not taken for a credential.
      const all = script(arrangement, 'set-secret', [], {
        input: `${good}\n`,
        environment: { PILOT_ETC: empty },
      });
      assert.equal(all.status, 1, all.output);
      assert.match(all.output, /STOP, AND DO NOT PASTE THE CONNECTION STRING/);
      assert.match(all.output, /RESEND_API_KEY: that is not a credential/);
      assert.match(all.output, /^NOT SET: DATABASE_URL RESEND_API_KEY\./m);
      assert.ok(!all.output.includes('planted-pass-word'));
      assert.ok(!existsSync(path.join(empty, 'database.env')));
      assert.doesNotMatch(
        readFileSync(path.join(empty, 'api.env'), 'utf8'),
        /RESEND_API_KEY|postgres/,
      );
    });

    it('refuses a connection string the API would refuse, and leaves the stored one as it was', () => {
      const before = stored('database.env');
      for (const refused of [
        'postgres://app:pw@db.example.com/app?sslmode=disable',
        'postgres://app:pw@db.example.com/app?sslmode=no-verify',
        'postgres://app:pw@db.example.com/app?SSLMODE=Prefer',
        'postgres://app:pw@db.example.com/app?sslmode=verify-full&sslmode=allow',
        'postgres://app:pw@db.example.com/app?ssl=no-verify',
        'postgres://app:pw@db.example.com/app?sslmode=require&uselibpqcompat=true',
        'mysql://app:pw@db.example.com/app',
        "postgres://app:p'w@db.example.com/app",
        'postgres://app:p w@db.example.com/app',
        'postgres://app:p$w@db.example.com/app',
        '',
      ]) {
        const result = script(arrangement, 'set-secret', ['DATABASE_URL'], {
          input: `${refused}\n`,
          environment,
        });
        assert.equal(result.status, 1, refused);
        assert.match(result.output, /Nothing was changed/, refused);
        if (refused !== '')
          assert.ok(!result.output.includes(refused), 'the refusal repeats the value');
        assert.equal(stored('database.env'), before, refused);
      }
    });

    it('stores the address and nothing that followed its "?", and says so when it left something out', () => {
      const before = stored('database.env');
      const address = 'postgresql://app:third-planted-pass@db.example.com:25060/app';
      const protection = '?sslmode=verify-full&sslrootcert=/etc/pilot/database-ca.crt';
      const leftOut =
        /^DATABASE_URL: NOTE: the string held settings after its "\?" other than sslmode\. They were LEFT OUT: /m;
      try {
        // Each of these would have the service sign in as somebody else, or
        // somewhere else, than the address says: the driver lets a setting
        // after the "?" replace the one in the address.
        for (const query of [
          'sslmode=require&user=doadmin',
          'user=doadmin&password=planted-other-pass&sslmode=require',
          'sslmode=require&host=elsewhere.example.com&port=6543',
          'sslmode=verify-full&sslrootcert=/tmp/planted-authority.crt',
          'options=-c%20planted_setting%3Don',
          'ssl=true',
          'sslmode=require&SSLMODE=verify-full&application_name=planted-name',
        ]) {
          const result = script(arrangement, 'set-secret', ['DATABASE_URL'], {
            input: `${address}?${query}\n`,
            environment,
          });
          assert.equal(result.status, 0, `${query}: ${result.output}`);
          assert.equal(stored('database.env'), `DATABASE_URL='${address}${protection}'\n`, query);
          assert.match(result.output, leftOut, query);
          assert.match(result.output, /^DATABASE_URL: stored\./m);
          for (const value of [
            'doadmin',
            'planted-other-pass',
            'elsewhere',
            '6543',
            'planted-authority',
            'planted_setting',
            'planted-name',
            'third-planted-pass',
            'db.example.com',
          ]) {
            assert.ok(!result.output.includes(value), `set-secret repeated a value (${query})`);
          }
        }
        // With nothing after the "?" but sslmode, or no "?" at all, nothing
        // was left out and nothing is said about it.
        for (const pasted of [`${address}?sslmode=require`, address, `${address}?`]) {
          const result = script(arrangement, 'set-secret', ['DATABASE_URL'], {
            input: `${pasted}\n`,
            environment,
          });
          assert.equal(result.status, 0, result.output);
          assert.equal(stored('database.env'), `DATABASE_URL='${address}${protection}'\n`);
          assert.doesNotMatch(result.output, /LEFT OUT/);
        }
        // The file is written whole: a line somebody added by hand is gone.
        writeFileSync(path.join(etc, 'database.env'), `${before}NODE_OPTIONS=--planted\n`, {
          mode: 0o600,
        });
        const whole = script(arrangement, 'set-secret', ['DATABASE_URL'], {
          input: `${address}?sslmode=require\n`,
          environment,
        });
        assert.equal(whole.status, 0, whole.output);
        assert.equal(stored('database.env'), `DATABASE_URL='${address}${protection}'\n`);
      } finally {
        writeFileSync(path.join(etc, 'database.env'), before, { mode: 0o600 });
      }
    });

    it('keeps the signing key unless told to replace it, and never makes the same one twice', () => {
      const keyNow = () => /^SIGN_IN_CODE_KEY='(.+)'$/m.exec(stored('api.env'))[1];
      const first = keyNow();
      const kept = script(arrangement, 'set-secret', ['SIGN_IN_CODE_KEY'], {
        input: 'no\n',
        environment,
      });
      assert.equal(kept.status, 0);
      assert.equal(keyNow(), first);
      const replaced = script(arrangement, 'set-secret', ['SIGN_IN_CODE_KEY'], {
        input: 'REPLACE\n',
        environment,
      });
      assert.equal(replaced.status, 0);
      assert.notEqual(keyNow(), first);
      assert.ok(!replaced.output.includes(keyNow()));
      // The other secret in the same file is still there.
      assert.match(stored('api.env'), /^RESEND_API_KEY='re_second_/m);
    });

    it('takes a replaced secret into the service with one command', async () => {
      // The credential typed two tests ago is what the API uses after this.
      const before = containerOf(arrangement, 'api');
      const again = script(arrangement, 'redeploy', ['current']);
      assert.equal(again.stdout, 'deploy: ok\n', readDeployLog(arrangement));
      assert.notEqual(containerOf(arrangement, 'api'), before, 'the API was not restarted');
      assert.equal((await request(running, { path: '/v1/health/ready' })).status, 200);
    });
  });

  it('keeps no history of what is typed, in the shell or in psql, with the lines the start-up script gives every shell', async () => {
    // The start-up script has never run. Its lines for the shells are taken
    // out of it and given to a shell here, the way /etc/bash.bashrc gives
    // them to every shell on the server.
    const startUp = readFileSync(path.join(SERVER_SCRIPTS, 'start-up.sh'), 'utf8');
    const lines = /cat > \/etc\/pilot-no-history\.sh <<'SETTINGS'\n([\s\S]*?)\nSETTINGS\n/.exec(
      startUp,
    )?.[1];
    assert.ok(lines, 'the start-up script has no lines about the history');
    const typed = 'echo planted-line-that-must-not-be-kept';
    const statement = "select 'planted-statement-that-must-not-be-kept';";
    // How psql, typed by hand, reaches the arrangement's database as the
    // service's user: the password in a file, never on a command line.
    const passwords = path.join(scratch, 'history-pgpass');
    writeFileSync(passwords, `postgres:5432:app:app:${running.databasePassword}\n`, {
      mode: 0o600,
    });
    /** A shell that is given some lines when it starts, in which a command and a statement are typed. */
    const session = async (name, given) => {
      const settings = path.join(scratch, `${name}.sh`);
      const home = path.join(scratch, `${name}-home`);
      const history = path.join(scratch, `${name}.history`);
      mkdirSync(home, { recursive: true });
      writeFileSync(settings, `${given}\nPS1='at-the-prompt> '\n`);
      const result = await onTerminal(
        `bash --noprofile --rcfile ${settings} -i`,
        // A shell that would keep a history: it is told where, as a login
        // does. psql keeps its own in the home directory unless told otherwise.
        environmentOf(arrangement, {
          HISTFILE: history,
          HISTCONTROL: '',
          HOME: home,
          PGHOST: 'postgres',
          PGHOSTADDR: addressOf(arrangement, 'postgres'),
          PGPORT: '5432',
          PGDATABASE: 'app',
          PGUSER: 'app',
          PGPASSFILE: passwords,
          PGSSLMODE: 'verify-full',
          PGSSLROOTCERT: path.join(arrangement.etc, 'database-ca.crt'),
        }),
        [
          { wait: /at-the-prompt> /, type: typed },
          // (Without a pager: the terminal of this test is too plain for one.)
          { wait: /at-the-prompt> /, type: 'psql --no-psqlrc --pset pager=off' },
          { wait: /app=> /, type: statement },
          { wait: /planted-statement-that-must-not-be-kept[\s\S]*app=> /, type: '\\q' },
          { wait: /at-the-prompt> /, type: 'exit' },
        ],
      );
      assert.equal(result.typed, 5, result.output);
      assert.match(result.output, /^planted-line-that-must-not-be-kept$/m);
      assert.match(result.output, /\(1 row\)/, 'psql did not run the statement');
      const psqlHistory = path.join(home, '.psql_history');
      return {
        shell: existsSync(history) ? readFileSync(history, 'utf8') : null,
        psql: existsSync(psqlHistory) ? readFileSync(psqlHistory, 'utf8') : null,
        left: readdirSync(home),
      };
    };

    const onTheServer = await session('server-shell', lines);
    assert.equal(onTheServer.shell, null, 'the shell wrote a history');
    assert.equal(onTheServer.psql, null, 'psql wrote a history');
    assert.deepEqual(onTheServer.left, [], 'something was written to the home directory');
    // The same shell without those lines writes both, so the search is a real one.
    const kept = await session('plain-shell', '');
    assert.ok(kept.shell?.includes(typed), 'a shell without the lines kept no history either');
    assert.ok(
      kept.psql?.includes('planted-statement-that-must-not-be-kept'),
      'psql without the lines kept no history either',
    );
  });

  it('gives sudo rules that the system accepts, and that let nobody set a variable for a command', () => {
    // The start-up script has never run. Its rules for sudo are taken out of
    // it and given to the program that checks such a file, as the script
    // does. (That `sudo NAME=value command` is then refused was tried by
    // hand; nothing here changes this machine's own rules.)
    const startUp = readFileSync(path.join(SERVER_SCRIPTS, 'start-up.sh'), 'utf8');
    const rules = /cat > \/etc\/sudoers\.d\/pilot <<'SETTINGS'\n([\s\S]*?)\nSETTINGS\n/.exec(
      startUp,
    )?.[1];
    assert.ok(rules, 'the start-up script has no rules for sudo');
    const file = path.join(scratch, 'sudo-rules');
    writeFileSync(file, `${rules}\n`, { mode: 0o440 });
    const checked = run('visudo', ['--check', '--strict', '--file', file]);
    assert.equal(checked.status, 0, checked.output);
    // Read back by the program that reads such a file: what each user may do.
    const read = run('cvtsudoers', ['--output-format', 'json', file]);
    assert.equal(read.status, 0, read.output);
    const may = Object.fromEntries(
      JSON.parse(read.stdout).User_Specs.map((rule) => [
        rule.User_List[0].username,
        rule.Cmnd_Specs[0],
      ]),
    );
    assert.deepEqual(Object.keys(may).sort(), ['admin', 'deploy']);
    assert.deepEqual(may.admin.Options, [{ authenticate: false }, { setenv: false }]);
    assert.deepEqual(may.admin.Commands, [{ command: 'ALL' }]);
    assert.deepEqual(may.deploy.Options, [{ authenticate: false }]);
    assert.deepEqual(may.deploy.Commands, [{ command: '/opt/pilot/bin/deploy.sh' }]);
    assert.deepEqual(may.deploy.runasusers, [{ username: 'root' }]);
  });

  it("brings the server's files up to a commit on the main branch only, after showing what changes and asking", () => {
    // A repository standing in for the one on GitHub, which serves any commit
    // it holds to whoever asks for it by its identifier, whether or not the
    // commit is on a branch.
    const origin = path.join(scratch, 'origin');
    const root = path.join(scratch, 'server-root');
    const source = path.join(root, 'opt', 'pilot', 'src');
    const git = (directory, ...args) =>
      execFileSync(
        'git',
        [
          '-C',
          directory,
          '-c',
          'user.name=Test',
          '-c',
          'user.email=test@example.com',
          '-c',
          'commit.gpgsign=false',
          ...args,
        ],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      ).trim();
    mkdirSync(path.join(origin, 'deploy'), { recursive: true });
    git(origin, 'init', '--quiet', '--initial-branch=main');
    git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
    cpSync(SERVER_SCRIPTS, path.join(origin, 'deploy', 'server'), { recursive: true });
    cpSync(
      path.join(REPOSITORY, 'deploy', 'compose.yaml'),
      path.join(origin, 'deploy', 'compose.yaml'),
    );
    const commit = (message) => {
      git(origin, 'add', '--all');
      git(origin, 'commit', '--quiet', '--message', message);
      return git(origin, 'rev-parse', 'HEAD');
    };
    const first = commit('The files as they are');
    writeFileSync(
      path.join(origin, 'deploy', 'server', 'redeploy'),
      '#!/usr/bin/env bash\necho "the second version"\n',
    );
    const second = commit('A later version of one script');
    // A commit that is on no branch of the repository: made, and then left behind.
    git(origin, 'checkout', '--quiet', '--detach');
    writeFileSync(
      path.join(origin, 'deploy', 'server', 'redeploy'),
      '#!/usr/bin/env bash\necho "planted by somebody else"\n',
    );
    const stray = commit('From somebody else, on no branch');
    git(origin, 'checkout', '--quiet', 'main');
    assert.equal(git(origin, 'rev-parse', 'main'), second);

    // The server, set up from the first commit, as the start-up script does it.
    const environment = { PILOT_INSTALL_ROOT: root, PILOT_SOURCE: source };
    mkdirSync(source, { recursive: true });
    git(source, 'init', '--quiet');
    git(source, 'remote', 'add', 'origin', origin);
    git(source, 'fetch', '--quiet', 'origin', 'refs/heads/main');
    git(source, 'checkout', '--quiet', '--detach', first);
    const installed = run('bash', [path.join(source, 'deploy', 'server', 'install.sh')], {
      env: environmentOf(arrangement, environment),
    });
    assert.equal(installed.status, 0, installed.output);
    const version = () => readFileSync(path.join(root, 'opt', 'pilot', 'VERSION'), 'utf8').trim();
    const redeploy = () => readFileSync(path.join(root, 'opt', 'pilot', 'bin', 'redeploy'), 'utf8');
    assert.equal(version(), first);
    assert.equal(
      statSync(path.join(root, 'opt', 'pilot', 'bin', 'prepare-database')).mode & 0o777,
      0o755,
    );
    assert.equal(statSync(path.join(root, 'etc', 'pilot')).mode & 0o777, 0o700);
    const update = (identifier, input) =>
      script(arrangement, 'update-files', [identifier], { input, environment });

    // The stray commit can be fetched by its identifier, which is why it must be refused.
    git(path.join(scratch), 'init', '--quiet', 'probe');
    git(path.join(scratch, 'probe'), 'fetch', '--quiet', origin, stray);
    const refused = update(stray, 'INSTALL\n');
    assert.equal(refused.status, 1, refused.output);
    assert.match(
      refused.output,
      /That commit is not on the main branch of the repository\. Nothing was changed\./,
    );
    assert.equal(version(), first);
    assert.doesNotMatch(redeploy(), /planted by somebody else/);
    // Nor a commit that does not exist, nor something that is not an identifier.
    assert.equal(update('f'.repeat(40), 'INSTALL\n').status, 1);
    assert.equal(update('main', 'INSTALL\n').status, 2);
    assert.equal(update(`${second}; id`, 'INSTALL\n').status, 2);

    // A commit on main: what changes is shown, and nothing happens without the word.
    const declined = update(second, 'yes\n');
    assert.equal(declined.status, 1, declined.output);
    assert.match(declined.output, /deploy\/server\/redeploy \| +\d+ /);
    assert.match(declined.output, /1 file changed/);
    assert.match(declined.output, /Stopped\. Nothing was changed\./);
    assert.equal(version(), first);
    assert.doesNotMatch(redeploy(), /the second version/);
    assert.equal(update(second, '').status, 1);
    assert.equal(version(), first);

    const accepted = update(second, 'INSTALL\n');
    assert.equal(accepted.status, 0, accepted.output);
    assert.match(accepted.output, /The server's files are in place\./);
    assert.equal(version(), second);
    assert.match(redeploy(), /the second version/);

    // Going back to an earlier commit on main is allowed, and is said to be going back.
    const back = update(first, 'INSTALL\n');
    assert.equal(back.status, 0, back.output);
    assert.match(back.output, /NOTE: that commit is OLDER than the one installed now/);
    assert.equal(version(), first);
  });

  describe('diagnose', () => {
    let report = '';

    before(async () => {
      // Something for each of its three counts. A member whose code cannot
      // be handed over, because the email service refuses it:
      const member = await signUp();
      await emailWindow(running, '/behaviour', { mode: 'refuse' });
      const asked = await request(running, {
        method: 'POST',
        path: '/v1/sign-in/codes',
        ...json({ email: member.address }),
      });
      assert.equal(asked.status, 202);
      await until('the failed email to be logged', () =>
        apiEvents(arrangement).some((entry) => entry.reason === 'email_refused'),
      );
      await emailWindow(running, '/behaviour', { mode: 'accept' });
      // A request that reaches the API without the web server's header:
      const direct = fromInsideTheNetwork(
        arrangement,
        running,
        `const answer = await fetch('http://api:3001/v1/invitations/check', {
           method: 'POST',
           headers: { 'X-Client-Platform': 'web', 'X-Client-Version': '0.1.0', 'Content-Type': 'application/json' },
           body: JSON.stringify({ invitationCode: '${'A'.repeat(43)}' }),
         });
         console.log('status', answer.status, (await answer.json()).code);`,
      );
      assert.match(direct.output, /status 400 invitation_not_valid/, direct.output);
      // (Requests refused as too many were made by the tests of the caller's address.)
      await until('the warning to be logged', () =>
        apiEvents(arrangement).some((entry) => entry.event === 'caller_address_unusable'),
      );
      // The API was restarted a moment ago, and says when it last purged
      // about five seconds after it starts.
      await until('the API to have purged', async () => {
        return (
          (await request(running, { path: '/v1/health/ready' })).json.lastPurgeAt !== undefined
        );
      });
      // Two lines such as the API writes when it stops on a fault it did not
      // expect, put into the journal under the API's name. (Nothing makes
      // the real API stop that way on request.) Without a journal there is
      // nowhere to put them.
      if (arrangement.journal) {
        for (const event of ['uncaught_exception', 'unhandled_rejection']) {
          const planted = run('systemd-cat', ['--identifier', `${arrangement.project}-api`], {
            input: `{"level":"error","time":"${new Date().toISOString()}","event":"${event}","planted":true}\n`,
          });
          assert.equal(planted.status, 0, planted.output);
        }
        await until(
          'the two planted lines to be in the journal',
          () => apiEvents(arrangement).filter((entry) => entry.planted === true).length === 2,
        );
      }
      const result = script(arrangement, 'diagnose');
      assert.equal(result.status, 0, result.output);
      report = result.output;
    });

    it('says what is deployed, how the containers are, and when the last purge was', () => {
      const pair = currentPair(arrangement);
      assert.match(report, new RegExp(`current:  api ${pair.api}\\n +web ${pair.web}`));
      // A word over every column, and under them a word for each container.
      assert.match(report, /^SERVICE +STATE +HEALTH +STATUS$/m);
      assert.doesNotMatch(report, /no value/);
      assert.match(report, /^api +running +healthy +Up /m);
      assert.match(report, /^web +running +- +Up /m);
      assert.match(report, /^200 \{"status":"ready","lastPurgeAt":"\d{4}-/m);
      assert.match(report, /^Docker version \d+\./m);
      assert.match(report, /Filesystem\s+Size/);
    });

    it('says how much space the system journal takes and the day of its oldest line, each as a number and nothing more', (t) => {
      const size = /^the system journal takes up: (.+)$/m.exec(report)?.[1];
      const oldest = /^the oldest line in the system journal is from: (.+)$/m.exec(report)?.[1];
      // Under "Memory and disk", where the weekly look reads the disk.
      assert.match(
        report,
        /\n== Memory and disk ==\n(?:(?!\n== ).)*\nthe system journal takes up: .+\nthe oldest line in the system journal is from: .+\n\n== /s,
      );
      if (!arrangement.journal) {
        // Without a running journal there may be old files or none: a
        // number in its form, or the fixed words.
        assert.match(size, /^(\d+(\.\d+)?[BKMGT]|could not be read)$/);
        assert.match(oldest, /^(\d{4}-\d{2}-\d{2}|could not be read)$/);
        t.diagnostic('Without a journal the two lines about it are checked for their form only.');
        return;
      }
      assert.match(size, /^\d+(\.\d+)?[BKMGT]$/);
      assert.match(oldest, /^\d{4}-\d{2}-\d{2}$/);
      // The day the journal itself gives for its first line, asked another way.
      const [first] = must('journalctl', [
        '--quiet',
        '--no-pager',
        '--output',
        'json',
        '--lines=+1',
      ]).split('\n');
      const firstDay = new Date(Number(JSON.parse(first).__REALTIME_TIMESTAMP) / 1000)
        .toISOString()
        .slice(0, 10);
      assert.equal(oldest, firstDay);
    });

    it('counts failed emails, refused requests and requests without a caller address in the last day', (t) => {
      assert.match(report, /^emails that could not be handed over: 1$/m);
      assert.match(report, /^requests with no usable caller address: 1$/m);
      if (arrangement.journal) {
        // Two, by the tests of the caller's address above.
        assert.match(report, /^requests refused as too many \(429\): 2$/m);
      } else {
        t.diagnostic(
          'Without a journal the count of 429 answers starts at the last deploy, and is not checked.',
        );
      }
      // A number: how many sign-in answers came later than the floor.
      assert.match(report, /^sign-in answers later than the floor: \d+$/m);
      assert.match(report, /"reason":"email_refused"/);
      assert.match(report, /"event":"caller_address_unusable"/);
      // The count the weekly look reads: a number, over seven days.
      const faults =
        /^times the API stopped on a fault it did not expect, last 7 days: (\d+)$/m.exec(
          report,
        )?.[1];
      assert.equal(faults, arrangement.journal ? '2' : '0');
      // The readiness checks, which are most of the log, are not most of the report.
      assert.doesNotMatch(report, /"route":"\/v1\/health\/ready","status":200/);
    });

    it('prints no setting, no secret and nothing about a person', () => {
      const secrets = readFileSync(path.join(arrangement.etc, 'api.env'), 'utf8');
      const planted = {
        'the signing key': /^SIGN_IN_CODE_KEY='(.+)'$/m.exec(secrets)[1],
        'the email credential': /^RESEND_API_KEY='(.+)'$/m.exec(secrets)[1],
        "the database's password": running.databasePassword,
        'the database address': 'postgres://',
        'the contact address': 'help@example.com',
        'the sending address': 'signin@',
        'the domain': MEMBER_NAME,
        'the name the product runs under': PRODUCT_NAME,
        'the name of a secret': 'SIGN_IN_CODE_KEY',
        'the name of a setting': 'CORS_ALLOWED_ORIGINS',
      };
      for (const [what, value] of Object.entries(planted)) {
        assert.ok(value.length >= 6);
        assert.ok(!report.includes(value), `the report holds ${what}`);
      }
      assert.doesNotMatch(report, /@example\.com/);
      // The second guard works: the web server's own lines name the domain,
      // and the report shows them without it.
      assert.match(report, /"identifier":"app\.\[hidden\]"/);
    });

    it('blanks out the domain, the contact address and the name the product runs under, however short they are, and the name in small letters and in capitals too', () => {
      // A server whose domain has five characters, whose contact address
      // has six and whose name has two words of two letters: its settings,
      // and a deploy log that names all three.
      const state = path.join(scratch, 'short-state');
      mkdirSync(state, { recursive: true });
      const pair = currentPair(arrangement);
      writeFileSync(path.join(state, 'current'), `${pair.api}\n${pair.web}\n`);
      writeFileSync(
        path.join(state, 'api-settings.env'),
        'MEMBER_APP_ORIGIN=https://app.ab.io\nPRODUCT_NAME=Qx Zy\nCONTACT_EMAIL=a@b.io\n',
      );
      writeFileSync(
        path.join(state, 'deploy.log'),
        '2026-11-29T10:00:00Z planted line naming ab.io and a@b.io and app.ab.io\n' +
          '2026-11-29T10:00:01Z planted line saying Sign in to Qx Zy today\n' +
          // The name all in small letters and all in capitals, as a
          // program may write it; and one of its words alone, which stays.
          '2026-11-29T10:00:02Z planted line saying sign in to qx zy, or SIGN IN TO QX ZY\n' +
          '2026-11-29T10:00:03Z planted line with the word Zy alone\n',
      );
      const result = script(arrangement, 'diagnose', [], { environment: { PILOT_STATE: state } });
      assert.equal(result.status, 0, result.output);
      assert.match(
        result.output,
        /^2026-11-29T10:00:00Z planted line naming \[hidden\] and \[hidden\] and app\.\[hidden\]$/m,
      );
      assert.match(
        result.output,
        /^2026-11-29T10:00:01Z planted line saying Sign in to \[hidden\] today$/m,
      );
      assert.match(
        result.output,
        /^2026-11-29T10:00:02Z planted line saying sign in to \[hidden\], or SIGN IN TO \[hidden\]$/m,
      );
      assert.match(result.output, /^2026-11-29T10:00:03Z planted line with the word Zy alone$/m);
      assert.doesNotMatch(result.output, /ab\.io|a@b|Qx Zy|qx zy|QX ZY/);
    });
  });
});

// ---------------------------------------------------------------------------
// The name the product runs under is a setting of the build (founder's
// decision of 2026-11-30): one web image decides it for the public site, the
// member app and, through the settings that image carries, the API's emails.
// The images under test are built under a made-up name, so that these tests
// can see the setting arrive in all three places, and see that the name in
// the message catalogue, a codename, is shown by none of them.
describe('the name the product runs under', () => {
  const CATALOGUE_NAME = en['product.name'];
  const theCatalogueName = new RegExp(`(?<![A-Za-z0-9])${CATALOGUE_NAME}(?![A-Za-z0-9])`, 'i');

  it('is a made-up name with nothing of the catalogue\u2019s in it, or these tests would prove nothing', () => {
    assert.equal(PRODUCT_NAME, 'Pilot Name');
    assert.doesNotMatch(PRODUCT_NAME, new RegExp(CATALOGUE_NAME, 'i'));
  });

  it('is handed to the API by the web image, among the settings the server copied out of it', () => {
    const settings = readFileSync(path.join(arrangement.state, 'api-settings.env'), 'utf8');
    assert.match(settings, new RegExp(`^PRODUCT_NAME=${PRODUCT_NAME}$`, 'm'));
    // And the API's container was given it as it is, spaces and all.
    const given = inspect(
      containerOf(arrangement, 'api'),
      '{{range .Config.Env}}{{println .}}{{end}}',
    );
    assert.match(given, new RegExp(`^PRODUCT_NAME=${PRODUCT_NAME}$`, 'm'));
  });

  it('is what the pages of the public site say, and the name in the catalogue is on none of them', async () => {
    const landing = await request(running, { name: SITE_NAME, path: '/' });
    assert.equal(landing.status, 200);
    assert.match(landing.text, new RegExp(`<title>${PRODUCT_NAME}</title>`));
    assert.match(landing.text, new RegExp(`<h1[^>]*>${PRODUCT_NAME}</h1>`));
    const landingText = readableTextOf(landing.text);
    assert.ok(
      landingText.includes(
        `${PRODUCT_NAME} is being built as a community for people who took early retirement or a voluntary exit from an employer`,
      ),
      'the landing page does not describe the product under the name it was built with',
    );
    assert.doesNotMatch(landingText, theCatalogueName);

    const notFound = await request(running, { name: SITE_NAME, path: '/no-such-page' });
    assert.equal(notFound.status, 404);
    const notFoundText = readableTextOf(notFound.text);
    assert.ok(notFoundText.includes(`Go to the ${PRODUCT_NAME} home page`));
    assert.doesNotMatch(notFoundText, theCatalogueName);
    // Nothing the site sends holds the catalogue's name at all: its pages
    // are rendered when the image is built, and carry no catalogue.
    for (const page of [landing.text, notFound.text]) assert.doesNotMatch(page, theCatalogueName);
  });

  it('is the title of every page of the member app, and the name its scripts were built with', async () => {
    for (const address of ['/', '/invitation', '/account', '/delete-account', '/no-such-screen']) {
      const page = await request(running, { path: address });
      assert.match(page.text, new RegExp(`<title[^>]*>${PRODUCT_NAME}</title>`), address);
      assert.doesNotMatch(readableTextOf(page.text), theCatalogueName, address);
    }
    // The screens are drawn by the app's scripts, which carry the name in
    // the configuration compiled into them. (A browser shows the screens
    // themselves under this name in the one-origin test.)
    const first = await request(running, { path: '/' });
    const scripts = [...first.text.matchAll(/src="(\/_expo\/static\/js\/web\/[^"]+\.js)"/g)].map(
      ([, address]) => address,
    );
    assert.ok(scripts.length >= 2, 'the first page names too few scripts');
    const texts = await Promise.all(
      scripts.map(async (address) => (await request(running, { path: address })).text),
    );
    // Written as JSON inside a script, with or without the quotes escaped.
    const compiledIn = new RegExp(`productName\\\\?"\\s*:\\s*\\\\?"${PRODUCT_NAME}\\\\?"`);
    assert.ok(
      texts.some((text) => compiledIn.test(text)),
      'no script of the member app holds the name it was built with',
    );
  });

  // The reviews of the drafted text, 2026-11-30: the sign-up screen says who
  // runs the service, by a name that is a setting of the build. It reaches
  // the member app as the product's name does, and goes no further.
  it('is built with the name of the person who runs the service, which the member app holds and the API is not told', async () => {
    assert.equal(RESPONSIBLE_PERSON_NAME, 'Asha Example Person');
    const first = await request(running, { path: '/' });
    const scripts = [...first.text.matchAll(/src="(\/_expo\/static\/js\/web\/[^"]+\.js)"/g)].map(
      ([, address]) => address,
    );
    const texts = await Promise.all(
      scripts.map(async (address) => (await request(running, { path: address })).text),
    );
    const compiledIn = new RegExp(
      `responsibleName\\\\?"\\s*:\\s*\\\\?"${RESPONSIBLE_PERSON_NAME}\\\\?"`,
    );
    assert.ok(
      texts.some((text) => compiledIn.test(text)),
      'no script of the member app holds the name of the person responsible; build the web image with --build-arg "RESPONSIBLE_PERSON_NAME=<the name>", as the top of deploy/test/images.test.mjs shows',
    );
    // Neither the name nor the city is among the settings the server copied
    // out of the web image, or in what the API's container was given.
    const settings = readFileSync(path.join(arrangement.state, 'api-settings.env'), 'utf8');
    const given = inspect(
      containerOf(arrangement, 'api'),
      '{{range .Config.Env}}{{println .}}{{end}}',
    );
    for (const told of [settings, given]) {
      assert.doesNotMatch(told, /RESPONSIBLE_PERSON/);
      assert.ok(!told.includes(RESPONSIBLE_PERSON_NAME));
      assert.ok(!told.includes('Example City'));
    }
    // And no line of a log holds the name.
    for (const service of ['api', 'web']) {
      assert.ok(
        !logOf(arrangement, service).includes(RESPONSIBLE_PERSON_NAME),
        `the log of ${service} holds the name of the person responsible`,
      );
    }
  });

  it('is the name an email is sent under and the name in its text, for both emails, and the name in the catalogue is in neither', async () => {
    const member = await signUp();
    // The email that carried the code to sign up with.
    const toSignIn = member.email;
    assert.equal(toSignIn.from, `${PRODUCT_NAME} <${SENDING_ADDRESS}>`);
    assert.ok(
      toSignIn.text.includes(`Your code for signing in to ${PRODUCT_NAME} is `),
      'the sign-in email does not name the product as the image was built',
    );

    // And the one that carries a code to delete the account with.
    const asked = await request(running, {
      method: 'POST',
      path: '/v1/account/deletion-codes',
      headers: { ...CLIENT, Origin: MEMBER_ORIGIN, Cookie: member.cookie },
    });
    assert.equal(asked.status, 202, asked.text);
    const toDelete = await emailNumber(member.address, 2);
    assert.equal(toDelete.from, `${PRODUCT_NAME} <${SENDING_ADDRESS}>`);
    assert.ok(
      toDelete.text.includes(`Your code for deleting your ${PRODUCT_NAME} account is `),
      'the deletion email does not name the product as the image was built',
    );

    for (const email of [toSignIn, toDelete]) {
      // Everything the delivery service was handed for this email.
      assert.doesNotMatch(JSON.stringify(email), theCatalogueName);
      // The name is not in the subject, nor in what a locked phone shows.
      assert.ok(!email.subject.includes(PRODUCT_NAME));
      assert.ok(!email.text.slice(0, 150).includes(PRODUCT_NAME));
    }
  });

  it('is in no line the API or the web server wrote', () => {
    for (const service of ['api', 'web']) {
      assert.ok(
        !logOf(arrangement, service).includes(PRODUCT_NAME),
        `the log of ${service} holds the name the product runs under`,
      );
    }
  });
});

// ---------------------------------------------------------------------------
describe('deploying and going back', () => {
  const quick = { environment: { PILOT_READY_TIMEOUT: '25' } };
  const journal = JSON.parse(
    readFileSync(path.join(REPOSITORY, 'apps', 'api', 'drizzle', 'meta', '_journal.json'), 'utf8'),
  );
  /** The API image of the running version, with one more migration. */
  const withMigration = (tag, statement) => {
    const name = `${String(journal.entries.length).padStart(4, '0')}_arrangement_test`;
    return buildVariant(
      tag,
      `FROM ${API_REPOSITORY}@${first.api}\nCOPY drizzle /workspace/apps/api/drizzle\n`,
      {
        [`drizzle/${name}.sql`]: statement,
        'drizzle/meta/_journal.json': JSON.stringify({
          ...journal,
          entries: [
            ...journal.entries,
            {
              idx: journal.entries.length,
              version: journal.version,
              when: Date.now(),
              tag: name,
              breakpoints: true,
            },
          ],
        }),
      },
    );
  };
  const deploy = (api, web, options) => script(arrangement, 'deploy.sh', [api, web], options);
  const runningImage = (service) =>
    inspect(containerOf(arrangement, service), '{{.Config.Image}}').split('@')[1];
  const columnExists = () =>
    sql(
      "select count(*) from information_schema.columns where table_name = 'member' and column_name = 'arrangement_test_note'",
    );

  /**
   * After a deploy that replaced the web server's container: the new one may
   * have another address on the containers' network, and needs a moment
   * before it answers.
   */
  const webServerIsBack = async () => {
    running.webAddress = addressOf(arrangement, 'web');
    await until('the new web server to answer', async () => {
      try {
        return (await request(running, { path: '/v1/health/ready' })).status === 200;
      } catch {
        return false;
      }
    });
  };

  let first;
  let person;

  before(async () => {
    first = currentPair(arrangement);
    person = await signUp();
    assert.equal((await accountWith(person.cookie)).status, 200);
  });

  it('accepts two digests and nothing else, and says so in one line', () => {
    for (const args of [
      [],
      [first.api],
      [first.api, first.web, first.web],
      [first.api, 'latest'],
      [`${API_REPOSITORY}@${first.api}`, first.web],
      [first.api.toUpperCase(), first.web],
      [`${first.api}; id`, first.web],
      [first.api.slice(0, -1), first.web],
    ]) {
      const result = run('bash', [path.join(SERVER_SCRIPTS, 'deploy.sh'), ...args], {
        env: environmentOf(arrangement),
      });
      assert.equal(result.status, 1, args.join(' '));
      assert.equal(result.output, 'deploy: failed (arguments)\n', args.join(' '));
    }
    assert.deepEqual(currentPair(arrangement), first);
  });

  it('lets the key of the deploy workflow ask for a deploy of two digests and for nothing else', () => {
    const gate = (asked) =>
      run('bash', [path.join(SERVER_SCRIPTS, 'deploy-gate')], {
        env: {
          PATH: process.env.PATH,
          ...(asked === undefined ? {} : { SSH_ORIGINAL_COMMAND: asked }),
        },
      });
    for (const asked of [
      undefined,
      '',
      'bash',
      `${first.api}`,
      `${first.api} ${first.web} extra`,
      `${first.api} ${first.web}; cat /etc/pilot/api.env`,
      `${first.api}  ${first.web}`,
      `deploy.sh ${first.api} ${first.web}`,
    ]) {
      const result = gate(asked);
      assert.equal(result.status, 1, asked);
      assert.equal(result.output, 'deploy: failed (arguments)\n', asked);
    }
  });

  it('puts the previous version back by itself when the new one does not become ready, and fails', async () => {
    // A version whose API starts and never listens.
    const broken = await publish(
      buildVariant(
        'pilot-test-variant/api-broken:latest',
        `FROM ${API_REPOSITORY}@${first.api}\nCMD ["node", "--eval", "console.log('planted-line-of-a-broken-version'); setInterval(() => {}, 1000)"]\n`,
      ),
      API_REPOSITORY,
    );
    assert.notEqual(broken, first.api);

    const result = deploy(broken, first.web, quick);
    assert.equal(result.status, 1, readDeployLog(arrangement));
    // One line, and nothing of what the broken version wrote.
    assert.equal(
      result.output,
      'deploy: failed (not-ready-previous-restored)\n',
      readDeployLog(arrangement),
    );

    // The previous version is the one running, and the one on record.
    assert.equal(runningImage('api'), first.api);
    assert.deepEqual(currentPair(arrangement), first);
    assert.ok(
      !existsSync(path.join(arrangement.state, 'previous')),
      'a failed deploy was recorded as a version',
    );
    assert.equal((await request(running, { path: '/v1/health/ready' })).status, 200);
    // Nobody was signed out.
    assert.equal((await accountWith(person.cookie)).json.email, person.address);
    // What happened is written down on the server, for root alone.
    assert.match(readDeployLog(arrangement), /did not become ready/);
    assert.equal(statSync(path.join(arrangement.state, 'deploy.log')).mode & 0o777, 0o600);
  });

  it('does not take Docker Compose at its word that a version is ready, and puts the previous one back', async () => {
    // Docker Compose has been seen to end `up --wait` without an error while
    // the API was still starting. That is made to happen here on purpose: a
    // `docker` in front of the real one on the PATH leaves `--wait` out of the
    // first `compose up` it is given, and of nothing else, so that one returns
    // as soon as the containers have started. The script must still see that
    // the API is not ready, and put the previous version back as when the
    // wait runs out.
    const broken = await publish(
      buildVariant(
        'pilot-test-variant/api-broken:latest',
        `FROM ${API_REPOSITORY}@${first.api}\nCMD ["node", "--eval", "console.log('planted-line-of-a-broken-version'); setInterval(() => {}, 1000)"]\n`,
      ),
      API_REPOSITORY,
    );
    const shim = path.join(arrangement.directory, 'docker-that-does-not-wait');
    rmSync(shim, { recursive: true, force: true });
    mkdirSync(shim, { mode: 0o700 });
    const once = path.join(shim, 'used');
    const real = must('bash', ['-c', 'command -v docker'], {
      env: { PATH: arrangement.environment.PATH },
    });
    writeFileSync(
      path.join(shim, 'docker'),
      [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        `if [[ ! -e ${commandLine([once])} && " $* " == *" compose "* && " $* " == *" up "* && " $* " == *" --wait "* ]]; then`,
        `  : > ${commandLine([once])}`,
        '  passed=() skip=0',
        '  for word in "$@"; do',
        '    if [[ "$skip" -eq 1 ]]; then skip=0; continue; fi',
        '    case "$word" in',
        '      --wait) ;;',
        '      --wait-timeout) skip=1 ;;',
        '      *) passed+=("$word") ;;',
        '    esac',
        '  done',
        `  exec ${commandLine([real])} "\${passed[@]}"`,
        'fi',
        `exec ${commandLine([real])} "$@"`,
        '',
      ].join('\n'),
      { mode: 0o700 },
    );
    try {
      const result = deploy(broken, first.web, {
        environment: {
          ...quick.environment,
          PATH: `${shim}:${arrangement.environment.PATH}`,
        },
      });
      assert.ok(existsSync(once), 'the deploy never asked Docker Compose to wait');
      assert.equal(
        result.output,
        'deploy: failed (not-ready-previous-restored)\n',
        readDeployLog(arrangement),
      );
      assert.equal(result.status, 1);
      assert.match(
        readDeployLog(arrangement),
        /Docker Compose said the version was ready, but the api container is not: running, health starting, image sha256:/,
      );
      assert.ok(!result.output.includes('planted-line-of-a-broken-version'));
      // The previous version runs, and is the one on record.
      assert.equal(runningImage('api'), first.api);
      assert.deepEqual(currentPair(arrangement), first);
      assert.equal((await request(running, { path: '/v1/health/ready' })).status, 200);
      assert.equal((await accountWith(person.cookie)).json.email, person.address);
    } finally {
      rmSync(shim, { recursive: true, force: true });
    }
  });

  it('stops before touching the running version when a migration fails', async () => {
    const failing = await publish(
      withMigration(
        'pilot-test-variant/api-bad-migration:latest',
        'ALTER TABLE "no_such_table_planted" ADD COLUMN "x" text;\n',
      ),
      API_REPOSITORY,
    );
    const containers = [containerOf(arrangement, 'api'), containerOf(arrangement, 'web')];
    const result = deploy(failing, first.web, quick);
    assert.equal(result.status, 1);
    assert.equal(result.output, 'deploy: failed (migration)\n');
    assert.ok(!result.output.includes('no_such_table_planted'));
    // The same containers as before: nothing was restarted.
    assert.deepEqual(
      [containerOf(arrangement, 'api'), containerOf(arrangement, 'web')],
      containers,
    );
    assert.deepEqual(currentPair(arrangement), first);
    assert.equal((await accountWith(person.cookie)).status, 200);
    // The detail is on the server.
    assert.match(readDeployLog(arrangement), /no_such_table_planted/);
  });

  it('deploys a version with a new migration, goes back to the one before, and signs nobody out', async () => {
    const second = {
      api: await publish(
        withMigration(
          'pilot-test-variant/api-second:latest',
          'ALTER TABLE "member" ADD COLUMN "arrangement_test_note" text;\n',
        ),
        API_REPOSITORY,
      ),
      web: first.web,
    };
    assert.equal(columnExists(), '0');

    const forward = deploy(second.api, second.web);
    assert.equal(forward.output, 'deploy: ok\n', readDeployLog(arrangement));
    assert.equal(forward.status, 0);
    assert.equal(runningImage('api'), second.api);
    assert.equal(columnExists(), '1');
    assert.deepEqual(currentPair(arrangement), second);
    assert.equal(
      readFileSync(path.join(arrangement.state, 'previous'), 'utf8'),
      `${first.api}\n${first.web}\n`,
    );
    assert.equal((await accountWith(person.cookie)).json.email, person.address);

    // Going back is one command, and a deploy like any other.
    const back = script(arrangement, 'redeploy', ['previous']);
    assert.equal(back.output, 'deploy: ok\n', readDeployLog(arrangement));
    assert.equal(runningImage('api'), first.api);
    assert.deepEqual(currentPair(arrangement), first);
    assert.equal(
      readFileSync(path.join(arrangement.state, 'previous'), 'utf8'),
      `${second.api}\n${second.web}\n`,
    );
    // The earlier version runs on the later database: the migration only added.
    assert.equal(columnExists(), '1');
    assert.equal((await request(running, { path: '/v1/health/ready' })).status, 200);
    assert.equal((await accountWith(person.cookie)).json.email, person.address);
    // And a new person can still sign up on it.
    const another = await signUp();
    assert.equal((await accountWith(another.cookie)).status, 200);
  });

  it('keeps the images of the running version and the one before, and removes older ones', () => {
    const digests = must('docker', [
      'image',
      'ls',
      '--digests',
      '--format',
      '{{.Repository}}@{{.Digest}}',
    ])
      .split('\n')
      .filter((reference) => reference.startsWith(`${API_REPOSITORY}@`))
      .map((reference) => reference.split('@')[1]);
    const previous = readFileSync(path.join(arrangement.state, 'previous'), 'utf8').split('\n')[0];
    assert.deepEqual([...new Set(digests)].sort(), [first.api, previous].sort());
  });

  it('goes back, and starts the running version again, without the registry', async () => {
    // Both pairs on record are on this machine's disk. The registry is taken
    // away, as on the day the server's sign-in to it has run out, or the
    // registry is down.
    const previous = () => {
      const [api, web] = readFileSync(path.join(arrangement.state, 'previous'), 'utf8')
        .trim()
        .split('\n');
      return { api, web };
    };
    const wasRunning = currentPair(arrangement);
    const wasBefore = previous();
    assert.notEqual(wasBefore.api, wasRunning.api);
    for (const reference of [
      `${API_REPOSITORY}@${wasRunning.api}`,
      `${WEB_REPOSITORY}@${wasRunning.web}`,
      `${API_REPOSITORY}@${wasBefore.api}`,
      `${WEB_REPOSITORY}@${wasBefore.web}`,
    ]) {
      assert.equal(run('docker', ['image', 'inspect', reference]).status, 0, reference);
    }
    must('docker', ['stop', 'pilot-test-registry']);
    try {
      // The registry really is gone: a version that is not on the disk cannot be fetched.
      const absent = deploy(`sha256:${'0'.repeat(64)}`, wasRunning.web, quick);
      assert.equal(absent.output, 'deploy: failed (pull)\n');
      assert.deepEqual(currentPair(arrangement), wasRunning);

      // The running version again, which is how a replaced secret takes effect.
      const again = script(arrangement, 'redeploy', ['current']);
      assert.equal(again.output, 'deploy: ok\n', readDeployLog(arrangement));
      assert.match(
        readDeployLog(arrangement),
        /both images are on this server already: not pulling/,
      );
      assert.doesNotMatch(readDeployLog(arrangement), /Z pulling$/m);
      assert.deepEqual(currentPair(arrangement), wasRunning);

      // And the version before.
      const back = script(arrangement, 'redeploy', ['previous']);
      assert.equal(back.output, 'deploy: ok\n', readDeployLog(arrangement));
      assert.deepEqual(currentPair(arrangement), wasBefore);
      assert.equal(runningImage('api'), wasBefore.api);
      assert.deepEqual(previous(), wasRunning);
      assert.equal((await request(running, { path: '/v1/health/ready' })).status, 200);
      assert.equal((await accountWith(person.cookie)).json.email, person.address);

      // And forward again, so that what follows finds things as they were.
      const forward = script(arrangement, 'redeploy', ['previous']);
      assert.equal(forward.output, 'deploy: ok\n', readDeployLog(arrangement));
      assert.deepEqual(currentPair(arrangement), wasRunning);
    } finally {
      must('docker', ['start', 'pilot-test-registry']);
    }
  });

  it('does not deploy, run an operator command or prepare the database with a stored address that was not written by set-secret', async () => {
    const file = path.join(arrangement.etc, 'database.env');
    const written = readFileSync(file, 'utf8');
    const containers = [containerOf(arrangement, 'api'), containerOf(arrangement, 'web')];
    const pair = currentPair(arrangement);
    const base = `postgres://app:${running.databasePassword}@postgres:5432/app`;
    const ending = '?sslmode=verify-full&sslrootcert=/etc/pilot/database-ca.crt';
    assert.equal(written, `DATABASE_URL='${base}${ending}'\n`);
    const refusal =
      'REFUSED: the stored database address is not as "pilot-set-secret" writes it. Nothing was run. Set it again with "sudo pilot-set-secret DATABASE_URL", never by hand.\n';
    try {
      for (const [what, edited] of Object.entries({
        // Edited by hand: nothing about how the connection is protected ...
        'no ending': `DATABASE_URL='${base}'\n`,
        // ... or less than the full check, or the check with something after it,
        'less than the full check': `DATABASE_URL='${base}?sslmode=require'\n`,
        'the check without the authority': `DATABASE_URL='${base}?sslmode=verify-full'\n`,
        'something after the ending': `DATABASE_URL='${base}${ending}&sslmode=require'\n`,
        'a name that only ends like the check': `DATABASE_URL='${base}?xsslmode=verify-full&sslrootcert=/etc/pilot/database-ca.crt'\n`,
        // ... or something before it, which the driver lets replace the user
        // (or the password, the host, the port) of the address,
        'another user after the "?"': `DATABASE_URL='${base}?user=doadmin&${ending.slice(1)}'\n`,
        'another host after the "?"': `DATABASE_URL='${base}?host=elsewhere.example&${ending.slice(1)}'\n`,
        // ... or a "#", after which nothing is part of the address at all,
        'a "#" before the "?"': `DATABASE_URL='${base}#${ending}'\n`,
        // ... or two addresses, of which a container would take the last,
        'a second address': `${written}DATABASE_URL='${base}'\n`,
        'a second address behind a space': `${written} DATABASE_URL='${base}'\n`,
        'a second address behind "export"': `${written}export DATABASE_URL='${base}'\n`,
        'a second address in front': ` DATABASE_URL='${base}'\n${written}`,
        // ... or another variable, which would reach all three containers,
        'another variable': `${written}NODE_OPTIONS=--require=/tmp/planted.js\n`,
        'another line of any kind': `# a note\n${written}`,
        // ... or the address written another way than set-secret writes it.
        'no quotes': `DATABASE_URL=${base}${ending}\n`,
        'a backslash': `DATABASE_URL='postgres://app:${running.databasePassword}\\x41@postgres:5432/app${ending}'\n`,
        // ... or with a NUL byte in it, which the scripts' shell drops from
        // the line it looks at: the file would read as the one set-secret wrote.
        'a NUL byte': written.replace("'\n", "'\0\n"),
        'nothing at all': '',
      })) {
        writeFileSync(file, edited, { mode: 0o600 });
        const result = deploy(pair.api, pair.web, quick);
        assert.equal(result.output, 'deploy: failed (settings)\n', what);
        assert.match(readDeployLog(arrangement), /set it again with set-secret, never by hand/);
        assert.ok(!readDeployLog(arrangement).includes(running.databasePassword));

        // An operator command: one fixed line, and nothing of what the
        // command itself would have printed.
        const operator = script(arrangement, 'operator', ['data:purge']);
        assert.equal(operator.status, 1, what);
        assert.equal(operator.output, refusal, what);

        // And the script that prepares the database, before it asks for anything.
        const helper = prepareDatabase(arrangement, {
          input: `${running.administratorPassword}\n`,
        });
        assert.equal(helper.status, 1, what);
        assert.match(
          helper.output,
          edited === ''
            ? /^The database's connection string or its authority certificate is not set yet\./m
            : /^The stored connection string is not in the form "pilot-set-secret" writes\./m,
          what,
        );
        assert.match(helper.output, /Nothing was changed\.$/m, what);
        assert.doesNotMatch(helper.output, /password|doadmin|planted/i, what);
      }
      // A command that asks for an address does not ask, and does nothing.
      const asking = script(arrangement, 'operator', ['account:suspend'], {
        input: `${person.address}\n`,
      });
      assert.equal(asking.status, 1);
      assert.equal(asking.output, refusal);
      // Nothing was restarted.
      assert.deepEqual(
        [containerOf(arrangement, 'api'), containerOf(arrangement, 'web')],
        containers,
      );
    } finally {
      writeFileSync(file, written, { mode: 0o600 });
    }
    assert.equal(deploy(pair.api, pair.web).output, 'deploy: ok\n');
    assert.equal((await accountWith(person.cookie)).status, 200);
    // With the file as set-secret wrote it, the two others go on as before.
    const purge = script(arrangement, 'operator', ['data:purge']);
    assert.equal(purge.status, 0, purge.output);
    assert.equal(prepareDatabase(arrangement).status, 0);
  });

  it('does not deploy a web image that hands the API a setting the server does not know', async () => {
    const pair = currentPair(arrangement);
    const settings = readFileSync(path.join(arrangement.state, 'api-settings.env'), 'utf8');
    const withSetting = async (name, line) =>
      publish(
        buildVariant(
          `pilot-test-variant/web-${name}:latest`,
          `FROM ${WEB_REPOSITORY}@${pair.web}\nCOPY api-settings.env /etc/deployment/api-settings.env\n`,
          { 'api-settings.env': `${settings}${line}\n` },
        ),
        WEB_REPOSITORY,
      );
    const containers = [containerOf(arrangement, 'api'), containerOf(arrangement, 'web')];
    for (const [name, line] of [
      // Each of these would change how the API's process itself runs.
      ['node-options', 'NODE_OPTIONS=--require=/tmp/planted.js'],
      ['host', 'HOST=127.0.0.1'],
      ['extra-authority', 'NODE_EXTRA_CA_CERTS=/tmp/planted.crt'],
      ['database', 'DATABASE_URL=postgres://planted@elsewhere/app'],
    ]) {
      const result = deploy(pair.api, await withSetting(name, line), quick);
      assert.equal(result.output, 'deploy: failed (settings)\n', line);
      assert.match(
        readDeployLog(arrangement),
        new RegExp(`a setting this server does not know: ${line.split('=')[0]}$`, 'm'),
      );
    }
    assert.deepEqual(
      [containerOf(arrangement, 'api'), containerOf(arrangement, 'web')],
      containers,
    );
    assert.deepEqual(currentPair(arrangement), pair);
    // What the API was given is unchanged, and holds only names the server knows.
    assert.equal(readFileSync(path.join(arrangement.state, 'api-settings.env'), 'utf8'), settings);
    const names = settings
      .trim()
      .split('\n')
      .map((line) => line.split('=')[0]);
    assert.ok(names.includes('TRUSTED_PROXY_HEADER') && names.includes('DOCUMENT_TERMS_URL'));
    assert.equal((await request(running, { path: '/v1/health/ready' })).status, 200);
  });

  it('does not deploy a web image whose product name is anything but words of letters and digits', async () => {
    const pair = currentPair(arrangement);
    const settings = readFileSync(path.join(arrangement.state, 'api-settings.env'), 'utf8');
    assert.match(settings, /^PRODUCT_NAME=Pilot Name$/m);
    const withName = async (tag, name) =>
      publish(
        buildVariant(
          `pilot-test-variant/web-${tag}:latest`,
          `FROM ${WEB_REPOSITORY}@${pair.web}\nCOPY api-settings.env /etc/deployment/api-settings.env\n`,
          { 'api-settings.env': settings.replace(/^PRODUCT_NAME=.*$/m, `PRODUCT_NAME=${name}`) },
        ),
        WEB_REPOSITORY,
      );
    const containers = [containerOf(arrangement, 'api'), containerOf(arrangement, 'web')];
    for (const [tag, name] of [
      // What a file of settings could take for more than text.
      ['name-with-a-command', 'Pilot $(id)'],
      ['name-with-a-comment', 'Pilot Name #'],
      ['name-with-two-spaces', 'Pilot  Name'],
    ]) {
      const result = deploy(pair.api, await withName(tag, name), quick);
      assert.equal(result.output, 'deploy: failed (settings)\n', name);
    }
    assert.deepEqual(
      [containerOf(arrangement, 'api'), containerOf(arrangement, 'web')],
      containers,
    );
    assert.deepEqual(currentPair(arrangement), pair);
    assert.equal(readFileSync(path.join(arrangement.state, 'api-settings.env'), 'utf8'), settings);

    // These two deploys replace the web server's container, which no test
    // before this one does.
    // A name of other words is taken, hyphen included, and reaches the API.
    const renamed = await withName('name-of-other-words', 'Other-Name 2');
    assert.equal(deploy(pair.api, renamed, quick).output, 'deploy: ok\n');
    await webServerIsBack();
    assert.match(
      readFileSync(path.join(arrangement.state, 'api-settings.env'), 'utf8'),
      /^PRODUCT_NAME=Other-Name 2$/m,
    );
    const member = await signUp();
    assert.equal(member.email.from, `Other-Name 2 <${SENDING_ADDRESS}>`);
    assert.ok(member.email.text.includes('Your code for signing in to Other-Name 2 is '));
    // Back to the image as it was built.
    assert.equal(deploy(pair.api, pair.web, quick).output, 'deploy: ok\n');
    await webServerIsBack();
    assert.match(
      readFileSync(path.join(arrangement.state, 'api-settings.env'), 'utf8'),
      /^PRODUCT_NAME=Pilot Name$/m,
    );
  });

  it("holds every line of a web image's settings to the rule, the last one too, and gives the API the lines it checked and no others", async () => {
    const pair = currentPair(arrangement);
    const file = path.join(arrangement.state, 'api-settings.env');
    const settings = readFileSync(file, 'utf8');
    assert.match(settings, /^EMAIL_SENDER=resend$/m);
    assert.ok(settings.endsWith('\n') && !/[\r\0]|\n\n/.test(settings));
    const withSettings = async (tag, text) =>
      publish(
        buildVariant(
          `pilot-test-variant/web-${tag}:latest`,
          `FROM ${WEB_REPOSITORY}@${pair.web}\nCOPY api-settings.env /etc/deployment/api-settings.env\n`,
          { 'api-settings.env': text },
        ),
        WEB_REPOSITORY,
      );
    const environmentOfTheApi = () =>
      inspect(containerOf(arrangement, 'api'), '{{range .Config.Env}}{{println .}}{{end}}')
        .split('\n')
        .filter((line) => line !== '')
        .sort();
    const containers = [containerOf(arrangement, 'api'), containerOf(arrangement, 'web')];
    const given = environmentOfTheApi();
    assert.ok(given.includes('EMAIL_SENDER=resend'));
    assert.ok(!given.some((line) => line.startsWith('NODE_OPTIONS=')));

    const unknown = (name) => new RegExp(`a setting this server does not know: ${name}$`, 'm');
    const bytes = /the web image's settings hold a NUL byte or a carriage return$/m;
    for (const [tag, text, noted] of [
      // Docker Compose reads a last line that no line end follows like any
      // other line. This one would open a debugger in the API, and in every
      // operator command, to the containers' network.
      [
        'last-line-node-options',
        `${settings}NODE_OPTIONS=--inspect=0.0.0.0:9229`,
        unknown('NODE_OPTIONS'),
      ],
      // A value that is plain text, under a name the server does not know.
      ['last-line-unknown-name', `${settings}HOST=0.0.0.0`, unknown('HOST')],
      // A known name, and a value that is more than text.
      ['last-line-not-text', `${settings}CONTACT_REPLY_DAYS=2 # planted`, null],
      // A NUL byte, which the script's shell drops from the line it looks at
      // and Docker Compose does not: the line would read as the good one.
      ['nul-byte', settings.replace('EMAIL_SENDER=resend', 'EMAIL_SENDER=res\0end'), bytes],
      ['nul-byte-at-the-end', `${settings}NODE_OPTIONS=--inspect=0.0.0.0:9229\0`, bytes],
      // Carriage returns, as an editor on another system leaves them.
      ['carriage-returns', settings.replaceAll('\n', '\r\n'), bytes],
      ['carriage-return-at-the-end', `${settings.trimEnd()}\r`, bytes],
      // An empty line is not a setting.
      ['empty-line', `${settings}\n`, null],
    ]) {
      const result = deploy(pair.api, await withSettings(tag, text), quick);
      assert.equal(result.output, 'deploy: failed (settings)\n', tag);
      const log = readDeployLog(arrangement);
      if (noted) assert.match(log, noted, tag);
      // A name at the most: never a value, and no step after the check.
      assert.doesNotMatch(log, /--inspect|planted|migrating|starting/, tag);
      // What the image printed is not kept.
      assert.deepEqual(
        readdirSync(arrangement.state).filter((name) => /printed|found/.test(name)),
        [],
        tag,
      );
    }
    assert.deepEqual(
      [containerOf(arrangement, 'api'), containerOf(arrangement, 'web')],
      containers,
    );
    assert.deepEqual(currentPair(arrangement), pair);
    assert.equal(readFileSync(file, 'utf8'), settings);
    assert.equal((await request(running, { path: '/v1/health/ready' })).status, 200);

    // The same settings without a line end after the last line are settings
    // like any other: the deploy goes through, the file the API is given
    // holds each line that was checked, ended, and the API's container has
    // exactly the variables it had from the image as it was built.
    const unended = await withSettings('no-line-end-after-the-last-line', settings.trimEnd());
    assert.notEqual(unended, pair.web);
    assert.equal(
      deploy(pair.api, unended, quick).output,
      'deploy: ok\n',
      readDeployLog(arrangement),
    );
    await webServerIsBack();
    assert.equal(currentPair(arrangement).web, unended);
    assert.equal(readFileSync(file, 'utf8'), settings);
    assert.deepEqual(environmentOfTheApi(), given);
    // Back to the image as it was built.
    assert.equal(deploy(pair.api, pair.web, quick).output, 'deploy: ok\n');
    await webServerIsBack();
    assert.equal(readFileSync(file, 'utf8'), settings);
    assert.deepEqual(environmentOfTheApi(), given);
  });

  it('finishes a deploy when the login that asked for it is lost', async () => {
    const pair = currentPair(arrangement);
    const logBefore = readDeployLog(arrangement);
    // The deploy script, told half way that its terminal has gone.
    const child = spawn('bash', [path.join(SERVER_SCRIPTS, 'deploy.sh'), pair.api, pair.web], {
      env: environmentOf(arrangement),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    const ended = new Promise((resolve) =>
      child.on('close', (status, signal) => resolve({ status, signal })),
    );
    // (Begun for certain: its own log, not the one of the deploy before, says so.)
    await until('the deploy to have begun', () => {
      const now = readDeployLog(arrangement);
      return now !== logBefore && /pulling$/m.test(now);
    });
    child.kill('SIGHUP');
    await sleep(200);
    child.kill('SIGHUP');
    assert.deepEqual(await ended, { status: 0, signal: null }, output);
    assert.equal(output, 'deploy: ok\n');
    assert.match(readDeployLog(arrangement), / done$/m);
    assert.equal((await request(running, { path: '/v1/health/ready' })).status, 200);
  });

  it('refuses to run beside another deploy', async () => {
    const holder = run('sh', [
      '-c',
      `flock --nonblock "${arrangement.state}/lock" sleep 3 > /dev/null 2>&1 & sleep 0.5; echo started`,
    ]);
    assert.match(holder.output, /started/);
    const result = deploy(first.api, first.web);
    assert.equal(result.output, 'deploy: failed (busy)\n');
    await sleep(3000);
  });

  describe('stopping the service', () => {
    const stop = (...args) => script(arrangement, 'stop', args);
    const state = (service) => inspect(containerOf(arrangement, service), '{{.State.Status}}');
    /** Through the port of this machine that leads to the web server, as a visitor comes. */
    const visit = (target) =>
      request(running, { path: target, address: '127.0.0.1', port: arrangement.httpsPort });

    it('stops nothing unless told "api" or "all", and nothing while a deploy is running', async () => {
      for (const args of [[], ['web'], ['API'], ['--all'], ['api', 'all'], ['api; id']]) {
        const refused = stop(...args);
        assert.equal(refused.status, 2, args.join(' '));
        assert.equal(refused.output, 'Usage: pilot-stop api | all\n', args.join(' '));
      }
      // A deploy holds the lock for as long as it runs.
      const holder = run('sh', [
        '-c',
        `flock --nonblock "${arrangement.state}/lock" sleep 3 > /dev/null 2>&1 & sleep 0.5; echo started`,
      ]);
      assert.match(holder.output, /started/);
      for (const what of ['api', 'all']) {
        const busy = stop(what);
        assert.equal(busy.status, 1, what);
        assert.equal(
          busy.output,
          'A DEPLOY IS RUNNING at this moment, so nothing was stopped. Wait until it has finished (a minute or two), then type this again.\n',
        );
      }
      await sleep(3000);
      assert.deepEqual([state('api'), state('web')], ['running', 'running']);
      assert.equal((await visit('/v1/health/ready')).status, 200);
    });

    it('stops the API alone: the web server still answers, and readiness through it fails', async () => {
      const stopped = stop('api');
      assert.equal(
        stopped.output,
        'STOPPED: the API. The web server still answers, and the app shows its cannot-connect screen. To start it again: sudo pilot-redeploy current\n',
      );
      assert.equal(stopped.status, 0);
      assert.deepEqual([state('api'), state('web')], ['exited', 'running']);

      // What the monitoring check asks, through the web server: no longer ready.
      const ready = await visit('/v1/health/ready');
      assert.equal(ready.status, 502);
      // The member app's own page is still served.
      const page = await visit('/');
      assert.equal(page.status, 200);
      assert.match(page.headers['content-type'], /^text\/html/);

      // It stays stopped: Docker does not start it again by itself.
      await sleep(3000);
      assert.equal(state('api'), 'exited');
      assert.equal(
        inspect(containerOf(arrangement, 'api'), '{{.HostConfig.RestartPolicy.Name}}'),
        'unless-stopped',
      );
      // Asked again, there is nothing to stop, and it says so.
      const again = stop('api');
      assert.equal(again.status, 0);
      assert.equal(
        again.output,
        'ALREADY STOPPED: the API was not running. Nothing was changed.\n',
      );
    });

    it('stops the web server too, and one command brings both back', async () => {
      const stopped = stop('all');
      assert.equal(
        stopped.output,
        'STOPPED: the API and the web server. Nothing answers at the domain. To start both again: sudo pilot-redeploy current\n',
      );
      assert.equal(stopped.status, 0);
      assert.deepEqual([state('api'), state('web')], ['exited', 'exited']);
      await assert.rejects(visit('/'), /ECONNREFUSED/);
      const again = stop('all');
      assert.equal(again.status, 0);
      assert.equal(
        again.output,
        'ALREADY STOPPED: neither the API nor the web server was running. Nothing was changed.\n',
      );
      // It printed nothing else, and left the lock free for a deploy.
      const pair = currentPair(arrangement);
      const back = script(arrangement, 'redeploy', ['current']);
      assert.equal(back.output, 'deploy: ok\n', readDeployLog(arrangement));
      assert.deepEqual([state('api'), state('web')], ['running', 'running']);
      assert.deepEqual(currentPair(arrangement), pair);
      // The web server's container may have been given another address.
      running.webAddress = addressOf(arrangement, 'web');
      assert.equal((await visit('/v1/health/ready')).status, 200);
      assert.equal((await request(running, { path: '/v1/health/ready' })).status, 200);
      // Nobody was signed out by it.
      assert.equal((await accountWith(person.cookie)).json.email, person.address);
    });

    it('stops both from running when only the API was', async () => {
      assert.equal(stop('api').status, 0);
      const stopped = stop('all');
      assert.equal(stopped.status, 0);
      assert.match(stopped.output, /^STOPPED: the API and the web server\./);
      assert.deepEqual([state('api'), state('web')], ['exited', 'exited']);
      assert.equal(script(arrangement, 'redeploy', ['current']).output, 'deploy: ok\n');
      running.webAddress = addressOf(arrangement, 'web');
      assert.equal((await request(running, { path: '/v1/health/ready' })).status, 200);
    });
  });

  it('keeps the certificates across deploys', async () => {
    // The certificate the web server made when the arrangement came up is
    // still the one it keeps and the one it serves, after every deploy above,
    // the ones that replaced its container among them.
    assert.ok(
      running.memberCertificate,
      'no certificate was recorded when the arrangement came up',
    );
    assert.equal(
      storedCertificate(arrangement),
      running.memberCertificate,
      'a deploy asked for a new certificate',
    );
    running.webAddress = addressOf(arrangement, 'web');
    assert.equal(
      await servedCertificate(running),
      running.memberCertificate,
      'a deploy asked for a new certificate',
    );
    // And where the journal keeps every web server's lines, not one of the
    // replaced containers asked for a certificate a second time. Without a
    // journal the lines of a replaced container are gone with it.
    if (arrangement.journal) {
      assert.equal(
        logOf(arrangement, 'web').match(
          /"certificate obtained successfully","identifier":"app\.localhost"/g,
        )?.length,
        1,
        'a deploy asked for a new certificate',
      );
    }
  });
});
