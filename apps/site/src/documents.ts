import type { BuildSettings, DocumentDate, RenderedDocument } from '@app/i18n/documents';
import {
  publicationProblems,
  renderPrivacyNotice,
  renderTerms,
  versionStanding,
} from '@app/i18n/documents';

import { locale, t } from './wording';

/**
 * The terms and the privacy notice as this build presents them.
 *
 * A build either PUBLISHES the documents or shows them as DRAFTS, and the
 * setting SITE_DOCUMENTS says which:
 *
 * - `published`: the build a deployment's web image makes
 *   (deploy/tools/export-site.mjs sets it). The documents are shown as in
 *   force, with their version and date, so the build refuses to go on, and
 *   says why without repeating any value, while anything stands between
 *   them and publication: a detail of the person responsible that no
 *   setting gave, a fact the text uses that nobody has confirmed, a draft
 *   version, or a reply time that could be longer than the full answer to
 *   a complaint (`publicationProblems` in `@app/i18n/documents`).
 * - `draft`, or nothing: every other build (a developer's machine, the
 *   tests, CI's container images, the Pages preview). The documents are
 *   shown with the details the build was given, placeholders in square
 *   brackets for the rest, a statement that they are a draft and not the
 *   published document, and no version.
 *
 * Anything else is refused, so that a mistyped setting can never turn into
 * either by accident.
 *
 * This module is read while the pages are rendered, on the machine that
 * builds, and by nothing that runs in a browser.
 */

/** The setting that says how this build presents the documents. */
export const DOCUMENTS_MODE_SETTING = 'SITE_DOCUMENTS';

export const documentsModes = ['draft', 'published'] as const;
export type DocumentsMode = (typeof documentsModes)[number];

/** The build cannot present the documents as it was asked to. */
export class DocumentsBuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocumentsBuildError';
  }
}

/** How a build with these settings presents the documents. */
export function documentsMode(settings: BuildSettings): DocumentsMode {
  const given = settings[DOCUMENTS_MODE_SETTING]?.trim() ?? '';
  if (given === '' || given === 'draft') return 'draft';
  if (given === 'published') return 'published';
  throw new DocumentsBuildError(
    `${DOCUMENTS_MODE_SETTING} must be "published", "draft" or not set. The documents were not built.`,
  );
}

/** How a document stands in this build. */
export type Standing = 'draft' | 'inForce' | 'notYetInForce';

export interface PresentedDocument {
  readonly document: RenderedDocument;
  /** `draft` in every build that does not publish, whatever the document's version says. */
  readonly standing: Standing;
}

export interface PresentedDocuments {
  readonly mode: DocumentsMode;
  readonly terms: PresentedDocument;
  readonly privacyNotice: PresentedDocument;
}

/** Today's date, as a version's dates are written. */
export function today(): DocumentDate {
  return new Date().toISOString().slice(0, 10) as DocumentDate;
}

/**
 * Both documents, as a build with these settings presents them on the day
 * it is built. Throws `DocumentsBuildError` for a build that publishes and
 * cannot, listing every reason.
 */
export function presentDocuments(
  settings: BuildSettings,
  day: DocumentDate = today(),
): PresentedDocuments {
  const mode = documentsMode(settings);
  if (mode === 'published') {
    const problems = publicationProblems(settings);
    if (problems.length > 0) {
      throw new DocumentsBuildError(
        [
          'The terms and the privacy notice cannot be published by this build:',
          ...problems.map((problem) => `- ${problem}`),
          'Only a build that publishes them is held to this; every other build shows them as drafts.',
        ].join('\n'),
      );
    }
  }
  const present = (document: RenderedDocument): PresentedDocument => ({
    document,
    standing: mode === 'draft' ? 'draft' : versionStanding(document.version, day),
  });
  return {
    mode,
    terms: present(renderTerms({ settings, locale })),
    privacyNotice: present(renderPrivacyNotice({ settings, locale })),
  };
}

let ofThisBuild: PresentedDocuments | undefined;

/** The documents of this build, worked out once from its settings. */
export function documentsOfThisBuild(): PresentedDocuments {
  ofThisBuild ??= presentDocuments(process.env);
  return ofThisBuild;
}

/** A date of a version written out in full, as in India: "5 December 2026". */
export function formatDocumentDate(date: DocumentDate): string {
  return new Intl.DateTimeFormat(`${locale}-IN`, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00.000Z`));
}

/**
 * What the page says under the title: nothing for a draft, which is never
 * presented as in force; "in force since" a date; or, for an approved
 * version that takes effect later than it was published, when it takes
 * effect and which version applies until then.
 */
export function versionLines(presented: PresentedDocument): string[] {
  const { version } = presented.document;
  if (presented.standing === 'draft' || version.effectiveDate === null) return [];
  const date = formatDocumentDate(version.effectiveDate);
  if (presented.standing === 'inForce') {
    return [t('site.document.version.inForce', { version: version.label, date })];
  }
  const publishedDate =
    version.publishedDate === null ? '' : formatDocumentDate(version.publishedDate);
  return [
    t('site.document.version.takesEffect', { version: version.label, publishedDate, date }),
    ...(version.previous === null
      ? []
      : [
          t('site.document.version.untilThen', {
            previous: version.previous.label,
            publishedDate,
          }),
        ]),
  ];
}

/**
 * The list of what changed, newest first. A draft shows only what its own
 * text is, without a label: no version of a draft is presented.
 */
export function changeLogEntries(
  presented: PresentedDocument,
): { readonly version: string; readonly text: string }[] {
  const draft = presented.standing === 'draft';
  const changes = draft ? presented.document.changeLog.slice(0, 1) : presented.document.changeLog;
  return changes.map((change) => ({
    version:
      draft || change.effectiveDate === null
        ? t('site.document.changeLog.draft')
        : t('site.document.changeLog.version', {
            version: change.version,
            date: formatDocumentDate(change.effectiveDate),
          }),
    text: [
      change.whatChanged,
      ...(change.agreedWordingChanged ? [t('site.document.changeLog.agreedWording')] : []),
      ...(change.freshAgreementNeeded ? [t('site.document.changeLog.freshAgreement')] : []),
    ].join(' '),
  }));
}
