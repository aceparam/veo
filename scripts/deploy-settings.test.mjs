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
  DEFAULT_MINIMUM_VERSION,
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

  it('tell the API everything it needs that is not a secret, and no secret', () => {
    const api = apiVariables(readSettings(valid));
    // The real sender, so that every start-up guard applies (design decision 6).
    assert.equal(api.EMAIL_SENDER, 'resend');
    // Sent from the product's own domain, and not from "no-reply" (design decision 11).
    assert.equal(api.EMAIL_FROM, 'signin@example.com');
    assert.equal(api.TRUSTED_PROXY_HEADER, 'X-Caller-Address');
    assert.equal(api.MINIMUM_VERSION_ANDROID, DEFAULT_MINIMUM_VERSION);
    assert.equal(api.MINIMUM_VERSION_IOS, DEFAULT_MINIMUM_VERSION);
    for (const secret of ['DATABASE_URL', 'SIGN_IN_CODE_KEY', 'RESEND_API_KEY']) {
      assert.ok(!(secret in api), `${secret} is a secret and must not be a setting`);
    }
    // Nothing that would change how the service listens or what it trusts.
    for (const name of ['HOST', 'PORT', 'NODE_TLS_REJECT_UNAUTHORIZED', 'PGSSLMODE']) {
      assert.ok(!(name in api), name);
    }
  });

  it('leave sign-up unavailable until all three document versions are given', () => {
    const without = apiVariables(readSettings(valid));
    assert.deepEqual(
      Object.keys(without).filter((name) => name.startsWith('DOCUMENT_')),
      [],
    );

    const settings = readSettings({
      ...valid,
      DOCUMENT_TERMS_VERSION: 'draft-1',
      DOCUMENT_PRIVACY_NOTICE_VERSION: '2026-12-01',
      DOCUMENT_AGE_DECLARATION_VERSION: 'draft-2',
    });
    const api = apiVariables(settings);
    assert.equal(api.DOCUMENT_TERMS_VERSION, 'draft-1');
    assert.equal(api.DOCUMENT_PRIVACY_NOTICE_VERSION, '2026-12-01');
    assert.equal(api.DOCUMENT_AGE_DECLARATION_VERSION, 'draft-2');
    // The documents are read on the public site, at the same domain.
    assert.equal(api.DOCUMENT_TERMS_URL, 'https://example.com/terms');
    assert.equal(api.DOCUMENT_PRIVACY_NOTICE_URL, 'https://example.com/privacy');

    const message = problemsOf({ ...valid, DOCUMENT_TERMS_VERSION: 'draft-1' });
    assert.match(message, /- DOCUMENT_PRIVACY_NOTICE_VERSION is not set/);
    assert.match(message, /- DOCUMENT_AGE_DECLARATION_VERSION is not set/);
    assert.doesNotMatch(message, /- DOCUMENT_TERMS_VERSION/);
  });

  it('refuse a version the API would refuse, or that could not be written on one line', () => {
    for (const version of ['1', '1.2', 'v1.2.3', '1.2.3-beta', '01.2.3', '1.2.3.4', '1 .2.3']) {
      const message = problemsOf({ ...valid, MINIMUM_VERSION_IOS: version });
      assert.match(message, /- MINIMUM_VERSION_IOS must be/, version);
    }
    assert.equal(
      apiVariables(readSettings({ ...valid, MINIMUM_VERSION_ANDROID: '1.4.0' }))
        .MINIMUM_VERSION_ANDROID,
      '1.4.0',
    );
    const documents = {
      DOCUMENT_TERMS_VERSION: 'draft-1',
      DOCUMENT_PRIVACY_NOTICE_VERSION: 'draft-1',
      DOCUMENT_AGE_DECLARATION_VERSION: 'draft-1',
    };
    for (const version of ['draft 1', 'draft#1', '$HOME', "draft'1", '"draft"', 'a'.repeat(65)]) {
      const message = problemsOf({ ...valid, ...documents, DOCUMENT_TERMS_VERSION: version });
      assert.match(message, /- DOCUMENT_TERMS_VERSION must be/, version);
    }
  });

  it('give the API only values that can be written as NAME=value and read back unchanged', () => {
    const api = apiVariables(
      readSettings({
        ...valid,
        CONTACT_EMAIL: 'pilot.help+one%two@example.com',
        DOCUMENT_TERMS_VERSION: 'draft-1',
        DOCUMENT_PRIVACY_NOTICE_VERSION: '2026-12-01',
        DOCUMENT_AGE_DECLARATION_VERSION: 'v1.0_final',
      }),
    );
    for (const [name, value] of Object.entries(api)) {
      assert.match(name, /^[A-Z][A-Z0-9_]*$/);
      assert.doesNotMatch(value, /[\s'"$#\\`]/, name);
      assert.notEqual(value, '', name);
    }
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

  it('prints the settings file as build arguments for the web image', () => {
    const { status, stdout } = run(['build-args', exampleFile]);
    assert.equal(status, 0);
    assert.deepEqual(stdout.trim().split('\n'), [
      '--build-arg=DOMAIN=example.com',
      '--build-arg=CONTACT_EMAIL=help@example.com',
      '--build-arg=CONTACT_REPLY_DAYS=3',
      '--build-arg=HSTS_MAX_AGE=86400',
      '--build-arg=MINIMUM_VERSION_ANDROID=0.1.0',
      '--build-arg=MINIMUM_VERSION_IOS=0.1.0',
      '--build-arg=DOCUMENT_TERMS_VERSION=draft-1',
      '--build-arg=DOCUMENT_PRIVACY_NOTICE_VERSION=draft-1',
      '--build-arg=DOCUMENT_AGE_DECLARATION_VERSION=draft-1',
    ]);
    // With every setting given, every setting is a build argument.
    const everything = readSettings({
      ...valid,
      DOCUMENT_TERMS_VERSION: 'draft-1',
      DOCUMENT_PRIVACY_NOTICE_VERSION: 'draft-1',
      DOCUMENT_AGE_DECLARATION_VERSION: 'draft-1',
    });
    assert.deepEqual(Object.keys(imageBuildArguments(everything)), SETTING_NAMES);
  });

  it('names, in the web image definition, every build argument it prints', () => {
    const definition = readFileSync(path.join(root, 'deploy', 'web.Dockerfile'), 'utf8');
    for (const name of SETTING_NAMES) {
      assert.match(definition, new RegExp(`^ARG ${name}(=|$)`, 'm'), name);
    }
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
      'EMAIL_SENDER=resend',
      'EMAIL_FROM=signin@example.com',
      'MINIMUM_VERSION_ANDROID=0.1.0',
      'MINIMUM_VERSION_IOS=0.1.0',
      'DOCUMENT_TERMS_VERSION=draft-1',
      'DOCUMENT_TERMS_URL=https://example.com/terms',
      'DOCUMENT_PRIVACY_NOTICE_VERSION=draft-1',
      'DOCUMENT_PRIVACY_NOTICE_URL=https://example.com/privacy',
      'DOCUMENT_AGE_DECLARATION_VERSION=draft-1',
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
