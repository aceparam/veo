import { createTranslator } from '@app/i18n';

// Pages are rendered once, at build time, so the language cannot follow each
// visitor's browser. The site is built in the catalogue's default language
// until a second language and a URL scheme for it are decided.
const translator = createTranslator();

/** The language the pages are written in, declared on the `<html>` element. */
export const locale = translator.locale;

/** Wording from the shared catalogue. Pages contain no wording of their own. */
export const t = translator.t;
