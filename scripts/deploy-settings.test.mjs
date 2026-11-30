// Tests for the deployment's settings and for the checks on a finished export
// (task 3.4 of deploy-invite-only-pilot), run by `pnpm test`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { parseEnv } from 'node:util';

import {
  developmentAddressesIn,
  ExportError,
  readableTextOf,
  requireEveryPageNotIndexable,
  requireNoDevelopmentAddress,
  requireNoRobotsFile,
  requireProductName,
} from '../deploy/tools/check-export.mjs';
import {
  apiVariables,
  DEFAULT_MINIMUM_VERSION,
  imageBuildArguments,
  memberBuildVariables,
  readSettings,
  SETTING_NAMES,
  SettingsError,
  wordingBuildVariables,
} from '../deploy/tools/settings.mjs';
import { en } from '../packages/i18n/src/en.ts';

const root = path.join(import.meta.dirname, '..');
const script = path.join(root, 'deploy', 'tools', 'settings.mjs');
const exampleFile = path.join(root, 'deploy', 'settings.example.env');

// The name is made up, as every name in the repository is: the one a
// deployment really runs under is typed in one place, outside it.
const valid = {
  DOMAIN: 'example.com',
  PRODUCT_NAME: 'Example Name',
  CONTACT_EMAIL: 'help@example.com',
  CONTACT_REPLY_DAYS: '3',
};
/** The name in the message catalogue: a codename, and what every build shows that was given no other. */
const CATALOGUE_NAME = en['product.name'];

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
        PRODUCT_NAME: 'Example-Name 2 Three',
        CONTACT_EMAIL: 'pilot.help+one%two@example.com',
        DOCUMENT_TERMS_VERSION: 'draft-1',
        DOCUMENT_PRIVACY_NOTICE_VERSION: '2026-12-01',
        DOCUMENT_AGE_DECLARATION_VERSION: 'v1.0_final',
      }),
    );
    for (const [name, value] of Object.entries(api)) {
      assert.match(name, /^[A-Z][A-Z0-9_]*$/);
      assert.doesNotMatch(value, /['"$#\\`]/, name);
      // No space at all, but for the one value that is words: the name, and
      // there only single spaces between them.
      if (name === 'PRODUCT_NAME') assert.doesNotMatch(value, /^\s|\s$|\s\s|[^\S ]/, name);
      else assert.doesNotMatch(value, /\s/, name);
      assert.notEqual(value, '', name);
    }
    // Read back as the file is read: by Node, and by the server's deploy
    // script, which takes a line apart at its first "=".
    const lines = Object.entries(api).map(([name, value]) => `${name}=${value}`);
    assert.deepEqual(parseEnv(lines.join('\n')), api);
    for (const line of lines) {
      assert.equal(line.slice(line.indexOf('=') + 1), api[line.slice(0, line.indexOf('='))]);
    }
  });

  it('give the site, the member app and the API the one product name, and name it PRODUCT_NAME', () => {
    const settings = readSettings({ ...valid, PRODUCT_NAME: 'Example Name' });
    assert.equal(settings.productName, 'Example Name');
    assert.deepEqual(wordingBuildVariables(settings), { PRODUCT_NAME: 'Example Name' });
    assert.equal(apiVariables(settings).PRODUCT_NAME, 'Example Name');
    assert.equal(imageBuildArguments(settings).PRODUCT_NAME, 'Example Name');
    // Not one of the member app's own variables: no `EXPO_PUBLIC_` name was added.
    assert.ok(!Object.keys(memberBuildVariables(settings)).some((name) => /NAME/.test(name)));
    assert.ok(!Object.keys(wordingBuildVariables(settings)).some((name) => /^EXPO_/.test(name)));
    // Each surface reads it by that name.
    for (const [file, reads] of [
      ['apps/site/src/wording.ts', /process\.env\[PRODUCT_NAME_SETTING\]/],
      ['apps/member/app.config.ts', /\[PRODUCT_NAME_SETTING\]/],
      ['apps/api/src/modules/configuration/index.ts', /^ {2}PRODUCT_NAME: z$/m],
    ]) {
      assert.match(readFileSync(path.join(root, file), 'utf8'), reads, file);
    }
    // And both export steps are given it, with the settings checked first.
    for (const tool of ['export-member.mjs', 'export-site.mjs']) {
      const text = readFileSync(path.join(root, 'deploy', 'tools', tool), 'utf8');
      assert.match(text, /const settings = readSettings\(process\.env\);/, tool);
      assert.match(text, /\.\.\.wordingBuildVariables\(settings\),/, tool);
      assert.match(
        text,
        /requireProductName\(directory, settings\.productName, en\['product\.name'\]\);/,
        tool,
      );
    }
  });

  it('refuse to build a deployment without a name of its own', () => {
    const without = { ...valid };
    delete without.PRODUCT_NAME;
    for (const nothing of [{}, { PRODUCT_NAME: '' }, { PRODUCT_NAME: '   ' }]) {
      const message = problemsOf({ ...without, ...nothing });
      assert.match(message, /- PRODUCT_NAME is not set: a deployment runs under a name of its own/);
    }
  });

  it('refuse the name in the message catalogue, in any letter case, alone or as one of the words', () => {
    for (const name of [
      CATALOGUE_NAME,
      CATALOGUE_NAME.toLowerCase(),
      CATALOGUE_NAME.toUpperCase(),
      ` ${CATALOGUE_NAME} `,
      `${CATALOGUE_NAME} Club`,
      `Club-${CATALOGUE_NAME.toLowerCase()}`,
    ]) {
      const message = problemsOf({ ...valid, PRODUCT_NAME: name });
      assert.match(message, /- PRODUCT_NAME must not be, or contain as a word, the name in/, name);
      assert.match(message, /which is a codename/);
      // Named by what it is, never written out.
      assert.doesNotMatch(message, new RegExp(`\\b${CATALOGUE_NAME}\\b`, 'i'), name);
      assert.doesNotMatch(message, /Club/);
    }
    // Another word that happens to hold the same letters is another word.
    assert.equal(
      readSettings({ ...valid, PRODUCT_NAME: `${CATALOGUE_NAME}x` }).productName,
      `${CATALOGUE_NAME}x`,
    );
  });

  it('refuse a name with anything but letters, digits, single spaces and single hyphens, or longer than 30 characters', () => {
    for (const name of [
      'Example, Name',
      'Example.com',
      "Example's",
      'Example_Name',
      'Example & Name',
      'Example "Name"',
      'Example <x@example.com>',
      'Example\nName',
      'Example\tName',
      'Example$HOME',
      'Example #1',
      'Example  Name',
      'Example--Name',
      '-Example',
      'Example-',
      'Ex\u00e4mple',
      '\u0909\u0926\u093e\u0939\u0930\u0923',
      'A'.repeat(31),
      'An Example Name That Is Too Long',
    ]) {
      const message = problemsOf({ ...valid, PRODUCT_NAME: name });
      assert.match(
        message,
        /- PRODUCT_NAME may hold only unaccented letters and digits, in words joined by single spaces or single hyphens, and at most 30 characters/,
        JSON.stringify(name),
      );
    }
    for (const name of ['Example', 'Example Name', 'Example-Name 2', 'A'.repeat(30)]) {
      assert.equal(readSettings({ ...valid, PRODUCT_NAME: name }).productName, name);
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
    for (const name of ['DOMAIN', 'PRODUCT_NAME', 'CONTACT_EMAIL', 'CONTACT_REPLY_DAYS']) {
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
      PRODUCT_NAME: 'Unpublished_Name',
      CONTACT_EMAIL: 'not an address',
      CONTACT_REPLY_DAYS: '500',
    });
    assert.doesNotMatch(message, /Secret-Domain|Unpublished|not an address|500/);
    assert.match(message, /- PRODUCT_NAME may hold only/);
  });

  it('are all shown, with example values only, in the example file', () => {
    const example = readFileSync(exampleFile, 'utf8');
    for (const name of SETTING_NAMES) assert.match(example, new RegExp(`^${name}=`, 'm'), name);
    const named = [...example.matchAll(/^([A-Z_]+)=/gm)].map(([, name]) => name);
    assert.deepEqual(named.sort(), [...SETTING_NAMES].sort());
    assert.match(example, /^DOMAIN=example\.com$/m);
    assert.match(example, /^CONTACT_EMAIL=\S+@example\.com$/m);
    // An example of a name, and plainly one: never a name anything runs under.
    assert.match(example, /^PRODUCT_NAME=Example Name$/m);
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
      // One argument to a line, and a line may hold a space.
      '--build-arg=PRODUCT_NAME=Example Name',
      '--build-arg=CONTACT_EMAIL=help@example.com',
      '--build-arg=CONTACT_REPLY_DAYS=3',
      '--build-arg=HSTS_MAX_AGE=86400',
      '--build-arg=MINIMUM_VERSION_ANDROID=0.1.0',
      '--build-arg=MINIMUM_VERSION_IOS=0.1.0',
      '--build-arg=DOCUMENT_TERMS_VERSION=draft-1',
      // The example file gives the versions held with the text: the short
      // notice gained a sentence, so the privacy notice's draft is the second.
      '--build-arg=DOCUMENT_PRIVACY_NOTICE_VERSION=draft-2',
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
      'PRODUCT_NAME=Example Name',
      'CONTACT_EMAIL=help@example.com',
      'CONTACT_REPLY_DAYS=3',
      'TRUSTED_PROXY_HEADER=X-Caller-Address',
      'EMAIL_SENDER=resend',
      'EMAIL_FROM=signin@example.com',
      'MINIMUM_VERSION_ANDROID=0.1.0',
      'MINIMUM_VERSION_IOS=0.1.0',
      'DOCUMENT_TERMS_VERSION=draft-1',
      'DOCUMENT_TERMS_URL=https://example.com/terms',
      'DOCUMENT_PRIVACY_NOTICE_VERSION=draft-2',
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
    assert.match(missing.stderr, /PRODUCT_NAME is not set/);
    assert.equal(missing.stdout, '');

    // The value at fault is in nothing the command prints: in a workflow's
    // log it would tie a real name to this repository.
    for (const name of ['Unpublished_Name', CATALOGUE_NAME.toLowerCase()]) {
      const refused = run(['api-env'], { ...valid, PRODUCT_NAME: name });
      assert.equal(refused.status, 1);
      assert.match(refused.stderr, /- PRODUCT_NAME /);
      assert.equal(refused.stdout, '');
      assert.doesNotMatch(refused.stderr, /Unpublished/);
      assert.doesNotMatch(refused.stderr, new RegExp(`\\b${CATALOGUE_NAME}\\b`, 'i'));
    }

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

  // The name a deployment was given must be what its pages show. A page that
  // shows the message catalogue's name was built without the setting, or by
  // a build step that kept what an earlier build had compiled.
  const page = (title, body) =>
    `<!DOCTYPE html><html><head><title>${title}</title><meta name="description" content="${title} is an example."/></head><body><h1>${body}</h1><script>var name="${CATALOGUE_NAME}";</script></body></html>`;

  it('accept an export whose pages show the configured name, and not the one in the catalogue', () => {
    const directory = exportWith({
      'index.html': page('Example Name', 'Example Name'),
      '404.html': page('Page not found', 'Go to the Example Name home page'),
      // A script may hold the catalogue: its entry is what every other build shows.
      '_expo/static/js/web/common-1.js': `var catalogue={"product.name":"${CATALOGUE_NAME}"};`,
    });
    assert.doesNotThrow(() => requireProductName(directory, 'Example Name', CATALOGUE_NAME));
  });

  it('refuse an export in which a page shows the name in the catalogue, wherever a person would read it', () => {
    for (const html of [
      page(CATALOGUE_NAME, 'Example Name'),
      page('Example Name', `Sign in to ${CATALOGUE_NAME}`),
      page('Example Name', `We could not reach ${CATALOGUE_NAME.toLowerCase()}.`),
      page('Example Name', 'Example Name').replace(
        'content="Example Name is',
        `content="${CATALOGUE_NAME} is`,
      ),
      page('Example Name', `<img alt="${CATALOGUE_NAME}" src="a.png"/>`),
      page('Example Name', `<a aria-label="${CATALOGUE_NAME} home" href="/">Home</a>`),
    ]) {
      const directory = exportWith({
        'index.html': page('Example Name', 'Example Name'),
        'other.html': html,
      });
      assert.throws(
        () => requireProductName(directory, 'Example Name', CATALOGUE_NAME),
        (error) => {
          assert.ok(error instanceof ExportError);
          assert.match(error.message, /These pages show the name in the message catalogue/);
          assert.match(error.message, /other\.html/);
          assert.doesNotMatch(error.message, /index\.html/);
          // Neither name is repeated: the build prints this where anyone can read it.
          assert.doesNotMatch(error.message, /Example Name/);
          assert.doesNotMatch(error.message, new RegExp(`\\b${CATALOGUE_NAME}\\b`));
          return true;
        },
      );
    }
  });

  it('refuse an export that shows the configured name nowhere, without repeating it', () => {
    const directory = exportWith({ 'index.html': page('Welcome', 'Hello') });
    assert.throws(
      () => requireProductName(directory, 'Example Name', CATALOGUE_NAME),
      (error) => {
        assert.match(error.message, /No page in .* shows the name in PRODUCT_NAME/);
        assert.doesNotMatch(error.message, /Example Name/);
        return true;
      },
    );
    assert.throws(
      () => requireProductName(exportWith({ 'a.txt': 'x' }), 'Example Name', CATALOGUE_NAME),
      /no page/,
    );
  });

  it('do not take letters inside another word, a script or a file name for the name in the catalogue', () => {
    const inside = `${CATALOGUE_NAME}x and x${CATALOGUE_NAME.toLowerCase()}`;
    const directory = exportWith({
      'index.html':
        `<html><head><title>Example Name</title><link rel="stylesheet" href="/_next/static/${CATALOGUE_NAME}_-1.css"/>` +
        `<style>.${CATALOGUE_NAME} { color: red }</style></head><body><p>${inside}</p>` +
        `<script src="/_expo/static/js/web/entry-${CATALOGUE_NAME}.js"></script>` +
        `<script>self.push("${CATALOGUE_NAME}")</script></body></html>`,
    });
    assert.doesNotThrow(() => requireProductName(directory, 'Example Name', CATALOGUE_NAME));
    assert.doesNotMatch(
      readableTextOf(readFileSync(path.join(directory, 'index.html'), 'utf8')),
      new RegExp(`(?<![A-Za-z0-9])${CATALOGUE_NAME}(?![A-Za-z0-9])`),
    );
  });
});
