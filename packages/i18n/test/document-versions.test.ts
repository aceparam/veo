import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import type {
  DocumentCatalogues,
  DocumentHistory,
  DocumentMessageKey,
  DocumentSources,
  DocumentVersion,
  VersionedDocument,
} from '../src/documents/index.ts';
import {
  currentVersion,
  documentCatalogues,
  documentEntryKeys,
  documentFingerprintInput,
  documentHistory,
  documentVersions,
  documentVersionSettings,
  documentVersionVariables,
  isDraftVersion,
  publishedDateOf,
  realSources,
  renderPrivacyNotice,
  renderTerms,
  versionedDocuments,
  versionHistoryProblems,
  versionProblem,
  versionStanding,
} from '../src/documents/index.ts';
import type { Fact, FactId } from '../src/facts/index.ts';
import { deploymentFacts } from '../src/facts/index.ts';

/** Every entry a document can be made of: the product's and the documents' own. */
const en = documentCatalogues.en;

// Each document's version, held with its text, and the fingerprint that
// fails when the text changes and the version does not (task 3.4 of
// add-terms-and-privacy-notice; the spec's "Text changed without the
// version"). How to raise a version is written at the top of
// src/documents/versions.ts.

/** The fingerprint of one of the three as it is written now, or with something replaced. */
const fingerprintOf = (document: VersionedDocument, replaced: Partial<DocumentSources> = {}) =>
  createHash('sha256').update(documentFingerprintInput(document, replaced)).digest('hex');

/** What the check says of a document whose text was made of other things than the real. */
const problemWith = (document: VersionedDocument, replaced: Partial<DocumentSources>) =>
  versionProblem(document, fingerprintOf(document, replaced));

const withEntry = (key: DocumentMessageKey, text: string): Partial<DocumentSources> => ({
  catalogues: { en: { ...en, [key]: text } } satisfies DocumentCatalogues,
});
const withFact = (id: FactId, value: unknown): Partial<DocumentSources> => ({
  facts: { ...deploymentFacts, [id]: { ...deploymentFacts[id], value } as Fact },
});
const withPeriod = (
  name: keyof DocumentSources['contractPeriods'],
  amount: number,
): Partial<DocumentSources> => ({
  contractPeriods: {
    ...realSources.contractPeriods,
    [name]: { ...realSources.contractPeriods[name], amount },
  },
});

const RAISE = 'raise the version';

describe('the version of each thing a person agrees to', () => {
  it('is held with the text, one for each: the terms, the privacy notice, the age declaration', () => {
    expect([...versionedDocuments]).toEqual(['terms', 'privacyNotice', 'ageDeclaration']);
    expect(Object.keys(documentHistory)).toEqual([...versionedDocuments]);
    expect(versionHistoryProblems()).toEqual([]);
    expect(documentVersions()).toEqual({
      // Rewritten after the reviews of the first draft, and corrected after
      // the second review ("the last two are true").
      terms: 'draft-3',
      // The short notice gained a sentence after the settings were first
      // given `draft-1`, so the notice's first draft was the second version
      // of the words a person is shown; the text rewritten after its reviews
      // is the third. The fourth adds which notices were emailed to a
      // member (task 5.1). The fifth keeps the address in the list of
      // requests also when an account is closed or suspended without being
      // asked (the founder's decision of 2026-12-01). The sixth is the text
      // corrected after the second review of 2026-12-01. The seventh tells
      // former members of a breach; the eighth says what a count of wrong
      // codes holds (harden-sign-in); the ninth is the text corrected after
      // the third review of 2026-12-16.
      privacyNotice: 'draft-9',
      // Its words have not changed.
      ageDeclaration: 'draft-1',
    });
  });

  it('is a draft until the founder approves the text: a label that begins "draft", and no date on which it took effect', () => {
    for (const document of versionedDocuments) {
      const current = currentVersion(document);
      expect(isDraftVersion(current.version), document).toBe(true);
      expect(current.effectiveDate, document).toBeNull();
    }
    for (const rendered of [renderTerms(), renderPrivacyNotice()]) {
      expect(rendered.version.isDraft).toBe(true);
      expect(rendered.version.effectiveDate).toBeNull();
      expect(rendered.version.label).toBe(documentVersions()[rendered.id]);
      expect(rendered.version.fingerprint).toBe(currentVersion(rendered.id).fingerprint);
    }
    expect(isDraftVersion('draft-7')).toBe(true);
    expect(isDraftVersion('draft')).toBe(true);
    expect(isDraftVersion('2026-12-05')).toBe(false);
  });

  it('is what a deployment’s settings are given, under the names the service reads', () => {
    expect(documentVersionSettings).toEqual({
      terms: 'DOCUMENT_TERMS_VERSION',
      privacyNotice: 'DOCUMENT_PRIVACY_NOTICE_VERSION',
      ageDeclaration: 'DOCUMENT_AGE_DECLARATION_VERSION',
    });
    expect(documentVersionVariables()).toEqual({
      DOCUMENT_TERMS_VERSION: 'draft-3',
      DOCUMENT_PRIVACY_NOTICE_VERSION: 'draft-9',
      DOCUMENT_AGE_DECLARATION_VERSION: 'draft-1',
    });
    // The form the deployment's settings accept (deploy/tools/settings.mjs)
    // and the length the contract allows.
    for (const version of Object.values(documentVersionVariables())) {
      expect(version).toMatch(/^[A-Za-z0-9.-]{1,64}$/);
    }
  });

  it('is shown with what changed in it, newest first', () => {
    for (const rendered of [renderTerms(), renderPrivacyNotice()]) {
      const first = rendered.id === 'terms' ? 'draft-1' : 'draft-2';
      const afterReview = rendered.id === 'terms' ? 'draft-2' : 'draft-3';
      expect(rendered.changeLog).toEqual([
        // The terms' third draft, after the second review.
        ...(rendered.id === 'terms'
          ? [
              {
                version: 'draft-3',
                isDraft: true,
                effectiveDate: null,
                kind: 'change',
                whatChanged:
                  'A draft that says which of the conditions for joining you confirm when you create an account.',
                agreedWordingChanged: false,
                freshAgreementNeeded: false,
              },
            ]
          : []),
        // The notice's ninth draft, after the third review; its eighth: what
        // a count of wrong codes holds; its seventh: former members told of a breach; its
        // sixth, after the second review; its fifth: the
        // address kept in the list of requests when an account is closed
        // without being asked; and its fourth: which notices were emailed to
        // a member.
        ...(rendered.id === 'privacyNotice'
          ? [
              {
                version: 'draft-9',
                isDraft: true,
                effectiveDate: null,
                kind: 'change',
                whatChanged:
                  'A draft, corrected after a third review: the record kept after you delete your account may be used to email you if something goes wrong with your details, and the record of notices we email covers every notice, not only changes.',
                agreedWordingChanged: false,
                freshAgreementNeeded: false,
              },
              {
                version: 'draft-8',
                isDraft: true,
                effectiveDate: null,
                kind: 'change',
                whatChanged:
                  'A draft that also says what we keep when a wrong code is entered: when the count began and when the next try is allowed.',
                agreedWordingChanged: false,
                freshAgreementNeeded: false,
              },
              {
                version: 'draft-7',
                isDraft: true,
                effectiveDate: null,
                kind: 'change',
                whatChanged:
                  'A draft that also tells you if something goes wrong with your details after you delete your account, while we keep its record.',
                agreedWordingChanged: false,
                freshAgreementNeeded: false,
              },
              {
                version: 'draft-6',
                isDraft: true,
                effectiveDate: null,
                kind: 'change',
                whatChanged:
                  'A draft, corrected after a second review: every kind of essential message, and why we record which notices we emailed you.',
                agreedWordingChanged: false,
                freshAgreementNeeded: false,
              },
              {
                version: 'draft-5',
                isDraft: true,
                effectiveDate: null,
                kind: 'change',
                whatChanged:
                  'A draft that also keeps your email address in our list of requests when we delete or suspend your account without being asked.',
                agreedWordingChanged: false,
                freshAgreementNeeded: false,
              },
              {
                version: 'draft-4',
                isDraft: true,
                effectiveDate: null,
                kind: 'change',
                whatChanged:
                  'A draft that also lists, with your account, which notices we emailed you.',
                agreedWordingChanged: false,
                freshAgreementNeeded: false,
              },
            ]
          : []),
        {
          version: afterReview,
          isDraft: true,
          effectiveDate: null,
          kind: 'change',
          whatChanged: 'A draft, rewritten after it was reviewed.',
          agreedWordingChanged: rendered.id === 'privacyNotice',
          freshAgreementNeeded: false,
        },
        {
          version: first,
          isDraft: true,
          effectiveDate: null,
          kind: 'first',
          whatChanged: 'The first version.',
          agreedWordingChanged: rendered.id === 'privacyNotice',
          freshAgreementNeeded: false,
        },
      ]);
    }
    const later: DocumentHistory = {
      ...documentHistory,
      terms: [
        { ...documentHistory.terms[0], version: '2026-12-05', effectiveDate: '2026-12-05' },
        {
          ...documentHistory.terms[0],
          version: '2027-01-10',
          // Members are told first, so it takes effect later than it is named for.
          effectiveDate: '2027-01-24',
          kind: 'change',
        },
      ],
    };
    expect(versionHistoryProblems(later)).toEqual([]);
    const rendered = renderTerms({ sources: { history: later } });
    expect(rendered.changeLog.map(({ version }) => version)).toEqual(['2027-01-10', '2026-12-05']);
    expect(rendered.version).toMatchObject({
      label: '2027-01-10',
      isDraft: false,
      effectiveDate: '2027-01-24',
    });
  });

  // The compliance review of the drafted text: for an approved version that
  // is not yet in force, a page shows the new text and says "Version
  // [label]. Takes effect on [date]. Until then version [previous] applies
  // to people who joined before [publication date] ... People who join from
  // today agree to this version." Everything in square brackets is here.
  it('says when an approved version takes effect later than it was published, and which version applies until then', () => {
    const first = { ...documentHistory.terms[0], version: '2026-12-05' } as const;
    const later: DocumentHistory = {
      ...documentHistory,
      terms: [
        { ...first, effectiveDate: '2026-12-05' },
        { ...first, version: '2027-01-10', effectiveDate: '2027-01-24', kind: 'change' },
      ],
    };
    const { version } = renderTerms({ sources: { history: later } });
    expect(version).toEqual({
      label: '2027-01-10',
      isDraft: false,
      publishedDate: '2027-01-10',
      effectiveDate: '2027-01-24',
      takesEffectLater: true,
      previous: { label: '2026-12-05', effectiveDate: '2026-12-05' },
      fingerprint: first.fingerprint,
    });
    // On which side of that day a page stands is for the page to say.
    expect(versionStanding(version, '2027-01-10')).toBe('notYetInForce');
    expect(versionStanding(version, '2027-01-23')).toBe('notYetInForce');
    expect(versionStanding(version, '2027-01-24')).toBe('inForce');
    expect(versionStanding(version, '2027-03-01')).toBe('inForce');

    // The first approved version takes effect the day it is published, and has none before it.
    const only = renderTerms({
      sources: {
        history: { ...documentHistory, terms: [{ ...first, effectiveDate: '2026-12-05' }] },
      },
    }).version;
    expect(only).toMatchObject({
      publishedDate: '2026-12-05',
      takesEffectLater: false,
      previous: null,
    });
    expect(versionStanding(only, '2026-12-05')).toBe('inForce');

    // A draft was never published and never takes effect; the drafts before
    // an approved version are not what applied before it.
    const draft = renderTerms().version;
    expect(draft).toMatchObject({
      isDraft: true,
      publishedDate: null,
      effectiveDate: null,
      takesEffectLater: false,
      previous: null,
    });
    expect(versionStanding(draft, '2027-01-01')).toBe('draft');
    expect(publishedDateOf({ version: 'draft-3' })).toBeNull();
    expect(publishedDateOf({ version: '2026-12-05' })).toBe('2026-12-05');
  });

  describe('that changes something takes effect at least 14 days after the date it is named for', () => {
    const first: DocumentVersion = {
      ...documentHistory.terms[0],
      version: '2026-12-05',
      effectiveDate: '2026-12-05',
    };
    const next = (
      kind: DocumentVersion['kind'],
      effectiveDate: DocumentVersion['effectiveDate'],
      version = '2027-01-10',
    ): DocumentHistory => ({
      ...documentHistory,
      terms: [first, { ...first, version, effectiveDate, kind }],
    });
    const TOO_SOON =
      'terms 2027-01-10: it changes something, so it takes effect at least 14 days after the date it is named for, which is 2027-01-24 or later';

    it('is refused a day short, and on the day it is published', () => {
      expect(versionHistoryProblems(next('change', '2027-01-23'))).toEqual([TOO_SOON]);
      expect(versionHistoryProblems(next('change', '2027-01-10'))).toEqual([TOO_SOON]);
    });

    it('is accepted on the fourteenth day and after, across the end of a month and of a year', () => {
      expect(versionHistoryProblems(next('change', '2027-01-24'))).toEqual([]);
      expect(versionHistoryProblems(next('change', '2027-06-01'))).toEqual([]);
      expect(versionHistoryProblems(next('change', '2027-01-07', '2026-12-24'))).toEqual([]);
      expect(versionHistoryProblems(next('change', '2027-01-06', '2026-12-24'))).toEqual([
        'terms 2026-12-24: it changes something, so it takes effect at least 14 days after the date it is named for, which is 2027-01-07 or later',
      ]);
      // February of a year that is not a leap year.
      expect(versionHistoryProblems(next('change', '2027-03-06', '2027-02-20'))).toEqual([]);
      expect(versionHistoryProblems(next('change', '2027-03-05', '2027-02-20'))).toHaveLength(1);
    });

    it('does not hold the first version, a correction, an urgent change or a draft to that', () => {
      expect(versionHistoryProblems({ ...documentHistory, terms: [first] })).toEqual([]);
      expect(versionHistoryProblems(next('correction', '2027-01-10'))).toEqual([]);
      expect(versionHistoryProblems(next('urgentChange', '2027-01-11'))).toEqual([]);
      // The real lists hold drafts of the kind `change`, with no date at all.
      expect(documentHistory.terms[1]).toMatchObject({ version: 'draft-2', kind: 'change' });
      expect(versionHistoryProblems()).toEqual([]);
    });

    it('is the number of days the documents promise, and follows it', () => {
      expect(versionHistoryProblems(next('change', '2027-01-24'), 28)).toEqual([
        'terms 2027-01-10: it changes something, so it takes effect at least 28 days after the date it is named for, which is 2027-02-07 or later',
      ]);
      expect(realSources.statedNumbers.changeNoticeDays).toBe(14);
    });
  });

  describe('is refused when its list is not in order', () => {
    const first: DocumentVersion = documentHistory.terms[0];
    const approved: DocumentVersion = {
      ...first,
      version: '2026-12-05',
      effectiveDate: '2026-12-05',
    };
    const withTerms = (...versions: [DocumentVersion, ...DocumentVersion[]]): DocumentHistory => ({
      ...documentHistory,
      terms: versions,
    });

    it.each([
      [
        'a label that is neither a draft nor a date',
        { ...first, version: 'v2' },
        'a version is draft- and a number, or a date',
      ],
      [
        'a draft with a date on which it took effect',
        { ...first, effectiveDate: '2026-12-05' },
        'a draft never takes effect',
      ],
      [
        'an approved version with no date',
        { ...approved, effectiveDate: null },
        'has the date it takes effect',
      ],
      [
        'an approved version that took effect before the date it is named for',
        { ...approved, effectiveDate: '2026-12-04' },
        'has the date it takes effect',
      ],
      [
        'a fingerprint that is not one',
        { ...approved, fingerprint: 'abc' },
        'it has no fingerprint',
      ],
      [
        'nothing said of what changed',
        { ...approved, whatChanged: null },
        'it does not say what changed',
      ],
    ] as const)('%s', (_what, entry, problem) => {
      const problems = versionHistoryProblems(withTerms(entry));
      expect(problems.some((found) => found.includes(problem))).toBe(true);
    });

    it('a label used twice, a second "first" version, or an earlier version left without a fingerprint', () => {
      expect(versionHistoryProblems(withTerms(approved, approved))).toEqual([
        'terms 2026-12-05: the label is used twice',
        'terms 2026-12-05: the first version of the list, and only that one, is the first',
      ]);
      const next = { ...approved, version: '2027-01-10', effectiveDate: '2027-01-24' } as const;
      expect(
        versionHistoryProblems(
          withTerms({ ...approved, fingerprint: '' }, { ...next, kind: 'change' }),
        ),
      ).toEqual(['terms 2026-12-05: it has no fingerprint']);
    });
  });
});

describe('the fingerprint of a document', () => {
  it.each([...versionedDocuments])(
    'is the one stored beside the version of %s, or the version must be raised',
    (document) => {
      // When this fails, read the message: it says what to do, and gives a
      // fingerprint to store only for a version that has none yet.
      expect(versionProblem(document, fingerprintOf(document))).toBeNull();
      expect(currentVersion(document).fingerprint).toMatch(/^[0-9a-f]{64}$/);
    },
  );

  describe('changes, and asks for a new version', () => {
    it('when one word of the privacy notice changes', () => {
      const changed = withEntry(
        'site.privacy.inShort.age',
        '{productName} is for people aged {minimumAge} or over, truly.',
      );
      expect(problemWith('privacyNotice', changed)).toContain(RAISE);
      // And of nothing else: the terms and the age declaration were not touched.
      expect(problemWith('terms', changed)).toBeNull();
      expect(problemWith('ageDeclaration', changed)).toBeNull();
    });

    it('when one word of the terms changes', () => {
      const changed = withEntry('site.terms.law.indian', 'Indian law applies to these terms.');
      expect(problemWith('terms', changed)).toContain(RAISE);
      expect(problemWith('privacyNotice', changed)).toBeNull();
    });

    it('when the short notice, the consent sentence or a box changes, for the version it is recorded at', () => {
      const notice = withEntry('member.signUp.notice.collected', 'We keep your email address.');
      expect(problemWith('privacyNotice', notice)).toContain(RAISE);
      expect(problemWith('terms', notice)).toBeNull();

      const consent = withEntry('member.signUp.emailUse.label', 'I agree to something else.');
      expect(problemWith('privacyNotice', consent)).toContain(RAISE);
      expect(problemWith('ageDeclaration', consent)).toBeNull();

      const termsBox = withEntry('member.signUp.terms.label', 'I accept the new terms.');
      expect(problemWith('terms', termsBox)).toContain(RAISE);
      expect(problemWith('privacyNotice', termsBox)).toBeNull();

      // The declaration of age has a version of its own, and the notice
      // shows its words too.
      const age = withEntry('member.signUp.age.label', 'I am an adult.');
      expect(problemWith('ageDeclaration', age)).toContain(RAISE);
      expect(problemWith('privacyNotice', age)).toContain(RAISE);
      expect(problemWith('terms', age)).toBeNull();
    });

    it('when a paragraph the delete screen shares with the notice changes', () => {
      const changed = withEntry('member.deleteAccount.why', 'We keep it for one reason.');
      expect(problemWith('privacyNotice', changed)).toContain(RAISE);
    });

    it('when one period changes', () => {
      expect(problemWith('privacyNotice', withPeriod('SESSION_IDLE_DAYS', 60))).toContain(RAISE);
      expect(
        problemWith('privacyNotice', withPeriod('ACCOUNT_EVENT_RETENTION_DAYS', 91)),
      ).toContain(RAISE);
      // The terms state no period of the service, so they do not change.
      expect(problemWith('terms', withPeriod('SESSION_IDLE_DAYS', 60))).toBeNull();
    });

    it('when one fact changes', () => {
      const days = withFact('emailCompany.messageRetention', { amount: 60, unit: 'days' });
      expect(problemWith('privacyNotice', days)).toContain(RAISE);
      // The terms state nothing of the email company.
      expect(problemWith('terms', days)).toBeNull();
      expect(problemWith('privacyNotice', withFact('host.name', 'Another Host'))).toContain(RAISE);
      // A fact that is confirmed as expected changes no word, and is seen all the same.
      expect(problemWith('privacyNotice', withFact('emailCompany.trackingOff', true))).toContain(
        RAISE,
      );
    });

    it('when a number the documents promise changes, in both', () => {
      const changed = {
        statedNumbers: { ...realSources.statedNumbers, changeNoticeDays: 7 },
      } satisfies Partial<DocumentSources>;
      expect(problemWith('privacyNotice', changed)).toContain(RAISE);
      expect(problemWith('terms', changed)).toContain(RAISE);
      // The notice gives no number of days for the pilot ending; the terms do.
      const ending = {
        statedNumbers: { ...realSources.statedNumbers, pilotEndNoticeDays: 60 },
      } satisfies Partial<DocumentSources>;
      expect(problemWith('privacyNotice', ending)).toBeNull();
      expect(problemWith('terms', ending)).toContain(RAISE);
    });

    it('with a message that says what to do and where', () => {
      const message = problemWith('terms', withEntry('site.terms.title', 'Terms of use')) ?? '';
      expect(message).toContain(
        'The text of terms changed and its version did not: raise the version.',
      );
      expect(message).toContain('packages/i18n/src/documents/versions.ts');
      expect(message).toContain("fingerprint: ''");
      expect(message).toContain('Do not change the entry of draft-3');
    });
  });

  describe('does not change', () => {
    it('when only the product’s name changes: in the catalogue, or as the setting of a build', () => {
      const renamed = withEntry('product.name', 'Another Name');
      for (const document of versionedDocuments) {
        expect(problemWith(document, renamed), document).toBeNull();
        expect(documentFingerprintInput(document)).not.toContain(en['product.name']);
      }
    });

    it('with the name, the city, the contact address or the reply time, none of which it holds', () => {
      for (const document of ['terms', 'privacyNotice'] as const) {
        const input = documentFingerprintInput(document);
        for (const standIn of [
          '<productName>',
          '<responsibleName>',
          '<responsibleCity>',
          '<contactAddress>',
          '<replyDays>',
        ]) {
          expect(input, `${document} ${standIn}`).toContain(standIn);
        }
        expect(input).not.toMatch(/\[full name\]|\[city\]|\[contact address\]|example\.com/);
      }
    });

    it('when a fact the text does not use changes, or when a fact is only checked again', () => {
      expect(problemWith('privacyNotice', withFact('dnsCompany.country', 'IN'))).toBeNull();
      const checkedAgain = {
        facts: {
          ...deploymentFacts,
          'host.name': { ...deploymentFacts['host.name'], checked: '2027-01-15' },
        },
      } satisfies Partial<DocumentSources>;
      expect(problemWith('privacyNotice', checkedAgain)).toBeNull();
    });

    it('when an entry of another screen changes', () => {
      const changed = withEntry('member.signIn.title', 'Sign in');
      for (const document of versionedDocuments) expect(problemWith(document, changed)).toBeNull();
    });
  });

  describe('is stored only by a decision', () => {
    const fingerprint = fingerprintOf('terms', withEntry('site.terms.title', 'Terms of use'));

    it('is not given for a version that already has one, so it cannot be pasted over the old', () => {
      expect(versionProblem('terms', fingerprint)).not.toContain(fingerprint);
    });

    it('is given once a new version has been added without one', () => {
      const raised: DocumentHistory = {
        ...documentHistory,
        terms: [
          documentHistory.terms[0],
          { ...documentHistory.terms[0], version: 'draft-9', kind: 'change', fingerprint: '' },
        ],
      };
      expect(versionHistoryProblems(raised)).toEqual([]);
      const changed = { ...withEntry('site.terms.title', 'Terms of use'), history: raised };
      const pending = fingerprintOf('terms', changed);
      const message = versionProblem('terms', pending, raised) ?? '';
      expect(message).toContain('terms draft-9 has no fingerprint yet');
      expect(message).toContain(pending);
      expect(message).not.toContain(RAISE);
      // The label is part of what is fingerprinted: the value for one
      // version is of no use under another.
      expect(pending).not.toBe(fingerprint);
      // Once stored, the check passes.
      const stored: DocumentHistory = {
        ...raised,
        terms: [raised.terms[0], { ...raised.terms[1], fingerprint: pending } as DocumentVersion],
      };
      expect(versionProblem('terms', pending, stored)).toBeNull();
    });
  });

  it('covers every entry a document is made of, and no entry that is another screen’s alone', () => {
    const noticeKeys = documentEntryKeys('privacyNotice');
    for (const key of Object.keys(en) as DocumentMessageKey[]) {
      if (/^(site\.privacy\.|member\.signUp\.notice\.|country\.)/.test(key)) {
        expect(noticeKeys, key).toContain(key);
      }
      if (key.startsWith('site.terms.')) expect(documentEntryKeys('terms'), key).toContain(key);
    }
    for (const document of versionedDocuments) {
      const covered = documentEntryKeys(document);
      expect(covered, document).not.toContain('product.name');
      expect(
        covered.filter((key) => key.startsWith('email.')),
        document,
      ).toEqual([]);
      expect(
        covered.filter((key) => key.startsWith('site.landing.')),
        document,
      ).toEqual([]);
    }
  });
});
