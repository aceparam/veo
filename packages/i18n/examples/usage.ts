// examples/usage.ts
import { createTranslator } from '@app/i18n';

// Pass the language of the device or browser: one tag, or a list in order of
// preference. Anything the product has no catalogue for gives English.
const { locale, t } = createTranslator(['hi-IN', 'en-IN']);

/** The locale actually used, for the declared page language. */
export const pageLanguage = locale;

/** "Cannot connect" */
export const title = t('member.cannotConnect.title');

/** The product name is filled in from the catalogue. */
export const body = t('member.cannotConnect.body');
