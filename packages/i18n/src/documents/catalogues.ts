import type { MessageKey } from '../catalogues.ts';
import { catalogues } from '../catalogues.ts';
import { documentsEn } from './en.ts';

/**
 * The wording the two documents are rendered from: every message of the
 * product (`../en.ts`), since a document repeats some of what the screens
 * say, together with the documents' own entries (`./en.ts`), which no
 * screen shows.
 *
 * The documents' own entries are kept out of `../catalogues.ts` on purpose:
 * the member app imports that, and would otherwise carry the whole text of
 * both documents in its first download.
 */

/** A key of the documents' own entries. */
export type DocumentOnlyMessageKey = keyof typeof documentsEn;

/** Every key a document can be made of. */
export type DocumentMessageKey = MessageKey | DocumentOnlyMessageKey;

/** A complete catalogue for the documents: wording for every such key. */
export type DocumentCatalogue = Readonly<Record<DocumentMessageKey, string>>;

/**
 * The catalogues the documents are rendered from. As for the product's own,
 * English is complete and any other locale may cover part of the keys.
 */
export type DocumentCatalogues = Readonly<{ en: DocumentCatalogue }> &
  Readonly<Record<string, Readonly<Partial<DocumentCatalogue>>>>;

/**
 * The shipped ones. To add a language, add a file like `./en.ts` typed as
 * `Partial<Record<DocumentOnlyMessageKey, string>>` and spread it here
 * beside that language's entry of `../catalogues.ts`.
 */
export const documentCatalogues = {
  en: { ...catalogues.en, ...documentsEn },
} as const satisfies DocumentCatalogues;
