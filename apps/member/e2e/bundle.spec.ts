// The member web app does not carry the text of the terms and the privacy
// notice. Both are pages of the public site; the app only links to them. The
// app is already heavier than the web budget, and the two documents together
// are longer than everything else it says, so their wording is kept in a
// catalogue of its own that the app never imports (`@app/i18n/documents`).
// This looks at the files of the export itself and fails if a sentence of
// either document turns up in one.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { en } from '@app/i18n';
import { documentsEn } from '@app/i18n/documents';
import { expect, test } from '@playwright/test';

const exportDirectory = path.resolve(__dirname, '../dist');

/** Every script and page of the export, with its text. */
const files = readdirSync(exportDirectory, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.(js|html|json)$/.test(file))
  .map((file) => ({ file, text: readFileSync(path.join(exportDirectory, file), 'utf8') }));

/**
 * A stretch of a message that would be found in a bundle as it is written:
 * the longest piece between two placeholders, with no quotation mark or
 * apostrophe in it, which a bundler may write in another way.
 */
function searchable(message: string): string {
  const [longest = ''] = message
    .split(/\{[A-Za-z]+\}|["'’\\]/)
    .map((piece) => piece.trim())
    .sort((a, b) => b.length - a.length);
  return longest;
}

const containing = (words: string) =>
  files.filter(({ text }) => text.includes(words)).map(({ file }) => file);

test.describe('the member web export', () => {
  test('is looked at where its wording is: a sentence of the sign-up screen is found in it', () => {
    expect(files.length).toBeGreaterThan(5);
    for (const key of ['member.signUp.notice.collected', 'member.deleteAccount.why'] as const) {
      const words = searchable(en[key]);
      expect(words.length, key).toBeGreaterThan(40);
      expect(containing(words), key).not.toEqual([]);
    }
  });

  test('holds no sentence of the privacy notice or of the terms', () => {
    const screensSay: readonly string[] = Object.values(en);
    const searched: string[] = [];
    for (const [key, message] of Object.entries(documentsEn)) {
      const words = searchable(message);
      // Short entries are headings and labels, which a screen may well say too.
      if (words.length < 40) continue;
      // And a few longer stretches are what a screen says as well: a purpose
      // that the account screen and the notice both name.
      if (screensSay.some((said) => said.includes(words))) continue;
      searched.push(key);
      expect(containing(words), `${key}: "${words}"`).toEqual([]);
    }
    // Most of both documents is long enough to be searched for.
    expect(searched.filter((key) => key.startsWith('site.privacy.')).length).toBeGreaterThan(80);
    expect(searched.filter((key) => key.startsWith('site.terms.')).length).toBeGreaterThan(15);
    expect(searched).toContain('site.privacy.inShort.kept');
    expect(searched).toContain('site.terms.promises.plain');
  });

  test('does not carry the polyfill of Intl.Segmenter, which only the Android and iOS builds load', () => {
    // Browsers have Intl.Segmenter; Hermes does not (task 1.3 of
    // add-member-profiles). `src/forms/countGraphemes.ts` loads the polyfill
    // and `countGraphemes.web.ts`, which the web export takes, does not. The
    // polyfill carries the list of locales it supports, which nothing else
    // in the app does.
    for (const signature of ['"ady-JO"', 'intl-segmenter']) {
      expect(containing(signature), signature).toEqual([]);
    }
  });

  test('does not carry the facts the notice is written from, either', () => {
    // The names of the notice's facts and of its inventory are identifiers
    // of `@app/i18n/facts`, which no screen uses.
    for (const identifier of ['emailCompany.messageRetention', 'whenAccountDeleted']) {
      expect(containing(identifier), identifier).toEqual([]);
    }
  });
});
