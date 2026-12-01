import type { DocumentHistory, VersionedDocument } from '@app/i18n/documents';
import {
  anyDraftVersion,
  documentHistory,
  isDraftVersion,
  privacyNoticeFactIds,
  termsFactIds,
} from '@app/i18n/documents';
import type { Fact } from '@app/i18n/facts';
import { deploymentFacts, factsToConfirm } from '@app/i18n/facts';

/**
 * Whether an invitation may only be for the founder: task 5.2 of
 * `add-terms-and-privacy-notice`, and the founder's decision of 2026-12-01
 * that a deployment may show the documents as drafts while the gate is on
 * invitations instead.
 *
 * Nobody but the founder may be invited while the documents are not
 * published (spec `legal-documents`, "Nobody is invited on a draft"). That
 * is so while any of these holds:
 *
 * - a version the service is configured with (`DOCUMENT_*_VERSION`) begins
 *   with `draft`;
 * - a version of the text itself, as `@app/i18n/documents` holds it, is a
 *   draft: the public site then shows both documents as drafts;
 * - a fact that the terms or the privacy notice state is still marked to
 *   confirm.
 *
 * The API is a server, so it may read the documents' data: nothing of it
 * reaches anything shipped to members. The image already holds the whole of
 * `packages/i18n/src`.
 */

/** The three versions a service is configured with, or `null` when it has none. */
export type ConfiguredVersions = Readonly<Record<VersionedDocument, string>> | null;

/** What the gate is decided from. The real data unless a test passes its own. */
export interface GateSources {
  readonly history: DocumentHistory;
  readonly facts: Readonly<Record<string, Fact>>;
}

const realSources: GateSources = { history: documentHistory, facts: deploymentFacts };

/** Why invitations are for the founder alone right now; empty when they are not. */
export function reasonsForFounderOnly(
  configured: ConfiguredVersions,
  sources: GateSources = realSources,
): ('configuredDraft' | 'textDraft' | 'factToConfirm')[] {
  const reasons: ('configuredDraft' | 'textDraft' | 'factToConfirm')[] = [];
  if (configured !== null && Object.values(configured).some(isDraftVersion)) {
    reasons.push('configuredDraft');
  }
  if (anyDraftVersion(sources.history)) reasons.push('textDraft');
  if (factsToConfirm([...termsFactIds, ...privacyNoticeFactIds], sources.facts).length > 0) {
    reasons.push('factToConfirm');
  }
  return reasons;
}

/** Whether an invitation may only be for the founder right now. */
export function invitationsForTheFounderOnly(
  configured: ConfiguredVersions,
  sources: GateSources = realSources,
): boolean {
  return reasonsForFounderOnly(configured, sources).length > 0;
}

/** The word the operator types to say that an invitation is for the founder alone. */
export const FOUNDER_WORD = 'FOUNDER';

/** The option that says so where nobody can be asked: a script, a test. */
export const FOUNDER_ONLY_OPTION = '--founder-only';

/**
 * What `invite:create` says while the gate is on, before it asks. Fixed
 * words: it never says which version or fact, so it can be read anywhere.
 */
export const FOUNDER_ONLY_EXPLANATION = [
  'The documents are drafts / not yet published: only the founder may use an invitation now.',
  'The terms and the privacy notice are not published at the configured versions, or a fact they state is not yet confirmed.',
  'Until both are published and the founder has approved their text, an invitation may only be for the founder, to try the service. Nobody else may be invited.',
] as const;
