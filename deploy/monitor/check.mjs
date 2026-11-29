// The checks the monitoring workflow runs from outside, every 15 minutes
// (design decision 10; .github/workflows/monitor.yml).
//
//   DOMAIN=<the bare domain> SERVER_ADDRESS=<the server's reserved address> \
//     node deploy/monitor/check.mjs
//
// It needs Node and nothing else. Each check prints one line, "ok" or "FAIL"
// with a short reason, and the command ends with status 1 if any failed:
//
//   ready        the API says it is ready, which means it reaches its database
//   purge        the API last purged less than 26 hours ago. Right after a
//                start it has not purged yet, so a missing time is asked for
//                a second time after a pause before it counts.
//   certificate  each of the three names presents a certificate that this
//                machine trusts and that is more than seven days from expiry
//   names        each of the three names resolves to the server's address
//                and to nothing else, and has no IPv6 address
//   ports        from here, the web ports and the operator's login answer,
//                and none of the other ports tried does
//   redirect     plain HTTP is answered with a redirect to HTTPS
//   headers      the protections the web server adds are on the member app's
//                pages, on the API's answers and on the public site
//
// Every request goes to SERVER_ADDRESS, under the name it is for, so that
// what is tested is the server and not whatever a name happens to point at;
// `names` is the check of where the names point.
//
// WHAT IT PRINTS IS PUBLIC. The workflow copies the lines into an issue, and
// its log can be read by anyone. So no line ever holds the domain, the
// address, or anything the server sent: only which check, and which of a
// fixed set of reasons.
//
// The options below exist for the tests of this file, which run it against
// the arrangement on a developer's machine or in CI. The workflow passes
// none of them, and scripts/deploy-arrangement.test.mjs fails if it starts to.
//
//   --domain, --address              instead of the two variables
//   --dns-server <host:port>         ask this server where the names point
//   --expect-open <ports>            the ports that must answer (22,80,443)
//   --minimum-certificate-days <n>   instead of 7
//   --purge-pause-seconds <n>        instead of 30
//   --now <ISO time>                 the time to take as now
import { Resolver } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { pathToFileURL } from 'node:url';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const TIMEOUT = 10_000;

/** The purge runs every six hours. More than 26 hours without one is a fault. */
export const PURGE_LIMIT_HOURS = 26;
/** Certificates are renewed about a month before they expire. A week left means renewal is failing. */
export const MINIMUM_CERTIFICATE_DAYS = 7;
/** What must answer: the operator's login and the two web ports (design decision 7). */
export const EXPECTED_OPEN_PORTS = [22, 80, 443];
/**
 * What must not answer: the API's own port, Docker's, databases, mail, and
 * the ports things are commonly left listening on by mistake.
 */
export const PORTS_THAT_MUST_BE_CLOSED = [
  21, 23, 25, 53, 110, 143, 587, 2375, 2376, 3000, 3001, 3306, 5000, 5432, 6379, 8000, 8080, 8443,
  9000, 9090, 25060,
];

const names = (domain) => [
  ['the member app', `app.${domain}`],
  ['the public site', domain],
  ['the www name', `www.${domain}`],
];

/** One request to the server's address under a name. Never throws: resolves to `null` when there is no answer. */
function ask(address, name, { secure = true, path = '/', port } = {}) {
  return new Promise((resolve) => {
    const options = {
      host: address,
      port: port ?? (secure ? 443 : 80),
      path,
      method: 'GET',
      headers: { Host: name, 'User-Agent': 'monitoring-check/1.0', Accept: '*/*' },
      agent: false,
      timeout: TIMEOUT,
      ...(secure ? { servername: name } : {}),
    };
    const request = (secure ? https : http).request(options, (response) => {
      // Read now: once the answer has ended the connection is gone.
      const certificate = secure ? response.socket.getPeerCertificate() : undefined;
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size <= 64 * 1024) chunks.push(chunk);
      });
      response.on('end', () =>
        resolve({
          status: response.statusCode,
          headers: response.headers,
          text: Buffer.concat(chunks).toString('utf8'),
          certificate,
        }),
      );
      response.on('error', () => resolve(null));
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(null));
    request.end();
  });
}

/** Whether a TCP port answers a connection within a few seconds. */
function answers(address, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: address, port, timeout: 4000 });
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.on('connect', () => done(true));
    socket.on('timeout', () => done(false));
    socket.on('error', () => done(false));
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ok = () => ({ ok: true });
const fail = (reason) => ({ ok: false, reason });

async function readiness(settings) {
  const answer = await ask(settings.address, `app.${settings.domain}`, {
    path: '/v1/health/ready',
  });
  if (answer === null) return { answer: null, result: fail('no answer over HTTPS') };
  if (answer.status !== 200) {
    return { answer, result: fail(`answered with status ${answer.status}`) };
  }
  let body;
  try {
    body = JSON.parse(answer.text);
  } catch {
    return { answer, result: fail('the answer is not JSON') };
  }
  if (body.status !== 'ready') return { answer, result: fail('the answer does not say ready') };
  return { answer, body, result: ok() };
}

export async function checkReady(settings) {
  return (await readiness(settings)).result;
}

export async function checkPurge(settings) {
  let { body } = await readiness(settings);
  if (body === undefined) return fail('readiness could not be read');
  if (body.lastPurgeAt === undefined) {
    // The API has just started, or its first purge failed and is being
    // tried again. Ask once more before calling it a fault.
    await sleep(settings.purgePauseSeconds * 1000);
    ({ body } = await readiness(settings));
    if (body === undefined) return fail('readiness could not be read');
    if (body.lastPurgeAt === undefined) return fail('no purge has succeeded since the API started');
  }
  const last = Date.parse(body.lastPurgeAt);
  if (Number.isNaN(last)) return fail('the time of the last purge is not a time');
  const hours = (settings.now() - last) / HOUR;
  if (hours > PURGE_LIMIT_HOURS) {
    return fail(
      `the last purge was ${Math.floor(hours)} hours ago, more than ${PURGE_LIMIT_HOURS}`,
    );
  }
  return ok();
}

export async function checkCertificate(settings) {
  for (const [what, name] of names(settings.domain)) {
    // `https` refuses a certificate this machine does not trust, one for
    // another name and one that has expired, so an answer means none of those.
    const answer = await ask(settings.address, name);
    if (answer === null) return fail(`${what}: no answer with a certificate this machine trusts`);
    const expires = Date.parse(answer.certificate?.valid_to ?? '');
    if (Number.isNaN(expires)) return fail(`${what}: the certificate has no end date`);
    const days = (expires - settings.now()) / DAY;
    if (days <= settings.minimumCertificateDays) {
      return fail(
        `${what}: the certificate expires in ${Math.max(0, Math.floor(days))} days, not more than ${settings.minimumCertificateDays}`,
      );
    }
  }
  return ok();
}

export async function checkNames(settings) {
  const resolver = new Resolver({ timeout: 5000, tries: 2 });
  if (settings.dnsServer !== undefined) resolver.setServers([settings.dnsServer]);
  const found = async (lookup) => {
    try {
      return await lookup();
    } catch (error) {
      if (error.code === 'ENODATA' || error.code === 'ENOTFOUND') return [];
      return null;
    }
  };
  for (const [what, name] of names(settings.domain)) {
    const addresses = await found(() => resolver.resolve4(name));
    if (addresses === null) return fail(`${what}: the name could not be looked up`);
    if (addresses.length === 0) return fail(`${what}: the name has no address`);
    if (addresses.length !== 1 || addresses[0] !== settings.address) {
      return fail(`${what}: the name does not point at the server's address alone`);
    }
    const later = await found(() => resolver.resolve6(name));
    if (later === null) return fail(`${what}: the name could not be looked up for IPv6`);
    // The server has IPv6 off, and with it callers could not be told apart (design decision 3).
    if (later.length > 0) return fail(`${what}: the name has an IPv6 address`);
  }
  return ok();
}

export async function checkPorts(settings) {
  for (const port of settings.expectOpen) {
    if (!(await answers(settings.address, port))) return fail(`port ${port} does not answer`);
  }
  const closed = PORTS_THAT_MUST_BE_CLOSED.filter((port) => !settings.expectOpen.includes(port));
  const open = [];
  // A few at a time: enough to be quick, too few to look like an attack.
  for (let index = 0; index < closed.length; index += 6) {
    const batch = closed.slice(index, index + 6);
    const results = await Promise.all(batch.map((port) => answers(settings.address, port)));
    batch.forEach((port, at) => results[at] && open.push(port));
  }
  if (open.length > 0) return fail(`port ${open.join(', ')} answers and must not`);
  return ok();
}

export async function checkRedirect(settings) {
  for (const [what, name] of names(settings.domain)) {
    const answer = await ask(settings.address, name, { secure: false });
    if (answer === null) return fail(`${what}: no answer over plain HTTP`);
    const { location } = answer.headers;
    if (answer.status < 300 || answer.status > 399 || !location?.startsWith('https://')) {
      return fail(`${what}: plain HTTP is not redirected to HTTPS`);
    }
    if (answer.text !== '' || answer.headers['set-cookie'] !== undefined) {
      return fail(`${what}: something is sent over plain HTTP besides the redirect`);
    }
  }
  return ok();
}

/** What each header must be, as a test of its value. */
const everywhere = {
  'strict-transport-security': (value) => Number(/^max-age=(\d+)$/.exec(value)?.[1] ?? 0) >= 86400,
  'x-content-type-options': (value) => value === 'nosniff',
  'x-robots-tag': (value) => /noindex/.test(value) && /nofollow/.test(value),
};
const policyHas = (value, directive) => value.split(';').some((part) => part.trim() === directive);
const onMemberPages = {
  ...everywhere,
  'content-security-policy': (value) =>
    policyHas(value, "default-src 'self'") &&
    policyHas(value, "frame-ancestors 'none'") &&
    policyHas(value, "object-src 'none'") &&
    /(^|;)\s*script-src 'self' 'sha256-[A-Za-z0-9+/]{43}='\s*(;|$)/.test(value) &&
    !/unsafe-eval/.test(value),
  'x-frame-options': (value) => value === 'DENY',
  'referrer-policy': (value) => value === 'no-referrer',
  'permissions-policy': (value) =>
    ['camera=()', 'microphone=()', 'geolocation=()', 'payment=()'].every((part) =>
      value.includes(part),
    ),
  'cross-origin-opener-policy': (value) => value === 'same-origin',
  'cross-origin-resource-policy': (value) => value === 'same-origin',
};
const onTheSite = {
  ...everywhere,
  'content-security-policy': (value) => policyHas(value, "frame-ancestors 'none'"),
};

export async function checkHeaders(settings) {
  const member = `app.${settings.domain}`;
  for (const [what, name, path, wanted] of [
    ['a page of the member app', member, '/', onMemberPages],
    ["the member app's not-found page", member, '/no-such-screen', onMemberPages],
    ['an answer of the API', member, '/v1/health', everywhere],
    ['a page of the public site', settings.domain, '/', onTheSite],
  ]) {
    const answer = await ask(settings.address, name, { path });
    if (answer === null) return fail(`${what}: no answer`);
    for (const [header, isRight] of Object.entries(wanted)) {
      const value = answer.headers[header];
      if (value === undefined) return fail(`${what}: ${header} is missing`);
      // A header sent twice arrives as a list or joined by commas: not right either way.
      if (typeof value !== 'string' || !isRight(value)) {
        return fail(`${what}: ${header} is not what it must be`);
      }
    }
  }
  return ok();
}

export const checks = [
  ['ready', checkReady],
  ['purge', checkPurge],
  ['certificate', checkCertificate],
  ['names', checkNames],
  ['ports', checkPorts],
  ['redirect', checkRedirect],
  ['headers', checkHeaders],
];

class UsageError extends Error {}

/** The settings from the two variables and, for the tests, the options. */
export function readSettings(args, environment) {
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    if (!name.startsWith('--') || args[index + 1] === undefined) {
      throw new UsageError('Every option has a value.');
    }
    options[name.slice(2)] = args[index + 1];
  }
  const known = [
    'domain',
    'address',
    'dns-server',
    'expect-open',
    'minimum-certificate-days',
    'purge-pause-seconds',
    'now',
  ];
  for (const name of Object.keys(options)) {
    if (!known.includes(name)) throw new UsageError('An option is not known.');
  }
  const domain = (options.domain ?? environment.DOMAIN ?? '').trim();
  const address = (options.address ?? environment.SERVER_ADDRESS ?? '').trim();
  if (!/^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/.test(domain)) {
    throw new UsageError('DOMAIN is not set to a bare domain.');
  }
  if (net.isIPv4(address) === false) {
    throw new UsageError('SERVER_ADDRESS is not set to an IPv4 address.');
  }
  const fixedNow = options.now === undefined ? undefined : Date.parse(options.now);
  if (Number.isNaN(fixedNow)) throw new UsageError('--now is not a time.');
  const number = (name, fallback) => {
    const value = options[name] === undefined ? fallback : Number(options[name]);
    if (!Number.isFinite(value) || value < 0) throw new UsageError(`--${name} is not a number.`);
    return value;
  };
  return {
    domain,
    address,
    dnsServer: options['dns-server'],
    expectOpen:
      options['expect-open'] === undefined
        ? EXPECTED_OPEN_PORTS
        : options['expect-open'].split(',').filter(Boolean).map(Number),
    minimumCertificateDays: number('minimum-certificate-days', MINIMUM_CERTIFICATE_DAYS),
    purgePauseSeconds: number('purge-pause-seconds', 30),
    now: () => fixedNow ?? Date.now(),
  };
}

async function main() {
  let settings;
  try {
    settings = readSettings(process.argv.slice(2), process.env);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(error.message);
    return 2;
  }
  let failed = 0;
  for (const [name, check] of checks) {
    let result;
    try {
      result = await check(settings);
    } catch {
      // What went wrong is not printed: it could name the server.
      result = fail('the check itself could not run');
    }
    if (result.ok) {
      console.log(`ok    ${name}`);
    } else {
      failed += 1;
      console.log(`FAIL  ${name}: ${result.reason}`);
    }
  }
  return failed === 0 ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = await main();
}
