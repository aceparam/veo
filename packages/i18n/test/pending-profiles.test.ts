import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { contractPeriods } from '../src/facts/index.ts';
import type { DocumentCatalogues, RenderedDocument } from '../src/documents/index.ts';
import {
  claimsIn,
  countWords,
  currentVersion,
  documentCatalogues,
  documentEntryKeys,
  documentFingerprintInput,
  documentHistory,
  documentLimits,
  documentLines,
  documentSentences,
  documentVersionVariables,
  documentWordCount,
  longestSentence,
  profileAgreementNeedsRenewal,
  profilesSwitchProblems,
  renderPrivacyNotice,
  renderTerms,
  statedNumbers,
  versionCovers,
  versionHistoryProblems,
  versionProblem,
} from '../src/documents/index.ts';
import { privacyNoticeSectionIdsAt } from '../src/documents/privacy-notice.ts';
import {
  documentEntries,
  limits,
  noticeEntries,
  pendingHistory,
  pendingSources,
  renderPendingPrivacyNotice,
  renderPendingTerms,
  screenEntries,
  versions,
} from '../src/documents/pending/profiles.ts';
import { termsSectionIdsAt } from '../src/documents/terms.ts';
import { en as productEn } from '../src/en.ts';
import { noticesEn } from '../src/notices/index.ts';

// Task 4.1 of add-member-profiles: the privacy notice and the terms that
// describe profiles, written before they are published. The documents in
// force stay draft-9 and draft-3, and nothing a deployment serves reads the
// pending text (the coordinator's decision of 2026-12-02). These tests hold
// the pending text to the rules the published text is held to, and say
// plainly where it does not yet fit.

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

const settings = {
  PRODUCT_NAME: 'Example Name',
  RESPONSIBLE_PERSON_NAME: 'Asha Example Person',
  RESPONSIBLE_PERSON_CITY: 'Example City',
  CONTACT_EMAIL: 'help@example.com',
  CONTACT_REPLY_DAYS: '3',
};
const textOf = (document: RenderedDocument) => documentLines(document).join('\n');
const sectionText = (document: RenderedDocument, id: string) => {
  const found = document.sections.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`no section ${id}`);
  return documentLines({ ...document, sections: [found], partHeadings: {} })
    .slice(1)
    .join('\n');
};

const notice = renderPendingPrivacyNotice({ settings });
const terms = renderPendingTerms({ settings });
const bareNotice = renderPendingPrivacyNotice();
const bareTerms = renderPendingTerms();
const renderings = [
  ['with placeholders', bareNotice, bareTerms],
  ['with a build’s details', notice, terms],
] as const;

const entries: Readonly<Record<string, string>> = documentEntries;
const keys = Object.keys(entries);
const baseEn: Readonly<Record<string, string>> = documentCatalogues.en;
/** The values an entry asks whoever renders it for: `{productName}` is filled in by the lookup. */
const placeholdersIn = (text: string) =>
  [...text.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)]
    .map(([, name]) => name)
    .filter((name) => name !== 'productName')
    .sort();

/**
 * The notice in force, which none of this changes: draft-9 (draft-7, of
 * 3,673 words, when this text was written; draft-8 rewords the limit
 * records for harden-sign-in; draft-9 is the text after the third review
 * of 2026-12-16).
 */
const IN_FORCE = {
  notice: {
    version: 'draft-9',
    fingerprint: 'b20bbd7a28fb5fc4ae5c2250877b007f82b5353a347bbd0def08063fca389567',
    words: 3677,
  },
  terms: {
    version: 'draft-3',
    fingerprint: '333484ad1e58a1c7f1be1f7a649a3e0fe6371af9ea8c45d003ea5c3967369147',
    words: 961,
  },
} as const;

describe('the documents in force, with the pending text written', () => {
  it('are still draft-9 and draft-3, with the same fingerprints and word counts', () => {
    expect(currentVersion('privacyNotice').version).toBe(IN_FORCE.notice.version);
    expect(currentVersion('terms').version).toBe(IN_FORCE.terms.version);
    expect(sha(documentFingerprintInput('privacyNotice'))).toBe(IN_FORCE.notice.fingerprint);
    expect(sha(documentFingerprintInput('terms'))).toBe(IN_FORCE.terms.fingerprint);
    expect(documentWordCount(renderPrivacyNotice())).toBe(IN_FORCE.notice.words);
    expect(documentWordCount(renderTerms())).toBe(IN_FORCE.terms.words);
  });

  it('are what a deployment is configured with and shows: no profile section, no pending sentence', () => {
    expect(documentVersionVariables()).toMatchObject({
      DOCUMENT_TERMS_VERSION: 'draft-3',
      DOCUMENT_PRIVACY_NOTICE_VERSION: 'draft-9',
    });
    const served = `${textOf(renderPrivacyNotice({ settings }))}\n${textOf(renderTerms({ settings }))}`;
    for (const key of keys.filter((key) => !Object.hasOwn(baseEn, key))) {
      const start = (entries[key]?.split('{')[0] ?? '').trim();
      if (start.length >= 20) expect(served, key).not.toContain(start);
    }
    expect(renderPrivacyNotice().sections.map(({ id }) => id)).not.toContain('yourProfile');
    expect(renderTerms().sections.map(({ id }) => id)).not.toContain('profiles');
    // The emails and the screens are not changed either.
    for (const [key, text] of Object.entries(noticeEntries)) {
      expect(noticesEn[key as keyof typeof noticesEn], key).not.toBe(text);
    }
    for (const [key, text] of Object.entries(screenEntries)) {
      expect(productEn[key as keyof typeof productEn], key).not.toBe(text);
    }
  });

  it('cannot be switched to profiles: the documents in force do not describe them', () => {
    expect(profilesSwitchProblems('2026-12-02')).toContain(
      'privacyNotice draft-9 does not describe profiles: no version adds them',
    );
  });
});

describe('the pending text', () => {
  it('is read by nothing that is served: only this package’s tests import it', () => {
    const root = fileURLToPath(new URL('../../..', import.meta.url));
    const skip = new Set(['node_modules', 'dist', 'out', 'build', 'coverage', 'test-results']);
    const importers: string[] = [];
    const walk = (dir: string) => {
      for (const found of readdirSync(dir, { withFileTypes: true })) {
        if (skip.has(found.name) || (found.name.startsWith('.') && found.name !== '.github')) {
          continue;
        }
        const path = join(dir, found.name);
        if (found.isDirectory()) walk(path);
        else if (/\.(c|m)?[jt]sx?$/.test(found.name)) {
          const where = relative(root, path);
          if (
            where.startsWith('packages/i18n/test/') ||
            where.startsWith('packages/i18n/src/documents/pending/')
          ) {
            continue;
          }
          if (/documents\/pending|pending\/profiles/.test(readFileSync(path, 'utf8'))) {
            importers.push(where);
          }
        }
      }
    };
    for (const top of ['apps', 'packages', 'deploy', 'scripts', '.github']) {
      walk(join(root, top));
    }
    expect(importers).toEqual([]);
    // Nor is it an entry point of the package, or exported by one.
    const manifest = JSON.parse(readFileSync(join(root, 'packages/i18n/package.json'), 'utf8')) as {
      exports: Record<string, string>;
    };
    expect(Object.values(manifest.exports).some((path) => path.includes('pending'))).toBe(false);
  });

  it('rewords entries of the documents and adds entries under site.privacy. and site.terms. only', () => {
    expect(keys.every((key) => /^site\.(privacy|terms)\./.test(key))).toBe(true);
    const reworded = keys.filter((key) => Object.hasOwn(baseEn, key)).sort();
    expect(reworded).toEqual(
      [
        'site.privacy.codedForm.how',
        'site.privacy.essentialMessages.what',
        'site.privacy.group.afterDeletion',
        'site.privacy.group.whileYouHaveAnAccount',
        'site.privacy.group.withinADay',
        'site.privacy.inShort.kept',
        'site.privacy.inShort.whoCanSee',
        'site.privacy.item.agreements.holds',
        'site.privacy.item.contactMessages.holds',
        'site.privacy.item.limitCounts.holds',
        'site.privacy.item.limitCounts.name',
        'site.privacy.item.requestList.holds',
        'site.privacy.whatWeKeep.notKept',
        'site.privacy.whoCanSee.sharing',
        'site.privacy.whoCanSee.who',
        'site.terms.leaving.ends',
        'site.terms.whatYouMustNotDo.findMembers',
      ].sort(),
    );
    for (const key of reworded) expect(entries[key], key).not.toBe(baseEn[key]);
    // A reworded entry asks for the values the old one did, but the one
    // group sentence that now states the removed copy's period.
    for (const key of reworded.filter((key) => key !== 'site.privacy.group.afterDeletion')) {
      expect(placeholdersIn(entries[key] ?? ''), key).toEqual(placeholdersIn(baseEn[key] ?? ''));
    }
  });

  it('writes no digit, does not name the product, and makes none of the forbidden claims', () => {
    const all: Readonly<Record<string, string>> = {
      ...documentEntries,
      ...noticeEntries,
      ...screenEntries,
    };
    for (const [key, text] of Object.entries(all)) {
      // The screens' and the emails' entries write none either.
      expect(text, key).not.toMatch(/\d/);
      expect(text, key).not.toContain(productEn['product.name']);
      expect(claimsIn(text), key).toEqual([]);
    }
  });

  it('changes the emails and the screens only where they already have the entry, asking for the same values', () => {
    for (const [key, text] of Object.entries(noticeEntries)) {
      const before = noticesEn[key as keyof typeof noticesEn];
      expect(before, key).toBeDefined();
      expect(placeholdersIn(text), key).toEqual(placeholdersIn(before));
    }
    for (const [key, text] of Object.entries(screenEntries)) {
      const before = productEn[key as keyof typeof productEn];
      expect(before, key).toBeDefined();
      expect(placeholdersIn(text), key).toEqual(placeholdersIn(before));
    }
  });

  it('is every entry the new versions render, and each is used', () => {
    const catalogues = pendingSources.catalogues as DocumentCatalogues;
    const covered = new Set([
      ...documentEntryKeys('privacyNotice', catalogues),
      ...documentEntryKeys('terms', catalogues),
    ]);
    for (const key of keys) expect(covered.has(key as never), key).toBe(true);
    const shown = `${textOf(bareNotice)}\n${textOf(bareTerms)}`;
    const logged = [...bareNotice.changeLog, ...bareTerms.changeLog].map(
      ({ whatChanged }) => whatChanged,
    );
    for (const key of keys) {
      const text = entries[key] ?? '';
      if (key.includes('.changeLog.')) {
        expect(logged, key).toContain(text);
        continue;
      }
      // Up to its first placeholder; an item's name is shown capitalised.
      const start = (text.split('{')[0] ?? '').trim().slice(0, 40);
      expect(shown.toLowerCase(), key).toContain(start.toLowerCase());
    }
  });
});

describe('the pending versions', () => {
  it('are draft-10 of the notice and draft-4 of the terms, after the versions in force, adding profiles', () => {
    expect(currentVersion('privacyNotice', pendingHistory)).toBe(versions.privacyNotice);
    expect(currentVersion('terms', pendingHistory)).toBe(versions.terms);
    expect(pendingHistory.privacyNotice.slice(0, -1)).toEqual([...documentHistory.privacyNotice]);
    expect(pendingHistory.terms.slice(0, -1)).toEqual([...documentHistory.terms]);
    expect(versionCovers('privacyNotice', 'profiles', 'draft-10', pendingHistory)).toBe(true);
    expect(versionCovers('terms', 'profiles', 'draft-4', pendingHistory)).toBe(true);
    expect(versionHistoryProblems(pendingHistory)).toEqual([]);
  });

  it('change no words agreed to at sign-up, and ask nobody to agree again in the app', () => {
    for (const version of [versions.privacyNotice, versions.terms]) {
      expect(version.agreedWordingChanged).toBe(false);
      expect(version.freshAgreementNeeded).toBe(false);
    }
    expect(keys.some((key) => key.startsWith('member.signUp.'))).toBe(false);
    // A profile agreed to at the new versions stands.
    expect(
      profileAgreementNeedsRenewal({ terms: 'draft-4', privacyNotice: 'draft-10' }, pendingHistory),
    ).toBe(false);
  });

  it('have the fingerprints of the pending text', () => {
    for (const document of ['terms', 'privacyNotice'] as const) {
      const fingerprint = sha(documentFingerprintInput(document, pendingSources));
      expect(versionProblem(document, fingerprint, pendingHistory)).toBeNull();
    }
  });

  it('are drafts: profiles still cannot be switched on with them', () => {
    expect(profilesSwitchProblems('2027-06-01', pendingHistory)).toEqual([
      'terms draft-4 is a draft: approve and publish a version that describes profiles',
      'privacyNotice draft-10 is a draft: approve and publish a version that describes profiles',
    ]);
  });
});

describe('the pending privacy notice', () => {
  it('has a section on your profile in the main part, after who can see your details', () => {
    const ids = notice.sections.map(({ id }) => id);
    expect(ids).toEqual(privacyNoticeSectionIdsAt(pendingHistory));
    expect(ids.indexOf('yourProfile')).toBe(ids.indexOf('whoCanSee') + 1);
    expect(notice.sections.find(({ id }) => id === 'yourProfile')?.part).toBe('main');
    const profile = sectionText(notice, 'yourProfile');
    expect(profile).toContain('your former employer, your role and the year you left');
    expect(profile).toContain('so that other members can recognise you');
    expect(profile).toContain('even members who have no profile of their own');
    expect(profile).toContain('deleting it withdraws and deletes your agreement');
    expect(profile).toContain('We do not check that it is true.');
    expect(profile).not.toMatch(/\b(note|city)\b/i);
  });

  it('shows a profile only with a current agreement: after a restore, to nobody until its member agrees again', () => {
    expect(sectionText(notice, 'yourProfile')).toContain(
      'If we restore a backup copy, your profile is shown to nobody until you check it and agree again.',
    );
  });

  it('keeps a copy only of a profile removed under the terms or on an order, and longer only if a court or an authority lawfully asks', () => {
    const text = textOf(notice);
    // The reviews of task 4.2: no copy for a member's own request, and a
    // complaint under review is what hiding is for.
    for (const line of text.split('\n').filter((line) => /\bprofile\b/i.test(line))) {
      expect(line).not.toMatch(/at (your|the member's|their) request|under a complaint/i);
    }
    const removed = documentLines(notice, 'fullList').find((line) =>
      line.startsWith('A profile we removed: '),
    );
    expect(removed).toContain(
      'If we remove your profile for breaking our terms, or on an official order: what it said,',
    );
    expect(removed).toContain(
      'then deleted, unless a court or an authority lawfully asks us to keep it longer.',
    );
    expect(text).toContain(
      `A profile we remove for breaking our terms, or on an official order, is kept for ${String(contractPeriods.REMOVED_PROFILE_RETENTION_DAYS.amount)} days.`,
    );
  });

  it('lists the agreement to show a profile, a hidden or removed profile in the request list, and a complaint in the contact mailbox', () => {
    const list = documentLines(notice, 'fullList').join('\n');
    expect(list).toContain(
      'Each box you ticked when you joined or agreed to show a profile, the versions you were shown and the time.',
    );
    expect(list).toContain(
      'When we delete or suspend your account, or hide, remove or delete your profile, whether you asked or not, the line also holds your email address',
    );
    expect(list).toContain(
      'and any complaint someone makes about your profile, with its address. Deleted ',
    );
  });

  it('lists the profile, shown to signed-in members, and the removed copy, shown to nobody, with their reasons', () => {
    const list = documentLines(notice, 'fullList');
    const profile = list.find((line) => line.startsWith('Your profile: '));
    const removed = list.find((line) => line.startsWith('A profile we removed: '));
    expect(profile).toContain(
      'Every signed-in member can see it, unless we have hidden it or your account is suspended.',
    );
    expect(profile).toContain('Why: so that other members can recognise you.');
    expect(removed).not.toContain('Every signed-in member');
    expect(removed).toContain(
      `Only Asha Example Person can read it. Kept for ${String(contractPeriods.REMOVED_PROFILE_RETENTION_DAYS.amount)} days, then deleted,`,
    );
    // Kept because a rule may ask for it.
    expect(removed).toContain('Why: to answer you; because a rule may apply that asks for it.');
    // No other item says that anyone else can see it.
    expect(list.filter((line) => line.includes('Every signed-in member can see it'))).toHaveLength(
      1,
    );
  });

  it('lists the hold on a hidden profile, which a profile made after deleting it inherits', () => {
    // The security review of task 2.7: the hold is on the account.
    const hold = documentLines(notice, 'fullList').find((line) =>
      line.startsWith('A hold on your profile: '),
    );
    expect(hold).toBe(
      'A hold on your profile: If we hide your profile: why and when, until we show, remove or delete it. A profile you make meanwhile is hidden too. Kept for as long as you have an account. Why: to stop misuse.',
    );
  });

  it('says what becomes of each when an account is deleted', () => {
    const outcomes = sectionText(notice, 'afterDeletion');
    expect(outcomes).toMatch(/Removed at once: [^\n]*your profile; a hold on your profile\./);
    expect(outcomes).toMatch(/no longer tied to an account: [^\n]*a profile we removed\./);
  });

  it('no longer says what profiles make false', () => {
    const text = textOf(notice);
    expect(text).not.toContain('The only thing we ask you for is your email address.');
    expect(text).not.toContain('We do not ask for your name,');
    expect(text).not.toContain('On our side, one person can see your details');
    expect(text).toContain('every signed-in member can see your profile');
    expect(text).toContain('Apart from showing your profile to members');
    expect(text).toContain('a reminder of the rules for profiles every three months');
    expect(text).toContain('if we hide or remove your profile, an email saying why');
  });
});

describe('the pending terms', () => {
  it('have a section on profiles after your account, in the legal review’s order', () => {
    const ids = terms.sections.map(({ id }) => id);
    expect(ids).toEqual(termsSectionIdsAt(pendingHistory));
    expect(ids.indexOf('profiles')).toBe(ids.indexOf('yourAccount') + 1);
    const profiles = sectionText(terms, 'profiles');
    expect(profiles).toContain('Example Name is not connected with any employer');
    expect(profiles).toContain('What you write stays yours.');
    expect(profiles).toContain(
      `Asha Example Person handles these complaints as our grievance officer, acknowledges each within ${String(statedNumbers.grievanceAcknowledgeHours)} hours, and tells you the decision within ${String(statedNumbers.grievanceDecisionDays)} days.`,
    );
    expect(profiles).toContain('To complain about a profile, or about our decision on one,');
  });

  it('say why a profile may be hidden or removed, as the operator’s reasons do, and that its member is emailed why', () => {
    const profiles = sectionText(terms, 'profiles');
    expect(profiles).toContain(
      'If a profile breaks these terms, or a court or an authority orders it, we may hide or remove it. We will email its member why, unless the law stops us.',
    );
    expect(profiles).not.toMatch(/at (your|the member's|their) request|under a complaint/i);
  });

  it('list the categories of the intermediary rules, remind every three months, and mention the copies kept', () => {
    const profiles = sectionText(terms, 'profiles');
    expect(profiles).toContain(
      "is obscene, harms a child, promotes hatred or violence against any group, threatens India's unity, security or public order, or contains harmful code",
    );
    expect(profiles).toContain(
      'Every three months we email you a reminder of these rules. Breaking them can lead to removal or suspension, and some breaches are offences we must report to the authorities.',
    );
    expect(profiles).toContain(
      'until you or we remove it, and keep copies as the privacy notice says.',
    );
    expect(profiles).toContain('We do not check that what profiles say is true.');
    expect(profiles).toContain("without that member's permission");
    // "Permission", not "agrees", throughout (the legal review's nit).
    expect(profiles).not.toMatch(/unless that member agrees/);
  });

  it('let the rule on who is a member, and on what a profile said, outlast leaving', () => {
    expect(sectionText(terms, 'whatYouMustNotDo')).toContain(
      'except from what Example Name shows you',
    );
    expect(sectionText(terms, 'leaving')).toContain(
      "You still must not tell others who is a member, or what a profile said, without that member's permission.",
    );
  });

  it('speak of personal data in the section "Your data" and nowhere else', () => {
    const DATA_WORDS = /\b(data|personal|details|information|consent\w*)\b/i;
    for (const shown of [terms, bareTerms]) {
      const speaking = shown.sections
        .filter(({ id }) => DATA_WORDS.test(sectionText(shown, id)))
        .map(({ id }) => id);
      expect(speaking).toEqual(['yourData']);
    }
  });
});

describe('the length of the pending text', () => {
  it.each(renderings)('makes no forbidden claim, %s', (_what, ...shown) => {
    for (const document of shown) expect(claimsIn(textOf(document)), document.id).toEqual([]);
  });

  it.each(renderings)(
    'keeps "In short" within 160 words and every sentence within the limits, %s',
    (_what, shownNotice, shownTerms) => {
      expect(documentWordCount(shownNotice, 'summary')).toBeLessThanOrEqual(
        documentLimits.noticeSummaryWords,
      );
      expect(longestSentence(shownNotice).words).toBeLessThanOrEqual(documentLimits.sentenceWords);
      // The terms keep to the 35 that was aimed at.
      expect(longestSentence(shownTerms).words).toBeLessThanOrEqual(35);
    },
  );

  it('is longer than was aimed at in ten sentences of the notice, which are these', () => {
    const long = documentSentences(bareNotice)
      .map((sentence) => `${String(countWords(sentence))}: ${sentence.slice(0, 40)}`)
      .filter((entry) => Number(entry.split(':')[0]) > 35)
      .sort((a, b) => Number(b.split(':')[0]) - Number(a.split(':')[0]) || (a < b ? -1 : 1));
    expect(long).toEqual([
      '58: Kept for its usual time, because deletin',
      '57: Essential messages are: codes to sign in',
      '50: If you start to join with an invitation ',
      '42: If your details are lost, changed or see',
      '42: The same log notes every attempt to log ',
      '42: When we delete or suspend your account, ',
      '40: Two companies in the United States work ',
      '39: That means your email address and accoun',
      "37: We open the email service's pages once a",
      '36: Your sign-ins: For each phone or browser',
    ]);
  });

  /** The limits the published text is held to: `documentLimits`, with those raised for profiles (`limits`). */
  const overLimits = (shownNotice: RenderedDocument, shownTerms: RenderedDocument) =>
    [
      [
        'the main part of the notice',
        documentWordCount(shownNotice, 'main'),
        limits.noticeMainWords,
      ],
      ['the whole notice', documentWordCount(shownNotice), limits.noticeWords],
      ['the terms', documentWordCount(shownTerms), limits.termsWords],
    ]
      .filter(([, words, limit]) => Number(words) > Number(limit))
      .map(
        ([what, words, limit]) => `${String(what)}: ${String(words)} words, limit ${String(limit)}`,
      );

  it.each(renderings)(
    'is within the limits raised for profiles, %s',
    (_what, shownNotice, shownTerms) => {
      expect(overLimits(shownNotice, shownTerms)).toEqual([]);
    },
  );

  it('is near enough its raised limits that they are not loose, as the published text’s tests hold', () => {
    // The floors of documents.test.ts, which apply with these limits once published.
    expect(documentWordCount(bareNotice)).toBeGreaterThan(limits.noticeWords - 100);
    expect(documentWordCount(bareNotice, 'main')).toBeGreaterThan(1000);
    expect(documentWordCount(bareTerms)).toBeGreaterThan(400);
  });

  it('raises the limits only when it is published', () => {
    expect(limits).toEqual({ noticeMainWords: 1700, noticeWords: 4175, termsWords: 1325 });
    expect(documentLimits).toMatchObject({
      noticeMainWords: 1500,
      noticeWords: 3700,
      termsWords: 1000,
    });
  });
});

describe('the breach email, the restore email and the delete screen', () => {
  it('name the profile among what is held, and say it goes with the account', () => {
    expect(noticeEntries['notice.breach.whatItMeans']).toContain(
      'We may also hold your profile or our copy of one we removed, and your messages if you wrote to us.',
    );
    // A former member's profile went with the account; a removed copy did not.
    expect(noticeEntries['notice.breach.formerMember.whatItMeans']).toContain(
      'We may also hold our copy of a profile of yours that we removed, and your messages if you wrote to us.',
    );
    // After a restore every profile is shown to nobody until agreed to again.
    expect(noticeEntries['notice.restore.otherwise']).toContain(
      'it is shown to nobody until you check it on the Your profile page and agree again',
    );
    expect(screenEntries['member.deleteAccount.removed']).toContain(
      'with your profile if you made one',
    );
  });
});

/** The catalogue the pending text is rendered from has the base entries, with the pending ones over them. */
it('renders from the documents’ catalogue with the pending entries over it', () => {
  const catalogues = pendingSources.catalogues as DocumentCatalogues;
  for (const key of Object.keys(baseEn)) {
    const pending: Readonly<Record<string, string>> = catalogues.en;
    expect(pending[key], key).toBe(Object.hasOwn(entries, key) ? entries[key] : baseEn[key]);
  }
});
