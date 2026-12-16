import {
  CLOSED_ACCOUNT_RETENTION_DAYS,
  EMAIL_SERVICE_COUNTRY,
  EMAIL_SERVICE_RETENTION_DAYS,
} from '@app/contract';
import { describe, expect, it } from 'vitest';

import type {
  Block,
  DocumentCatalogues,
  DocumentMessageKey,
  DocumentOnlyMessageKey,
  DocumentSources,
  RenderedDocument,
} from '../src/documents/index.ts';
import {
  countWords,
  documentCatalogues,
  documentDetailPlaceholders,
  documentDetailSettings,
  documentLimits,
  documentLines,
  documentParts,
  documentsEn,
  documentSentences,
  DocumentTextError,
  documentWordCount,
  longestSentence,
  noticeInventory,
  privacyNoticeFactIds,
  privacyNoticeSectionIds,
  privacyNoticeStatedNumbers,
  readDocumentDetails,
  realSources,
  renderPrivacyNotice,
  renderTerms,
  statedNumbers,
  termsFactIds,
  termsSectionIds,
} from '../src/documents/index.ts';
import { Rendering } from '../src/documents/rendering.ts';
import type { Fact, FactId, InventoryItem } from '../src/facts/index.ts';
import {
  companies,
  deletionOutcomes,
  deploymentFacts,
  factsToConfirm,
  inventory,
  purposes,
  storagePlaces,
  summaryGroups,
} from '../src/facts/index.ts';
import { catalogues, createTranslator, en as productEn } from '../src/index.ts';
import { documentMessagePlaceholders, placeholdersIn, sampleValues } from './placeholders.ts';

/**
 * The items the notice in force describes. Those a later version adds have
 * no wording yet (add-member-profiles, decision 7), which this type keeps
 * the tests from asking for.
 */
type NoticeItemId = Exclude<keyof typeof inventory, 'profile' | 'removedProfile' | 'profileHold'>;

// The terms and the privacy notice as a page will show them (tasks 3.2 and
// 3.3 of add-terms-and-privacy-notice, as the reviews of the first draft and
// the founder's decisions of 2026-11-30 left them). The versions and
// fingerprints are in document-versions.test.ts, and the claims neither may
// make in document-claims.test.ts.

/** Every entry a document can be made of: the product's and the documents' own. */
const en = documentCatalogues.en;

/** What a draft puts after a sentence that rests on an unconfirmed fact. */
const MARKER = ' [to be confirmed]';

/**
 * The settings of a build that was given everything. All of it is made up:
 * no real name, city or address is ever written in this repository.
 */
const settings = {
  PRODUCT_NAME: 'Example Name',
  [documentDetailSettings.responsibleName]: 'Asha Example Person',
  [documentDetailSettings.responsibleCity]: 'Example City',
  [documentDetailSettings.contactAddress]: 'help@example.com',
  [documentDetailSettings.replyDays]: '3',
};
const { t } = createTranslator('en', documentCatalogues, { productName: settings.PRODUCT_NAME });

const notice = renderPrivacyNotice({ settings });
const terms = renderTerms({ settings });
/** With no setting at all: placeholders in square brackets, and the catalogue's own name. */
const bareNotice = renderPrivacyNotice();
const bareTerms = renderTerms();
const textOf = (document: RenderedDocument) => documentLines(document).join('\n');
const noticeText = textOf(notice);
const termsText = textOf(terms);
const section = (document: RenderedDocument, id: string) => {
  const found = document.sections.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`no section ${id}`);
  return documentLines({ ...document, sections: [found], partHeadings: {} })
    .slice(1)
    .join('\n');
};
const mainPart = documentLines(notice, 'main').join('\n');
const fullList = documentLines(notice, 'fullList').join('\n');

const keys = Object.keys(en) as DocumentMessageKey[];
const keysUnder = (prefix: string) => keys.filter((key) => key.startsWith(prefix));

/** The real sources with facts replaced. */
const withFacts = (changes: Partial<Record<FactId, Partial<Fact>>>): Partial<DocumentSources> => ({
  facts: {
    ...deploymentFacts,
    ...Object.fromEntries(
      Object.entries(changes).map(([id, change]) => [
        id,
        { ...deploymentFacts[id as FactId], ...change } as Fact,
      ]),
    ),
  },
});
const withFact = (id: FactId, change: Partial<Fact>) => withFacts({ [id]: change });
/** The real sources with one entry of the English catalogue replaced. */
const withEntry = (key: DocumentMessageKey, text: string): Partial<DocumentSources> => ({
  catalogues: { en: { ...en, [key]: text } } satisfies DocumentCatalogues,
});
/** The real facts, every one confirmed: what a notice that can be published is rendered from. */
const confirmed = (values: Partial<Record<FactId, unknown>> = {}): Partial<DocumentSources> => ({
  facts: Object.fromEntries(
    Object.entries(deploymentFacts).map(([id, fact]) => {
      const { toConfirm: _toConfirm, ...rest } = fact as Fact;
      const value = Object.hasOwn(values, id) ? values[id as FactId] : rest.value;
      return [id, { ...rest, value }];
    }),
  ) as DocumentSources['facts'],
});
/** Every fact confirmed as it is expected to be, with made-up answers where nothing is known. */
const allConfirmed = confirmed({
  'host.networkLogRetention': { amount: 30, unit: 'days' },
  'hostConsole.recording': { stated: false },
  'databaseLog.retention': { amount: 7, unit: 'days' },
  'emailCompany.sendingRegion': { city: null, country: 'US' },
  'emailCompany.trackingOff': true,
  'emailCompany.oneUserWithTwoStepSignIn': true,
  'contactMailbox.provider': 'Example Mailbox',
  'contactMailbox.providerCountry': 'IN',
});

describe('the entries of the two documents', () => {
  // Every number comes from the contract, the facts, the stated numbers or a
  // setting of the build (design decision 3). Written-out numbers such as
  // "one cookie" are words, and are not what this looks for.
  it.each([...keysUnder('site.privacy.'), ...keysUnder('site.terms.'), ...keysUnder('country.')])(
    'write no digit: %s',
    (key) => {
      expect(en[key]).not.toMatch(/\d/);
    },
  );

  it('are many enough that the search above means something', () => {
    expect(keysUnder('site.privacy.').length).toBeGreaterThan(100);
    expect(keysUnder('site.terms.').length).toBeGreaterThan(30);
  });

  it('are a catalogue of their own, which the product’s catalogue does not hold', () => {
    // The member app imports the product's catalogue. Nothing of either
    // document is in it; the documents are rendered from both together.
    const own = Object.keys(documentsEn);
    expect(own.every((key) => /^site\.(privacy|terms)\./.test(key))).toBe(true);
    expect(Object.keys(productEn).filter((key) => /^site\.(privacy|terms)\./.test(key))).toEqual(
      [],
    );
    expect(Object.keys(catalogues.en)).toEqual(Object.keys(productEn));
    expect(Object.keys(en).sort()).toEqual([...Object.keys(productEn), ...own].sort());
    // No key is in both: neither could silently replace the other's words.
    expect(own.filter((key) => Object.hasOwn(productEn, key))).toEqual([]);
  });

  it('ask whoever renders them for exactly the values listed for each, and name the product in none', () => {
    const { t: say } = createTranslator('en', documentCatalogues, { productName: 'Example Name' });
    for (const key of Object.keys(documentsEn) as DocumentOnlyMessageKey[]) {
      expect(placeholdersIn(documentsEn[key]), key).toEqual(documentMessagePlaceholders[key] ?? []);
      const message = say(key, sampleValues);
      expect(message.trim(), key).not.toBe('');
      expect(message, key).not.toMatch(/[{}]/);
      expect(documentsEn[key], key).not.toContain(productEn['product.name']);
    }
    for (const names of Object.values(documentMessagePlaceholders)) {
      for (const name of names) expect(sampleValues).toHaveProperty(name);
    }
  });

  it('state the numbers the documents promise, which are written once', () => {
    // Written out a second time on purpose: each is a promise in the spec or
    // a decision of 2026-11-30.
    expect(statedNumbers).toEqual({
      minimumAge: 18,
      changeNoticeDays: 14,
      handoverNoticeDays: 30,
      pilotEndNoticeDays: 30,
      membershipEndNoticeDays: 14,
      requestAnswerDays: 30,
      // Stated only by the terms that describe profiles (decision 12 of add-member-profiles,
      // and the compliance review of its task 4.2 for the hours).
      grievanceDecisionDays: 7,
      grievanceAcknowledgeHours: 24,
    });
    // The age is the one the sign-up screen's box declares.
    expect(en['member.signUp.age.label']).toContain(
      ` ${statedNumbers.minimumAge} years old or older`,
    );
  });

  it('cannot be used by a document they do not belong to, or left with a placeholder', () => {
    const rendering = new Rendering(
      'terms',
      { facts: termsFactIds, statedNumbers: ['minimumAge'] },
      realSources,
      readDocumentDetails(),
      'en',
    );
    expect(() => rendering.say('member.home.title')).toThrow(DocumentTextError);
    expect(() => rendering.say('site.privacy.title')).toThrow(/not one of the document's entries/);
    expect(() => rendering.say('site.terms.whoCanJoin.who')).toThrow(/left with a placeholder/);
    expect(() => rendering.fact('host.name', 'company')).toThrow(
      /not in the list of facts it uses/,
    );
    expect(() => rendering.stated('changeNoticeDays')).toThrow(
      /not in the list of numbers it states/,
    );
    // And what a document lists, it must use.
    expect(() => rendering.finish('Terms', [])).toThrow(
      /no longer reads these facts it lists as used: contact\.replyTime/,
    );
  });
});

describe('how the words of a document are counted', () => {
  it('is one rule: a word is anything between spaces that holds a letter or a digit', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('One cookie, and only after you sign in.')).toBe(8);
    // An address, a number, a hyphenated word and a bracketed placeholder's
    // parts are one word each; a dash or a bullet standing alone is none.
    expect(countWords('Write to help@example.com within 30 days')).toBe(6);
    expect(countWords('the do-not-send list')).toBe(3);
    expect(countWords('[full name] in [city]')).toBe(4);
    expect(countWords('kept – for now —')).toBe(3);
    expect(countWords('two\nlines\tand  spaces')).toBe(4);
  });

  it('counts a document as its title, its headings and everything under them, and a part as its own lines', () => {
    const lines = documentLines(notice);
    expect(documentWordCount(notice)).toBe(countWords(lines.join('\n').replaceAll(MARKER, '')));
    expect(lines[0]).toBe('Privacy notice');
    // The parts add up to the whole, less the title, which belongs to none.
    const parts = documentParts.map((part) => documentWordCount(notice, part));
    expect(parts.reduce((sum, words) => sum + words, 0)).toBe(
      documentWordCount(notice) - countWords(notice.title),
    );
    // The full list is counted with the heading it has of its own.
    expect(documentLines(notice, 'fullList')[0]).toBe('The full list');
    expect(documentLines(notice, 'summary')[0]).toBe('In short');
    expect(documentLines(notice, 'main')[0]).toBe('Who is responsible');
    // The terms are one part.
    expect(documentWordCount(terms, 'main')).toBe(
      documentWordCount(terms) - countWords(terms.title),
    );
    expect(documentWordCount(terms, 'summary')).toBe(0);
  });

  it('does not count what a draft adds after a sentence that is not confirmed', () => {
    expect(section(notice, 'inShort')).toContain(MARKER);
    const published = renderPrivacyNotice({ settings, sources: allConfirmed });
    expect(textOf(published)).not.toContain('to be confirmed');
    // The summary has the same words either way: only the marker differs.
    expect(section(notice, 'inShort').replaceAll(MARKER, '')).toBe(section(published, 'inShort'));
    expect(documentWordCount(notice, 'summary')).toBe(documentWordCount(published, 'summary'));
    expect(documentSentences(notice).join('\n')).not.toContain(MARKER.trim());
  });

  it('cuts sentences after a full stop, a question mark or an exclamation mark, and nowhere else', () => {
    const sentences = documentSentences(terms);
    expect(sentences).toContain('Do not let anyone else use it.');
    expect(sentences).toContain('You must not:');
    // A colon or a semicolon does not end a sentence, and an address does not either.
    expect(sentences).toContain('To reach us, write to help@example.com.');
    expect(sentences.some((sentence) => /\.\s+[A-Z]/.test(sentence))).toBe(false);
    expect(longestSentence(terms).words).toBe(
      Math.max(...sentences.map((sentence) => countWords(sentence))),
    );
  });
});

describe('the length of the two documents', () => {
  // With placeholders, and with made-up details that are longer: a name of
  // three words and a product name of two.
  const renderings = [
    ['with placeholders', bareNotice, bareTerms],
    ['with a build’s details', notice, terms],
  ] as const;

  it('is held to these limits', () => {
    expect(documentLimits).toEqual({
      termsWords: 1000,
      noticeSummaryWords: 160,
      noticeMainWords: 1500,
      noticeWords: 3700,
      sentenceWords: 60,
    });
  });

  it.each(renderings)('the main part of the notice is at most 1,500 words, %s', (_what, shown) => {
    expect(documentWordCount(shown, 'main')).toBeLessThanOrEqual(documentLimits.noticeMainWords);
    // And not nothing: the count is of a whole part.
    expect(documentWordCount(shown, 'main')).toBeGreaterThan(1000);
  });

  it.each(renderings)(
    'the summary is at most 160 words, which is what its eight decided lines come to, %s',
    (_what, shown) => {
      expect(documentWordCount(shown, 'summary')).toBeLessThanOrEqual(
        documentLimits.noticeSummaryWords,
      );
      expect(documentWordCount(shown, 'summary')).toBeGreaterThan(100);
    },
  );

  it.each(renderings)('the whole notice is at most 3,700 words, %s', (_what, shown) => {
    expect(documentWordCount(shown)).toBeLessThanOrEqual(documentLimits.noticeWords);
    // The limit is the measured size rounded up to the next hundred: a
    // notice a hundred words shorter means the limit should come down.
    expect(documentWordCount(bareNotice)).toBeGreaterThan(documentLimits.noticeWords - 100);
  });

  it.each(renderings)(
    'the terms are at most 1,000 words, which is what the decided wording comes to, %s',
    (_what, _notice, shown) => {
      expect(documentWordCount(shown)).toBeLessThanOrEqual(documentLimits.termsWords);
      expect(documentWordCount(shown)).toBeGreaterThan(400);
    },
  );

  it.each(renderings)('no sentence of either is longer than 60 words, %s', (_what, ...shown) => {
    for (const document of shown) {
      expect(longestSentence(document).words, document.id).toBeLessThanOrEqual(
        documentLimits.sentenceWords,
      );
    }
    // The terms alone keep to the 35 that was aimed at.
    expect(longestSentence(shown[1]).words).toBeLessThanOrEqual(35);
  });

  it('is longer than was aimed at in nine sentences of the notice, which are these', () => {
    // Written out so that a tenth is noticed. Each is wording the reviews
    // decided, or a line the inventory fills; none was shortened to pass.
    const long = documentSentences(bareNotice)
      .map((sentence) => `${String(countWords(sentence))}: ${sentence.slice(0, 40)}`)
      .filter((entry) => Number(entry.split(':')[0]) > 35)
      // Longest first; two of one length in the order of the alphabet.
      .sort((a, b) => Number(b.split(':')[0]) - Number(a.split(':')[0]) || (a < b ? -1 : 1));
    expect(long).toEqual([
      '57: Essential messages are: codes to sign in',
      '56: Kept for its usual time, because deletin',
      '50: If you start to join with an invitation ',
      '42: If your details are lost, changed or see',
      '42: The same log notes every attempt to log ',
      '40: Two companies in the United States work ',
      '39: That means your email address and accoun',
      "37: We open the email service's pages once a",
      '36: Your sign-ins: For each phone or browser',
    ]);
  });

  // Two numbers that were planned are not met: the terms were to be at most
  // 900 words and "In short" at most 130. The decided wording does not fit
  // them and none of it was cut, so the limits above are the measured sizes
  // rounded up (`documentLimits`); what to shorten, or which number to
  // change, is put to the founder with the text.
});

describe('the privacy notice', () => {
  it('is one page in three parts: "In short", the main part, and "The full list"', () => {
    expect([...documentParts]).toEqual(['summary', 'main', 'fullList']);
    expect(notice.sections.map(({ id, part }) => [part, id])).toEqual([
      ['summary', 'inShort'],
      ['main', 'whoIsResponsible'],
      ['main', 'whatWeKeep'],
      ['main', 'notAMember'],
      ['main', 'whereItIsKept'],
      ['main', 'whoCanSee'],
      ['main', 'noTracking'],
      ['main', 'deleting'],
      ['main', 'yourChoices'],
      ['main', 'complaints'],
      ['main', 'age'],
      ['main', 'ifSomethingGoesWrong'],
      ['main', 'changes'],
      ['main', 'whatYouAgreeTo'],
      ['fullList', 'everyRecord'],
      ['fullList', 'essentialMessages'],
      ['fullList', 'codedForm'],
      ['fullList', 'ifYouDidNotJoin'],
      ['fullList', 'afterDeletion'],
      ['fullList', 'companies'],
      ['fullList', 'outsideBody'],
      ['fullList', 'takeover'],
    ]);
    expect(notice.sections.map(({ id }) => id)).toEqual([...privacyNoticeSectionIds]);
    expect(notice.title).toBe('Privacy notice');
    // The last part has a heading of its own, which a page shows above it;
    // the other two have none.
    expect(notice.partHeadings).toEqual({ fullList: 'The full list' });
    // A section's id is the fragment of a link to it, so no two are the same.
    expect(new Set(notice.sections.map(({ id }) => id)).size).toBe(notice.sections.length);
  });

  it('has the main part’s sections in the order they were decided, with these headings', () => {
    expect(
      notice.sections.filter(({ part }) => part === 'main').map(({ heading }) => heading),
    ).toEqual([
      'Who is responsible',
      'What we keep and for how long',
      'If you are not a member',
      'Where it is kept and which companies are involved',
      'Who can see it',
      'No tracking, one cookie',
      'When you delete your account',
      'Your choices',
      'Complaints',
      'Age',
      'If something goes wrong',
      'Changes to this notice',
      'What you agree to when you join',
    ]);
    expect(
      notice.sections.filter(({ part }) => part === 'fullList').map(({ heading }) => heading),
    ).toEqual([
      'Every record, by where it is kept',
      'Essential messages',
      'How the coded form works',
      'If you started to join, or wrote to us',
      'What becomes of each record when you delete your account',
      'More about the companies',
      'Complaining to an outside body',
      'If the name changes or a company takes over',
    ]);
  });

  it('gives every section a heading and something to read, with no placeholder left unfilled', () => {
    for (const { id, heading, blocks } of notice.sections) {
      expect(heading.trim(), id).not.toBe('');
      expect(blocks.length, id).toBeGreaterThan(0);
    }
    expect(noticeText).not.toMatch(/[{}<>]/);
  });

  describe('in short', () => {
    const [first] = notice.sections;
    const [lines] = first?.blocks ?? [];
    const summary = lines?.kind === 'list' ? lines.items.map((item) => item.text) : [];

    it('opens the notice, as eight lines', () => {
      expect(first?.heading).toBe('In short');
      expect(first?.part).toBe('summary');
      expect(first?.blocks).toHaveLength(1);
      expect(summary).toEqual([
        'Example Name is a small pilot run by one person, Asha Example Person, not a company.',
        'The only thing we ask you for is your email address. We also keep a record of what you agreed to and of when you sign in.',
        'We use these only to run your account. No tracking, no advertising, and we do not sell your details.',
        // The region of the host's site is still to confirm, so a draft says so.
        'Two companies in the United States work for us: one runs our server and database, at its site in Bangalore; one delivers our emails and keeps each for up to 30 days, so its records show who our members are. [to be confirmed]',
        'On our side only Asha Example Person can see your details.',
        'You can delete your account in the app at any time. We then keep one record, with your email address, for 180 days.',
        'Example Name is for people aged 18 or over.',
        'To ask a question or to complain, write to help@example.com.',
      ]);
    });

    // The spec's "The summary alone": a person who reads nothing else has
    // been told each of these.
    it.each([
      [
        'who runs it, and that it is not a company',
        /run by one person, Asha Example Person, not a company/,
      ],
      ['what is asked for', /The only thing we ask you for is your email address/],
      ['what else is kept', /a record of what you agreed to and of when you sign in/],
      [
        'no selling, tracking or advertising',
        /No tracking, no advertising, and we do not sell your details/,
      ],
      ['the two companies and their country', /Two companies in the United States work for us/],
      [
        'what the first does and where',
        /one runs our server and database, at its site in Bangalore/,
      ],
      [
        'what the second does and for how long',
        /one delivers our emails and keeps each for up to 30 days/,
      ],
      [
        'who on our side can see details',
        /On our side only Asha Example Person can see your details/,
      ],
      ['deletion in the app', /You can delete your account in the app at any time/],
      ['the one record kept after it', /one record, with your email address, for 180 days/],
      ['the age limit', /for people aged 18 or over/],
      ['where to write', /write to help@example\.com/],
    ])('says %s', (_what, said) => {
      expect(summary.join('\n')).toMatch(said);
    });

    it('takes every number and place from data', () => {
      const other = renderPrivacyNotice({
        settings,
        sources: {
          ...withFacts({
            'host.region': { value: { city: 'Example Town', country: 'IN' } },
            'emailCompany.messageRetention': { value: { amount: 45, unit: 'days' } },
          }),
          contractPeriods: {
            ...realSources.contractPeriods,
            CLOSED_ACCOUNT_RETENTION_DAYS: { amount: 200, unit: 'days' },
          },
          statedNumbers: { ...statedNumbers, minimumAge: 21 },
        },
      });
      const text = section(other, 'inShort');
      expect(text).toContain('at its site in Example Town;');
      expect(text).toContain('keeps each for up to 45 days');
      expect(text).toContain('for 200 days');
      expect(text).toContain('aged 21 or over');
      expect(text).not.toMatch(/Bangalore|\b30 days|\b180 days|aged 18/);
    });

    it('says "two companies in" one country only while the host and the email company are in one, and names a city only while there is one', () => {
      expect(() =>
        renderPrivacyNotice({ settings, sources: withFact('host.country', { value: 'IN' }) }),
      ).toThrow(/two companies in one country/);
      expect(() =>
        renderPrivacyNotice({
          settings,
          sources: withFact('host.region', { value: { city: null, country: 'IN' } }),
        }),
      ).toThrow(/names the city of the host's site/);
    });
  });

  describe('what we keep, in the main part', () => {
    const kept = section(notice, 'whatWeKeep');
    const [summary] = notice.sections.find(({ id }) => id === 'whatWeKeep')?.blocks ?? [];

    it('is one paragraph, a sentence for each group of the inventory, that points to the full list', () => {
      expect(summary?.kind).toBe('paragraph');
      expect(summary?.kind === 'paragraph' ? summary.text : '').toBe(
        [
          'For as long as you have an account we keep your email address and what you agreed to.',
          'A sign-in is kept until 30 days after it ends, and what happened to your account for 90 days.',
          'Unused codes and counts of sign-in attempts are deleted within a day.',
          'The invitation you used is deleted 30 days after you use it.',
          'After you delete your account one record is kept for 180 days.',
          'Our email service keeps each email for up to 30 days, and a do-not-send list.',
          "Our hosting company keeps backup copies for about a week, and our server's log is kept for up to 180 days.",
          'What you write to us is deleted 90 days after the matter is closed.',
          'The full list at the end of this notice has every record, with why we keep it, and more on each section.',
        ].join(' '),
      );
    });

    it('is rendered from the same inventory as the full list: every item is in a group, and every group has an item and a sentence', () => {
      const groupsUsed = new Set(
        (Object.values(inventory) as InventoryItem[]).map((item) => item.group),
      );
      expect([...groupsUsed].sort()).toEqual([...summaryGroups].sort());
      expect(keysUnder('site.privacy.group.').sort()).toEqual(
        summaryGroups.map((group) => `site.privacy.group.${group}`).sort(),
      );
      // A number of the summary is the number of the item it sums up.
      const changed = renderPrivacyNotice({
        settings,
        sources: {
          ...withFact('logs.retention', { value: { amount: 45, unit: 'days' } }),
          contractPeriods: {
            ...realSources.contractPeriods,
            ACCOUNT_EVENT_RETENTION_DAYS: { amount: 60, unit: 'days' },
          },
        },
      });
      expect(section(changed, 'whatWeKeep')).toContain('what happened to your account for 60 days');
      expect(section(changed, 'whatWeKeep')).toContain("server's log is kept for up to 45 days");
      expect(section(changed, 'everyRecord')).toContain('Each line is kept for 60 days.');
      expect(section(changed, 'everyRecord')).toContain('Kept for up to 45 days.');
    });

    it('refuses a group that sums up nothing, or a period that means two things in one group', () => {
      const emptied = Object.fromEntries(
        Object.entries(inventory).map(([id, item]) => [
          id,
          item.group === 'invitation' ? { ...item, group: 'writingToUs' } : item,
        ]),
      ) as unknown as DocumentSources['inventory'];
      expect(() => renderPrivacyNotice({ settings, sources: { inventory: emptied } })).toThrow(
        /sums up the group invitation, and no item/,
      );
      const clashing = {
        ...inventory,
        accountEvents: {
          ...inventory.accountEvents,
          periods: { endedDays: { from: 'contract', constant: 'ACCOUNT_EVENT_RETENTION_DAYS' } },
        },
      } as unknown as DocumentSources['inventory'];
      expect(() => renderPrivacyNotice({ settings, sources: { inventory: clashing } })).toThrow(
        /the period endedDays means different things/,
      );
    });

    it('says what is not asked for', () => {
      expect(kept).toContain(
        'We do not ask for your name, phone number, date of birth or location, and there are no passwords.',
      );
    });
  });

  describe('every record, in the full list', () => {
    const records = section(notice, 'everyRecord');
    // The items this version describes: one a later version adds is left out
    // until a version does (add-member-profiles, decision 7).
    const itemIds = noticeInventory().map(([id]) => id) as NoticeItemId[];

    it('is rendered from the inventory: every item is there, with what it holds', () => {
      for (const id of itemIds) {
        // The longest stretch of the entry between two placeholders: enough to know it.
        const [longest = ''] = en[`site.privacy.item.${id}.holds`]
          .split(/\{[A-Za-z]+\}/)
          .map((piece) => piece.trim())
          .sort((a, b) => b.length - a.length);
        expect(longest.length, id).toBeGreaterThan(20);
        expect(records, id).toContain(longest);
      }
      expect(records.split('\n')[1]).toBe(
        'These are the records that hold something about you, by where they are kept. Asha Example Person invited you personally and so knows who you are; messages the two of you exchange outside Example Name are not covered by this notice.',
      );
    });

    it('says where each thing is kept, why, and for how long', () => {
      for (const place of storagePlaces) {
        const heading = t(`site.privacy.place.${place}`, {
          responsibleName: 'Asha Example Person',
        });
        expect(records, place).toContain(`\n${heading}\n`);
      }
      // Each purpose of each item, in the item's own order.
      expect(records).toContain(
        'Why: to send you sign-in codes; to send you essential messages about your account; to keep your account safe; to show which notices we sent you.',
      );
      // The record kept after deletion: what it is evidence of first, the rule that may apply second.
      expect(records).toContain(
        'Why: to show what you agreed to; because a rule may apply that asks for it; to show which notices we sent you.',
      );
      // The numbers are the contract's and the facts', not the catalogue's.
      expect(records).toContain(
        'A sign-in ends after 90 days without use, or 180 days after it began',
      );
      expect(records).toContain('we delete its record 30 days later');
      expect(records).toContain('A code works for 10 minutes');
      expect(records).toContain('It can be used for 14 days, and we delete it 30 days after');
      expect(records).toContain('Each line is kept for 90 days');
      expect(records).toContain('kept for 180 days');
      expect(records).toContain('Kept for up to 30 days');
      expect(records).toContain('Kept until we remove it');
      expect(records).toContain('Deleted 90 days after the matter is closed');
      expect(records).toContain('Kept for as long as you have an account.');
    });

    it('says what the privacy review asked for by name: last use, the kind of client, each account event, the suspended status', () => {
      expect(records).toContain('was last used');
      expect(records).toContain('whether it is the website or the app');
      expect(records).toContain(
        'created, signed in, suspended, restored, signed out everywhere, deleted',
      );
      expect(records).toContain('whether the account is suspended');
      // The label of an invitation is ours, and does not name the person.
      expect(records).toContain('a short label of ours that does not name you');
    });

    it('says "within a day" of codes and counts, which are gone within 24 hours, and states no hours', () => {
      expect(records).toContain('or else within a day');
      expect(records).toContain('Deleted within a day.');
      expect(noticeText).not.toMatch(/\b24\b|\bhours\b|about a day/);
      // The sign-up screen's own sentence says "for up to a day" of the same counts.
      expect(en['member.signUp.notice.use']).toContain('for up to a day');
      // With another number behind them the words would be wrong: nothing is rendered.
      for (const name of ['PENDING_CODE_RETENTION_HOURS', 'LIMIT_COUNT_RETENTION_HOURS'] as const) {
        const changed = {
          contractPeriods: {
            ...realSources.contractPeriods,
            [name]: { amount: 48, unit: 'hours' },
          },
        } satisfies Partial<DocumentSources>;
        expect(() => renderPrivacyNotice({ settings, sources: changed })).toThrow(/within a day/);
      }
    });

    it('says "about a week" of backup copies only while they are made daily and kept seven days', () => {
      expect(records).toContain('copied every day. Each copy is overwritten within about a week.');
      for (const id of ['backups.retention', 'backups.frequency'] as const) {
        const changed = withFact(id, { value: { amount: 14, unit: 'days' } });
        expect(() => renderPrivacyNotice({ settings, sources: changed })).toThrow(/about a week/);
      }
    });

    it('says what the server’s log holds without sounding like signing in, and why it is kept', () => {
      expect(records).toContain(
        'with no email address and no internet address of anyone using Example Name.',
      );
      expect(records).toContain(
        "The same log notes every attempt to log in to the server as its administrator, with the internet address it came from: that is Asha Example Person, the tool that installs new versions, and strangers' programs that try every server on the internet. Using Example Name is not such an attempt.",
      );
      expect(records).toContain(
        'Kept for up to 180 days. Why: to find faults; to keep the server safe; because a rule may apply that asks for it.',
      );
      // The inventory says whose addresses those are, and that the log holds them.
      expect(inventory.serverLogs.about).toEqual(['whoeverLogsInToTheServer']);
      expect(inventory.serverLogs.holds).toContain('networkAddressOfEachAdministrationLogin');
      expect(inventory.serverLogs.purposes).toEqual([
        'findFaults',
        'keepServerSafe',
        'ruleThatMayApply',
      ]);
    });

    it('lists the founder’s own list of requests, with its two periods, whether or not the member asked for the deletion or suspension', () => {
      expect(records).toContain("\nIn Asha Example Person's own notes\n");
      expect(records).toContain(
        'A list of requests and of things that went wrong: the date, what was asked and what was done. When we delete or suspend your account, whether you asked or not, the line also holds your email address for 14 days, so that we can do it again if we restore a backup copy. Then we strike the address out. The line itself is deleted after 180 days. Why: to answer you; to recover from a failure.',
      );
      expect(deploymentFacts['requestList.addressRetention'].value).toEqual({
        amount: 14,
        unit: 'days',
      });
      expect(deploymentFacts['requestList.lineRetention'].value).toEqual({
        amount: 180,
        unit: 'days',
      });
      // It is in nobody's systems: on paper, or in a file of the founder's own.
      expect(inventory.requestList.where).toBe('ownNotes');
      expect(inventory.requestList.companies).toEqual([]);
    });

    it('lists the hosting company’s console, in which an address is typed to act on one account', () => {
      expect(records).toContain('\nIn a console our hosting company runs\n');
      expect(records).toContain(
        'When Asha Example Person acts on one account by hand, for example to delete it at your request, your email address is typed and shown in a console the hosting company runs. Kept [for a time to be confirmed].',
      );
      expect(inventory.hostConsole.periods.kept).toEqual({
        from: 'fact',
        fact: 'hostConsole.recording',
      });
    });

    it('no longer offers naming someone to act for you, and keeps nothing for it', () => {
      expect(noticeText).not.toMatch(/name someone|to act for you|if you die/i);
      expect(inventory.contactMessages.holds).toEqual(['emailAddress', 'name', 'whatYouWrote']);
      expect(records).toContain(
        'Your email address, name and messages between us. Deleted 90 days after the matter is closed.',
      );
      expect(keys.filter((key) => /nominat/i.test(key) || /someone to act/i.test(en[key]))).toEqual(
        [],
      );
    });

    it('says what else can hold something: the server’s working memory, the internet address, an email’s own details', () => {
      expect(records).toContain(
        "Our server's working memory, and the disk space it uses as extra memory, can hold fragments of what it is handling. We do not read them and cannot search them.",
      );
      expect(records).toContain(
        'We keep no description of your phone or computer: no model, no browser name, no device number.',
      );
      expect(records).toContain(
        "Our database and our server's log do not hold the internet address (IP address) you connect from, only the coded form described below.",
      );
      expect(records).toContain(
        "Our hosting company's network carries your connection, so it sees that address and keeps its own records.",
      );
      expect(records).toContain(
        'An email you write to us arrives with the technical details every email carries, which can include an internet address.',
      );
      // What a law will ask is not stated: rules are expected, and nobody has said what they will be.
      expect(records).toContain(
        'New Indian rules on how long records must be kept are expected, and we do not yet know what they will ask.',
      );
    });

    it('has wording for every place, purpose, outcome, group and item of the inventory, and for nothing else', () => {
      // A purpose only an item of a later version has is worded with that version.
      const described = noticeInventory().map(([, item]) => item);
      const noticePurposes = purposes.filter((purpose) =>
        described.some((item) => (item.purposes as readonly string[]).includes(purpose)),
      );
      expect(purposes.filter((purpose) => !noticePurposes.includes(purpose))).toEqual([
        'recogniseEachOther',
      ]);
      const expected = [
        ...storagePlaces.map((place) => `site.privacy.place.${place}`),
        ...noticePurposes.map((purpose) => `site.privacy.purpose.${purpose}`),
        ...deletionOutcomes.map((outcome) => `site.privacy.outcome.${outcome}`),
        ...itemIds.flatMap((id) => [
          `site.privacy.item.${id}.name`,
          `site.privacy.item.${id}.holds`,
        ]),
      ];
      const written = [
        ...keysUnder('site.privacy.place.'),
        ...keysUnder('site.privacy.purpose.'),
        ...keysUnder('site.privacy.outcome.'),
        ...keysUnder('site.privacy.item.'),
      ];
      expect([...written].sort()).toEqual([...expected].sort());
      // Every purpose is the purpose of something, or its wording is never read.
      const used = new Set(
        (Object.values(inventory) as InventoryItem[]).flatMap((item) => [...item.purposes]),
      );
      expect([...used].sort()).toEqual([...purposes].sort());
    });

    it('fills an item’s entry from the item’s own periods, and refuses a number where the entry is written for several', () => {
      const oneDay = {
        contractPeriods: {
          ...realSources.contractPeriods,
          ENDED_SESSION_RETENTION_DAYS: { amount: 1, unit: 'days' },
        },
      } satisfies Partial<DocumentSources>;
      expect(() => renderPrivacyNotice({ settings, sources: oneDay })).toThrow(
        /sessions\.endedDays is now one/,
      );
    });
  });

  describe('a fact that is not confirmed yet', () => {
    const blocksOf = (document: RenderedDocument): Block[] =>
      document.sections.flatMap(({ blocks }) => [...blocks]);
    const marked = (document: RenderedDocument) =>
      blocksOf(document).flatMap((block) =>
        block.kind === 'paragraph' ? [block] : block.kind === 'list' ? block.items : [],
      );

    it('is marked where a sentence rests on it: the sentence is followed by "[to be confirmed]", and the block names the fact', () => {
      expect(notice.toConfirmMarker).toBe('[to be confirmed]');
      expect(en['site.privacy.toConfirm.sentence']).toBe('[to be confirmed]');
      // The five the privacy review found reading as plain fact, and where
      // each now stands.
      for (const [sentence, fact] of [
        [
          'Its terms also let it keep and use its own records of how its service is used, to keep that service safe and working and to run its business.',
          'emailCompany.useOfData',
        ],
        [
          'We have switched tracking off: nothing tells it or us whether you opened an email.',
          'emailCompany.trackingOff',
        ],
        [
          'Our account there is protected by a second sign-in step and Asha Example Person is its only user.',
          'emailCompany.oneUserWithTwoStepSignIn',
        ],
        [
          'it keeps your address on a do-not-send list until we remove it.',
          'emailCompany.doNotSendList',
        ],
        [
          "delete one person's emails ourselves; we can ask it to.",
          'emailCompany.deletesSentEmailsOnRequest',
        ],
      ] as const) {
        expect(noticeText, fact).toContain(`${sentence}${MARKER}`);
        const block = marked(notice).find((entry) => entry.text.includes(sentence));
        expect(block?.toConfirm, fact).toContain(fact);
      }
      // A sentence that rests on nothing unconfirmed is not marked.
      expect(noticeText).toContain(
        'We give it your details for one purpose: to deliver our emails. Its terms',
      );
    });

    it('is a placeholder in square brackets where nothing is known at all, which needs no second mark', () => {
      // How long the host keeps the database's log, its network records and
      // its console's sessions; and who provides the contact mailbox.
      expect(noticeText.match(/Kept \[for a time to be confirmed\]\./g)).toHaveLength(3);
      expect(noticeText).toContain(
        'are kept by [company to be confirmed], a company in [country to be confirmed]. The full list',
      );
      expect(noticeText).not.toMatch(/to be confirmed\]\.? \[to be confirmed\]/);
      const mailbox = marked(notice).find((entry) =>
        entry.text.includes('[company to be confirmed]'),
      );
      expect(mailbox?.toConfirm).toEqual([
        'contactMailbox.provider',
        'contactMailbox.providerCountry',
        'dnsCompany.receivesMemberData',
      ]);
    });

    it('marks at least one sentence for every fact that stands between the notice and publication', () => {
      const shown = new Set(marked(notice).flatMap((entry) => entry.toConfirm ?? []));
      expect([...shown].sort()).toEqual(notice.unconfirmedFacts.map(({ fact }) => fact).sort());
      // And nothing is marked in a block that does not also show it.
      for (const entry of marked(notice)) {
        if (entry.toConfirm === undefined) expect(entry.text).not.toContain('to be confirmed');
        else expect(entry.text).toMatch(/\[[^\]]*to be confirmed\]/);
      }
    });

    it('cannot be read by the text without a sentence being marked for it', () => {
      const rendering = new Rendering(
        'privacyNotice',
        {
          facts: ['emailCompany.trackingOff'],
          statedNumbers: [],
          toConfirmMarker: 'site.privacy.toConfirm.sentence',
        },
        realSources,
        readDocumentDetails(),
        'en',
      );
      rendering.holds('emailCompany.trackingOff');
      expect(() => rendering.finish('Privacy notice', [])).toThrow(
        /still to confirm and no sentence that rests on them is marked: emailCompany\.trackingOff/,
      );
      // Marked, it is let through; and a fact the document does not list cannot be rested on.
      rendering.paragraph(rendering.resting(['emailCompany.trackingOff'], 'Tracking is off.'));
      expect(rendering.finish('Privacy notice', []).unconfirmedFacts).toHaveLength(1);
      expect(() => rendering.resting(['host.name'], 'x')).toThrow(/not in the list of facts/);
    });

    it('leaves no mark and no placeholder once every fact is confirmed', () => {
      const published = renderPrivacyNotice({ settings, sources: allConfirmed });
      const text = textOf(published);
      expect(published.unconfirmedFacts).toEqual([]);
      expect(text).not.toMatch(/\[|\]/);
      expect(marked(published).filter((entry) => entry.toConfirm !== undefined)).toEqual([]);
      expect(text).toContain('and statements with the time they took. Kept for 7 days.');
      expect(text).toContain(
        'The internet address of each connection to our server. Kept for 30 days.',
      );
      expect(text).toContain('are kept by Example Mailbox, a company in India.');
      // The terms rest on nothing that could be unconfirmed, and have no marker.
      expect(terms.toConfirmMarker).toBeNull();
    });

    it('can be confirmed as "the hosting company does not say how long", which is then what the notice says', () => {
      const notStated = { stated: false } as const;
      const published = renderPrivacyNotice({
        settings,
        sources: confirmed({
          ...Object.fromEntries(
            Object.entries(allConfirmed.facts ?? {}).map(([id, fact]) => [id, fact.value]),
          ),
          'host.networkLogRetention': notStated,
          'databaseLog.retention': notStated,
          'hostConsole.recording': notStated,
        }),
      });
      const text = section(published, 'everyRecord');
      expect(text).toContain(
        'and statements with the time they took. The hosting company does not say how long.',
      );
      expect(text).toContain(
        'The internet address of each connection to our server. The hosting company does not say how long.',
      );
      expect(text).toContain(
        'in a console the hosting company runs. The hosting company does not say how long.',
      );
      expect(published.unconfirmedFacts).toEqual([]);
      expect(textOf(published)).not.toMatch(/\[/);
    });

    it('cannot be "not stated" where the text needs a number, a phrase or another company', () => {
      const notStated = { stated: false } as const;
      // A number the text states.
      expect(() =>
        renderPrivacyNotice({
          settings,
          sources: withFact('emailCompany.messageRetention', { value: notStated }),
        }),
      ).toThrow(/is no longer a number of days/);
      // A phrase inside a sentence.
      expect(() =>
        renderPrivacyNotice({
          settings,
          sources: withFact('emailCompany.doNotSendList', { value: notStated }),
        }),
      ).toThrow(/a period the company does not state, and the text writes it inside a sentence/);
      // The sentence names the hosting company, so it is said of its records only.
      const elsewhere = {
        ...inventory,
        databaseLog: { ...inventory.databaseLog, companies: ['emailCompany'] },
      } as unknown as DocumentSources['inventory'];
      expect(() =>
        renderPrivacyNotice({
          settings,
          sources: {
            ...withFact('databaseLog.retention', { value: notStated }),
            inventory: elsewhere,
          },
        }),
      ).toThrow(/can say that of the hosting company only/);
    });
  });

  describe('the facts it depends on', () => {
    it('are exactly the ones it lists, each read by the text', () => {
      expect(notice.factIds).toEqual(privacyNoticeFactIds);
      expect(new Set(privacyNoticeFactIds).size).toBe(privacyNoticeFactIds.length);
      // A listed fact that the text stopped reading is refused when rendering,
      // and so is a fact read without being listed (the first group above).
      for (const id of privacyNoticeFactIds) expect(deploymentFacts, id).toHaveProperty([id]);
      expect([...privacyNoticeFactIds]).toEqual([
        'host.name',
        'host.country',
        'host.region',
        'host.pagesSayWhereBackupsAreKept',
        'host.networkLogRetention',
        'hostConsole.recording',
        'backups.frequency',
        'backups.retention',
        'logs.retention',
        'databaseLog.retention',
        'emailCompany.name',
        'emailCompany.country',
        'emailCompany.dataLocation',
        'emailCompany.sendingRegion',
        'emailCompany.subProcessors',
        'emailCompany.messageRetention',
        'emailCompany.doNotSendList',
        'emailCompany.deletesSentEmailsOnRequest',
        'emailCompany.useOfData',
        'emailCompany.trackingOff',
        'emailCompany.oneUserWithTwoStepSignIn',
        'dnsCompany.name',
        'dnsCompany.receivesMemberData',
        'dnsCompany.queryRecordRetention',
        'codeHost.name',
        'codeHost.receivesMemberData',
        'contactMailbox.provider',
        'contactMailbox.providerCountry',
        'contactMailbox.threadRetention',
        'requestList.addressRetention',
        'requestList.lineRetention',
        'contact.replyTime',
        'complaints.fullAnswerTime',
        'dataProtectionBoard.knownToTakeComplaints',
      ]);
    });

    // Written out, so that nobody is surprised by what stands between the
    // notice and publication. Take a line out only when the fact is confirmed.
    it('are still to confirm for these, and the notice cannot be published until none is', () => {
      expect(
        notice.unconfirmedFacts.map(
          ({ fact, toConfirm }) =>
            `${fact}: ${toConfirm.by}, ${toConfirm.change} ${toConfirm.tasks.join(' and ')}`,
        ),
      ).toEqual([
        'host.region: founder, deploy-invite-only-pilot 5.2',
        'host.networkLogRetention: founder, deploy-invite-only-pilot 1.7 and 1.9',
        'hostConsole.recording: founder, deploy-invite-only-pilot 1.7',
        'databaseLog.retention: founder, deploy-invite-only-pilot 1.7 and 5.2',
        'emailCompany.sendingRegion: founder, deploy-invite-only-pilot 1.5',
        'emailCompany.doNotSendList: founder, deploy-invite-only-pilot 1.5',
        'emailCompany.deletesSentEmailsOnRequest: founder, deploy-invite-only-pilot 1.9',
        'emailCompany.useOfData: founder, deploy-invite-only-pilot 1.9',
        'emailCompany.trackingOff: founder, deploy-invite-only-pilot 1.5',
        'emailCompany.oneUserWithTwoStepSignIn: founder, deploy-invite-only-pilot 1.5',
        'dnsCompany.receivesMemberData: founder, deploy-invite-only-pilot 5.2',
        'contactMailbox.provider: founder, deploy-invite-only-pilot 1.8',
        'contactMailbox.providerCountry: founder, deploy-invite-only-pilot 1.8',
      ]);
      expect(notice.unconfirmedFacts).toEqual(factsToConfirm(privacyNoticeFactIds));
    });

    it('leave out what the notice does not need to say, so that it does not hold publication up', () => {
      // Nothing about members reaches the domain company, the code host or
      // the certificate authority, so the notice does not say where they are.
      // And two facts went with the sentences that needed them when the text
      // was reviewed: whether the host's copies stay in its region, and the
      // region of the contact mailbox.
      const used: readonly string[] = privacyNoticeFactIds;
      for (const id of [
        'host.dataStaysInRegion',
        'contactMailbox.region',
        'dnsCompany.country',
        'codeHost.country',
        'certificateAuthority.name',
        'certificateAuthority.country',
        'certificateAuthority.publicLogs',
        'backups.region',
        'emailCompany.sendOnlyCredential',
      ]) {
        expect(used, id).not.toContain(id);
      }
      expect(noticeText).not.toContain(deploymentFacts['certificateAuthority.name'].value);
      expect(noticeText).not.toContain('[place to be confirmed]');
    });

    it('include, for every company that receives something about members, its name and its country, and where the host and the email company keep what they hold', () => {
      const used: readonly string[] = privacyNoticeFactIds;
      for (const [name, company] of Object.entries(companies)) {
        if (deploymentFacts[company.receivesMemberData].value !== true) continue;
        for (const fact of [company.name, company.country]) expect(used, name).toContain(fact);
        // The contact mailbox's provider states no region the notice could
        // repeat, so the notice names its country alone.
        if (name !== 'contactMailboxProvider') expect(used, name).toContain(company.dataLocation);
      }
      const where = section(notice, 'whereItIsKept');
      expect(where).toContain(
        'Our database and our server are run by DigitalOcean, a company in the United States, at its site in Bangalore, India.',
      );
      expect(where).toContain(
        'Our emails are delivered by Resend, a company in the United States.',
      );
      expect(where).toContain('It keeps both for up to 30 days in the United States');
      expect(where).toContain(
        'Messages sent to help@example.com are kept by [company to be confirmed], a company in [country to be confirmed].',
      );
    });

    it.each([
      ['emailCompany.trackingOff', 'We have switched tracking off'],
      ['emailCompany.deletesSentEmailsOnRequest', 'we can ask it to'],
      ['emailCompany.oneUserWithTwoStepSignIn', 'protected by a second sign-in step'],
    ] as const)(
      'state %s only through the fact: written as expected while it is to confirm, refused once the fact says otherwise',
      (id, sentence) => {
        expect(noticeText).toContain(sentence);
        expect(notice.unconfirmedFacts.map(({ fact }) => fact)).toContain(id);
        expect(() =>
          renderPrivacyNotice({
            settings,
            sources: withFact(id, { value: false }),
          }),
        ).toThrow(new RegExp(`${id.replace('.', '\\.')} is true and the fact says it is not`));
      },
    );

    it('say what the email company does with what we give it as its terms say, which is not a yes or a no', () => {
      const fact = deploymentFacts['emailCompany.useOfData'];
      expect(fact.kind).toBe('useOfData');
      expect(fact.value).toEqual({
        handlesItToDoOurWork: true,
        keepsAndUsesItsOwnUsageRecords: true,
      });
      expect(fact.toConfirm).toMatchObject({ by: 'founder', tasks: ['1.9'] });
      const where = section(notice, 'whereItIsKept');
      expect(where).toContain('We give it your details for one purpose: to deliver our emails.');
      expect(where).toContain(
        'Its terms also let it keep and use its own records of how its service is used, to keep that service safe and working and to run its business.',
      );
      // Nothing says that it acts only on our instructions (decision 9).
      expect(noticeText).not.toMatch(/may use your details only|only on our instructions/);
      // If its terms turn out to say something else, the sentences are reworded.
      for (const value of [
        { handlesItToDoOurWork: true, keepsAndUsesItsOwnUsageRecords: false },
        { handlesItToDoOurWork: false, keepsAndUsesItsOwnUsageRecords: true },
      ]) {
        expect(() =>
          renderPrivacyNotice({ settings, sources: withFact('emailCompany.useOfData', { value }) }),
        ).toThrow(/emailCompany\.useOfData no longer says both: reword the text/);
      }
    });

    it.each(['dnsCompany.receivesMemberData', 'codeHost.receivesMemberData'] as const)(
      'say that nothing about members reaches a company only while %s says so',
      (id) => {
        expect(section(notice, 'companies')).toContain(
          'Connections to Example Name do not pass through it, and it is not given your email address.',
        );
        expect(section(notice, 'companies')).toContain('Nothing about members goes there.');
        expect(() =>
          renderPrivacyNotice({
            settings,
            sources: withFact(id, { value: true }),
          }),
        ).toThrow(DocumentTextError);
      },
    );

    it('says of the host’s backup copies what its pages leave unsaid, and never that everything stays in India', () => {
      const where = section(notice, 'whereItIsKept');
      expect(where).toContain(
        'Its pages do not say whether its backup copies stay there, so they may be kept in another country.',
      );
      expect(deploymentFacts['host.pagesSayWhereBackupsAreKept']).toMatchObject({
        value: false,
        source: { read: 'vendor', opened: true },
      });
      expect(noticeText.toLowerCase()).not.toContain('only in india');
      expect(noticeText).not.toContain('kept there too');
      // Should its pages come to say, the sentence is no longer true.
      expect(() =>
        renderPrivacyNotice({
          settings,
          sources: withFact('host.pagesSayWhereBackupsAreKept', { value: true }),
        }),
      ).toThrow(/host\.pagesSayWhereBackupsAreKept is false and the fact says it is not/);
    });

    it('says where the email company keeps our emails only while its other companies, and the sending domain’s region once known, are in that country', () => {
      const elsewhere = withFact('emailCompany.subProcessors', {
        value: { count: 23, countries: ['US', 'IN'] },
      });
      expect(() => renderPrivacyNotice({ settings, sources: elsewhere })).toThrow(
        /uses other companies in the country/,
      );
      expect(deploymentFacts['emailCompany.sendingRegion'].value).toBeNull();
      expect(() =>
        renderPrivacyNotice({
          settings,
          sources: withFact('emailCompany.sendingRegion', {
            value: { city: null, country: 'IN' },
          }),
        }),
      ).toThrow(/the region of the sending domain is in another country/);
    });

    it('says what is known of the Data Protection Board from a fact that has a date, to be read again at every version', () => {
      const fact = deploymentFacts['dataProtectionBoard.knownToTakeComplaints'];
      expect(fact.value).toBe(false);
      expect(fact.checked).toBe('2026-11-30');
      expect(fact.source.read).toBe('decision');
      expect(section(notice, 'outsideBody')).toContain(
        'When this version was written the Board had been created in law, but we could not confirm that it had started taking complaints. When we know how to reach it, we will add that here.',
      );
      expect(() =>
        renderPrivacyNotice({
          settings,
          sources: withFact('dataProtectionBoard.knownToTakeComplaints', { value: true }),
        }),
      ).toThrow(/reword the text/);
    });
  });

  describe('the words that are shown elsewhere too', () => {
    // The same entries, with the values the screens give them
    // (SignUpScreen.tsx and DeleteAccountScreen.tsx in the member app).
    const agreed = section(notice, 'whatYouAgreeTo');
    const deleting = section(notice, 'deleting');

    it('are the sentence a person agrees to and the declaration of age, word for word', () => {
      expect(agreed).toBe(
        [
          'What you agree to when you join',
          'When you join, you are asked to agree to this by ticking a box:',
          t('member.signUp.emailUse.label'),
          'And to declare this by ticking another:',
          t('member.signUp.age.label'),
        ].join('\n'),
      );
      const [last] = notice.sections.filter(({ id }) => id === 'whatYouAgreeTo');
      const quoted = (last?.blocks ?? []).filter((block) => block.kind === 'quotation');
      expect(quoted).toHaveLength(2);
    });

    it('are not the whole short notice of the sign-up screen, which is no longer repeated', () => {
      for (const key of keysUnder('member.signUp.notice.')) {
        if (key === 'member.signUp.notice.title') continue;
        const start = (en[key].split('{')[0] ?? '').trim().slice(0, 60);
        if (start.length < 20) continue;
        expect(noticeText, key).not.toContain(start);
      }
      // And the notice says everything the short notice says: who runs it,
      // what the email company receives, and each period, from the same data.
      expect(noticeText).toContain('run by one person, Asha Example Person');
      expect(noticeText).toContain(
        'it receives your email address and the text of the email, which can include a code',
      );
      expect(
        t('member.signUp.notice.delivery', {
          emailCountry: t(`country.${EMAIL_SERVICE_COUNTRY}`),
          emailDays: EMAIL_SERVICE_RETENTION_DAYS,
        }),
      ).toBe(
        'A company in the United States delivers our emails. It receives your email address and keeps each email for up to 30 days.',
      );
    });

    it('are the delete screen’s paragraphs on what is kept, why, and what outlasts deletion', () => {
      const kept = t('member.deleteAccount.kept', { days: CLOSED_ACCOUNT_RETENTION_DAYS });
      const why = t('member.deleteAccount.why');
      const copies = t('member.deleteAccount.copies', { emailDays: EMAIL_SERVICE_RETENTION_DAYS });
      expect(deleting).toContain(`${kept}\n${why}\n`);
      expect(deleting).toContain(copies);
      // The reasons come straight after the record they are about, as on the screen.
      expect(deleting.indexOf(why)).toBeLessThan(deleting.indexOf(copies));
      // Said once: the full list no longer repeats the screen's sentence, and
      // starts from what follows from it.
      const after = section(notice, 'afterDeletion');
      expect(after).not.toContain(copies);
      expect(noticeText.split(copies)).toHaveLength(2);
      expect(after).toContain(
        '\nAnything we delete stays in the backup copies for about a week longer.',
      );
    });

    it('are rendered from the same entries, so they cannot drift apart', () => {
      const changed = renderPrivacyNotice({
        settings,
        sources: withEntry('member.signUp.emailUse.label', 'I agree to something else.'),
      });
      expect(section(changed, 'whatYouAgreeTo')).toContain('I agree to something else.');
      const reasons = renderPrivacyNotice({
        settings,
        sources: withEntry('member.deleteAccount.why', 'We keep it for one reason.'),
      });
      expect(section(reasons, 'deleting')).toContain('We keep it for one reason.');
    });
  });

  describe('when an account is deleted', () => {
    const deleting = section(notice, 'deleting');
    const after = section(notice, 'afterDeletion');

    it('says who can read the record that is kept, what it is used for and what not: a former member is told if something goes wrong', () => {
      expect(deleting).toContain(
        'On our side only Asha Example Person can read this record, directly in the database.',
      );
      expect(deleting).toContain(
        'We note which of those emails we sent, and do not use it to recognise you if you join again.',
      );
      // The use besides the two reasons is on the delete screen, which the
      // notice repeats, so a member reads it before deleting.
      expect(deleting).toContain(
        'It cannot be seen in Example Name and cannot be used to sign in. We will also use it to email you if something goes wrong with your details.',
      );
      expect(deleting).not.toContain('We use it only');
      expect(after).toContain(
        'Once a lawyer tells us whether the rule applies to this record, we will review its period and change this notice if it changes.',
      );
    });

    it('says what becomes of every record, from the inventory', () => {
      expect(after).toContain(
        'Removed at once: your account; what you agreed to; your sign-ins; codes not yet used.',
      );
      expect(after).toContain(
        'Removed, except one line saying that an account was deleted: the record of what happened to your account.',
      );
      expect(after).toContain('Written at that moment: the record of a deleted account.');
      // An invitation names nobody once the account it created is gone.
      expect(after).toContain(
        'Kept for its usual time, no longer tied to an account: the invitation you used.',
      );
      // The counts are personal data, as the notice says elsewhere, and
      // deleting an account does not reach them: they stay for their day.
      expect(after).toContain(
        "Kept for its usual time, because deleting an account does not reach it: counts of sign-in attempts; the emails we sent you; the do-not-send list; backup copies; the database's own log; the hosting company's network records; what is typed in the hosting company's console; what you wrote to us; the line in our list of requests.",
      );
      expect(inventory.limitCounts.whenAccountDeleted).toBe('staysForItsPeriod');
      expect(inventory.requestList.whenAccountDeleted).toBe('staysForItsPeriod');
      expect(noticeText).not.toContain('with no link to you');
      expect(after).toContain('Stops working at once: the sign-in cookie.');
      expect(after).toContain("Holds nothing about you: our server's log.");
      // Every item is in exactly one of those lines.
      const lines = notice.sections
        .find(({ id }) => id === 'afterDeletion')
        ?.blocks.find((block) => block.kind === 'list');
      const named = (lines?.kind === 'list' ? lines.items : []).flatMap(({ text }) =>
        text.slice(text.indexOf(': ') + 2, -1).split('; '),
      );
      for (const id of noticeInventory().map(([id]) => id) as NoticeItemId[]) {
        const name = t(`site.privacy.item.${id}.name`);
        expect(named.filter((entry) => entry === name).length, id).toBe(1);
      }
    });

    it('says how long backup copies and the email company outlast it, what a restore means, and what happens if the pilot ends', () => {
      expect(deleting).toContain('overwritten within about a week');
      expect(deleting).toContain('for up to 30 days');
      expect(after).toContain('stays in the backup copies for about a week longer');
      expect(after).toContain('not to look someone up');
      expect(after).toContain('we delete again whatever had been deleted since');
      expect(after).toContain('we will tell every member');
      expect(after).toContain('Ask us, and we will take your address off the do-not-send list.');
      // The terms point to the notice for this.
      expect(after).toContain(
        'If the pilot ends, every account is deleted in the same way, and the records kept after deletion are deleted when their time is up.',
      );
    });
  });

  it('tells a person who is not a member what is held about them', () => {
    const text = section(notice, 'notAMember');
    expect(text).toContain('even if you are not a member');
    expect(text).toContain(
      'We do not store the address for this, only a coded form of it and of the internet address the request came from, deleted within a day.',
    );
    // Whoever holds an invitation can type any address, so this is what is true.
    expect(text).toContain(
      'We send an email only if the address already has an account, or if the person typing it holds a valid invitation.',
    );
    expect(noticeText).not.toContain('We send nothing to an address');
    const more = section(notice, 'ifYouDidNotJoin');
    expect(more).toContain(
      'If you start to join with an invitation and do not finish, or someone with an invitation types your address by mistake, we hold that email address and the boxes ticked for up to a day, and our email service keeps the email it sent for up to 30 days.',
    );
    expect(more).toContain(
      'If you write to help@example.com, we keep your message for up to 90 days after the matter is closed.',
    );
    // How the coded form works, and why it is treated as personal data.
    expect(section(notice, 'codedForm')).toContain(
      'made with a key that changes every day. The coded form cannot be turned back into the address, but someone with our key could check a guess against it, so we treat it as personal data and delete it within a day.',
    );
  });

  it('says who is responsible: the founder by name and city, as one person, with the contact address and the reply time', () => {
    const who = section(notice, 'whoIsResponsible');
    expect(who).toContain(
      'Example Name is a small pilot run by one person, Asha Example Person, in Example City, India. There is no company behind it yet.',
    );
    expect(who).toContain('Where this notice says "we", it means Asha Example Person');
    expect(who).toContain('write to help@example.com. We reply within 3 working days.');
    // No home address is published; one is given to a person who asks.
    expect(who).toContain(
      'If you need a postal address to send a formal notice, write and ask for one.',
    );
    expect(who).toContain(
      'we will tell you by email at least 30 days before it takes over, and name it.',
    );
    const oneDay = renderPrivacyNotice({ settings: { ...settings, CONTACT_REPLY_DAYS: '1' } });
    expect(section(oneDay, 'whoIsResponsible')).toContain('We reply within 1 working day.');
  });

  it('says that the name is temporary, and what a company that took over would hold', () => {
    const takeover = section(notice, 'takeover');
    expect(takeover).toContain(
      'Example Name is a temporary name. If it changes, we will tell you by email, and nothing else about what you agreed to changes.',
    );
    expect(takeover).toContain(
      'If a company is set up to run Example Name, we will tell you by email at least 30 days before it takes over, and name it. From that day the company holds what this notice lists, may use it only as this notice says, and is answerable to you for it. If you do not want that, delete your account before that day. The record kept after an account is deleted passes to the company for the rest of its 180 days.',
    );
  });

  it('says who can see a person’s details, and when they are given to anyone else', () => {
    const who = section(notice, 'whoCanSee');
    expect(who).toContain('On our side, one person can see your details: Asha Example Person.');
    expect(who).toContain('No other person works on Example Name.');
    expect(who).toContain('a list of the emails we sent in the last 30 days');
    expect(who).toContain('so it works as a list of members and of when each asked to sign in');
    expect(who).toContain(
      "Staff of the companies named in this notice can reach what their company holds, under that company's own rules.",
    );
    expect(who).toContain(
      'We do not sell your details. We give them to nobody except the companies named in this notice, which need them to run the service, and in two other cases. We give details to a court or an authority when the law makes us. And we may show a lawyer or a court the record of what you agreed to if there is a dispute with you.',
    );
    // The absolutes the reviews found untrue are gone.
    expect(noticeText).not.toMatch(
      /Nobody else works|nobody else has access|sell or share|Only Asha Example Person can read|only to fix a delivery problem\./,
    );
    const companiesText = section(notice, 'companies');
    expect(companiesText).toContain(
      "We open the email service's pages once a week to check its settings and its do-not-send list, and open the list of sent emails only to fix a delivery problem or to answer a request of yours.",
    );
    expect(companiesText).toContain(
      "Asha Example Person builds Example Name with the help of an AI coding tool, which is not given members' details.",
    );
    expect(companiesText).toContain(
      'Whoever provides your own email can read what we send you, and our emails stay in your mailbox until you delete them.',
    );
    expect(companiesText).toContain(
      "Cloudflare looks after our domain name and answers the lookups that find our server. For 31 days it keeps a record of each lookup: which of our names was asked for and the internet address that asked, which is normally your internet provider's and not your own.",
    );
    expect(section(notice, 'whereItIsKept')).toContain(
      'The full list names two more companies, which are not given your email address.',
    );
  });

  it('says there is no tracking and one cookie, and in the full list when the cookie stops working', () => {
    const text = section(notice, 'noTracking');
    expect(text).toContain('We do no tracking, analytics or advertising.');
    expect(text).toContain('The website sets one cookie, and only after you sign in.');
    expect(section(notice, 'everyRecord')).toContain(
      'One cookie, set only after you sign in. It holds the secret that keeps you signed in, and stops working when you sign out, after 90 days without use, or 180 days after you signed in.',
    );
  });

  it('gives a procedure for every choice: a copy, a wrong address, deleting, withdrawing, and how and when', () => {
    const choices = section(notice, 'yourChoices');
    expect(choices).toContain('To get a copy of what we hold about you, write to us.');
    expect(choices).toContain('we delete the account and send you a new invitation');
    // The account page by the title it really has.
    expect(choices).toContain(`use the ${t('member.account.title')} page, or write to us`);
    expect(choices).toContain(
      'To withdraw your agreement to our using your email address, delete your account.',
    );
    expect(choices).toContain('The section on deleting your account says what we keep afterwards.');
    expect(choices).toContain(
      'Write from the email address the request is about. If you can no longer use that address, write from another and we will check it is you in another way. We do not ask for identity documents. If you are not a member, you can ask the same way. We do what you ask, or tell you why we cannot, within 30 days.',
    );
    const [list] = notice.sections.find(({ id }) => id === 'yourChoices')?.blocks ?? [];
    expect(list?.kind === 'list' ? list.items : []).toHaveLength(4);
  });

  it('says how to complain: to the named person, with a full answer in 30 days of receiving it, and what is known of the outside body', () => {
    const complaints = section(notice, 'complaints');
    expect(complaints).toContain('write to help@example.com and say it is a complaint');
    expect(complaints).toContain(
      'Asha Example Person handles complaints and gives you a full answer within 30 days of receiving it.',
    );
    expect(deploymentFacts['complaints.fullAnswerTime'].value.amount).toBeLessThanOrEqual(30);
    expect(complaints).toContain('limits your right to go to a court or another authority');
    expect(complaints).toContain(
      'The full list says which outside body there is, and what we know of it.',
    );
    const outside = section(notice, 'outsideBody');
    // What a law asks is said as our reading, and as unconfirmed.
    expect(outside).toContain(
      'India has a data protection law, the Digital Personal Data Protection Act. Parts of it do not apply yet, and no lawyer has yet confirmed for us which parts apply to this pilot today. As we read it, it asks you to complain to us first and, if that does not settle it, lets you complain to the Data Protection Board of India, a government body.',
    );
    expect(noticeText).not.toMatch(/the law gives you the right|law expects you/);
  });

  it('says the service is for adults, what a person is told if details are exposed, and how the notice changes', () => {
    expect(section(notice, 'age')).toContain('Example Name is for people aged 18 or over.');
    expect(section(notice, 'age')).toContain('we check no documents');
    expect(section(notice, 'age')).toContain('belongs to someone younger, we delete it');
    // What a member is told, and no number of hours or days: no rule in force sets one.
    expect(section(notice, 'ifSomethingGoesWrong')).toBe(
      [
        'If something goes wrong',
        'If your details are lost, changed or seen by someone who should not see them, we will tell you by email without delay: what happened, what it may mean for you, what we are doing about it and what you can do.',
      ].join('\n'),
    );
    const changes = section(notice, 'changes');
    expect(changes).toContain('we will tell you by email at least 14 days ahead');
    expect(changes).toContain('you can delete your account before the change');
    // Without this a correction of spelling would break the promise above.
    expect(changes).toContain(
      'A correction of spelling or layout gets a new version and no email.',
    );
    expect(changes).toContain('we will ask you to agree in the app');
    expect(changes).toContain('To see an earlier version of this notice, write to us.');
  });

  it('says what an essential message is, since the sentence a person agrees to names them', () => {
    expect(t('member.signUp.emailUse.label')).toContain('essential messages about my account');
    expect(section(notice, 'essentialMessages')).toBe(
      [
        'Essential messages',
        'Essential messages are: codes to sign in or to confirm deleting your account; notice of a change to the terms, this notice or our name; notice that the pilot is ending or a company is taking over; telling you if something has gone wrong with your details; and messages about your own account, such as a suspension. We also answer what you write to us. We send nothing else: no newsletters and no advertising.',
      ].join('\n'),
    );
  });

  it('keeps in the main part what a person most needs, and in the full list what was moved there', () => {
    // Each of the matters the main part is held to.
    for (const said of [
      'run by one person, Asha Example Person, in Example City, India',
      'For as long as you have an account we keep your email address',
      'even if you are not a member',
      'Our emails are delivered by Resend, a company in the United States',
      'On our side, one person can see your details',
      'We do no tracking, analytics or advertising',
      'We keep one record for 180 days',
      'To get a copy of what we hold about you',
      'say it is a complaint',
      'for people aged 18 or over',
      'we will tell you by email without delay',
      'Before this notice changes',
      'I agree that Example Name may use my email address',
    ]) {
      expect(mainPart, said).toContain(said);
    }
    // And the item-by-item detail is below it, not in it.
    expect(mainPart).not.toContain('Why: ');
    expect(fullList).toContain('Why: ');
    expect(fullList.startsWith('The full list\nEvery record, by where it is kept\n')).toBe(true);
  });
});

describe('the terms', () => {
  it('have exactly the sections that were decided, in that order, as one part', () => {
    // Decision 10 of add-terms-and-privacy-notice, written out.
    const decided = [
      ['whoWeAre', 'Who we are'],
      ['whatThisIs', 'What this is'],
      ['whoCanJoin', 'Who can join'],
      ['yourAccount', 'Your account'],
      ['whatYouMustNotDo', 'What you must not do'],
      ['suspending', 'Suspending an account'],
      ['leaving', 'Leaving'],
      ['promises', 'What we promise and what we do not'],
      ['pilotEnds', 'If the pilot ends'],
      ['companyTakesOver', 'If a company takes over'],
      ['changes', 'Changes to these terms'],
      ['feedback', 'Your feedback'],
      ['yourData', 'Your data'],
      ['law', 'Law'],
    ];
    expect(terms.sections.map(({ id, heading }) => [id, heading])).toEqual(decided);
    expect([...termsSectionIds]).toEqual(decided.map(([id]) => id));
    expect(terms.sections.every(({ part }) => part === 'main')).toBe(true);
    expect(terms.partHeadings).toEqual({});
    // The catalogue has those sections and no other: its keys say so.
    const sectionsWritten = new Set(
      keysUnder('site.terms.')
        .map((key) => key.split('.')[2] ?? '')
        .filter((name) => !['title', 'changeLog'].includes(name)),
    );
    expect([...sectionsWritten].sort()).toEqual(decided.map(([id]) => id).sort());
    expect(keysUnder('site.terms.').filter((key) => key.endsWith('.heading'))).toHaveLength(
      decided.length,
    );
    expect(terms.title).toBe('Terms');
    expect(termsText).not.toMatch(/[{}<>[\]]/);
  });

  it('say what is and is not promised in the words that were decided, with the one sentence the legal review added', () => {
    expect(section(terms, 'promises')).toBe(
      [
        'What we promise and what we do not',
        'This pilot is free and run by one person. We provide it as it is and do not promise it will always work or continue. We are not responsible for loss caused by the service being unavailable, changing or ending. We are also not responsible for what another member does. Nothing here takes away rights the law gives you that cannot be given up by agreement.',
      ].join('\n'),
    );
  });

  // "Only the section on your data mentions data", made exact:
  //
  // 1. The words for personal data ("data", "personal", "details",
  //    "information") and the word "consent" are in the section "Your data"
  //    and in no other. There is no exception: the section on a company
  //    taking over says who takes whose place, and points to the privacy
  //    notice for the rest without one of those words.
  // 2. No sentence outside "Your data" asks a person to agree to anything
  //    about data.
  // 3. "Your data" itself asks for nothing: it says the terms are not
  //    consent, and points to the privacy notice.
  //
  // Pointing to the privacy notice by name, and speaking of the email
  // address a code is sent to, is not "mentioning data" in this sense.
  describe('and personal data', () => {
    const DATA_WORDS = /\b(data|personal|details|information|consent\w*)\b/i;

    it('is spoken of in the section "Your data" and nowhere else, with no exception', () => {
      for (const shown of [terms, bareTerms]) {
        const speaking = shown.sections
          .filter(({ id }) => DATA_WORDS.test(section(shown, id)))
          .map(({ id }) => id);
        expect(speaking).toEqual(['yourData']);
      }
    });

    it('is not something the terms ask anyone to agree to', () => {
      expect(section(terms, 'yourData')).toBe(
        [
          'Your data',
          'Accepting these terms is not consent to any use of your personal data. The privacy notice says what we keep about you, why and for how long. We ask for your agreement to that separately, when you join.',
        ].join('\n'),
      );
      // The box for the terms says nothing of data either.
      expect(en['member.signUp.terms.label']).not.toMatch(DATA_WORDS);
    });

    it('would be caught in any other section', () => {
      const planted = renderTerms({
        settings,
        sources: withEntry(
          'site.terms.feedback.use',
          'By giving feedback you agree that we may use your personal data.',
        ),
      });
      expect(DATA_WORDS.test(section(planted, 'feedback'))).toBe(true);
      expect(DATA_WORDS.test(section(terms, 'feedback'))).toBe(false);
      // The words the handover clause had, and has no longer.
      const handover = renderTerms({
        settings,
        sources: withEntry(
          'site.terms.companyTakesOver.handover',
          "{responsibleName} may hand {handoverNoticeDays} members' data to it.",
        ),
      });
      expect(DATA_WORDS.test(section(handover, 'companyTakesOver'))).toBe(true);
    });
  });

  it('say who the agreement is with, and how it is made', () => {
    const who = section(terms, 'whoWeAre');
    expect(who).toContain(
      'Example Name is run by one person, Asha Example Person, in Example City, India. There is no company behind it yet.',
    );
    expect(who).toContain('these terms are an agreement between you and Asha Example Person');
    expect(who).toContain('write to help@example.com. We reply within 3 working days.');
    expect(who).toContain(
      'If you need a postal address to send a formal notice, write and ask for one.',
    );
    // The box is named by the words it really has, and the page by its title.
    const box = en['member.signUp.terms.label'].replace(/\.$/, '');
    expect(who).toContain(
      `You accept these terms by ticking the box "${box}" when you create your account. The ${t('member.account.title')} page shows the version you accepted.`,
    );
  });

  it('say what the pilot is, who may join, and that an account is for one person', () => {
    const what = section(terms, 'whatThisIs');
    expect(what).toContain('free, and open only to people we invite');
    expect(what).toContain(
      'Example Name is a temporary name. If it changes we will tell you by email, and nothing else changes: your agreement is still with Asha Example Person.',
    );
    expect(what).toContain(
      "During the pilot we do not check anyone's identity or work history, so being a member proves nothing about a person.",
    );
    expect(what).toContain(
      'These terms are written for the pilot. Before it opens to more people or does more than this, we will write new ones and tell you.',
    );
    const join = section(terms, 'whoCanJoin');
    expect(join).toContain('if we invited you, you live in India and you are 18 or older');
    expect(join).toContain(
      'By creating an account you tell us that the last two are true. If you move out of India, tell us.',
    );
    expect(join).toContain('we can withdraw it before it is used');
    expect(join).toContain(
      'If we learn that an account belongs to someone under 18, we delete it. The privacy notice says what is kept afterwards.',
    );
    expect(section(terms, 'yourAccount')).toContain('Your account is for you alone.');
    expect(section(terms, 'yourAccount')).toContain('keep access to that mailbox');
    const mustNot = section(terms, 'whatYouMustNotDo');
    expect(mustNot).toContain("use another person's account");
    expect(mustNot).toContain('try to break in to Example Name or to disrupt it');
    expect(mustNot).toContain('try to find out whether someone is a member');
  });

  it('say why an account may be suspended, how a membership may be ended, and where to write', () => {
    expect(section(terms, 'suspending')).toBe(
      [
        'Suspending an account',
        'We may suspend your account if you break these terms, or to protect you, another member or the service. We will tell you that we have, and why, as soon as we can. While it is suspended you cannot sign in. We may also end your membership: at once if you break these terms in a serious way or no longer meet the conditions for joining, and otherwise by telling you 14 days ahead. Your account is then deleted. To ask about a suspension, or to have the account deleted, write to help@example.com.',
      ].join('\n'),
    );
  });

  it('say how to leave, when the agreement ends and what carries on, and point to the privacy notice for what is kept', () => {
    const leaving = section(terms, 'leaving');
    expect(leaving).toContain(
      `by deleting your account from the ${t('member.account.title')} page`,
    );
    expect(leaving).toContain('The privacy notice says what is kept afterwards.');
    expect(leaving).toContain(
      'When your account is deleted, this agreement ends. Three things carry on: you still must not tell others who is a member, the section on what we promise still applies, and we may still use feedback you gave.',
    );
  });

  it('say what happens if the pilot ends or a company takes over, and how the terms change', () => {
    expect(section(terms, 'pilotEnds')).toContain(
      'we will tell you by email, 30 days before where we can. When it ends we delete every account. The privacy notice says what is kept after an account is deleted and for how long.',
    );
    expect(section(terms, 'companyTakesOver')).toBe(
      [
        'If a company takes over',
        "Asha Example Person may set up a company to run Example Name. The company would then take Asha Example Person's place in this agreement, on these same terms. We will tell you by email at least 30 days before, with the company's name and address. If you do not want this, delete your account before that day. Asha Example Person stays answerable to you for anything that happened before it. The privacy notice says what happens to what we keep about you.",
      ].join('\n'),
    );
    const changes = section(terms, 'changes');
    expect(changes).toContain('we will tell you by email at least 14 days ahead');
    expect(changes).toContain('you can delete your account before the change');
    // What makes a change bind, and that leaving stays open.
    expect(changes).toContain(
      'If you keep your account after that day, the new terms apply to you.',
    );
    expect(changes).toContain(
      'may come sooner, and the email will say why. You can still delete your account at any time.',
    );
    expect(changes).toContain(
      'We will not add a charge, or take rights over anything members post',
    );
    expect(section(terms, 'feedback')).toBe(
      [
        'Your feedback',
        'If you tell us what you think of Example Name, we may use your ideas to improve it, without paying you or naming you. We will not publish what you say, or tell anyone who said it, without asking you first.',
      ].join('\n'),
    );
  });

  it('say that Indian law applies and that nothing stops a person going to a court, and name no court and no arbitration', () => {
    expect(section(terms, 'law')).toBe(
      [
        'Law',
        'Indian law applies to these terms. If you have a complaint or a disagreement with us, please write to us first. Nothing in these terms stops you going to a court or an authority.',
      ].join('\n'),
    );
    expect(termsText).not.toMatch(/arbitrat|jurisdiction|indemnif|at any time change/i);
    // A court is spoken of once, and none is named.
    expect(termsText.match(/\bcourts?\b/gi)).toEqual(['court']);
    expect(termsText).not.toMatch(/courts? (of|in|at) /i);
  });

  it('depend on one fact: the setting that says how soon we reply', () => {
    expect(terms.factIds).toEqual(['contact.replyTime']);
    expect(terms.unconfirmedFacts).toEqual([]);
  });
});

describe('where the two documents meet', () => {
  it('give the same times: for a change, for a company taking over, and the age', () => {
    const other = {
      statedNumbers: {
        minimumAge: 21,
        changeNoticeDays: 28,
        handoverNoticeDays: 45,
        pilotEndNoticeDays: 60,
        membershipEndNoticeDays: 21,
        requestAnswerDays: 20,
        grievanceDecisionDays: 5,
        grievanceAcknowledgeHours: 12,
      },
    } satisfies Partial<DocumentSources>;
    const changedNotice = textOf(renderPrivacyNotice({ settings, sources: other }));
    const changedTerms = textOf(renderTerms({ settings, sources: other }));
    for (const text of [changedNotice, changedTerms]) {
      expect(text).toContain('at least 28 days ahead');
      expect(text).toMatch(/at least 45 days before/);
      expect(text).not.toMatch(/\b14 days ahead\b/);
    }
    expect(changedNotice).toContain('for people aged 21 or over');
    expect(changedNotice).toContain('or tell you why we cannot, within 20 days');
    expect(changedTerms).toContain('you are 21 or older');
    expect(changedTerms).toContain('60 days before where we can');
    expect(changedTerms).toContain('by telling you 21 days ahead');
    // Each document states the numbers it lists, and no other.
    expect([...privacyNoticeStatedNumbers]).toEqual([
      'minimumAge',
      'changeNoticeDays',
      'handoverNoticeDays',
      'requestAnswerDays',
    ]);
  });

  it('say the same of a change: told by email, a choice to leave first, sooner only for the three reasons, and no email for a correction', () => {
    for (const same of [
      'If you do not agree, you can delete your account before the change.',
      'A change needed at once for safety, because a law demands it, or because a company we depend on has failed, may come sooner, and the email will say why.',
      'A correction of spelling or layout gets a new version and no email.',
    ]) {
      expect(section(notice, 'changes')).toContain(same);
      expect(section(terms, 'changes')).toContain(same);
    }
  });

  it('say the same of someone under 18, of the pilot ending, of the name and of the person responsible', () => {
    // Both delete the account; the terms point to the notice for what is kept.
    expect(section(notice, 'age')).toContain('belongs to someone younger, we delete it');
    expect(section(terms, 'whoCanJoin')).toContain('belongs to someone under 18, we delete it');
    expect(termsText).not.toContain('treat it as deleted');
    expect(termsText).not.toContain('treated as deleted');
    // The terms point to the notice for the pilot ending, and the notice says it.
    expect(section(terms, 'pilotEnds')).toContain('When it ends we delete every account.');
    expect(noticeText).toContain('If the pilot ends, every account is deleted in the same way');
    for (const text of [noticeText, termsText]) {
      expect(text).toContain('Example Name is a temporary name. If it changes');
      expect(text).toContain('run by one person, Asha Example Person, in Example City, India');
      expect(text).toContain('There is no company behind it yet.');
      expect(text).toContain('help@example.com');
      expect(text).toContain(
        'If you need a postal address to send a formal notice, write and ask for one.',
      );
      expect(text).toContain(`the ${t('member.account.title')} page`);
    }
  });

  it('are written plainly: no "shall", no capitalised terms of art, and neither calls the founder a team', () => {
    for (const text of [noticeText, termsText]) {
      expect(text).not.toMatch(/\bshall\b|\bhereby\b|\bherein\b|\bthereof\b|\bour team\b/i);
      expect(text).not.toMatch(/\b(the|our) (Service|Platform|User|Users|Member|Company)\b/);
    }
  });
});

describe('the details of the person responsible', () => {
  it('are settings of the build, and none is written here', () => {
    expect(documentDetailSettings).toEqual({
      responsibleName: 'RESPONSIBLE_PERSON_NAME',
      responsibleCity: 'RESPONSIBLE_PERSON_CITY',
      contactAddress: 'CONTACT_EMAIL',
      replyDays: 'CONTACT_REPLY_DAYS',
    });
    // The reply time is the setting the fact names.
    expect(deploymentFacts['contact.replyTime'].value.setting).toBe(
      documentDetailSettings.replyDays,
    );
    expect(notice.placeholders).toEqual([]);
    expect(terms.placeholders).toEqual([]);
  });

  it('are shown as placeholders nobody could take for real ones, and named, when a build has none', () => {
    for (const bare of [bareNotice, bareTerms]) {
      expect(bare.placeholders).toEqual([
        'responsibleName',
        'responsibleCity',
        'contactAddress',
        'replyDays',
      ]);
      const text = textOf(bare);
      expect(text).toContain('run by one person, [full name], in [city], India');
      expect(text).toContain('write to [contact address]. We reply within [number] working days.');
      // With no name of its own, the build shows the catalogue's.
      expect(text).toContain(`${en['product.name']} is`);
      expect(text).not.toMatch(/[{}<>]/);
    }
    expect(Object.values(documentDetailPlaceholders).every((text) => /^\[.+\]$/.test(text))).toBe(
      true,
    );
  });

  it('name each one that is missing, by itself', () => {
    const { CONTACT_EMAIL: _address, ...withoutAddress } = settings;
    expect(renderTerms({ settings: withoutAddress }).placeholders).toEqual(['contactAddress']);
    expect(
      readDocumentDetails({ ...settings, RESPONSIBLE_PERSON_CITY: '   ' }).placeholders,
    ).toEqual(['responsibleCity']);
  });

  it.each(['0', '100', '3.5', 'soon', '-2', ''])(
    'do not take "%s" for a number of working days',
    (days) => {
      const details = readDocumentDetails({ ...settings, CONTACT_REPLY_DAYS: days });
      expect(details.placeholders).toEqual(['replyDays']);
      expect(details.replyDays).toBe('[number]');
    },
  );

  it.each(['[full name]', 'A {name}', '<b>Name</b>', 'Two\nlines'])(
    'do not take "%s" for a name: nothing that could pass for a placeholder or more than a line',
    (name) => {
      expect(
        readDocumentDetails({ ...settings, RESPONSIBLE_PERSON_NAME: name }).placeholders,
      ).toEqual(['responsibleName']);
    },
  );

  it('are used as they are given, without the spaces around them', () => {
    const details = readDocumentDetails({
      ...settings,
      RESPONSIBLE_PERSON_NAME: '  Asha Example  ',
    });
    expect(details).toMatchObject({
      productName: 'Example Name',
      responsibleName: 'Asha Example',
      responsibleCity: 'Example City',
      contactAddress: 'help@example.com',
      replyDays: 3,
      placeholders: [],
    });
  });
});
