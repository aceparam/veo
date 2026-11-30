// Tests for the step that makes the member app's content security policy
// from its export (task 3.3 of deploy-invite-only-pilot), run by `pnpm test`.
// Each test writes a small made-up export into a temporary directory.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import {
  caddyHeaderLine,
  EXPECTED_INLINE_SCRIPT,
  hashSource,
  PolicyError,
  policyForExport,
  scriptsOf,
} from '../deploy/tools/content-security-policy.mjs';

const script = path.join(
  import.meta.dirname,
  '..',
  'deploy',
  'tools',
  'content-security-policy.mjs',
);

/** A page shaped like the ones Expo writes: scripts of its own, then the one inline script. */
const page = (inline = `<script id="_R_">${EXPECTED_INLINE_SCRIPT}</script>`, body = '') =>
  `<!DOCTYPE html><html lang="en"><head><meta charSet="utf-8"/><style id="expo-reset">body{margin:0}</style></head>` +
  `<body><div id="root" style="flex:1">${body}</div>` +
  `<script defer="" src="/_expo/static/js/web/entry-0123.js"></script>${inline}</body></html>`;

const directories = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function exportWith(pages) {
  const directory = mkdtempSync(path.join(tmpdir(), 'policy-test-'));
  directories.push(directory);
  for (const [name, html] of Object.entries(pages)) {
    mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    writeFileSync(path.join(directory, name), html);
  }
  return directory;
}

const failure = (directory) => {
  try {
    policyForExport(directory);
  } catch (error) {
    assert.ok(error instanceof PolicyError, String(error));
    return error.message;
  }
  return assert.fail('The policy was made, and should not have been.');
};

describe('the policy made from an export', () => {
  it('is exactly the policy of design decision 4, with the hash of the one inline script', () => {
    const directory = exportWith({
      'index.html': page(),
      'account.html': page(),
      '+not-found.html': page(),
    });
    const hash = createHash('sha256').update(EXPECTED_INLINE_SCRIPT).digest('base64');

    assert.equal(
      policyForExport(directory),
      `default-src 'self'; script-src 'self' 'sha256-${hash}'; style-src 'self' 'unsafe-inline'; ` +
        "img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; " +
        "base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    );
  });

  it('never allows evaluating text as script, or inline script in general', () => {
    const policy = policyForExport(exportWith({ 'index.html': page() }));
    const scriptSources = /script-src ([^;]*)/.exec(policy)?.[1] ?? '';
    assert.doesNotMatch(scriptSources, /unsafe-eval|unsafe-inline|unsafe-hashes|\*|https?:|data:/);
  });

  it('names no hash when no page has an inline script', () => {
    const policy = policyForExport(exportWith({ 'index.html': page('') }));
    assert.match(policy, /script-src 'self'; /);
  });

  it('reads pages in directories under the export', () => {
    const directory = exportWith({
      'index.html': page(),
      'help/index.html': page('<script>other()</script>'),
    });
    assert.match(
      failure(directory),
      /help\/index\.html: an inline script that is not the expected one: other\(\)/,
    );
  });
});

describe('an export the policy would break, or that would break the policy', () => {
  it('fails when the inline script changed', () => {
    const changed = page(`<script id="_R_">${EXPECTED_INLINE_SCRIPT}window.extra=1;</script>`);
    const message = failure(exportWith({ 'index.html': page(), 'account.html': changed }));
    assert.match(message, /account\.html: an inline script that is not the expected one/);
    assert.match(message, /read the new one before changing the expected text/);
    assert.doesNotMatch(message, /index\.html/);
  });

  it('fails when the inline script differs only by a space', () => {
    assert.match(
      failure(exportWith({ 'index.html': page(`<script> ${EXPECTED_INLINE_SCRIPT}</script>`) })),
      /not the expected one/,
    );
  });

  it('fails when a page has a second inline script, whatever its type', () => {
    for (const second of [
      '<script>window.injected = true</script>',
      '<script type="module">import("/x.js")</script>',
      '<script type="application/json">{"a":1}</script>',
      '<SCRIPT>alert(1)</SCRIPT >',
    ]) {
      const html = page(`<script>${EXPECTED_INLINE_SCRIPT}</script>${second}`);
      assert.match(failure(exportWith({ 'index.html': html })), /not the expected one/, second);
    }
  });

  it('fails when a page loads a script from another origin', () => {
    for (const source of ['https://cdn.example.com/a.js', '//cdn.example.com/a.js', 'a.js']) {
      const html = page(`<script src="${source}"></script>`);
      assert.match(
        failure(exportWith({ 'index.html': html })),
        /from outside the app's own origin/,
        source,
      );
    }
  });

  it('fails when a page carries script in an attribute or an address', () => {
    assert.match(
      failure(exportWith({ 'index.html': page(undefined, '<button onclick="go()">Go</button>') })),
      /script in an attribute \(onclick\)/,
    );
    assert.match(
      failure(exportWith({ 'index.html': page(undefined, '<a href="javascript:go()">Go</a>') })),
      /"javascript:" address/,
    );
  });

  it('does not mistake words on a page for script', () => {
    const body = '<p>Set onclick = nothing, and javascript: is only a word here.</p>';
    assert.doesNotThrow(() => policyForExport(exportWith({ 'index.html': page(undefined, body) })));
  });

  it('fails when a script tag cannot be read to its end', () => {
    assert.match(
      failure(exportWith({ 'index.html': '<html><body><script>never closed</body></html>' })),
      /could not be read to its end/,
    );
  });

  it('fails when there is no page at all', () => {
    assert.match(failure(exportWith({ 'readme.txt': 'not a page' })), /There is no page/);
  });
});

describe('reading one page', () => {
  it('tells inline scripts from loaded ones', () => {
    const { inline, problems } = scriptsOf(page());
    assert.deepEqual(inline, [EXPECTED_INLINE_SCRIPT]);
    assert.deepEqual(problems, []);
  });

  it('writes a hash the way a policy does', () => {
    // The digest of the empty text, as any SHA-256 tool gives it.
    assert.equal(hashSource(''), 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=');
  });
});

describe('the command', () => {
  const run = (...args) => {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    return { status: result.status, output: result.stdout + result.stderr };
  };

  it('writes one header line for the web server', () => {
    const directory = exportWith({ 'index.html': page() });
    const output = path.join(directory, 'policy.caddy');

    const { status } = run(directory, output);

    assert.equal(status, 0);
    const lines = readFileSync(output, 'utf8')
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('#'));
    assert.deepEqual(lines, [`header Content-Security-Policy "${policyForExport(directory)}"`]);
  });

  it('fails the build, and writes nothing, when the inline script changed', () => {
    const directory = exportWith({ 'index.html': page('<script>somethingNew()</script>') });
    const output = path.join(directory, 'policy.caddy');

    const { status, output: said } = run(directory, output);

    assert.equal(status, 1, said);
    assert.match(said, /an inline script that is not the expected one: somethingNew\(\)/);
    assert.throws(() => readFileSync(output));
  });

  it('refuses a policy that could not be written as one header', () => {
    assert.throws(() => caddyHeaderLine('default-src "self"'), PolicyError);
    assert.throws(() => caddyHeaderLine("default-src 'self'\nheader X y"), PolicyError);
  });
});
