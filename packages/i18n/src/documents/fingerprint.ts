import { fingerprintDetails } from './details.ts';
import {
  buildPrivacyNotice,
  privacyNoticeFactIds,
  privacyNoticeStatedNumbers,
} from './privacy-notice.ts';
import type { DocumentSources } from './rendering.ts';
import { documentEntryKeys, noticeContractPeriods, realSources } from './rendering.ts';
import type { StatedNumberName } from './stated-numbers.ts';
import { buildTerms, termsFactIds, termsStatedNumbersAt } from './terms.ts';
import type { VersionedDocument } from './versions.ts';
import { currentVersion } from './versions.ts';

/**
 * What a document's fingerprint is taken of: one piece of text that changes
 * whenever anything a person reads would change, and at no other time.
 *
 * It holds the version's own label; every entry of the message catalogue
 * the document is made of, as written, placeholders and all; for the
 * privacy notice, every period the service enforces that the version
 * states (all but those a later version adds), two of them in words ("about
 * a day"); the numbers the
 * document promises; the value of every fact its text uses; and the
 * document as rendered, so that a section moved or a paragraph left out is
 * seen too. The terms state no period of the service, so a period that
 * changes does not ask for new terms.
 *
 * It does not hold the product's name, the name and city of the person
 * responsible, the contact address or the reply time: the document is
 * rendered with stand-ins for those, the same in every build. So a build
 * under another name has the same fingerprint, and nothing in a public
 * repository lets anyone test a guess at a name.
 *
 * The fingerprint itself is the SHA-256 of this text, in hexadecimal. This
 * package runs where there is no such function to call, so the test that
 * holds the fingerprints (`test/document-versions.test.ts`) takes it.
 */
export function documentFingerprintInput(
  document: VersionedDocument,
  replaced: Partial<DocumentSources> = {},
): string {
  const sources: DocumentSources = { ...realSources, ...replaced };
  const english: Readonly<Record<string, string>> = sources.catalogues.en;
  const entries = Object.fromEntries(
    documentEntryKeys(document, sources.catalogues).map((key) => [key, english[key]]),
  );
  const version = currentVersion(document, sources.history).version;
  if (document === 'ageDeclaration') return canonical({ document, version, entries });

  const options = { sources, locale: 'en' };
  const rendered =
    document === 'terms'
      ? buildTerms(options, fingerprintDetails)
      : buildPrivacyNotice(options, fingerprintDetails);
  const factIds: readonly (keyof DocumentSources['facts'])[] =
    document === 'terms' ? termsFactIds : privacyNoticeFactIds;
  // The terms that describe profiles also state the days a complaint about one is decided in.
  const numbers: readonly StatedNumberName[] =
    document === 'terms' ? termsStatedNumbersAt(sources.history) : privacyNoticeStatedNumbers;
  return canonical({
    document,
    version,
    entries,
    // Every period the notice states: those a later version adds join it then.
    periods: document === 'terms' ? {} : noticeContractPeriods(sources),
    statedNumbers: Object.fromEntries(numbers.map((name) => [name, sources.statedNumbers[name]])),
    facts: Object.fromEntries(factIds.map((id) => [id, sources.facts[id].value])),
    text: { title: rendered.title, sections: rendered.sections },
  });
}

/** JSON with the names of every object in order, so that the same data always gives the same text. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_name, inner: unknown) =>
    inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : inner,
  );
}
