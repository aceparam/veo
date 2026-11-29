// Tests for the deployment's settings and for the checks on a finished export
// (task 3.4 of deploy-invite-only-pilot), run by `pnpm test`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import {
  developmentAddressesIn,
  ExportError,
  requireEveryPageNotIndexable,
  requireNoDevelopmentAddress,
  requireNoRobotsFile,
} from '../deploy/tools/check-export.mjs';
import {
  apiVariables,
  imageBuildArguments,
  memberBuildVariables,
  readSettings,
  SETTING_NAMES,
  SettingsError,
} from '../deploy/tools/settings.mjs';

const root = path.join(import.meta.dirname, '..');
const script = path.join(root, 'deploy', 'tools', 'settings.mjs');
const exampleFile = path.join(root, 'deploy', 'settings.example.env');

const valid = { DOMAIN: 'example.com', CONTACT_EMAIL: 'help@example.com', CONTACT_REPLY_DAYS: '3' };

const problemsOf = (environment) => {
  try {
    readSettings(environment);
  } catch (error) {
    assert.ok(error instanceof SettingsError, String(error));
    return error.message;
  }
  return assert.fail('The settings were accepted, and should not have been.');
};

describe('the deployment settings', () => {
  it('derive every address from the one domain', () => {
    const settings = readSettings(valid);
    assert.equal(settings.memberOrigin, 'https://app.example.com');
    assert.equal(settings.siteOrigin, 'https://example.com');
    assert.equal(settings.hstsMaxAge, 86400);
  });

  it('give the member app and the API the same contact details and the same origin', () => {
    const settings = readSettings({
      ...valid,
      CONTACT_EMAIL: 'pilot@example.com',
      CONTACT_REPLY_DAYS: '5',
    });
    const member = memberBuildVariables(settings);
    const api = apiVariables(settings);

    assert.equal(member.EXPO_PUBLIC_CONTACT_EMAIL, 'pilot@example.com');
    assert.equal(api.CONTACT_EMAIL, member.EXPO_PUBLIC_CONTACT_EMAIL);
    assert.equal(api.CONTACT_REPLY_DAYS, member.EXPO_PUBLIC_CONTACT_REPLY_DAYS);
    // One origin: the app calls the API where it is served itself.
    assert.equal(member.EXPO_PUBLIC_API_BASE_URL, api.MEMBER_APP_ORIGIN);
    assert.equal(api.MEMBER_APP_URL, api.MEMBER_APP_ORIGIN);
  });

  it('let the member app alone call the API from a browser, not the public site', () => {
    assert.equal(apiVariables(readSettings(valid)).CORS_ALLOWED_ORIGINS, 'https://app.example.com');
  });

  it('build the member app with the variables it has always read, and no new one', () => {
    const environmentSource = readFileSync(
      path.join(root, 'apps', 'member', 'src', 'shell', 'environment.ts'),
      'utf8',
    );
    const read = new Set(environmentSource.match(/EXPO_PUBLIC_[A-Z_]+/g));
    assert.deepEqual(
      Object.keys(memberBuildVariables(readSettings(valid))).sort(),
      [...read].sort(),
    );
  });

  it('accept a ".localhost" domain, which is what CI serves on', () => {
    assert.equal(
      readSettings({ ...valid, DOMAIN: 'localhost' }).memberOrigin,
      'https://app.localhost',
    );
    assert.equal(
      readSettings({ ...valid, DOMAIN: 'pilot.localhost' }).siteOrigin,
      'https://pilot.localhost',
    );
  });

  it('name each setting that is missing', () => {
    const message = problemsOf({});
    for (const name of ['DOMAIN', 'CONTACT_EMAIL', 'CONTACT_REPLY_DAYS']) {
      assert.match(message, new RegExp(`- ${name} is not set`));
    }
    assert.match(problemsOf({ ...valid, DOMAIN: '   ' }), /- DOMAIN is not set/);
  });

  it('refuse a domain that is not a bare domain', () => {
    for (const domain of [
      'https://example.com',
      'example.com/',
      'example.com:443',
      'Example.com',
      'example.com.',
      'exa mple.com',
      '-example.com',
      'app.example.com',
      'www.example.com',
    ]) {
      assert.match(problemsOf({ ...valid, DOMAIN: domain }), /- DOMAIN must be/, domain);
    }
  });

  it('refuse contact details the app or the API would refuse', () => {
    assert.match(
      problemsOf({ ...valid, CONTACT_EMAIL: 'help' }),
      /CONTACT_EMAIL must be an email address/,
    );
    assert.match(problemsOf({ ...valid, CONTACT_EMAIL: 'a b@example.com' }), /CONTACT_EMAIL/);
    for (const days of ['0', '100', '2.5', 'two', '-1']) {
      assert.match(
        problemsOf({ ...valid, CONTACT_REPLY_DAYS: days }),
        /CONTACT_REPLY_DAYS must be/,
        days,
      );
    }
  });

  it('refuse an HTTPS-only period that is not a number of seconds', () => {
    for (const age of ['one day', '-1', '1.5', '63072001', '86400; includeSubDomains']) {
      assert.match(problemsOf({ ...valid, HSTS_MAX_AGE: age }), /HSTS_MAX_AGE must be/, age);
    }
    assert.equal(readSettings({ ...valid, HSTS_MAX_AGE: '31536000' }).hstsMaxAge, 31536000);
  });

  it('never repeat a value in what they say is wrong', () => {
    const message = problemsOf({
      DOMAIN: 'Secret-Domain.example',
      CONTACT_EMAIL: 'not an address',
      CONTACT_REPLY_DAYS: '500',
    });
    assert.doesNotMatch(message, /Secret-Domain|not an address|500/);
  });

  it('are all shown, with example values only, in the example file', () => {
    const example = readFileSync(exampleFile, 'utf8');
    for (const name of SETTING_NAMES) assert.match(example, new RegExp(`^${name}=`, 'm'), name);
    const named = [...example.matchAll(/^([A-Z_]+)=/gm)].map(([, name]) => name);
    assert.deepEqual(named.sort(), [...SETTING_NAMES].sort());
    assert.match(example, /^DOMAIN=example\.com$/m);
    assert.match(example, /^CONTACT_EMAIL=\S+@example\.com$/m);
  });
});

describe('the settings command', () => {
  const run = (args, env = {}) => {
    const result = spawnSync(process.execPath, [script, ...args], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, ...env },
    });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };

  it('prints the settings file as build arguments for both images', () => {
    const { status, stdout } = run(['build-args', exampleFile]);
    assert.equal(status, 0);
    assert.deepEqual(stdout.trim().split('\n'), [
      '--build-arg=DOMAIN=example.com',
      '--build-arg=CONTACT_EMAIL=help@example.com',
      '--build-arg=CONTACT_REPLY_DAYS=3',
      '--build-arg=HSTS_MAX_AGE=86400',
    ]);
    assert.deepEqual(Object.keys(imageBuildArguments(readSettings(valid))), SETTING_NAMES);
  });

  it('prints what the API must be told, from the same file', () => {
    const { status, stdout } = run(['api-env', exampleFile]);
    assert.equal(status, 0);
    assert.deepEqual(stdout.trim().split('\n'), [
      'CORS_ALLOWED_ORIGINS=https://app.example.com',
      'MEMBER_APP_ORIGIN=https://app.example.com',
      'MEMBER_APP_URL=https://app.example.com',
      'CONTACT_EMAIL=help@example.com',
      'CONTACT_REPLY_DAYS=3',
      'TRUSTED_PROXY_HEADER=X-Caller-Address',
    ]);
  });

  it('reads the environment when it is given no file', () => {
    const { status, stdout } = run(['build-args'], { ...valid, DOMAIN: 'pilot.localhost' });
    assert.equal(status, 0);
    assert.match(stdout, /--build-arg=DOMAIN=pilot\.localhost/);
  });

  it('fails, naming the setting, when one is missing or the file cannot be read', () => {
    const missing = run(['build-args'], { DOMAIN: 'example.com' });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /CONTACT_EMAIL is not set/);
    assert.equal(missing.stdout, '');

    const noFile = run(['api-env', path.join(root, 'deploy', 'no-such-settings.env')]);
    assert.equal(noFile.status, 1);
    assert.match(noFile.stderr, /cannot be read/);
  });
});

describe('the checks on a finished export', () => {
  const directories = [];
  afterEach(() => {
    for (const directory of directories.splice(0))
      rmSync(directory, { recursive: true, force: true });
  });
  function exportWith(files) {
    const directory = mkdtempSync(path.join(tmpdir(), 'export-check-test-'));
    directories.push(directory);
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
      writeFileSync(path.join(directory, name), text);
    }
    return directory;
  }
  const noindex = '<html><head><meta name="robots" content="noindex, nofollow"/></head></html>';

  it('find the address of a development machine, wherever it is', () => {
    const directory = exportWith({
      'index.html': noindex,
      '_expo/static/js/web/entry-1.js': 'var api="http://localhost:3001";',
      '_expo/static/js/web/other-2.js':
        'fetch("http://127.0.0.1/v1");connect("10.0.2.2:3001");x("[::1]:8081")',
    });
    assert.deepEqual(developmentAddressesIn(directory), [
      '_expo/static/js/web/entry-1.js: localhost:3001',
      '_expo/static/js/web/other-2.js: http://127.0.0.1',
      '_expo/static/js/web/other-2.js: 10.0.2.2:3001',
      '_expo/static/js/web/other-2.js: [::1]:8081',
    ]);
    assert.throws(() => requireNoDevelopmentAddress(directory), ExportError);
  });

  it('do not take the configured address, or the bare word, for one', () => {
    const directory = exportWith({
      'index.html': noindex,
      'entry.js':
        'var api="https://app.example.com";var ci="https://app.localhost";' +
        "if(host==='localhost'||host==='10.0.2.2'){}" +
        'var message="unless it is this machine (http://localhost, 127.x.x.x, [::1])";',
    });
    assert.deepEqual(developmentAddressesIn(directory), []);
    assert.doesNotThrow(() => requireNoDevelopmentAddress(directory));
  });

  it('refuse a robots.txt, which would hide the instruction not to index', () => {
    assert.doesNotThrow(() => requireNoRobotsFile(exportWith({ 'index.html': noindex })));
    assert.throws(
      () =>
        requireNoRobotsFile(
          exportWith({ 'index.html': noindex, 'robots.txt': 'User-agent: *\nDisallow: /\n' }),
        ),
      /has a robots\.txt/,
    );
  });

  it('refuse a page that search engines may index', () => {
    const indexable = '<html><head><meta name="robots" content="index, follow"/></head></html>';
    const silent = '<html><head><title>No instruction</title></head></html>';
    const twice =
      '<html><head><meta name="robots" content="noindex"/><meta name="robots" content="noindex, nofollow"/></head></html>';
    const mixed =
      '<html><head><meta name="robots" content="noindex"/><meta name="robots" content="index"/></head></html>';

    assert.doesNotThrow(() =>
      requireEveryPageNotIndexable(exportWith({ 'index.html': noindex, '404.html': twice })),
    );
    for (const html of [indexable, silent, mixed]) {
      assert.throws(
        () =>
          requireEveryPageNotIndexable(exportWith({ 'index.html': noindex, 'landing.html': html })),
        /landing\.html/,
      );
    }
    assert.throws(() => requireEveryPageNotIndexable(exportWith({ 'a.txt': 'x' })), /no page/);
  });
});
