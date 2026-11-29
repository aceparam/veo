// A stand-in for the email delivery service, for the checks on every change
// and for a run on a developer's machine (deploy/compose.ci.yaml). It is
// never part of an image and never on the server.
//
// The API cannot be pointed at it: the API sends to https://api.resend.com
// and nothing can change that (design decision 6). In the checks' own network,
// and nowhere else, that name resolves to this container, and this server
// holds a certificate for the name from an authority made for the run, which
// the API there is told to trust in addition to the public ones.
//
// On port 443, over HTTPS, it is the delivery service:
//
//   POST /emails   keeps the message and answers as the service does
//
// On port 8025, over plain HTTP, it is the checks' window into it. That port
// is not published; the checks reach it at the container's own address.
//
//   GET  /messages   every message accepted so far, oldest first
//   GET  /requests   every request to port 443 so far: method, path, and the
//                    headers that say how the API sent it
//   POST /behaviour  {"mode":"accept"|"refuse"|"quota"|"slow","delayMs":n}
//                    how to answer from now on: accept (the start), refuse
//                    with 403, refuse with 429, or accept after a delay
//
// What it is sent is kept in memory only, and nothing about a message is
// printed, so that the checks can search everything stored on the machine
// for an address and find it only where the arrangement itself put it.
import { readFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';

const messages = [];
const requests = [];
let behaviour = { mode: 'accept', delayMs: 0 };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function bodyOf(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => resolve(body));
    request.on('error', reject);
  });
}

function answer(response, status, value) {
  const body = JSON.stringify(value);
  response
    .writeHead(status, {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      // A connection for each request. A check that asks again a while later
      // would otherwise find the one it kept already closed by this end.
      Connection: 'close',
    })
    .end(body);
}

const service = createHttpsServer(
  { cert: readFileSync('/ci/email.crt'), key: readFileSync('/ci/email.key') },
  (request, response) => {
    void (async () => {
      const text = await bodyOf(request);
      requests.push({
        method: request.method,
        path: request.url,
        host: request.headers.host,
        userAgent: request.headers['user-agent'],
        contentType: request.headers['content-type'],
        // Whether a credential came, never the credential.
        authorized: /^Bearer \S+$/.test(request.headers.authorization ?? ''),
        at: new Date().toISOString(),
      });
      if (request.method !== 'POST' || request.url !== '/emails') {
        answer(response, 404, { name: 'not_found' });
        return;
      }
      const { mode, delayMs } = behaviour;
      if (mode === 'refuse') {
        answer(response, 403, { name: 'validation_error' });
        return;
      }
      if (mode === 'quota') {
        answer(response, 429, { name: 'daily_quota_exceeded' });
        return;
      }
      if (mode === 'slow') await sleep(delayMs);
      let message;
      try {
        message = JSON.parse(text);
      } catch {
        answer(response, 422, { name: 'validation_error' });
        return;
      }
      messages.push({ ...message, receivedAt: new Date().toISOString() });
      answer(response, 200, { id: `stub-${messages.length}` });
    })().catch(() => response.destroy());
  },
);

const window = createHttpServer((request, response) => {
  void (async () => {
    if (request.method === 'GET' && request.url === '/messages') {
      answer(response, 200, messages);
    } else if (request.method === 'GET' && request.url === '/requests') {
      answer(response, 200, requests);
    } else if (request.method === 'POST' && request.url === '/behaviour') {
      const wanted = JSON.parse(await bodyOf(request));
      if (!['accept', 'refuse', 'quota', 'slow'].includes(wanted.mode)) {
        answer(response, 400, { problem: 'unknown mode' });
        return;
      }
      behaviour = { mode: wanted.mode, delayMs: Number(wanted.delayMs ?? 0) };
      answer(response, 200, behaviour);
    } else {
      answer(response, 404, {});
    }
  })().catch(() => response.destroy());
});

service.listen(443, '0.0.0.0');
window.listen(8025, '0.0.0.0', () => console.log('The email stub is listening.'));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));
