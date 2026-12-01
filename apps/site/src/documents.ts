import type {
  BuildSettings,
  DocumentDate,
  DocumentSources,
  RenderedDocument,
} from '@app/i18n/documents';
import {
  deploymentProblems,
  documentPageMeta,
  renderPrivacyNotice,
  renderTerms,
  versionStanding,
} from '@app/i18n/documents';

import { locale, t } from './wording';

/**
 * The terms and the privacy notice as this build presents them.
 *
 * The setting SITE_DOCUMENTS says which kind of build this is:
 *
 * - `deployment`: the build a deployment's web image makes
 *   (deploy/tools/export-site.mjs sets it). The details of the person
 *   responsible are the real ones, so the build refuses to go on, and says
 *   why without repeating any value, while one is missing or not accepted,
 *   or the reply time could be longer than the full answer to a complaint.
 *   Then, as the founder decided on 2026-12-01 (`deploymentProblems` in
 *   `@app/i18n/documents`):
 *   - while ANY version is a draft, both documents are shown as drafts, with
 *     the draft statement and no version in force, and the real details. A
 *     fact still to confirm does not stop the build: a draft marks each
 *     sentence that rests on one. Invitations are what is held back then
 *     (`invite:create` in apps/api);
 *   - when NO version is a draft, both are PUBLISHED, shown as in force with
 *     their version and date, and the build also stops while a fact the text
 *     uses is still to confirm.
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

export const documentsModes = ['draft', 'deployment'] as const;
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
  if (given === 'deployment') return 'deployment';
  throw new DocumentsBuildError(
    `${DOCUMENTS_MODE_SETTING} must be "deployment", "draft" or not set. The documents were not built.`,
  );
}

/** How a document stands in this build. */
export type Standing = 'draft' | 'inForce' | 'notYetInForce';

export interface PresentedDocument {
  readonly document: RenderedDocument;
  /**
   * `draft` in every build but a deployment's, whatever the document's
   * version says, and in a deployment's while any version is a draft.
   */
  readonly standing: Standing;
}

export interface PresentedDocuments {
  readonly mode: DocumentsMode;
  /** Whether the documents are shown as in force: a deployment's build with no draft version. */
  readonly published: boolean;
  readonly terms: PresentedDocument;
  readonly privacyNotice: PresentedDocument;
}

/** Today's date, as a version's dates are written. */
export function today(): DocumentDate {
  return new Date().toISOString().slice(0, 10) as DocumentDate;
}

/**
 * Both documents, as a build with these settings presents them on the day
 * it is built. Throws `DocumentsBuildError` for a deployment's build that
 * cannot present them, listing every reason. `sources` replaces the real
 * facts and versions, for tests only.
 */
export function presentDocuments(
  settings: BuildSettings,
  day: DocumentDate = today(),
  sources: Partial<DocumentSources> = {},
): PresentedDocuments {
  const mode = documentsMode(settings);
  let published = false;
  if (mode === 'deployment') {
    const { asDrafts, problems } = deploymentProblems(settings, sources);
    if (problems.length > 0) {
      throw new DocumentsBuildError(
        [
          asDrafts
            ? 'The terms and the privacy notice cannot be shown by this build, even as drafts:'
            : 'The terms and the privacy notice cannot be published by this build:',
          ...problems.map((problem) => `- ${problem}`),
          asDrafts
            ? "A deployment's build shows the documents with the real details of the person responsible, as drafts while any version is one."
            : 'Only a build that publishes them is held to this; every other build shows them as drafts.',
        ].join('\n'),
      );
    }
    published = !asDrafts;
  }
  const present = (document: RenderedDocument): PresentedDocument => ({
    document,
    standing: published ? versionStanding(document.version, day) : 'draft',
  });
  return {
    mode,
    published,
    terms: present(renderTerms({ settings, locale, sources })),
    privacyNotice: present(renderPrivacyNotice({ settings, locale, sources })),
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

/**
 * The two `<meta>` elements of a document's page: which document it is, and
 * the version of the text it was built from. For checks, not for readers: a
 * deployment's build compares them with the versions the API is given, and
 * the one-origin journey with the versions the API serves (task 6.1 of
 * `add-terms-and-privacy-notice`). A draft carries them too; nothing shown
 * on its page names a version or presents one as in force.
 */
export function documentMeta(presented: PresentedDocument): Record<string, string> {
  return {
    [documentPageMeta.document]: presented.document.id,
    [documentPageMeta.version]: presented.document.version.label,
  };
}
