// Builds REAL exports of the member web app and the public site, as the web
// image's build does, with made-up names of the kind a real one can be: one
// with an apostrophe and one with a letter outside ASCII. Run from the
// repository root, after `pnpm install`:
//
//   pnpm test:exports
//
// It takes a few minutes, so `pnpm test` does not run it; CI does, in the
// job that runs the tests.
//
// Why (the security review of the name and city settings, 2026-11-30): CI's
// image is built under a plain ASCII name, and the check that the name
// reached the member app guessed how the bundler writes the others. The
// guess was wrong: Metro writes "ï" as `\xef`, which the check did not look
// for, and a deployment's first build would have stopped. This shows, on
// real exports, that each name reaches the member app's compiled
// configuration and both document pages of the site, as text, and that no
// tool repeats it in what it prints.
//
// It also builds the site as a deployment's image would. Today every
// version is a draft, so, as the founder decided on 2026-12-01, that build
// succeeds and shows both documents as drafts with the real details; and it
// still stops, saying why without repeating a value, when a detail is
// missing or not one a build accepts.
//
// The site's export is written where Next.js always writes one, in
// apps/site/out and apps/site/.next, replacing whatever build was there.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import { documentPageMeta, documentVersions } from '../../packages/i18n/src/documents/versions.ts';
import { en } from '../../packages/i18n/src/en.ts';
import { metaElementsOf, readableTextOf } from '../tools/check-export.mjs';

const root = path.join(import.meta.dirname, '..', '..');
const scratch = mkdtempSync(path.join(tmpdir(), 'exports-test-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

/** Settings as a deployment's would be, every one of them made up. */
const settingsWith = (name, city) => ({
  DOMAIN: 'localhost',
  PRODUCT_NAME: 'Pilot Name',
  RESPONSIBLE_PERSON_NAME: name,
  RESPONSIBLE_PERSON_CITY: city,
  CONTACT_EMAIL: 'help@example.com',
  CONTACT_REPLY_DAYS: '2',
});

/** Runs one of the export tools as the image build does, and returns what it printed. */
function exportWith(tool, settings, output, purpose) {
  const environment = { ...process.env, ...settings };
  delete environment.WEB_IMAGE_PURPOSE;
  delete environment.SITE_DOCUMENTS;
  if (purpose !== undefined) environment.WEB_IMAGE_PURPOSE = purpose;
  const result = spawnSync(process.execPath, [path.join(root, 'deploy', 'tools', tool), output], {
    cwd: root,
    env: environment,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const scriptsOf = (directory) =>
  readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.js'))
    .map((file) => readFileSync(path.join(directory, file), 'utf8'));

for (const [name, city, written] of [
  // An apostrophe, which a page writes as a character reference.
  ["Rhea D'Souza", 'Example City', /responsibleName\\?"\s*:\s*\\?"Rhea D'Souza\\?"/],
  // A letter outside ASCII, which Metro writes as `\xef`.
  [
    'Anaïs Example',
    'Anaïs Town',
    /responsibleName\\?"\s*:\s*\\?"Ana(?:ï|\\xef|\\u00ef)s Example\\?"/i,
  ],
]) {
  describe(`a deployment whose responsible person is named "${name}"`, () => {
    const settings = settingsWith(name, city);

    it('has a member export that holds the name as the value it is compiled in as, and says nothing of it', () => {
      const output = path.join(scratch, `member-${String(name.length)}`);
      const result = exportWith('export-member.mjs', settings, output);
      assert.equal(result.status, 0, result.output.slice(-3000));
      assert.match(result.output, /with the name of the person who runs the service\.$/m);
      assert.ok(
        scriptsOf(path.join(output, '_expo')).some((script) => written.test(script)),
        'no script holds the name as the value of responsibleName',
      );
      for (const value of [name, city]) assert.ok(!result.output.includes(value), value);
    });

    it('has a site export whose two documents say the name and the city as text, as drafts in an image for checks', () => {
      const output = path.join(scratch, `site-${String(name.length)}`);
      const result = exportWith('export-site.mjs', settings, output, 'checks');
      assert.equal(result.status, 0, result.output.slice(-3000));
      for (const page of ['terms.html', 'privacy.html']) {
        const html = readFileSync(path.join(output, page), 'utf8');
        const text = readableTextOf(html);
        assert.ok(text.includes(name), `${page} does not show the name`);
        assert.ok(text.includes(city), `${page} does not show the city`);
        assert.ok(text.includes(en['site.document.draft.title']), `${page} is not a draft`);
        // Written as text: an apostrophe is a character reference in the page.
        if (name.includes("'")) {
          assert.ok(html.includes(name.replaceAll("'", '&#x27;')), page);
        }
      }
      for (const value of [name, city]) assert.ok(!result.output.includes(value), value);
    });
  });
}

describe("a deployment's site export, today", () => {
  it('succeeds while the versions are drafts, showing both documents as drafts with the real details', () => {
    const name = "Rhea D'Souza";
    const city = 'Anaïs Town';
    const output = path.join(scratch, 'site-deployment');
    const result = exportWith('export-site.mjs', settingsWith(name, city), output, undefined);
    assert.equal(result.status, 0, result.output.slice(-3000));
    assert.match(
      result.output,
      /This image is for a deployment, and a version of the documents is a draft/,
    );
    for (const page of ['terms.html', 'privacy.html']) {
      const text = readableTextOf(readFileSync(path.join(output, page), 'utf8'));
      assert.ok(text.includes(en['site.document.draft.title']), `${page} is not a draft`);
      for (const value of [name, city, 'help@example.com']) {
        assert.ok(text.includes(value), `${page} does not show a detail`);
      }
      // No version is presented as in force.
      assert.doesNotMatch(text, /in force since/);
    }
    // Each page names, for the checks, which document and version of the
    // text it was built from: the versions held with the text, which the
    // API beside it is told (task 6.1 of add-terms-and-privacy-notice).
    for (const [page, document] of [
      ['terms.html', 'terms'],
      ['privacy.html', 'privacyNotice'],
    ]) {
      const meta = metaElementsOf(readFileSync(path.join(output, page), 'utf8'));
      assert.deepEqual(
        meta.filter(([each]) => Object.values(documentPageMeta).includes(each)),
        [
          [documentPageMeta.document, document],
          [documentPageMeta.version, documentVersions()[document]],
        ],
        page,
      );
    }
    for (const value of [name, 'Rhea', city, 'help@example.com']) {
      assert.ok(!result.output.includes(value), value);
    }
  });

  it("stops before building anything when it is given a document version that is not the text's", () => {
    const output = path.join(scratch, 'site-deployment-other-version');
    const result = exportWith(
      'export-site.mjs',
      {
        ...settingsWith("Rhea D'Souza", 'Anaïs Town'),
        DOCUMENT_PRIVACY_NOTICE_VERSION: 'deliberately-different-1',
      },
      output,
      undefined,
    );
    assert.equal(result.status, 1, result.output.slice(-3000));
    assert.match(
      result.output,
      new RegExp(
        `- DOCUMENT_PRIVACY_NOTICE_VERSION is given, and is not the version of the privacy notice in this commit, ${documentVersions().privacyNotice}\\.`,
      ),
    );
    assert.doesNotMatch(result.output, /deliberately-different-1|This image is for/);
    assert.throws(() => readdirSync(output), /ENOENT/);
  });

  it('stops, saying why and repeating no value, when the reply time is longer than a full answer', () => {
    const settings = { ...settingsWith("Rhea D'Souza", 'Anaïs Town'), CONTACT_REPLY_DAYS: '22' };
    const result = exportWith(
      'export-site.mjs',
      settings,
      path.join(scratch, 'site-deployment-refused'),
      undefined,
    );
    assert.equal(result.status, 1, result.output.slice(-3000));
    assert.match(
      result.output,
      /The terms and the privacy notice cannot be shown by this build, even as drafts:/,
    );
    assert.match(result.output, /CONTACT_REPLY_DAYS promises a reply later/);
    for (const value of ["Rhea D'Souza", 'Rhea', 'Anaïs Town', 'help@example.com']) {
      assert.ok(!result.output.includes(value), value);
    }
  });

  it('refuses to be built for checks for a domain that is not a .localhost one', () => {
    const result = exportWith(
      'export-site.mjs',
      { ...settingsWith('Asha Example Person', 'Example City'), DOMAIN: 'example.com' },
      path.join(scratch, 'site-refused'),
      'checks',
    );
    assert.equal(result.status, 1, result.output.slice(-3000));
    assert.match(
      result.output,
      /WEB_IMAGE_PURPOSE=checks shows the terms and the privacy notice as drafts/,
    );
    assert.ok(!result.output.includes('example.com'));
  });
});
