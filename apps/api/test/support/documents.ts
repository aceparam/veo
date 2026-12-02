import type { DocumentHistory, DocumentVersion } from '@app/i18n/documents';

import { TEST_DOCUMENTS } from './app.ts';

/**
 * Versions of the documents for the tests of `members:notify`, in place of
 * `@app/i18n/documents`, whose versions are all drafts while the texts are
 * reviewed: a change to a document takes its date and its change-log line
 * from the version the service is configured with, and a draft has no date.
 *
 * The configured versions of the tests (`TEST_DOCUMENTS`) are approved and
 * take effect on `TEST_EFFECTIVE_DATE`; each list ends with versions a test
 * can configure instead to be refused.
 */
export const TEST_EFFECTIVE_DATE = '2026-12-20';

const draft = {
  version: 'draft-1',
  effectiveDate: null,
  fingerprint: '',
  kind: 'first',
  agreedWordingChanged: false,
  freshAgreementNeeded: false,
} as const;

function approved(
  version: string,
  whatChanged: DocumentVersion['whatChanged'],
  changes: Partial<DocumentVersion> = {},
): DocumentVersion {
  return {
    version,
    effectiveDate: TEST_EFFECTIVE_DATE,
    fingerprint: '',
    kind: 'change',
    whatChanged,
    agreedWordingChanged: false,
    freshAgreementNeeded: false,
    ...changes,
  };
}

export const TEST_HISTORY: DocumentHistory = {
  terms: [
    { ...draft, whatChanged: 'site.terms.changeLog.first' },
    approved(TEST_DOCUMENTS.terms.version, 'site.terms.changeLog.conditionsNamed'),
    // Refused: members must agree again in the app first.
    approved('2026-12-05', 'site.terms.changeLog.afterReview', { freshAgreementNeeded: true }),
    // Sent: members with a profile agree again in the app before their next
    // save, and everyone is told by email (add-member-profiles, decision 5).
    approved('2026-12-07', 'site.terms.changeLog.afterReview', {
      adds: ['profiles'],
      freshAgreementNeeded: 'profiles',
    }),
    // Refused: a correction is sent to nobody.
    approved('2026-12-06', 'site.terms.changeLog.afterReview', { kind: 'correction' }),
    // Refused: a draft never takes effect.
    { ...draft, version: 'draft-9', kind: 'change', whatChanged: 'site.terms.changeLog.first' },
  ],
  privacyNotice: [
    { ...draft, whatChanged: 'site.privacy.changeLog.first' },
    approved(TEST_DOCUMENTS.privacyNotice.version, 'site.privacy.changeLog.secondReview'),
  ],
  ageDeclaration: [{ ...draft, whatChanged: null }],
};
