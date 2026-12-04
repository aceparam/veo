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
  decodeEntities,
  developmentAddressesIn,
  ExportError,
  readableTextOf,
  metaElementsOf,
  requireDocumentPages,
  requireDocumentVersions,
  requireEmailCompanyNamed,
  requireEveryPageNotIndexable,
  requireNoDevelopmentAddress,
  requireNoDocumentWording,
  requireNoRobotsFile,
  requireProductName,
  requireSettingReached,
  SEARCHABLE_LENGTH,
  searchableStretch,
  writtenForms,
} from '../deploy/tools/check-export.mjs';
import {
  DOCUMENTS_FOR_PURPOSE,
  imagePurpose,
  PURPOSE_ARGUMENT,
  PurposeError,
} from '../deploy/tools/image-purpose.mjs';
import {
  apiVariables,
  DEFAULT_MINIMUM_VERSION,
  DOCUMENT_VERSION_NAMES,
  EMAIL_SENDER,
  emailCompanyNameOf,
  imageBuildArguments,
  memberBuildVariables,
  LOCAL_PROFILES_SWITCH,
  readSettings,
  SETTING_NAMES,
  SettingsError,
  wordingBuildVariables,
} from '../deploy/tools/settings.mjs';
import { documentsEn } from '../packages/i18n/src/documents/en.ts';
import { documentHistory } from '../packages/i18n/src/documents/versions.ts';
import {
  documentPageMeta,
  documentVersionVariables,
} from '../packages/i18n/src/documents/versions.ts';
import { en } from '../packages/i18n/src/en.ts';
import {
  companies,
  deploymentFacts,
  emailSenderCompanies,
} from '../packages/i18n/src/facts/deployment-facts.ts';

const root = path.join(import.meta.dirname, '..');
const script = path.join(root, 'deploy', 'tools', 'settings.mjs');
const exampleFile = path.join(root, 'deploy', 'settings.example.env');

// The name is made up, as every name in the repository is: the one a
// deployment really runs under is typed in one place, outside it.
const valid = {
  DOMAIN: 'example.com',
  PRODUCT_NAME: 'Example Name',
  RESPONSIBLE_PERSON_NAME: 'Asha Example Person',
  RESPONSIBLE_PERSON_CITY: 'Example City',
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

describe('profiles (add-member-profiles, decision 6)', () => {
  const now = new Date('2027-02-01T12:00:00Z');
  const refusedWith = (environment, profiles) => {
    try {
      readSettings(environment, profiles);
    } catch (error) {
      assert.ok(error instanceof SettingsError, String(error));
      return error.message;
    }
    return assert.fail('The settings were accepted, and should not have been.');
  };

  it("refuse the local tests' switch, whatever its value, without repeating it", () => {
    for (const given of ['yes', 'no', '']) {
      const message = refusedWith(
        { ...valid, [LOCAL_PROFILES_SWITCH]: given },
        { on: false, history: documentHistory, now },
      );
      assert.match(message, /PROFILES_ON_FOR_LOCAL_TESTS is given: .* Leave it out/);
    }
  });

  it('refuse profiles switched on in the code while the documents in force do not allow it, and say why', () => {
    // The documents in force in this checkout are drafts that do not describe profiles.
    const message = refusedWith(valid, { on: true, history: documentHistory, now });
    assert.match(
      message,
      /profiles are switched on \(PROFILES_ON in [^)]*\), and terms \S+ is a draft/,
    );
    assert.match(message, /privacyNotice \S+ does not describe profiles/);
  });

  it('accept profiles switched on once the documents in force are published, in effect and describe them', () => {
    const published = (version) => ({
      version,
      effectiveDate: '2027-01-15',
      fingerprint: 'f'.repeat(64),
      kind: 'change',
      whatChanged: 'site.terms.changeLog.first',
      agreedWordingChanged: false,
      freshAgreementNeeded: false,
      adds: ['profiles'],
    });
    const history = {
      ...documentHistory,
      terms: [...documentHistory.terms, published('2027-01-01')],
      privacyNotice: [...documentHistory.privacyNotice, published('2027-01-02')],
    };
    assert.doesNotThrow(() => readSettings(valid, { on: true, history, now }));
    // Not before the day they take effect.
    const early = refusedWith(valid, { on: true, history, now: new Date('2027-01-10T00:00:00Z') });
    assert.match(early, /takes effect on 2027-01-15, after 2027-01-10/);
    // And off, the switch asks nothing of the documents.
    assert.doesNotThrow(() => readSettings(valid, { on: false, history: documentHistory, now }));
  });
});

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

  // Task 6.1 of add-terms-and-privacy-notice: the versions are not typed.
  // The API is told the versions of the text in this checkout, which the
  // pages beside it are rendered from in the same build.
  it('tell the API the versions of the text in this commit, and where its two pages are, with no version given', () => {
    const held = documentVersionVariables();
    const api = apiVariables(readSettings(valid));
    assert.equal(api.DOCUMENT_TERMS_VERSION, held.DOCUMENT_TERMS_VERSION);
    assert.equal(api.DOCUMENT_PRIVACY_NOTICE_VERSION, held.DOCUMENT_PRIVACY_NOTICE_VERSION);
    assert.equal(api.DOCUMENT_AGE_DECLARATION_VERSION, held.DOCUMENT_AGE_DECLARATION_VERSION);
    // The documents are read on the public site, at the same domain.
    assert.equal(api.DOCUMENT_TERMS_URL, 'https://example.com/terms');
    assert.equal(api.DOCUMENT_PRIVACY_NOTICE_URL, 'https://example.com/privacy');
    assert.equal(
      apiVariables(readSettings({ ...valid, DOMAIN: 'localhost' })).DOCUMENT_PRIVACY_NOTICE_URL,
      'https://localhost/privacy',
    );
    // The names are the ones the API reads, and none is a setting any more.
    assert.deepEqual(DOCUMENT_VERSION_NAMES, Object.keys(held));
    for (const name of DOCUMENT_VERSION_NAMES) assert.ok(!SETTING_NAMES.includes(name), name);
    // Nor a build argument: the image's build takes them from the text too.
    assert.ok(
      !Object.keys(imageBuildArguments(readSettings(valid))).some((name) =>
        name.startsWith('DOCUMENT_'),
      ),
    );
  });

  it('accept a version given that is the one held with the text, and change nothing for it', () => {
    const held = documentVersionVariables();
    assert.deepEqual(
      apiVariables(readSettings({ ...valid, ...held })),
      apiVariables(readSettings(valid)),
    );
    // Spaces around it, as a settings file may leave them, are not a difference.
    assert.equal(
      apiVariables(
        readSettings({ ...valid, DOCUMENT_TERMS_VERSION: ` ${held.DOCUMENT_TERMS_VERSION} ` }),
      ).DOCUMENT_TERMS_VERSION,
      held.DOCUMENT_TERMS_VERSION,
    );
  });

  it('refuse a version given that is not the one held with the text, naming the setting and the version of the text', () => {
    const held = documentVersionVariables();
    for (const name of DOCUMENT_VERSION_NAMES) {
      for (const given of ['deliberately-different-1', 'draft-0', '2026-12-05', 'draft 1', "'x'"]) {
        const message = problemsOf({ ...valid, [name]: given });
        assert.match(
          message,
          new RegExp(
            `- ${name} is given, and is not the version of the (terms|privacy notice|age declaration) in this commit, ${held[name]}\\. A deployment takes each version from packages/i18n/src/documents/versions\\.ts, the text its pages are built from: leave ${name} out`,
          ),
          `${name}=${given}`,
        );
        // The value given is not repeated, and nothing else is said to be wrong.
        assert.ok(!message.includes(given), given);
        assert.equal(message.split('\n').filter((line) => line.startsWith('- ')).length, 1);
      }
    }
    // What CI's image was built with before this change is refused, each.
    const message = problemsOf({
      ...valid,
      DOCUMENT_TERMS_VERSION: 'ci-terms-1',
      DOCUMENT_PRIVACY_NOTICE_VERSION: 'ci-privacy-1',
      DOCUMENT_AGE_DECLARATION_VERSION: 'ci-age-1',
    });
    assert.equal(message.split('\n').filter((line) => line.startsWith('- ')).length, 3);
  });

  it('tell the API the real email sender, and only one whose company the privacy notice names', () => {
    const settings = readSettings(valid);
    assert.equal(EMAIL_SENDER, 'resend');
    assert.equal(apiVariables(settings).EMAIL_SENDER, EMAIL_SENDER);
    // The company is the one the facts give that sender, by the name the notice uses.
    const company = companies[emailSenderCompanies[EMAIL_SENDER]];
    assert.equal(settings.emailCompany, deploymentFacts[company.name].value);
    assert.equal(settings.emailCompany, 'Resend');
    assert.equal(emailCompanyNameOf(EMAIL_SENDER), settings.emailCompany);
    // A sender the facts name no company for has none: the development one,
    // which sends nothing, and any other name.
    for (const sender of ['development', 'another-service', 'toString', '__proto__']) {
      assert.equal(emailCompanyNameOf(sender), undefined, sender);
    }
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
  });

  it('give the API only values that can be written as NAME=value and read back unchanged', () => {
    const api = apiVariables(
      readSettings({
        ...valid,
        PRODUCT_NAME: 'Example-Name 2 Three',
        CONTACT_EMAIL: 'pilot.help+one%two@example.com',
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
    assert.equal(wordingBuildVariables(settings).PRODUCT_NAME, 'Example Name');
    assert.equal(apiVariables(settings).PRODUCT_NAME, 'Example Name');
    assert.equal(imageBuildArguments(settings).PRODUCT_NAME, 'Example Name');
    // Not one of the member app's own variables: no `EXPO_PUBLIC_` name was added.
    assert.ok(!Object.keys(memberBuildVariables(settings)).some((name) => /NAME/.test(name)));
    assert.ok(!Object.keys(wordingBuildVariables(settings)).some((name) => /^EXPO_/.test(name)));
    // Each surface reads it by that name.
    for (const [file, reads] of [
      ['apps/site/src/wording.ts', /process\.env\[PRODUCT_NAME_SETTING\]/],
      ['apps/member/app.config.ts', /given\(PRODUCT_NAME_SETTING\)/],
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

  // The terms and the privacy notice name the person who runs the service
  // and the city they are based in, and the sign-up screen names the person
  // (the reviews of the drafted text, 2026-11-30). Both are settings of the
  // build, as the product's name is; unlike it, the API is not told either.
  describe('about the person who runs the service', () => {
    const NAME = 'RESPONSIBLE_PERSON_NAME';
    const CITY = 'RESPONSIBLE_PERSON_CITY';

    it('are a name and a city, which both exports are built with and the API is not told', () => {
      const settings = readSettings(valid);
      assert.equal(settings.responsibleName, 'Asha Example Person');
      assert.equal(settings.responsibleCity, 'Example City');
      assert.deepEqual(wordingBuildVariables(settings), {
        PRODUCT_NAME: 'Example Name',
        [NAME]: 'Asha Example Person',
        [CITY]: 'Example City',
      });
      assert.equal(imageBuildArguments(settings)[NAME], 'Asha Example Person');
      assert.equal(imageBuildArguments(settings)[CITY], 'Example City');
      // No email names the person, so the API has no use for either, and
      // neither is in the file the server hands it.
      const api = apiVariables(settings);
      assert.ok(!(NAME in api) && !(CITY in api));
      assert.ok(!Object.values(api).some((value) => /Asha|Example City/.test(value)));
      for (const name of [NAME, CITY]) {
        assert.doesNotMatch(
          readFileSync(path.join(root, 'deploy', 'server', 'lib.sh'), 'utf8'),
          new RegExp(name),
        );
        assert.doesNotMatch(
          readFileSync(
            path.join(root, 'apps', 'api', 'src', 'modules', 'configuration', 'index.ts'),
            'utf8',
          ),
          new RegExp(name),
        );
      }
      // The member app reads the name where it reads the product's, and no other variable carries it.
      assert.match(
        readFileSync(path.join(root, 'apps', 'member', 'app.config.ts'), 'utf8'),
        /given\(RESPONSIBLE_PERSON_NAME_SETTING\)/,
      );
      assert.ok(
        !Object.keys(memberBuildVariables(settings)).some((name) => /RESPONSIBLE/.test(name)),
      );
    });

    it('are required: a deployment without either is refused, named, as one without a product name is', () => {
      for (const name of [NAME, CITY]) {
        const without = { ...valid };
        delete without[name];
        for (const nothing of [{}, { [name]: '' }, { [name]: '   ' }]) {
          const message = problemsOf({ ...without, ...nothing });
          assert.match(
            message,
            new RegExp(`- ${name} is not set: a deployment names the person who runs the service`),
          );
          assert.match(message, /would show the placeholder \[(full name|city)\] without it/);
          // Nothing else is said to be wrong.
          assert.equal(message.split('\n').filter((line) => line.startsWith('- ')).length, 1);
        }
      }
    });

    it('are refused when they are not a name or a city could be, without the value being repeated', () => {
      for (const value of [
        '[full name]',
        '[city]',
        'Unpublished {name}',
        'Unpublished <b>',
        'Unpublished  Person',
        'Unpublished Person 2',
        'unpublished@example.com',
        'Unpublished $(id)',
        'Unpublished # Person',
        'Unpublished"Person',
        'NAME=Unpublished',
        'Unpublished\nPerson',
        'U'.repeat(101),
      ]) {
        for (const name of [NAME, CITY]) {
          const message = problemsOf({ ...valid, [name]: value });
          assert.match(
            message,
            new RegExp(
              `- ${name} may hold only letters, full stops, apostrophes and hyphens, in words joined by single spaces, and at most 100 characters`,
            ),
            value,
          );
          assert.doesNotMatch(message, /Unpublished|U{20}/, value);
        }
      }
    });

    it('may be a name as people write one, in any script', () => {
      for (const value of ["A. K. D'Example", 'Asha-Devi Example', 'Aśa Example', 'आशा उदाहरण']) {
        assert.equal(readSettings({ ...valid, [NAME]: value }).responsibleName, value);
        assert.equal(readSettings({ ...valid, [CITY]: value }).responsibleCity, value);
        // And goes onto one line of build arguments as it is.
        const line = `--build-arg=${NAME}=${imageBuildArguments(readSettings({ ...valid, [NAME]: value }))[NAME]}`;
        assert.ok(!/[\n\r"$#`\\]/.test(line), value);
      }
    });

    it('reach the member export and are looked for in it before anything ships', () => {
      const text = readFileSync(path.join(root, 'deploy', 'tools', 'export-member.mjs'), 'utf8');
      assert.match(
        text,
        /requireSettingReached\(\n\s+directory,\n\s+RESPONSIBLE_PERSON_NAME_SETTING,\n\s+settings\.responsibleName,\n\s+'[^']+',\n\s+'responsibleName',\n\s+\);/,
      );
      assert.match(text, /requireNoDocumentWording\(directory, documentsEn, en\);/);
    });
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
    for (const name of [
      'DOMAIN',
      'PRODUCT_NAME',
      'RESPONSIBLE_PERSON_NAME',
      'RESPONSIBLE_PERSON_CITY',
      'CONTACT_EMAIL',
      'CONTACT_REPLY_DAYS',
    ]) {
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
      RESPONSIBLE_PERSON_NAME: 'Unpublished Person 7',
      RESPONSIBLE_PERSON_CITY: 'Unpublished_City',
      CONTACT_EMAIL: 'not an address',
      CONTACT_REPLY_DAYS: '500',
    });
    assert.doesNotMatch(message, /Secret-Domain|Unpublished|not an address|500/);
    assert.match(message, /- PRODUCT_NAME may hold only/);
    assert.match(message, /- RESPONSIBLE_PERSON_NAME may hold only/);
    assert.match(message, /- RESPONSIBLE_PERSON_CITY may hold only/);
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
    // The person and the city are examples too, and say so.
    assert.match(example, /^RESPONSIBLE_PERSON_NAME=Asha Example Person$/m);
    assert.match(example, /^RESPONSIBLE_PERSON_CITY=Example City$/m);
    // The document versions are not settings: the file says so, and sets none.
    assert.doesNotMatch(example, /^DOCUMENT_/m);
    assert.match(example, /are not\n# settings\. Every build takes them from the text itself/);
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
      '--build-arg=RESPONSIBLE_PERSON_NAME=Asha Example Person',
      '--build-arg=RESPONSIBLE_PERSON_CITY=Example City',
      '--build-arg=CONTACT_EMAIL=help@example.com',
      '--build-arg=CONTACT_REPLY_DAYS=3',
      '--build-arg=HSTS_MAX_AGE=86400',
      '--build-arg=MINIMUM_VERSION_ANDROID=0.1.0',
      '--build-arg=MINIMUM_VERSION_IOS=0.1.0',
    ]);
    // Every setting is a build argument, and the document versions are not:
    // the image's build takes them from the text in its own checkout.
    assert.deepEqual(Object.keys(imageBuildArguments(readSettings(valid))), SETTING_NAMES);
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
      // The versions of the text in this commit, which nobody typed.
      `DOCUMENT_TERMS_VERSION=${documentVersionVariables().DOCUMENT_TERMS_VERSION}`,
      'DOCUMENT_TERMS_URL=https://example.com/terms',
      `DOCUMENT_PRIVACY_NOTICE_VERSION=${documentVersionVariables().DOCUMENT_PRIVACY_NOTICE_VERSION}`,
      'DOCUMENT_PRIVACY_NOTICE_URL=https://example.com/privacy',
      `DOCUMENT_AGE_DECLARATION_VERSION=${documentVersionVariables().DOCUMENT_AGE_DECLARATION_VERSION}`,
    ]);
    // The name and city of the person responsible are not among them.
    assert.doesNotMatch(stdout, /RESPONSIBLE_PERSON|Asha|Example City/);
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
    assert.match(missing.stderr, /RESPONSIBLE_PERSON_NAME is not set/);
    assert.match(missing.stderr, /RESPONSIBLE_PERSON_CITY is not set/);
    assert.equal(missing.stdout, '');

    // Either of the two alone stops both commands, which is what stops the
    // web image build: it runs `api-env` and both exports with these settings.
    for (const name of ['RESPONSIBLE_PERSON_NAME', 'RESPONSIBLE_PERSON_CITY']) {
      const without = { ...valid };
      delete without[name];
      for (const command of ['build-args', 'api-env']) {
        const refused = run([command], without);
        assert.equal(refused.status, 1, `${command} without ${name}`);
        assert.match(refused.stderr, new RegExp(`- ${name} is not set`));
        assert.equal(refused.stdout, '');
      }
      const unusable = run(['api-env'], { ...valid, [name]: 'Unpublished Person 7' });
      assert.equal(unusable.status, 1);
      assert.match(unusable.stderr, new RegExp(`- ${name} may hold only`));
      assert.doesNotMatch(unusable.stderr, /Unpublished/);
    }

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

    // A document version that is not the text's stops both commands, so the
    // web image's build stops at the step that writes the API's settings
    // (deploy/web.Dockerfile declares the three only there), before any image
    // exists, and prints nothing for the API.
    for (const command of ['build-args', 'api-env']) {
      const different = run([command], {
        ...valid,
        DOCUMENT_PRIVACY_NOTICE_VERSION: 'ci-privacy-1',
      });
      assert.equal(different.status, 1, command);
      assert.match(
        different.stderr,
        /- DOCUMENT_PRIVACY_NOTICE_VERSION is given, and is not the version of the privacy notice in this commit/,
      );
      assert.equal(different.stdout, '');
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

  // The name of the person who runs the service is drawn by the member
  // app's scripts, on the sign-up screen: no page of the export shows it. So
  // the export is held to carrying it at all, however a bundler wrote it.
  it('refuse a member export that does not hold the name of the person responsible, without repeating it', () => {
    const consequence = 'Its sign-up screen would show a placeholder.';
    const check = (files, name = 'Asha Example Person') =>
      requireSettingReached(exportWith(files), 'RESPONSIBLE_PERSON_NAME', name, consequence);
    assert.doesNotThrow(() =>
      check({
        'a.js': 'x={extra:{productName:"Example Name",responsibleName:"Asha Example Person"}}',
      }),
    );
    assert.throws(
      () => check({ 'a.js': 'x={extra:{productName:"Example Name"}}' }),
      (error) => {
        assert.ok(error instanceof ExportError);
        assert.match(error.message, /does not hold the value of RESPONSIBLE_PERSON_NAME/);
        assert.match(error.message, /The setting did not reach the build that made it/);
        assert.match(error.message, /Its sign-up screen would show a placeholder\./);
        assert.match(error.message, /Nothing is shipped from it\.$/);
        assert.doesNotMatch(error.message, /Asha|Example Person/);
        return true;
      },
    );
    // A bundler may escape an apostrophe, or write letters outside ASCII as escapes.
    assert.doesNotThrow(() => check({ 'a.js': "x='A. D\\'Example'" }, "A. D'Example"));
    assert.doesNotThrow(() => check({ 'a.js': 'x="A\\u015ba Example"' }, 'A\u015ba Example'));
    assert.doesNotThrow(() => check({ 'a.js': 'x="A\u015ba Example"' }, 'A\u015ba Example'));
    assert.throws(() => check({ 'a.js': 'x="Asa Example"' }, 'A\u015ba Example'), ExportError);
    // A picture's bytes are not looked at: only what could be a script or a page.
    assert.throws(() => check({ 'a.png': 'Asha Example Person' }), ExportError);
  });

  // The security review of the name and city settings, 2026-11-30: a real
  // name holds an apostrophe or a letter outside ASCII, and the check must
  // find it however the bundler writes it, or a deployment's first build
  // stops. Metro writes "ï" as `\xef` (seen in a real export, 2026-12-01);
  // deploy/test/exports.test.mjs builds real exports with such names.
  it('find a name however a bundler writes a letter outside ASCII or an apostrophe', () => {
    const forms = writtenForms("Anaïs D'Souza");
    for (const form of [
      "Anaïs D'Souza",
      "Anaïs D\\'Souza",
      "Ana\\xefs D'Souza",
      "Ana\\xEFs D'Souza",
      "Ana\\u00efs D'Souza",
      "Ana\\u00EFs D\\'Souza",
    ]) {
      assert.ok(forms.includes(form), form);
    }
    // Above the basic plane: the two halves, or one escape with braces.
    assert.ok(writtenForms('A\u{1d49c}').includes('A\\ud835\\udc9c'));
    assert.ok(writtenForms('A\u{1d49c}').includes('A\\u{1d49c}'));
    // A letter that does not fit in two digits is never written with them.
    assert.ok(!writtenForms('Aśa').some((form) => form.includes('\\x')));
  });

  // The stronger form the arrangement test uses: the name as the value of
  // `responsibleName` in the configuration compiled into the app, not
  // anywhere at all, which a short name would always be.
  it('look for the name as the value of its key in the compiled configuration, when told the key', () => {
    const consequence = 'Its sign-up screen would show a placeholder.';
    const check = (text, name) =>
      requireSettingReached(
        exportWith({ 'a.js': text }),
        'RESPONSIBLE_PERSON_NAME',
        name,
        consequence,
        'responsibleName',
      );
    // As Metro writes it: JSON inside a string, its quotation marks escaped.
    assert.doesNotThrow(() =>
      check(
        'x="{\\"productName\\":\\"Example Name\\",\\"responsibleName\\":\\"Rhea D\'Souza\\"}"',
        "Rhea D'Souza",
      ),
    );
    assert.doesNotThrow(() =>
      check('x="{\\"responsibleName\\":\\"Ana\\xefs Example\\"}"', 'Anaïs Example'),
    );
    // Found elsewhere, or as the start of a longer value, is not enough.
    for (const [text, name] of [
      ['var a="Rhea"; x={"responsibleName":"Asha Example"}', 'Rhea'],
      ['x={"responsibleName":"Rhea D\'Souza"}', 'Rhea'],
      ['x={"productName":"Rhea"}', 'Rhea'],
    ]) {
      assert.throws(() => check(text, name), ExportError, text);
    }
  });

  // The member app links to the terms and the privacy notice and never
  // shows them. Their wording is a catalogue of its own, which the app does
  // not import (task D of the fixes to the drafted text): this is what
  // stops it creeping back into the app's first download.
  describe('for wording of the terms and the privacy notice in the member export', () => {
    const sentence = documentsEn['site.privacy.inShort.kept'];
    const bundle = (said) => ({ '_expo/static/js/web/__common-abc.js': `var m={a:"${said}"}` });

    it('find a sentence of either document, and say which entry and which file', () => {
      assert.ok(sentence.length > 60);
      const directory = exportWith(bundle(sentence));
      assert.throws(
        () => requireNoDocumentWording(directory, documentsEn, en),
        (error) => {
          assert.ok(error instanceof ExportError);
          assert.match(error.message, /holds wording of the terms or the privacy notice:/);
          assert.match(
            error.message,
            /^- site\.privacy\.inShort\.kept: _expo\/static\/js\/web\/__common-abc\.js$/m,
          );
          assert.match(error.message, /import wording from "@app\/i18n" only/);
          return true;
        },
      );
      // Of the terms too, and with a placeholder standing in the entry.
      const terms = documentsEn['site.terms.promises.plain'];
      assert.throws(
        () => requireNoDocumentWording(exportWith(bundle(terms)), documentsEn, en),
        /^- site\.terms\.promises\.plain: /m,
      );
      const filled = documentsEn['site.privacy.whoCanSee.what'].replace('{emailDays}', '30');
      assert.throws(
        () => requireNoDocumentWording(exportWith(bundle(filled)), documentsEn, en),
        /^- site\.privacy\.whoCanSee\.what: /m,
      );
    });

    it('pass an export that holds only what the screens say', () => {
      const screens = Object.values(en).join('\n');
      assert.doesNotThrow(() =>
        requireNoDocumentWording(exportWith(bundle(screens.replaceAll('"', "'"))), documentsEn, en),
      );
    });

    it('look for most of both documents, and not for a heading or for what a screen says too', () => {
      const stretches = Object.entries(documentsEn).map(([key, message]) => [
        key,
        searchableStretch(message),
      ]);
      const long = stretches.filter(([, stretch]) => stretch.length >= SEARCHABLE_LENGTH);
      assert.equal(SEARCHABLE_LENGTH, 40);
      assert.ok(long.filter(([key]) => key.startsWith('site.privacy.')).length > 80);
      assert.ok(long.filter(([key]) => key.startsWith('site.terms.')).length > 15);
      // A stretch holds no placeholder and nothing a bundler writes in more than one way.
      for (const [key, stretch] of long) assert.doesNotMatch(stretch, /[{}"'\\]/, key);
      assert.equal(
        searchableStretch("It's {days} days, and then a longer piece of the sentence. {x}"),
        'days, and then a longer piece of the sentence.',
      );
      // The few stretches a screen says as well are known, and are these.
      const shared = long
        .filter(([, stretch]) => Object.values(en).some((said) => said.includes(stretch)))
        .map(([key]) => key);
      assert.deepEqual(shared, ['site.privacy.purpose.essentialAccountMessages']);
      // With nothing to look for, the check says it could not be made.
      assert.throws(
        () => requireNoDocumentWording(exportWith(bundle('x')), { a: 'Short.' }, en),
        /could not be made/,
      );
    });
  });
});

// Task 4.1 of add-terms-and-privacy-notice, and the founder's decision of
// 2026-12-01: a deployment's web image shows the terms and the privacy
// notice with the real details, as drafts while a version is one and
// published otherwise, or its build stops; an image built for checks, by CI
// or a developer, shows them as drafts.
describe('what a web image is built for', () => {
  it("is a deployment's unless the build says otherwise", () => {
    for (const environment of [{}, { [PURPOSE_ARGUMENT]: '' }, { [PURPOSE_ARGUMENT]: ' ' }]) {
      assert.equal(imagePurpose(environment, 'example.com'), 'deployment');
    }
    assert.equal(imagePurpose({ [PURPOSE_ARGUMENT]: 'deployment' }, 'example.com'), 'deployment');
    assert.equal(DOCUMENTS_FOR_PURPOSE.deployment, 'deployment');
    assert.equal(DOCUMENTS_FOR_PURPOSE.checks, 'draft');
  });

  it('may be checks only for a domain that nothing but this machine answers to', () => {
    for (const domain of ['localhost', 'pilot.localhost', 'a.b.localhost']) {
      assert.equal(imagePurpose({ [PURPOSE_ARGUMENT]: 'checks' }, domain), 'checks', domain);
    }
    for (const domain of [
      'example.com',
      'localhost.example.com',
      'notlocalhost',
      'x.localhost.com',
    ]) {
      assert.throws(
        () => imagePurpose({ [PURPOSE_ARGUMENT]: 'checks' }, domain),
        (error) => {
          assert.ok(error instanceof PurposeError);
          assert.match(error.message, /refused for a domain other than localhost/);
          assert.ok(!error.message.includes(domain), 'the message repeats the domain');
          return true;
        },
        domain,
      );
    }
  });

  it('is nothing else', () => {
    for (const value of ['check', 'Checks', 'draft', 'production', 'published']) {
      assert.throws(
        () => imagePurpose({ [PURPOSE_ARGUMENT]: value }, 'localhost'),
        /WEB_IMAGE_PURPOSE must be "deployment" or "checks"/,
        value,
      );
    }
  });

  it('decides how the site export presents the documents, and is never a setting of a deployment', () => {
    const text = readFileSync(path.join(root, 'deploy', 'tools', 'export-site.mjs'), 'utf8');
    assert.match(text, /const purpose = imagePurpose\(process\.env, settings\.domain\);/);
    assert.match(text, /SITE_DOCUMENTS: DOCUMENTS_FOR_PURPOSE\[purpose\],/);
    // Drafts in an image for checks, and in a deployment's while a version
    // of the catalogue is a draft: the same file the site decides from.
    assert.match(text, /const drafts = purpose === 'checks' \|\| anyDraftVersion\(\);/);
    assert.match(text, /draft: drafts,/);
    assert.match(text, /from '\.\.\/\.\.\/packages\/i18n\/src\/documents\/versions\.ts'/);
    // After the environment, so that nothing there can choose otherwise.
    assert.ok(
      text.indexOf('...process.env,') < text.indexOf('SITE_DOCUMENTS: DOCUMENTS_FOR_PURPOSE'),
    );
    assert.ok(!SETTING_NAMES.includes(PURPOSE_ARGUMENT));
    assert.ok(!(PURPOSE_ARGUMENT in imageBuildArguments(readSettings(valid))));
    // And the site reads the setting by that name.
    assert.match(
      readFileSync(path.join(root, 'apps', 'site', 'src', 'documents.ts'), 'utf8'),
      /export const DOCUMENTS_MODE_SETTING = 'SITE_DOCUMENTS';/,
    );
  });
});

describe('the check of the document pages in the site export', () => {
  const directories = [];
  afterEach(() => {
    for (const directory of directories.splice(0))
      rmSync(directory, { recursive: true, force: true });
  });
  function exportWith(files) {
    const directory = mkdtempSync(path.join(tmpdir(), 'document-pages-test-'));
    directories.push(directory);
    for (const [name, text] of Object.entries(files))
      writeFileSync(path.join(directory, name), text);
    return directory;
  }
  const statement = en['site.document.draft.title'];
  // React writes an apostrophe in text as a character reference.
  const page = (draft) =>
    `<html><body><main>${draft ? `<p><strong>${statement}</strong></p>` : ''}<h1>Terms</h1><p>Run by Rhea D&#x27;Souza, in Anaïs Town, India. Write to help@example.com.</p></main><script>self.x="Rhea D'Souza"</script></body></html>`;
  const details = [
    ['RESPONSIBLE_PERSON_NAME', "Rhea D'Souza"],
    ['RESPONSIBLE_PERSON_CITY', 'Anaïs Town'],
    ['CONTACT_EMAIL', 'help@example.com'],
  ];
  const options = (draft) => ({
    pages: ['terms.html', 'privacy.html'],
    details,
    draftStatement: statement,
    draft,
  });

  it('reads a page as a browser shows it', () => {
    assert.equal(
      decodeEntities('D&#x27;Souza &amp; D&#39;Souza &lt;b&gt; &quot;x&quot; &copy;'),
      'D\'Souza & D\'Souza <b> "x" &copy;',
    );
    assert.match(readableTextOf(page(false)), /Rhea D'Souza, in Anaïs Town/);
  });

  it('accepts both pages saying the details as text, presented as the purpose says', () => {
    for (const draft of [true, false]) {
      const directory = exportWith({ 'terms.html': page(draft), 'privacy.html': page(draft) });
      assert.doesNotThrow(() => requireDocumentPages(directory, options(draft)));
    }
  });

  it('refuses a missing page, a detail that is not shown, and a draft presented as published or the reverse, naming no value', () => {
    const cases = [
      [{ 'terms.html': page(true) }, true, /there is no privacy\.html/],
      [
        { 'terms.html': page(true).replace('Anaïs Town', '[city]'), 'privacy.html': page(true) },
        true,
        /terms\.html does not show the value of RESPONSIBLE_PERSON_CITY/,
      ],
      // Only in a script, where no person reads it.
      [
        {
          'terms.html': page(true).replace('Rhea D&#x27;Souza', '[full name]'),
          'privacy.html': page(true),
        },
        true,
        /terms\.html does not show the value of RESPONSIBLE_PERSON_NAME/,
      ],
      [
        { 'terms.html': page(false), 'privacy.html': page(true) },
        true,
        /terms\.html does not say that it is a draft/,
      ],
      [
        { 'terms.html': page(false), 'privacy.html': page(true) },
        false,
        /privacy\.html says that it is a draft/,
      ],
    ];
    for (const [files, draft, expected] of cases) {
      assert.throws(
        () => requireDocumentPages(exportWith(files), options(draft)),
        (error) => {
          assert.ok(error instanceof ExportError);
          assert.match(error.message, expected);
          assert.match(error.message, /Nothing is shipped from it\.$/);
          for (const [, value] of details) assert.ok(!error.message.includes(value), value);
          return true;
        },
      );
    }
  });

  // Task 6.1: each document's page is the text at the version the API is
  // told, and the notice names the company that delivers the API's emails.
  describe('the versions and the email company', () => {
    const meta = (name, content) => `<meta name="${name}" content="${content}"/>`;
    const documentPage = (id, version, body = 'Resend delivers our emails.') =>
      `<!DOCTYPE html><html><head><title>A document</title>${meta('robots', 'noindex, nofollow')}${meta(documentPageMeta.document, id)}${meta(documentPageMeta.version, version)}</head><body><main><p>${body}</p></main></body></html>`;
    const expected = {
      'terms.html': { document: 'terms', version: 'draft-3' },
      'privacy.html': { document: 'privacyNotice', version: 'draft-7' },
    };

    it('reads every meta element of a page by its name, decoded', () => {
      assert.deepEqual(metaElementsOf(documentPage('terms', 'draft-3')), [
        ['robots', 'noindex, nofollow'],
        ['document-id', 'terms'],
        ['document-version', 'draft-3'],
      ]);
      assert.deepEqual(metaElementsOf('<meta content="a&amp;b" name="x">'), [['x', 'a&b']]);
      assert.deepEqual(metaElementsOf('<meta charset="utf-8"/>'), []);
    });

    it('accept pages at the versions the API is told', () => {
      const directory = exportWith({
        'terms.html': documentPage('terms', 'draft-3'),
        'privacy.html': documentPage('privacyNotice', 'draft-7'),
      });
      assert.doesNotThrow(() => requireDocumentVersions(directory, expected, documentPageMeta));
    });

    it('refuse a page at another version, of another document, without one or with two', () => {
      for (const [files, problem] of [
        [
          {
            'terms.html': documentPage('terms', 'draft-1'),
            'privacy.html': documentPage('privacyNotice', 'draft-7'),
          },
          /- terms\.html says its document-version is draft-1, and the API is told draft-3/,
        ],
        [
          {
            'terms.html': documentPage('privacyNotice', 'draft-3'),
            'privacy.html': documentPage('privacyNotice', 'draft-7'),
          },
          /- terms\.html says its document-id is privacyNotice, and the API is told terms/,
        ],
        [
          {
            'terms.html': documentPage('terms', 'draft-3'),
            'privacy.html': '<html><head></head><body>No meta.</body></html>',
          },
          /- privacy\.html does not say its document-id/,
        ],
        [
          {
            'terms.html': documentPage('terms', 'draft-3').replace(
              '</head>',
              `${meta(documentPageMeta.version, 'draft-3')}</head>`,
            ),
            'privacy.html': documentPage('privacyNotice', 'draft-7'),
          },
          /- terms\.html says its document-version is draft-3 and draft-3/,
        ],
        [{ 'terms.html': documentPage('terms', 'draft-3') }, /- there is no privacy\.html/],
      ]) {
        assert.throws(
          () => requireDocumentVersions(exportWith(files), expected, documentPageMeta),
          (error) => {
            assert.ok(error instanceof ExportError);
            assert.match(error.message, /does not show the versions the API is told:/);
            assert.match(error.message, problem);
            assert.match(error.message, /Nothing is shipped from it\.$/);
            return true;
          },
        );
      }
    });

    it('refuse a privacy notice that does not name the email company, as a word a person reads', () => {
      const named = exportWith({ 'privacy.html': documentPage('privacyNotice', 'draft-7') });
      assert.doesNotThrow(() => requireEmailCompanyNamed(named, 'privacy.html', 'Resend'));
      for (const body of [
        'Another company delivers our emails.',
        // Part of another word, or only in a script, is not naming it.
        'Resending is not naming it.',
        'Nothing.<script>var c="Resend";</script>',
      ]) {
        const directory = exportWith({
          'privacy.html': documentPage('privacyNotice', 'draft-7', body),
        });
        assert.throws(
          () => requireEmailCompanyNamed(directory, 'privacy.html', 'Resend'),
          /privacy\.html does not name Resend, the company that delivers the emails of the sender the API is told to use/,
          body,
        );
      }
      assert.throws(
        () => requireEmailCompanyNamed(exportWith({ 'terms.html': 'x' }), 'privacy.html', 'Resend'),
        ExportError,
      );
    });

    it('are made by the site export, with the versions and the company the API is told', () => {
      const text = readFileSync(path.join(root, 'deploy', 'tools', 'export-site.mjs'), 'utf8');
      assert.match(text, /requireDocumentVersions\(\n\s+directory,/);
      assert.match(text, /version: settings\.documents\.terms\.version,/);
      assert.match(text, /version: settings\.documents\.privacyNotice\.version,/);
      assert.match(text, /\n\s+documentPageMeta,\n\s+\);/);
      assert.match(
        text,
        /requireEmailCompanyNamed\(directory, pageOf\(DOCUMENT_PATHS\.privacyNotice\), settings\.emailCompany\);/,
      );
      // And the API is told what the export was checked against: the web
      // image's build writes the API's settings with the same tool, after both
      // exports, in the same stage.
      const definition = readFileSync(path.join(root, 'deploy', 'web.Dockerfile'), 'utf8');
      const site = definition.indexOf('RUN node deploy/tools/export-site.mjs /exports/site');
      const api = definition.indexOf(
        'RUN node deploy/tools/settings.mjs api-env > /exports/api-settings.env',
      );
      assert.ok(site > 0 && api > site);
      assert.equal(definition.slice(site, api).match(/^FROM /gm), null);
    });
  });

  it('is made by the site export on both pages, with the name, the city and the contact address', () => {
    const text = readFileSync(path.join(root, 'deploy', 'tools', 'export-site.mjs'), 'utf8');
    assert.match(text, /requireDocumentPages\(directory, \{/);
    for (const detail of [
      /\[RESPONSIBLE_PERSON_NAME_SETTING, settings\.responsibleName\]/,
      /\[RESPONSIBLE_PERSON_CITY_SETTING, settings\.responsibleCity\]/,
      /\['CONTACT_EMAIL', settings\.contactEmail\]/,
    ]) {
      assert.match(text, detail);
    }
    assert.match(text, /pages: Object\.values\(DOCUMENT_PATHS\)/);
  });
});
