import type { FactId } from '../facts/deployment-facts.ts';
import { deploymentFacts } from '../facts/deployment-facts.ts';
import type { Fact } from '../facts/types.ts';
import type { BuildSettings, DocumentDetailName } from './details.ts';
import {
  documentDetailNames,
  documentDetailPlaceholders,
  documentDetailSettings,
  readDocumentDetails,
} from './details.ts';
import { renderPrivacyNotice } from './privacy-notice.ts';
import type { DocumentSources, RenderedDocument } from './rendering.ts';
import { renderTerms } from './terms.ts';
import { anyDraftVersion, documentHistory } from './versions.ts';

/**
 * What stands between the two documents and their publication, as a
 * deployment's build of the public site must check it (task 4.1 of
 * `add-terms-and-privacy-notice`, and the founder's decision of 2026-12-01).
 *
 * A deployment's build either PUBLISHES the documents, when no version is a
 * draft, or shows them AS DRAFTS with the real details, when any version is
 * (`deploymentProblems`). Every other build shows them as drafts, with
 * placeholders where it was given no details.
 *
 * Each problem is one sentence that names its reason: a setting, a fact, a
 * version. **None repeats the value of a setting**: a build prints these
 * where anyone can read them, and the name and city of the person
 * responsible are written nowhere public.
 */

/** Working days in a week: how a reply time in working days is turned into days. */
const WORKING_DAYS_A_WEEK = 5;

/**
 * The most days a reply within some working days can take: a week of five
 * working days is seven days long. Rounded up, so that the promise is never
 * read as shorter than it is.
 */
export function longestDaysToReply(workingDays: number): number {
  return Math.ceil((workingDays * 7) / WORKING_DAYS_A_WEEK);
}

/** The days within which a complaint gets a full answer, as the notice states them. */
function fullAnswerDays(facts: Readonly<Record<FactId, Fact>>): number | null {
  const { value } = facts['complaints.fullAnswerTime'];
  return typeof value === 'object' && value !== null && 'amount' in value && value.unit === 'days'
    ? value.amount
    : null;
}

const documentNames = { terms: 'The terms', privacyNotice: 'The privacy notice' } as const;

/** Each detail of the person responsible that a document shows as a placeholder, once. */
function missingDetails(documents: readonly RenderedDocument[]): DocumentDetailName[] {
  const missing = new Set(documents.flatMap((document) => document.placeholders));
  return documentDetailNames.filter((name) => missing.has(name));
}

/**
 * What is wrong with the details of the person responsible, for a build
 * that shows them as they are: one sentence for each detail no setting
 * supplied or a build does not accept, and one when the reply time promised
 * to everyone could be longer than the time within which a complaint gets a
 * full answer (a complaint would then be answered in full before it was
 * replied to). Empty when nothing is wrong. A deployment's build is held to
 * this whether it publishes the documents or shows them as drafts.
 */
export function detailProblems(
  settings: BuildSettings = {},
  sources: Partial<DocumentSources> = {},
): string[] {
  return problemsOf(settings, sources, rendered(settings, sources), false);
}

/**
 * What is wrong for a build that publishes the documents, one sentence for
 * each problem; empty when nothing is. A document cannot be published:
 *
 * - while a detail of the person responsible has no usable setting, so the
 *   page would show a placeholder in square brackets;
 * - while a fact its text uses is still marked to confirm;
 * - while its version is a draft: a version is given its dated label when
 *   the founder approves the text;
 * - and neither can while the reply time promised to everyone could be
 *   longer than the time within which a complaint gets a full answer.
 *
 * `sources` replaces the real facts and versions, for tests only.
 */
export function publicationProblems(
  settings: BuildSettings = {},
  sources: Partial<DocumentSources> = {},
): string[] {
  return problemsOf(settings, sources, rendered(settings, sources), true);
}

/** How a deployment's build presents the documents, and what stops it. */
export interface DeploymentPresentation {
  /**
   * `true` when any version is a draft: both documents are then shown as
   * drafts, with the draft statement and no version in force, but with the
   * real details. `false` when none is: both are published.
   */
  readonly asDrafts: boolean;
  /** What stops the build, one sentence each, naming no value. Empty when nothing does. */
  readonly problems: readonly string[];
}

/**
 * How a deployment's build presents the two documents (the founder's
 * decision of 2026-12-01, recorded in the design of
 * `add-terms-and-privacy-notice`):
 *
 * - While ANY version is a draft, both documents are shown as drafts, as
 *   every other build shows them, but with the real details: the build
 *   still stops while a detail is missing or not accepted, or the reply time
 *   is too long (`detailProblems`). A fact still to confirm does not stop
 *   it: a draft marks each sentence that rests on one. The gate moves to
 *   invitations: while the documents are drafts or a fact they use is
 *   unconfirmed, `invite:create` makes an invitation only for the founder.
 * - When NO version is a draft, both are published, and every check of
 *   `publicationProblems` applies: a fact still to confirm stops the build.
 *
 * One draft and one approved version are shown as drafts, BOTH of them: the
 * two documents point to each other, sign-up records the versions of all
 * three together, and a page presenting the terms as in force beside a
 * notice that says it is a draft would tell a person two different things
 * about one sign-up. So a version that is not a draft is never shown while
 * a fact it uses is unconfirmed, and never shown as in force beside a draft.
 */
export function deploymentProblems(
  settings: BuildSettings = {},
  sources: Partial<DocumentSources> = {},
): DeploymentPresentation {
  const asDrafts = anyDraftVersion(sources.history ?? documentHistory);
  return {
    asDrafts,
    problems: problemsOf(settings, sources, rendered(settings, sources), !asDrafts),
  };
}

function rendered(
  settings: BuildSettings,
  sources: Partial<DocumentSources>,
): readonly RenderedDocument[] {
  return [renderTerms({ settings, sources }), renderPrivacyNotice({ settings, sources })];
}

function problemsOf(
  settings: BuildSettings,
  sources: Partial<DocumentSources>,
  documents: readonly RenderedDocument[],
  publishing: boolean,
): string[] {
  const problems: string[] = [];

  for (const name of missingDetails(documents)) {
    problems.push(
      `${documentDetailSettings[name]} is not set, or is not a value a build accepts: the documents would show ${documentDetailPlaceholders[name]} in its place.`,
    );
  }

  if (publishing) {
    for (const document of documents) {
      const unconfirmed = document.unconfirmedFacts.map(({ fact }) => fact);
      if (unconfirmed.length > 0) {
        problems.push(
          `${documentNames[document.id]} rest${document.id === 'terms' ? '' : 's'} on ${String(unconfirmed.length)} fact${unconfirmed.length === 1 ? '' : 's'} nobody has confirmed yet: ${unconfirmed.join(', ')}. Each is confirmed in packages/i18n/src/facts/deployment-facts.ts.`,
        );
      }
      if (document.version.isDraft) {
        problems.push(
          `${documentNames[document.id]} ${document.id === 'terms' ? 'are' : 'is'} at a draft version, ${document.version.label}. A version is given its dated label in packages/i18n/src/documents/versions.ts once the founder has approved the text.`,
        );
      }
    }
  }

  const { replyDays } = readDocumentDetails(settings);
  const fullAnswer = fullAnswerDays(sources.facts ?? deploymentFacts);
  if (fullAnswer === null) {
    problems.push(
      'The time for a full answer to a complaint is no longer a number of days, so the reply time cannot be compared with it.',
    );
  } else if (typeof replyDays === 'number' && longestDaysToReply(replyDays) > fullAnswer) {
    problems.push(
      `${documentDetailSettings.replyDays} promises a reply later than the full answer to a complaint, which the privacy notice gives within ${String(fullAnswer)} days: a reply within working days may take seven days for every five, so it is at most ${String(Math.floor((fullAnswer * WORKING_DAYS_A_WEEK) / 7))} working days.`,
    );
  }

  return problems;
}
