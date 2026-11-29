// Tests of the monitoring checks (task 6.1 of deploy-invite-only-pilot):
// deploy/monitor/check.mjs, run as the monitoring workflow runs it, against
// the production arrangement on this machine. Each check is shown to pass
// when all is well and to fail when the thing it watches is broken.
//
//   sudo env "PATH=$PATH" node --test deploy/test/monitor.test.mjs
//
// It needs what arrangement.test.mjs needs; see the top of that file.
//
// WHAT IS NOT PROVED HERE: the workflow itself (its schedule, and that it
// opens an issue), which cannot run before the service is deployed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import dgram from 'node:dgram';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import {
  API_REPOSITORY,
  bringUp,
  buildVariant,
  compose,
  containerOf,
  currentPair,
  describeArrangement,
  must,
  publish,
  readDeployLog,
  REPOSITORY,
  request,
  requireRoot,
  run,
  script,
  SITE_NAME,
  takeDown,
  until,
  WEB_REPOSITORY,
} from './lib/arrangement.mjs';

requireRoot();

const arrangement = describeArrangement({
  name: `monitor-${randomBytes(3).toString('hex')}`,
  httpPort: 8480,
  httpsPort: 8443,
});
let running;
let dns;

/**
 * A name server for the tests: it answers a question about an IPv4 or an
 * IPv6 address from two tables, and says "no such record" to anything else.
 */
function startNameServer() {
  const records = { A: {}, AAAA: {} };
  const socket = dgram.createSocket('udp4');
  socket.on('message', (query, from) => {
    // The question starts after the 12-byte header: labels, then type and class.
    let at = 12;
    const labels = [];
    while (query[at] !== 0) {
      labels.push(query.subarray(at + 1, at + 1 + query[at]).toString('ascii'));
      at += query[at] + 1;
    }
    const type = query.readUInt16BE(at + 1);
    const question = query.subarray(12, at + 5);
    const table = type === 1 ? records.A : type === 28 ? records.AAAA : {};
    const answers = (table[labels.join('.')] ?? []).map((address) => {
      const data =
        type === 1
          ? Buffer.from(address.split('.').map(Number))
          : Buffer.from(
              address
                .split(':')
                .flatMap((group) => [parseInt(group, 16) >> 8, parseInt(group, 16) & 255]),
            );
      const record = Buffer.alloc(12);
      record.writeUInt16BE(0xc00c, 0); // the name asked about
      record.writeUInt16BE(type, 2);
      record.writeUInt16BE(1, 4);
      record.writeUInt32BE(60, 6);
      record.writeUInt16BE(data.length, 10);
      return Buffer.concat([record, data]);
    });
    const header = Buffer.alloc(12);
    query.copy(header, 0, 0, 2);
    header.writeUInt16BE(0x8180, 2);
    header.writeUInt16BE(1, 4);
    header.writeUInt16BE(answers.length, 6);
    socket.send(Buffer.concat([header, question, ...answers]), from.port, from.address);
  });
  return new Promise((resolve) =>
    socket.bind(0, '127.0.0.1', () =>
      resolve({
        records,
        server: `127.0.0.1:${socket.address().port}`,
        stop: () => new Promise((done) => socket.close(done)),
      }),
    ),
  );
}

/**
 * Runs the checks as the workflow does, plus what this machine needs to stand
 * in for the server. Not waited for in one go: the name server above lives in
 * this process and has to answer while the checks run.
 */
function check(options = {}, environment = {}) {
  const settings = {
    'dns-server': dns.server,
    // No operator's login in the arrangement: only the web ports.
    'expect-open': '80,443',
    // The web server signs its own certificates here, for twelve hours.
    'minimum-certificate-days': '0.2',
    'purge-pause-seconds': '1',
    ...options,
  };
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        path.join(REPOSITORY, 'deploy', 'monitor', 'check.mjs'),
        ...Object.entries(settings).flatMap(([name, value]) =>
          value === null ? [] : [`--${name}`, value],
        ),
      ],
      {
        env: {
          PATH: process.env.PATH,
          DOMAIN: SITE_NAME,
          SERVER_ADDRESS: running.webAddress,
          NODE_EXTRA_CA_CERTS: running.webAuthority,
          ...environment,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (status) => {
      const lines = Object.fromEntries(
        stdout
          .trim()
          .split('\n')
          .map((line) => /^(ok|FAIL) {2,4}([a-z]+)(?:: (.*))?$/.exec(line))
          .filter(Boolean)
          .map(([, verdict, name, reason]) => [name, verdict === 'ok' ? 'ok' : reason]),
      );
      resolve({ status, output: `${stdout}${stderr}`, lines });
    });
  });
}

const allOk = {
  ready: 'ok',
  purge: 'ok',
  certificate: 'ok',
  names: 'ok',
  ports: 'ok',
  redirect: 'ok',
  headers: 'ok',
};

/** Puts something else where the API is, answering readiness with the given program's `body(count)`. */
function standInForTheApi(bodyExpression) {
  const name = `${arrangement.project}-stand-in`;
  run('docker', ['rm', '--force', name]);
  must('docker', [
    'run',
    '--detach',
    '--name',
    name,
    '--network',
    `${arrangement.project}_default`,
    '--network-alias',
    'api',
    '--label',
    `com.docker.compose.project=${arrangement.project}`,
    '--log-driver',
    'none',
    `${API_REPOSITORY}@${currentPair(arrangement).api}`,
    'node',
    '--input-type=module',
    '--eval',
    // `count` is how often the monitoring checks have asked for readiness.
    `import { createServer } from 'node:http';
     let count = 0;
     createServer((request, response) => {
       const asked = request.url === '/v1/health/ready' && request.headers['user-agent'] === 'monitoring-check/1.0';
       if (asked) count += 1;
       const body = request.url === '/v1/count' ? { count } : ${bodyExpression};
       response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
     }).listen(3001, '0.0.0.0');`,
  ]);
  return () => run('docker', ['rm', '--force', name]);
}

/** Waits until the stand-in is what answers under /v1, without the checks asking it anything. */
async function standInAnswers() {
  await until('the stand-in for the API', async () => {
    const answer = await request(running, { path: '/v1/count' }).catch(() => undefined);
    return answer?.status === 200 && answer.text.startsWith('{"count":');
  });
}
const timesAsked = async () => (await request(running, { path: '/v1/count' })).json.count;

before(async () => {
  dns = await startNameServer();
  running = await bringUp(arrangement);
  for (const name of [`app.${SITE_NAME}`, SITE_NAME, `www.${SITE_NAME}`]) {
    dns.records.A[name] = [running.webAddress];
  }
  await until('the API to have purged', async () => (await check()).lines.purge === 'ok', 60);
});

after(async () => {
  takeDown(arrangement);
  await dns?.stop();
});

describe('the monitoring checks', () => {
  it('all pass when the service is well, and say nothing about where it is', async () => {
    const result = await check();
    assert.deepEqual(result.lines, allOk, result.output);
    assert.equal(result.status, 0);
    assert.ok(!result.output.includes(running.webAddress));
    assert.ok(!result.output.includes(SITE_NAME));
  });

  it('refuse to run without the two things they are told, and name neither value', async () => {
    const none = await check({}, { DOMAIN: '', SERVER_ADDRESS: '' });
    assert.equal(none.status, 2);
    const wrong = await check({}, { SERVER_ADDRESS: 'planted.example.com' });
    assert.equal(wrong.status, 2);
    assert.ok(!wrong.output.includes('planted.example.com'));
  });

  it('fail on the certificate when it is within seven days of expiring', async () => {
    // The web server's own certificates here last twelve hours, so with the
    // limit the workflow uses, this is a certificate about to expire.
    const result = await check({ 'minimum-certificate-days': null });
    assert.equal(result.status, 1);
    assert.deepEqual(result.lines, {
      ...allOk,
      certificate: 'the member app: the certificate expires in 0 days, not more than 7',
    });
  });

  it('fail on the certificate when this machine does not trust it', async () => {
    const result = await check({}, { NODE_EXTRA_CA_CERTS: '' });
    assert.equal(result.status, 1);
    assert.equal(
      result.lines.certificate,
      'the member app: no answer with a certificate this machine trusts',
    );
    assert.equal(result.lines.ready, 'no answer over HTTPS');
    // What needs no certificate still passes.
    assert.equal(result.lines.redirect, 'ok');
    assert.equal(result.lines.names, 'ok');
  });

  it('fail on the names when one points somewhere else, at two places, or has an IPv6 address', async () => {
    const site = dns.records.A[SITE_NAME];
    try {
      dns.records.A[SITE_NAME] = ['192.0.2.7'];
      assert.deepEqual((await check()).lines, {
        ...allOk,
        names: "the public site: the name does not point at the server's address alone",
      });
      dns.records.A[SITE_NAME] = [running.webAddress, '192.0.2.7'];
      assert.equal(
        (await check()).lines.names,
        "the public site: the name does not point at the server's address alone",
      );
      dns.records.A[SITE_NAME] = [];
      assert.equal((await check()).lines.names, 'the public site: the name has no address');
      dns.records.A[SITE_NAME] = site;
      dns.records.AAAA[`www.${SITE_NAME}`] = ['2001:db8:0:0:0:0:0:1'];
      const result = await check();
      assert.equal(result.status, 1);
      assert.equal(result.lines.names, 'the www name: the name has an IPv6 address');
    } finally {
      dns.records.A[SITE_NAME] = site;
      dns.records.AAAA = {};
    }
    assert.deepEqual((await check()).lines, allOk);
  });

  it('fail on the ports when another port answers, or the operator cannot log in', async () => {
    // Without the option the tests use, port 22 is expected, and nothing listens there.
    assert.equal((await check({ 'expect-open': null })).lines.ports, 'port 22 does not answer');

    // Something starts listening on the API's port at the server's address.
    const name = `${arrangement.project}-listener`;
    must('docker', [
      'run',
      '--detach',
      '--name',
      name,
      '--network',
      `container:${containerOf(arrangement, 'web')}`,
      '--label',
      `com.docker.compose.project=${arrangement.project}`,
      '--log-driver',
      'none',
      `${API_REPOSITORY}@${currentPair(arrangement).api}`,
      'node',
      '--eval',
      "require('node:net').createServer((socket) => socket.end()).listen(3001, '0.0.0.0')",
    ]);
    try {
      await until('the listener', async () => (await check()).lines.ports !== 'ok', 20);
      const result = await check();
      assert.equal(result.status, 1);
      assert.deepEqual(result.lines, { ...allOk, ports: 'port 3001 answers and must not' });
    } finally {
      run('docker', ['rm', '--force', name]);
    }
    assert.deepEqual((await check()).lines, allOk);
  });

  it('fail on readiness, and on the purge, when the API is stopped, and pass again when it is back', async () => {
    assert.equal(compose(arrangement, ['stop', 'api']).status, 0);
    try {
      const result = await check();
      assert.equal(result.status, 1);
      // The web server answers for it, after holding the request, with its own error.
      assert.equal(result.lines.ready, 'answered with status 502');
      assert.equal(result.lines.purge, 'readiness could not be read');
      // Everything that does not need the API is still judged on its own.
      assert.equal(result.lines.certificate, 'ok');
      assert.equal(result.lines.ports, 'ok');
    } finally {
      assert.equal(compose(arrangement, ['up', '--detach', '--wait', 'api']).status, 0);
    }
    await until('the checks to pass again', async () => (await check()).status === 0, 60);
  });

  it('fail on the purge when none has succeeded, after asking a second time, or the last is more than 26 hours old', async () => {
    assert.equal(compose(arrangement, ['stop', 'api']).status, 0);
    let remove = () => {};
    try {
      // An API that never purges.
      remove = standInForTheApi(`{ status: 'ready' }`);
      await standInAnswers();
      let result = await check();
      assert.equal(result.status, 1);
      assert.deepEqual(result.lines, {
        ...allOk,
        purge: 'no purge has succeeded since the API started',
      });
      // Asked once for `ready`, and twice for `purge` before it counted.
      assert.equal(await timesAsked(), 3);
      remove();

      // One that has not purged when first asked about it and has when asked
      // again, as the real one is in its first seconds: not a fault.
      remove = standInForTheApi(
        `count === 2 ? { status: 'ready' } : { status: 'ready', lastPurgeAt: new Date().toISOString() }`,
      );
      await standInAnswers();
      result = await check();
      assert.deepEqual(result.lines, allOk, result.output);
      assert.equal(await timesAsked(), 3);
      remove();

      // One whose last purge is 27 hours old, and one whose is 25.
      const hoursAgo = (hours) =>
        `{ status: 'ready', lastPurgeAt: new Date(Date.now() - ${hours} * 3600 * 1000).toISOString() }`;
      remove = standInForTheApi(hoursAgo(27));
      await standInAnswers();
      result = await check();
      assert.equal(result.status, 1);
      assert.equal(result.lines.purge, 'the last purge was 27 hours ago, more than 26');
      remove();
      remove = standInForTheApi(hoursAgo(25));
      await standInAnswers();
      assert.deepEqual((await check()).lines, allOk);
    } finally {
      remove();
      assert.equal(compose(arrangement, ['up', '--detach', '--wait', 'api']).status, 0);
    }
    await until('the checks to pass again', async () => (await check()).status === 0, 60);
  });

  it('fail on the headers and on the redirect when the web server stops adding them', async () => {
    const first = currentPair(arrangement);
    // A web server that lets its pages be framed and serves over plain HTTP.
    const weakened = await publish(
      buildVariant(
        'pilot-test-variant/web-weakened:latest',
        [
          `FROM ${WEB_REPOSITORY}@${first.web}`,
          'USER root',
          `RUN sed -i -e '/X-Frame-Options/d' -e 's/^\\tskip_install_trust$/\\tskip_install_trust\\n\\tauto_https disable_redirects/' /etc/caddy/Caddyfile \\`,
          ' && ! grep -q X-Frame-Options /etc/caddy/Caddyfile && grep -q disable_redirects /etc/caddy/Caddyfile',
          'USER caddy',
          '',
        ].join('\n'),
      ),
      WEB_REPOSITORY,
    );
    const deployed = script(arrangement, 'deploy.sh', [first.api, weakened]);
    assert.equal(deployed.stdout, 'deploy: ok\n', readDeployLog(arrangement));
    try {
      await until('the weakened web server', async () => (await check()).lines.ready === 'ok', 30);
      const result = await check();
      assert.equal(result.status, 1);
      assert.equal(result.lines.headers, 'a page of the member app: x-frame-options is missing');
      assert.equal(result.lines.redirect, 'the member app: no answer over plain HTTP');
    } finally {
      const back = script(arrangement, 'redeploy', ['previous']);
      assert.equal(back.stdout, 'deploy: ok\n', readDeployLog(arrangement));
    }
    await until('the checks to pass again', async () => (await check()).status === 0, 60);
  });
});
