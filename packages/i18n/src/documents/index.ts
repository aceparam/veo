// `@app/i18n/documents`: the terms and the privacy notice, rendered from the
// message catalogue and the notice's facts, with their versions. It is an
// entry point of its own because it carries the facts and the contract's
// periods; an app that only shows wording does not need it.
export type { ForbiddenClaim } from './claims.ts';
export { claimsIn, forbiddenClaims } from './claims.ts';
export type { BuildSettings, DocumentDetailName, DocumentDetails } from './details.ts';
export {
  documentDetailNames,
  documentDetailPlaceholders,
  documentDetailSettings,
  readDocumentDetails,
} from './details.ts';
export { documentFingerprintInput } from './fingerprint.ts';
export type { PrivacyNoticeSectionId } from './privacy-notice.ts';
export {
  privacyNoticeFactIds,
  privacyNoticeSectionIds,
  privacyNoticeStatedNumbers,
  renderPrivacyNotice,
} from './privacy-notice.ts';
export type {
  Block,
  DocumentSources,
  ListItem,
  RenderedChange,
  RenderedDocument,
  RenderedSection,
  RenderOptions,
} from './rendering.ts';
export {
  documentEntryKeys,
  documentLines,
  DocumentTextError,
  documentWordCount,
  realSources,
} from './rendering.ts';
export type { StatedNumberName } from './stated-numbers.ts';
export { statedNumbers } from './stated-numbers.ts';
export type { TermsSectionId } from './terms.ts';
export { renderTerms, termsFactIds, termsSectionIds, termsStatedNumbers } from './terms.ts';
export type {
  ChangeKind,
  DocumentDate,
  DocumentHistory,
  DocumentId,
  DocumentVersion,
  VersionedDocument,
} from './versions.ts';
export {
  currentVersion,
  documentHistory,
  documentIds,
  documentVersions,
  documentVersionSettings,
  documentVersionVariables,
  isDraftVersion,
  versionedDocuments,
  versionHistoryProblems,
  versionProblem,
} from './versions.ts';
