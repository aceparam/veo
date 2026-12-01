import { describe, expect, it } from 'vitest';

import type { VersionedDocument } from '../src/documents/index.ts';
import { documentEntryKeys, documentVersionSettings } from '../src/documents/index.ts';
import type { MessageKey } from '../src/index.ts';
import { en } from '../src/index.ts';

// The words a person is shown and agrees to when they create an account: the
// short notice, and the labels of the three boxes. When someone ticks a box,
// the service records a version: the privacy notice's for the notice and the
// consent to the use of the email address, the age declaration's for the age
// box, the terms' for the terms box. Those versions are held beside the text,
// in src/documents/versions.ts, and a deployment's settings are set to them.
// This test holds the exact English text, and fails when any of it changes.
// The fingerprints in test/document-versions.test.ts fail then too; this one
// says in words which sentence changed.

const WHAT_TO_DO =
  'This wording is what people agree to when they create an account, and the version recorded with their agreement stands for these exact words. ' +
  'When it changes, raise the version in packages/i18n/src/documents/versions.ts, as that file describes ' +
  '(privacyNotice for the notice and the consent to the use of the email address, ' +
  'ageDeclaration for the age declaration, terms for the terms box), ' +
  'so that agreements given to the old words can be told from agreements given to the new ones. ' +
  'A deployment is set to those versions in DOCUMENT_PRIVACY_NOTICE_VERSION, DOCUMENT_AGE_DECLARATION_VERSION and DOCUMENT_TERMS_VERSION. ' +
  'Then update the pinned text in packages/i18n/test/agreed-wording.test.ts.';

/** The exact English text, and the version that stands for it. */
const agreedWording = {
  // Recorded at the privacy notice's version.
  'member.signUp.notice.title': 'What we do with your details',
  'member.signUp.notice.who': '{productName} is run by one person, {responsibleName}.',
  'member.signUp.notice.collected':
    'We keep your email address and a record of what you agree to on this page. We also keep the times you sign in and last used {productName}, whether you used the website or the app, and changes to your account, such as closing it.',
  'member.signUp.notice.use':
    'We use your email address to send you sign-in codes and essential messages about your account. We use the other records to keep you signed in, to keep your account safe and to show what you agreed to. To stop misuse, we count sign-in attempts for up to a day, using a coded form of your email address and internet address.',
  'member.signUp.notice.delivery':
    'A company in {emailCountry} delivers our emails. It receives your email address and keeps each email for up to {emailDays} days.',
  'member.signUp.notice.withdraw':
    'You can change your mind at any time. Delete your account from the Your account page, or write to us. After that we keep a small record for up to {days} days and then delete it. The delete page says what it holds.',
  'member.signUp.notice.contact': 'Our address for questions is {contactAddress}.',
  'member.signUp.notice.complain':
    'To complain about how we handle your details, write to us at that address. The full privacy notice explains what else you can do.',
  'member.signUp.emailUse.label':
    'I agree that {productName} may use my email address to create my account, to sign me in and to send me essential messages about my account.',
  // Recorded at the age declaration's version.
  'member.signUp.age.label': 'I am 18 years old or older.',
  // Recorded at the terms' version.
  'member.signUp.terms.label': 'I accept the terms.',
} as const satisfies Partial<Record<MessageKey, string>>;

describe('the wording people agree to at sign-up', () => {
  it.each(Object.entries(agreedWording))('%s is the pinned text', (key, pinned) => {
    expect(en[key as keyof typeof agreedWording], WHAT_TO_DO).toBe(pinned);
  });

  it('covers every entry of the short notice, so a new sentence cannot join it unpinned', () => {
    const notice = Object.keys(en).filter((key) => key.startsWith('member.signUp.notice.'));
    const pinned = Object.keys(agreedWording).filter((key) =>
      key.startsWith('member.signUp.notice.'),
    );
    expect(notice.sort(), WHAT_TO_DO).toEqual(pinned.sort());
  });

  it('covers the label of each of the three boxes', () => {
    const labels = Object.keys(en).filter((key) => /^member\.signUp\..+\.label$/.test(key));
    expect(labels.sort()).toEqual([
      'member.signUp.age.label',
      'member.signUp.emailUse.label',
      'member.signUp.terms.label',
    ]);
    for (const label of labels) expect(Object.keys(agreedWording), WHAT_TO_DO).toContain(label);
  });

  it('says what to do when it fails: raise the document versions and update the pinned text', () => {
    for (const setting of [
      'DOCUMENT_PRIVACY_NOTICE_VERSION',
      'DOCUMENT_AGE_DECLARATION_VERSION',
      'DOCUMENT_TERMS_VERSION',
    ]) {
      expect(WHAT_TO_DO).toContain(setting);
    }
    expect(Object.values(documentVersionSettings).sort()).toEqual([
      'DOCUMENT_AGE_DECLARATION_VERSION',
      'DOCUMENT_PRIVACY_NOTICE_VERSION',
      'DOCUMENT_TERMS_VERSION',
    ]);
    expect(WHAT_TO_DO).toContain('This wording is what people agree to');
    expect(WHAT_TO_DO).toContain('raise the version in packages/i18n/src/documents/versions.ts');
    expect(WHAT_TO_DO).toContain('update the pinned text');
  });

  it('is covered by the fingerprint of the version it is recorded at', () => {
    const recordedAt = (key: string): VersionedDocument =>
      key === 'member.signUp.age.label'
        ? 'ageDeclaration'
        : key === 'member.signUp.terms.label'
          ? 'terms'
          : 'privacyNotice';
    for (const key of Object.keys(agreedWording)) {
      expect(documentEntryKeys(recordedAt(key)), key).toContain(key);
    }
    // The age declaration's version stands for those words and no others.
    expect(documentEntryKeys('ageDeclaration')).toEqual(['member.signUp.age.label']);
  });
});
