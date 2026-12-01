// examples/usage.ts
import { createTranslator } from '@app/i18n';

// Pass the language of the device or browser: one tag, or a list in order of
// preference. Anything the product has no catalogue for gives English.
const { locale, t } = createTranslator(['hi-IN', 'en-IN']);

/** The locale actually used, for the declared page language. */
export const pageLanguage = locale;

/** "Cannot connect" */
export const title = t('member.cannotConnect.title');

/** The product name is filled in: the catalogue's, when the lookup was created with no other. */
export const body = t('member.cannotConnect.body');

/**
 * A build that was given a name of its own creates the lookup with it. The
 * name comes from the build's setting, never from a line of code: this one
 * is an example.
 */
export function wordingFor(productName: string | undefined) {
  return createTranslator('en', undefined, { productName });
}
