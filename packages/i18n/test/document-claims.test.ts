import { describe, expect, it } from 'vitest';

import type {
  DocumentCatalogues,
  DocumentMessageKey,
  DocumentSources,
  RenderedDocument,
} from '../src/documents/index.ts';
import {
  claimsIn,
  documentCatalogues,
  documentEntryKeys,
  documentLines,
  forbiddenClaims,
  renderPrivacyNotice,
  renderTerms,
} from '../src/documents/index.ts';

/** Every entry a document can be made of: the product's and the documents' own. */
const en = documentCatalogues.en;

// Neither document says that the service complies with a law, that anything
// is required by law, that a lawyer has read it, or that the founder is a
// company (design decision 9 of add-terms-and-privacy-notice; the spec's "A
// claim slips in"). A list of phrases is searched for in both rendered
// documents, and the test names the phrase it finds.

const settings = {
  PRODUCT_NAME: 'Example Name',
  RESPONSIBLE_PERSON_NAME: 'Asha Example Person',
  RESPONSIBLE_PERSON_CITY: 'Example City',
  CONTACT_EMAIL: 'help@example.com',
  CONTACT_REPLY_DAYS: '3',
};
const textOf = (document: RenderedDocument) => documentLines(document).join('\n');

const documents = [
  ['the privacy notice', renderPrivacyNotice, 'site.privacy.inShort.kept'],
  ['the terms', renderTerms, 'site.terms.feedback.use'],
] as const;

describe('the claims neither document may make', () => {
  it('are the phrases of the decision, every one', () => {
    expect(forbiddenClaims.map(({ phrase }) => phrase)).toEqual([
      'comply',
      'compliant',
      'in accordance with',
      'as required by law',
      'Data Protection Officer',
      'legitimate interest',
      'anonymous',
      'secure',
      'guarantee',
      'never',
      'stored only in India',
      'deleted immediately',
      'our legal team',
      'the Company',
    ]);
  });

  it.each(documents)(
    'are not made by %s, with a build’s details or with placeholders',
    (_name, render) => {
      expect(claimsIn(textOf(render({ settings })))).toEqual([]);
      expect(claimsIn(textOf(render()))).toEqual([]);
    },
  );

  it('are in no entry either document is made of, shown today or not', () => {
    // An entry that is rendered only when a fact has another value, or for
    // one day instead of several, is searched too.
    for (const document of ['terms', 'privacyNotice'] as const) {
      for (const key of documentEntryKeys(document)) {
        expect(claimsIn(en[key]), key).toEqual([]);
      }
    }
  });

  // Each phrase, written once into each document, is found and named.
  describe.each(documents)(
    'are found when written into %s',
    (_name, render, key: DocumentMessageKey) => {
      it.each(forbiddenClaims.map(({ phrase }) => phrase))('"%s"', (phrase) => {
        const planted = {
          catalogues: {
            en: { ...en, [key]: `${en[key]} We say ${phrase} here.` },
          } satisfies DocumentCatalogues,
        } satisfies Partial<DocumentSources>;
        expect(claimsIn(textOf(render({ settings, sources: planted })))).toEqual([phrase]);
      });
    },
  );

  it('are found as whole words, in any letter case, and in their other forms', () => {
    const found = (text: string) => claimsIn(text);
    expect(found('We will Never sell it.')).toEqual(['never']);
    expect(found('NEVER.')).toEqual(['never']);
    expect(found('We comply.')).toEqual(['comply']);
    expect(found('It complies with the Act.')).toEqual(['comply']);
    expect(found('We are fully compliant.')).toEqual(['compliant']);
    expect(found('In compliance with the rules.')).toEqual(['compliant']);
    expect(found('Kept securely.')).toEqual(['secure']);
    expect(found('Your details are secure.')).toEqual(['secure']);
    expect(found('It is guaranteed.')).toEqual(['guarantee']);
    expect(found('The counts are anonymised.')).toEqual(['anonymous']);
    expect(found('Kept as required by law.')).toEqual(['as required by law']);
    expect(found('This is required by the law.')).toEqual(['as required by law']);
    expect(found('Our legitimate interests.')).toEqual(['legitimate interest']);
    expect(found('Write to our data protection officer.')).toEqual(['Data Protection Officer']);
    expect(found('It is stored  only in India.')).toEqual(['stored only in India']);
    expect(found('The Company may change this.')).toEqual(['the Company']);
    expect(found('Never comply, in accordance with our legal team.')).toEqual([
      'comply',
      'in accordance with',
      'never',
      'our legal team',
    ]);
  });

  it('are not found inside another word, or in an ordinary description', () => {
    for (const text of [
      'Nevertheless, we tell you.',
      'A security problem.',
      'An insecure page.',
      'It is complicated.',
      // The email company, and the company the founder may set up, are companies.
      'the company that delivers our emails',
      'If a company takes over.',
      'A company in the United States.',
      'It is deleted at once.',
      'The database and server are in India.',
      'A legitimate question, and an interest in the answer.',
    ]) {
      expect(claimsIn(text), text).toEqual([]);
    }
  });
});
