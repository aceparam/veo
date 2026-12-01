// Tests that the product's name is written in one place, the message
// catalogue, and that no name a deployment runs under is written anywhere
// (founder's decision of 2026-11-30 on deploy-invite-only-pilot). Run by
// `pnpm test`.
//
// The catalogue's entry is a codename and the default of every build. A
// deployment runs under another name, which a build is handed as the setting
// PRODUCT_NAME and which must never stand in this public repository. Nothing
// here can know that name, so two things are checked instead: the codename
// is written nowhere outside the catalogue and the documents that explain
// it, so nobody starts writing names into code; and wherever configuration
// gives PRODUCT_NAME a value, the value is one of the made-up names.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { en } from '../packages/i18n/src/en.ts';
import { isCatalogueProductName, productNameProblem } from '../packages/i18n/src/product-name.ts';
import { responsiblePersonDetailProblem } from '../packages/i18n/src/responsible-person.ts';

const root = path.join(import.meta.dirname, '..');
const CATALOGUE = 'packages/i18n/src/en.ts';
const CATALOGUE_NAME = en['product.name'];

/**
 * Where the codename may be written besides the catalogue: the documents
 * that say it is a codename, and the plans and the agents' instructions,
 * which are not code and are kept by the people who direct the work.
 */
const DOCUMENTS = [/^README\.md$/, /^CLAUDE\.md$/, /^openspec\//, /^\.claude\//];

/** The made-up names: the examples, and the one the checks' images are built with. */
const MADE_UP_NAMES = ['Example Name', 'Pilot Name'];

/** Every file git knows or would add: tracked, or new and not ignored. */
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
  .split('\n')
  .filter((file) => file !== '')
  // A file deleted in the working tree is still listed until it is committed.
  .filter((file) => statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile());

/** The text of a file, or `null` for one that is not text. */
function textOf(file) {
  const bytes = readFileSync(path.join(root, file));
  return bytes.includes(0) ? null : bytes.toString('utf8');
}

const asAWord = (name) => new RegExp(`(?<![A-Za-z0-9])${name}(?![A-Za-z0-9])`, 'i');

/** Each line of each file that holds a name as a word, as `file:line`. */
function linesNaming(name, among = files) {
  const found = [];
  for (const file of among) {
    const text = textOf(file);
    if (text === null) continue;
    text.split('\n').forEach((line, index) => {
      if (asAWord(name).test(line)) found.push(`${file}:${index + 1}`);
    });
  }
  return found;
}

describe("the product's display name", () => {
  it('is looked for in the whole repository', () => {
    assert.ok(files.length > 300, `only ${files.length} files were listed`);
    for (const file of [CATALOGUE, '.github/workflows/deploy.yml', 'apps/site/src/app/page.tsx']) {
      assert.ok(files.includes(file), file);
    }
  });

  it('is written once in the catalogue, in the entry product.name', () => {
    const lines = readFileSync(path.join(root, CATALOGUE), 'utf8')
      .split('\n')
      .filter((line) => asAWord(CATALOGUE_NAME).test(line));
    assert.deepEqual(lines, [`  'product.name': '${CATALOGUE_NAME}',`]);
  });

  it('is written nowhere else: not in code, a test, a workflow, a setting or a script', () => {
    const elsewhere = linesNaming(CATALOGUE_NAME).filter((place) => {
      const file = place.slice(0, place.lastIndexOf(':'));
      return file !== CATALOGUE && !DOCUMENTS.some((allowed) => allowed.test(file));
    });
    assert.deepEqual(
      elsewhere,
      [],
      'The product name is written outside the message catalogue. Use the {productName} placeholder, or the lookup, instead of writing a name.',
    );
  });

  it('would be found if it were written into a page, a workflow or a test', () => {
    // The search itself, tried on text that must be found and text that must not.
    for (const line of [
      `<h1>${CATALOGUE_NAME}</h1>`,
      `PRODUCT_NAME: ${CATALOGUE_NAME.toLowerCase()}`,
      `title: 'Sign in to ${CATALOGUE_NAME.toUpperCase()}'`,
      `--build-arg "PRODUCT_NAME=${CATALOGUE_NAME} Club"`,
    ]) {
      assert.match(line, asAWord(CATALOGUE_NAME), line);
    }
    for (const line of [
      `${CATALOGUE_NAME}x`,
      `x${CATALOGUE_NAME}`,
      'product.name',
      '{productName}',
    ]) {
      assert.doesNotMatch(line, asAWord(CATALOGUE_NAME), line);
    }
  });
});

describe('the name a deployment runs under', () => {
  // Configuration and the documents that explain it: what a build or a
  // server is given, and what a person is told to type. Tests are left out,
  // since they try names of every kind, bad ones included.
  const configuration = files.filter(
    (file) =>
      /^\.github\//.test(file) ||
      /^deploy\/[^/]+$/.test(file) ||
      /^deploy\/(server|monitor|tools)\//.test(file) ||
      /(^|\/)\.env[^/]*$/.test(file) ||
      /(^|\/)(compose|docker-compose)[^/]*\.ya?ml$/.test(file) ||
      /Dockerfile/.test(file) ||
      /^apps\/[^/]+\/(app\.config\.ts|app\.json|next\.config\.ts|package\.json)$/.test(file) ||
      /^(apps|packages)\/[^/]+\/README\.md$/.test(file) ||
      file === 'package.json' ||
      file === 'README.md',
  );

  /** Every value given to a setting in a file, as written. The product's name unless another is said. */
  function valuesGivenIn(text, setting = 'PRODUCT_NAME') {
    return (
      [
        ...text.matchAll(
          new RegExp(`\\b${setting}\\s*[=:][ \\t]*(?!\\s*\\$\\{\\{)(['"]?)([^\\n'"\`]*)\\1`, 'g'),
        ),
      ]
        .map(([, , value]) => value.trim())
        // Not a value: a pattern a line is held to, a variable, or code that reads the setting.
        .filter((value) => value !== '' && !/^[$*|([]|^z$/.test(value))
    );
  }

  it('is given a value, in configuration and in the documents, only as a made-up name', () => {
    for (const file of [
      '.github/workflows/ci.yml',
      '.github/workflows/deploy.yml',
      'deploy/settings.example.env',
      'deploy/compose.yaml',
      'deploy/web.Dockerfile',
      'deploy/README.md',
      'deploy/PROVISIONING.md',
      'deploy/RUNBOOK.md',
      'apps/api/.env.example',
    ]) {
      assert.ok(configuration.includes(file), file);
    }
    const given = [];
    for (const file of configuration) {
      const text = textOf(file);
      if (text === null) continue;
      for (const value of valuesGivenIn(text)) given.push({ file, value });
    }
    for (const { file, value } of given) {
      assert.ok(
        MADE_UP_NAMES.includes(value),
        `${file} gives PRODUCT_NAME a value that is not one of the made-up names. A real name is never written in the repository.`,
      );
    }
    // The example file and the images the checks build do give one.
    const where = given.map(({ file, value }) => `${file}: ${value}`);
    assert.ok(where.includes('.github/workflows/ci.yml: Pilot Name'));
    assert.ok(where.includes('deploy/settings.example.env: Example Name'));
    // And the workflow that deploys gives none: it hands the name over by name.
    assert.deepEqual(
      given.filter(({ file }) => file === '.github/workflows/deploy.yml'),
      [],
    );
  });

  it('finds a value however it is written, and leaves a name handed over by name alone', () => {
    assert.deepEqual(valuesGivenIn('PRODUCT_NAME=Some Name\n'), ['Some Name']);
    assert.deepEqual(valuesGivenIn('  PRODUCT_NAME: "Some Name"\n'), ['Some Name']);
    assert.deepEqual(valuesGivenIn("--build-arg 'PRODUCT_NAME=Some Name'\n"), ['Some Name']);
    assert.deepEqual(valuesGivenIn('ENV PRODUCT_NAME=Some-Name\n'), ['Some-Name']);
    assert.deepEqual(valuesGivenIn('          --build-arg PRODUCT_NAME\n'), []);
    assert.deepEqual(valuesGivenIn('ARG PRODUCT_NAME\n'), []);
    assert.deepEqual(valuesGivenIn('  PRODUCT_NAME: ${{ secrets.PRODUCT_NAME }}\n'), []);
    assert.deepEqual(valuesGivenIn('# PRODUCT_NAME=\n'), []);
    assert.deepEqual(valuesGivenIn('built with `PRODUCT_NAME=Some Name` (two words)\n'), [
      'Some Name',
    ]);
    assert.deepEqual(valuesGivenIn('[[ "$line" =~ ^PRODUCT_NAME=[A-Za-z0-9]+$ ]]\n'), []);
    assert.deepEqual(valuesGivenIn('if [[ "$line" == PRODUCT_NAME=* ]]; then\n'), []);
  });

  it('is, in every made-up form, a name a build accepts and nothing like the codename', () => {
    for (const name of MADE_UP_NAMES) {
      assert.equal(productNameProblem(name), null, name);
      assert.equal(isCatalogueProductName(name), false, name);
      assert.doesNotMatch(name, new RegExp(CATALOGUE_NAME, 'i'));
    }
  });

  it('is never written beside the codename in the deployment documents: they name the setting', () => {
    for (const file of ['deploy/README.md', 'deploy/PROVISIONING.md', 'deploy/RUNBOOK.md']) {
      assert.deepEqual(linesNaming(CATALOGUE_NAME, [file]), [], file);
      assert.match(readFileSync(path.join(root, file), 'utf8'), /`PRODUCT_NAME`/, file);
    }
  });

  // The name and city of the person who runs the service are settings of a
  // build in the same way (RESPONSIBLE_PERSON_NAME, RESPONSIBLE_PERSON_CITY),
  // and the real ones must never stand in this public repository either.
  // Nothing here can know them, so the same thing is checked: wherever
  // configuration or a document gives one of the two a value, the value is
  // the made-up one.
  it('has beside it the name and city of the person responsible, given a value only as made-up ones', () => {
    const madeUp = {
      RESPONSIBLE_PERSON_NAME: 'Asha Example Person',
      RESPONSIBLE_PERSON_CITY: 'Example City',
    };
    for (const [setting, value] of Object.entries(madeUp)) {
      assert.equal(responsiblePersonDetailProblem(value), null, setting);
      const given = [];
      for (const file of configuration) {
        const text = textOf(file);
        if (text === null) continue;
        for (const found of valuesGivenIn(text, setting)) given.push({ file, value: found });
      }
      for (const { file, value: found } of given) {
        assert.equal(
          found,
          value,
          `${file} gives ${setting} a value that is not the made-up one. A real name or city is never written in the repository.`,
        );
      }
      const where = given.map(({ file }) => file);
      assert.ok(where.includes('.github/workflows/ci.yml'), setting);
      assert.ok(where.includes('deploy/settings.example.env'), setting);
      // The workflow that deploys gives none: it hands each over by name.
      assert.ok(!where.includes('.github/workflows/deploy.yml'), setting);
    }
    assert.deepEqual(
      valuesGivenIn(
        '--build-arg "RESPONSIBLE_PERSON_NAME=Some Person"\n',
        'RESPONSIBLE_PERSON_NAME',
      ),
      ['Some Person'],
    );
    assert.deepEqual(
      valuesGivenIn(
        '  RESPONSIBLE_PERSON_CITY: ${{ secrets.RESPONSIBLE_PERSON_CITY }}\n--build-arg RESPONSIBLE_PERSON_CITY\nARG RESPONSIBLE_PERSON_CITY\n',
        'RESPONSIBLE_PERSON_CITY',
      ),
      [],
    );
  });
});
