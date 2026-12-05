// The member web app does not carry the text of the terms and the privacy
// notice. Both are pages of the public site; the app only links to them. The
// app is already heavier than the web budget, and the two documents together
// are longer than everything else it says, so their wording is kept in a
// catalogue of its own that the app never imports (`@app/i18n/documents`).
// This looks at the files of the export itself and fails if a sentence of
// either document turns up in one. It also holds the first page's scripts
// under a ceiling (task 4.6 of add-member-profiles).
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { routeDocumentation } from '@app/contract/openapi';
import { en } from '@app/i18n';
import { demoEn } from '@app/i18n/demo';
import { documentsEn } from '@app/i18n/documents';
import { expect, test } from '@playwright/test';

import { DEMO_STORAGE_KEY } from '../demo/fakeApi';
import {
  DEMO_API_BASE_URL,
  DEMO_INVITATION_CODE,
  DEMO_USED_INVITATION_CODE,
} from '../demo/settings';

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

/**
 * The most the scripts the first page loads may weigh together, compressed
 * with gzip at its highest level, in bytes. The app is already over the web
 * budget (design decision 10 of establish-product-foundation); this stops it
 * growing unnoticed. Measured on 2026-12-04 at 424,803 bytes. Raising it is a
 * decision to record in the change that needs it, not a fix for a failure.
 */
const FIRST_PAGE_SCRIPT_CEILING = 430_000;

/** The scripts `index.html` loads, each with its size compressed at gzip -9. */
function firstPageScripts(): { file: string; gzipBytes: number }[] {
  const html = readFileSync(path.join(exportDirectory, 'index.html'), 'utf8');
  const sources = new Set(
    [...html.matchAll(/<script[^>]*\ssrc="([^"]+\.js)"/g)].map((match) => match[1] ?? ''),
  );
  return [...sources].map((source) => ({
    file: path.basename(source),
    gzipBytes: gzipSync(readFileSync(path.join(exportDirectory, source)), { level: 9 }).length,
  }));
}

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

  test('loads at most 430,000 bytes of script, compressed, on its first page', () => {
    const scripts = firstPageScripts();
    // The page's own scripts are found: the runtime, the shared code and the entry.
    expect(scripts.length).toBeGreaterThanOrEqual(3);
    expect(scripts.some(({ file }) => file.startsWith('entry-'))).toBe(true);
    const total = scripts.reduce((sum, { gzipBytes }) => sum + gzipBytes, 0);
    console.log(`First page scripts at gzip -9: ${String(total)} bytes`);
    expect(total, JSON.stringify(scripts)).toBeLessThanOrEqual(FIRST_PAGE_SCRIPT_CEILING);
  });

  test('does not carry the sentences the OpenAPI document gives each route', () => {
    // Every client imports the route table; the sentences are kept apart
    // from it, in `@app/contract/openapi`, which the app does not import.
    const sentences = Object.values(routeDocumentation)
      .flatMap((route) => [route.summary, route.success])
      .filter((sentence) => searchable(sentence).length >= 40);
    expect(sentences.length).toBeGreaterThan(10);
    for (const sentence of sentences) {
      expect(containing(searchable(sentence)), sentence).toEqual([]);
    }
  });

  test('does not carry the facts the notice is written from, either', () => {
    // The names of the notice's facts and of its inventory are identifiers
    // of `@app/i18n/facts`, which no screen uses.
    for (const identifier of ['emailCompany.messageRetention', 'whenAccountDeleted']) {
      expect(containing(identifier), identifier).toEqual([]);
    }
  });

  test('holds nothing of the clickable demo of the Pages preview', () => {
    // The demo (`demo/`) is built only by `pnpm build:demo`, which makes
    // `demo/app` the router's root; nothing under `src/app` reaches it. Its
    // wording is in `@app/i18n/demo`, which the app does not import. The
    // container image's export is built from the same routes as this one.
    // Split at the dash as well, which a bundler may write as an escape.
    const sentences = Object.entries(demoEn).map(([key, message]) => [
      key,
      searchable(message.replaceAll('—', '"')),
    ]);
    for (const [key, words = ''] of sentences) {
      expect(words.length, key).toBeGreaterThanOrEqual(10);
      expect(containing(words), `${key}: "${words}"`).toEqual([]);
    }
    // Nor its fake API, its invitations or what it keeps in the tab.
    for (const marker of [
      DEMO_API_BASE_URL,
      'demo.invalid',
      DEMO_INVITATION_CODE,
      DEMO_USED_INVITATION_CODE,
      DEMO_STORAGE_KEY,
      'demo/app',
    ]) {
      expect(containing(marker), marker).toEqual([]);
    }
  });
});
