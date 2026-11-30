// examples/documents.ts
// The terms and the privacy notice are rendered for a page to lay out. The
// page gives the settings of its build; whatever is missing is shown as a
// placeholder in square brackets and named, and the page is then a draft.
import { documentVersionVariables, renderPrivacyNotice, renderTerms } from '@app/i18n/documents';
import { factsToConfirm } from '@app/i18n/facts';

/** The settings of the build that renders the pages, such as its environment. */
export function documentsFor(settings: Readonly<Record<string, string | undefined>>) {
  const privacyNotice = renderPrivacyNotice({ settings });
  const terms = renderTerms({ settings });

  return {
    privacyNotice,
    terms,
    /**
     * What a production build must refuse to go on with: a detail of the
     * person responsible that no setting supplied, a fact the text uses
     * that nobody has confirmed, or a version that is still a draft.
     */
    notPublishable: [privacyNotice, terms].some(
      (document) =>
        document.placeholders.length > 0 ||
        factsToConfirm(document.factIds).length > 0 ||
        document.version.isDraft,
    ),
  };
}

/** Each section has an `id` for a link, a heading, and blocks in the order they are read. */
export function headingsOf(document: ReturnType<typeof renderTerms>): string[] {
  return document.sections.map((section) => `#${section.id} ${section.heading}`);
}

/** `{ DOCUMENT_TERMS_VERSION: 'draft-1', … }`: what a deployment's settings are given. */
export const versionsForADeployment = documentVersionVariables();
