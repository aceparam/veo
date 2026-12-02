// Tests that hold deploy/Caddyfile to the rules that can be read from its
// text (tasks 3.2 and 3.3 of deploy-invite-only-pilot), run by `pnpm test`.
// How the server behaves with this file is proved against the running image
// by deploy/test; these tests are the ones that fail first, and say why,
// when somebody edits the file in a way the design forbids.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { CALLER_ADDRESS_HEADER } from '../deploy/tools/settings.mjs';

const root = path.join(import.meta.dirname, '..');
const caddyfile = readFileSync(path.join(root, 'deploy', 'Caddyfile'), 'utf8');

/** The file without its comments, one trimmed line each. */
const lines = caddyfile
  .split('\n')
  .map((line) => line.replace(/(^|\s)#.*$/, '').trim())
  .filter((line) => line !== '');
const has = (line) => lines.includes(line);

describe("the caller's network address", () => {
  it('is set in one dedicated header, from the connection, without the port', () => {
    const setting = lines.filter(
      (line) => line.startsWith('header_up') && !line.startsWith('header_up -'),
    );
    assert.deepEqual(setting, [`header_up ${CALLER_ADDRESS_HEADER} {remote_host}`]);
  });

  it('is never taken from anything the caller sent', () => {
    for (const forbidden of [
      'trusted_proxies',
      'client_ip',
      'remote_port',
      '{remote}',
      'X-Forwarded-For}',
      'header.X-',
    ]) {
      assert.ok(
        // Except where the log is told to remove a field of that name.
        !lines.some((line) => line.includes(forbidden) && !/^[a-z_]+ delete$/.test(line)),
        `"${forbidden}" appears in the file`,
      );
    }
  });

  it('is not passed on under the other names an address travels by', () => {
    for (const name of ['X-Forwarded-For', 'X-Real-IP', 'Forwarded']) {
      assert.ok(has(`header_up -${name}`), name);
    }
  });
});

describe('what the web server writes down', () => {
  it('has no access log: the only log is the one in the global options', () => {
    const logs = lines.filter((line) => /^log(\s|$)/.test(line));
    assert.deepEqual(logs, ['log default {']);
  });

  it('leaves out every logger that speaks about a single request or connection', () => {
    const exclude = lines.find((line) => line.startsWith('exclude ')) ?? '';
    for (const logger of [
      'http.log',
      'http.handlers',
      // The file matcher reports a failed look for a file with the address asked for.
      'http.matchers',
      'http.stdlib',
      'tls.handshake',
    ]) {
      assert.ok(exclude.split(/\s+/).includes(logger), `${logger} is not excluded`);
    }
    assert.ok(!lines.some((line) => line.startsWith('include ')));
  });

  it("removes the fields a caller's details travel in from every line, whichever logger wrote it", () => {
    // The part of Caddy that obtains certificates writes a caller's address
    // and user agent under loggers that cannot be left out.
    assert.ok(has('format filter {'));
    assert.ok(has('wrap json'));
    assert.ok(!has('format json'), 'a second format would replace the filter');
    for (const field of [
      'remote',
      'remote_addr',
      'remote_ip',
      'remote_port',
      'client_ip',
      'user_agent',
      'uri',
      'request',
    ]) {
      assert.ok(has(`${field} delete`), `the field "${field}" is not removed`);
    }
  });

  it('never records credentials, and never logs at the debug level', () => {
    assert.ok(!caddyfile.replace(/#.*$/gm, '').includes('log_credentials'));
    assert.ok(has('level INFO'));
    assert.ok(!lines.some((line) => /^debug$|level\s+DEBUG/i.test(line)));
  });
});

describe('how it serves', () => {
  it('takes its three names from the one DOMAIN setting', () => {
    assert.ok(has('app.{$DOMAIN} {'));
    assert.ok(has('{$DOMAIN} {'));
    assert.ok(has('www.{$DOMAIN} {'));
    // No name, and no address of a real server, is written in the file.
    assert.doesNotMatch(lines.join('\n'), /\b[a-z0-9-]+\.(com|net|org|in|io|app|dev)\b/);
  });

  it('speaks HTTP/1.1 and HTTP/2 only', () => {
    assert.ok(has('protocols h1 h2'));
  });

  it('cannot be reconfigured while it runs', () => {
    assert.ok(has('admin off'));
  });

  it('holds a request for eight seconds while the API restarts', () => {
    assert.ok(has('lb_try_duration 8s'));
  });

  it('compresses with zstd and gzip', () => {
    assert.ok(has('encode zstd gzip'));
  });

  it('never tells a crawler to stay away from a page it must read the header on', () => {
    assert.doesNotMatch(lines.join('\n'), /robots\.txt|Disallow/i);
  });
});

describe("a profile's address (add-member-profiles, decision 11)", () => {
  it('is answered with the one page of the export that holds no profile, for every id, and the list with its page', () => {
    for (const line of [
      '@profile_page path_regexp ^/members/[^/.]+$',
      'handle @profile_page {',
      'rewrite * "/members/[id].html"',
      '@members_list path /members /members/',
      'handle @members_list {',
      'rewrite * /members/index.html',
    ]) {
      assert.ok(has(line), line);
    }
    // In the member app's block, before the export, and nowhere else.
    const member = caddyfile.indexOf('app.{$DOMAIN} {');
    const site = caddyfile.indexOf('\n{$DOMAIN} {');
    const at = caddyfile.indexOf('@profile_page path_regexp');
    assert.ok(
      member < at && at < caddyfile.indexOf('import static_export /srv/member') && at < site,
    );
    assert.equal(
      caddyfile.match(/\/members/g)?.length,
      caddyfile.slice(member, site).match(/\/members/g)?.length,
    );
    // Checked with the server each time, like every other page.
    const blocks = caddyfile.slice(at, caddyfile.indexOf('import static_export /srv/member'));
    assert.equal(blocks.match(/header Cache-Control "no-cache"/g)?.length, 2);
    // Nothing of the request goes into the page or a header.
    assert.doesNotMatch(blocks.replace(/#.*$/gm, ''), /\{(path|uri|query|re\.|http\.)/);
  });
});

describe('the response headers', () => {
  const block = (name) => {
    const start = lines.indexOf(`(${name}) {`);
    assert.notEqual(start, -1, `the snippet ${name} is missing`);
    let depth = 0;
    const body = [];
    for (const line of lines.slice(start)) {
      if (line.endsWith('{')) depth += 1;
      if (line === '}') depth -= 1;
      body.push(line);
      if (depth === 0) break;
    }
    return body;
  };

  it('tell every browser to use HTTPS only, for a period that is a setting and starts at one day', () => {
    assert.ok(
      block('headers_everywhere').includes(
        'Strict-Transport-Security "max-age={$HSTS_MAX_AGE:86400}"',
      ),
    );
    assert.doesNotMatch(caddyfile, /preload/);
  });

  it('are the ones design decision 4 lists', () => {
    assert.deepEqual(block('headers_everywhere').slice(2, -2), [
      'Strict-Transport-Security "max-age={$HSTS_MAX_AGE:86400}"',
      'X-Content-Type-Options "nosniff"',
      'X-Robots-Tag "noindex, nofollow"',
    ]);
    assert.deepEqual(block('headers_member_app').slice(2, -3), [
      'X-Frame-Options "DENY"',
      'Referrer-Policy "no-referrer"',
      'Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()"',
      'Cross-Origin-Opener-Policy "same-origin"',
      'Cross-Origin-Resource-Policy "same-origin"',
    ]);
    assert.ok(block('headers_member_app').includes('import member-content-security-policy.caddy'));
    assert.ok(
      block('headers_public_site').includes(
        "header Content-Security-Policy \"frame-ancestors 'none'; object-src 'none'; base-uri 'self'\"",
      ),
    );
  });

  it("are set when the request arrives, so that the server's own errors carry them", () => {
    // A removal, `defer` or `>` in a header block delays the whole block
    // until an answer is written, which never happens for Caddy's own errors.
    for (const name of ['headers_everywhere', 'headers_member_app', 'headers_public_site']) {
      for (const line of block(name)) {
        assert.ok(
          !/^(defer|-|>|\?)/.test(line) && !/^header\s+(-|>|\?)/.test(line),
          `${name}: ${line}`,
        );
      }
    }
  });

  it('never allow evaluating text as script', () => {
    assert.doesNotMatch(caddyfile, /unsafe-eval/);
  });
});
