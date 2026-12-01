// examples/documents.ts
// The terms and the privacy notice are rendered for a page to lay out. The
// page gives the settings of its build; whatever is missing is shown as a
// placeholder in square brackets and named, and the page is then a draft.
import type { RenderedDocument } from '@app/i18n/documents';
import {
  documentParts,
  documentVersionVariables,
  documentWordCount,
  publicationProblems,
  renderPrivacyNotice,
  renderTerms,
  versionStanding,
} from '@app/i18n/documents';
import { factsToConfirm } from '@app/i18n/facts';

/** The settings of the build that renders the pages, such as its environment. */
export function documentsFor(settings: Readonly<Record<string, string | undefined>>) {
  const privacyNotice = renderPrivacyNotice({ settings });
  const terms = renderTerms({ settings });

  return {
    privacyNotice,
    terms,
    /**
     * What a build that publishes the documents refuses to go on with, one
     * sentence each and never a value: a detail of the person responsible
     * that no setting supplied, a fact the text uses that nobody has
     * confirmed, a version that is still a draft, or a reply time that
     * could be longer than the full answer to a complaint.
     */
    notPublishable: publicationProblems(settings),
    /** The facts that keep the privacy notice a draft. */
    toConfirm: factsToConfirm(privacyNotice.factIds).map(({ fact }) => fact),
  };
}

/**
 * The parts of a document, for a page to set apart: the notice's summary
 * ("In short"), its main part, and "The full list", which has a heading of
 * its own. The terms are one main part. Each section has an `id` for a
 * link, a heading, and blocks in the order they are read.
 */
export function partsOf(document: RenderedDocument) {
  return documentParts
    .map((part) => ({
      part,
      heading: document.partHeadings[part] ?? null,
      sections: document.sections.filter((section) => section.part === part),
      words: documentWordCount(document, part),
    }))
    .filter(({ sections }) => sections.length > 0);
}

/**
 * The paragraphs and list entries of a draft that rest on a fact nobody has
 * confirmed yet. Each already says so in its own text, with "[to be
 * confirmed]" after the sentence or a placeholder in square brackets; a
 * page may set them apart as well.
 */
export function unconfirmedTextOf(document: RenderedDocument): string[] {
  return document.sections
    .flatMap((section) => section.blocks)
    .flatMap((block) =>
      block.kind === 'paragraph' ? [block] : block.kind === 'list' ? block.items : [],
    )
    .filter((entry) => entry.toConfirm !== undefined)
    .map((entry) => entry.text);
}

/**
 * How a page words the line under the title: nothing in force for a draft;
 * "in force since" a date; or, for a version that was approved and
 * published and takes effect later, when it takes effect and which version
 * applies until then.
 */
export function standingOf(document: RenderedDocument, today: `${number}-${number}-${number}`) {
  const { version } = document;
  return {
    standing: versionStanding(version, today),
    version: version.label,
    takesEffectOn: version.effectiveDate,
    publishedOn: version.publishedDate,
    untilThen: version.previous?.label ?? null,
  };
}

/** `{ DOCUMENT_TERMS_VERSION: 'draft-2', … }`: what a deployment's API is told (deploy/tools/settings.mjs). */
export const versionsForADeployment = documentVersionVariables();
