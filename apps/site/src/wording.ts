import { createTranslator, PRODUCT_NAME_SETTING } from '@app/i18n';

// Pages are rendered once, at build time, so the language cannot follow each
// visitor's browser. The site is built in the catalogue's default language
// until a second language and a URL scheme for it are decided.
//
// The product's name is the one the build was given in the setting
// PRODUCT_NAME, which is how a deployment says its own name (see
// deploy/README.md). Every other build has none, and the catalogue's own
// name is used. This module is read while the pages are rendered, on the
// machine that builds, and by nothing that runs in a browser.
const translator = createTranslator(undefined, undefined, {
  productName: process.env[PRODUCT_NAME_SETTING],
});

/** The language the pages are written in, declared on the `<html>` element. */
export const locale = translator.locale;

/** Wording from the shared catalogue. Pages contain no wording of their own. */
export const t = translator.t;
