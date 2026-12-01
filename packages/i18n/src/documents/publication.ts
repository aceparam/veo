import { factsToConfirm } from '../facts/checks.ts';
import { deploymentFacts } from '../facts/deployment-facts.ts';
import type { BuildSettings, DocumentDetailName } from './details.ts';
import {
  documentDetailNames,
  documentDetailPlaceholders,
  documentDetailSettings,
  readDocumentDetails,
} from './details.ts';
import { renderPrivacyNotice } from './privacy-notice.ts';
import type { RenderedDocument } from './rendering.ts';
import { renderTerms } from './terms.ts';

/**
 * What stands between the two documents and their publication, as a build
 * of the public site that presents them as in force must check it (task 4.1
 * of `add-terms-and-privacy-notice`). Every other build shows them as
 * drafts, with placeholders where it was given no details.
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
function fullAnswerDays(): number | null {
  const value = deploymentFacts['complaints.fullAnswerTime'].value;
  return 'amount' in value && value.unit === 'days' ? value.amount : null;
}

const documentNames = { terms: 'The terms', privacyNotice: 'The privacy notice' } as const;

/** Each detail of the person responsible that a document shows as a placeholder, once. */
function missingDetails(documents: readonly RenderedDocument[]): DocumentDetailName[] {
  const missing = new Set(documents.flatMap((document) => document.placeholders));
  return documentDetailNames.filter((name) => missing.has(name));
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
 *   longer than the time within which a complaint gets a full answer: a
 *   complaint would then be answered in full before it was replied to.
 */
export function publicationProblems(settings: BuildSettings = {}): string[] {
  const documents = [renderTerms({ settings }), renderPrivacyNotice({ settings })];
  const problems: string[] = [];

  for (const name of missingDetails(documents)) {
    problems.push(
      `${documentDetailSettings[name]} is not set, or is not a value a build accepts: the documents would show ${documentDetailPlaceholders[name]} in its place.`,
    );
  }

  for (const document of documents) {
    const unconfirmed = factsToConfirm(document.factIds).map(({ fact }) => fact);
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

  const { replyDays } = readDocumentDetails(settings);
  const fullAnswer = fullAnswerDays();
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
