import { createTranslator } from '@app/i18n';

/**
 * The name the app under test was built under, when that is not the message
 * catalogue's own. Only the one-origin run says one (scripts/one-origin.mts):
 * the web image it tests is built under a made-up name, as a deployment is
 * built under its real one. Every other run tests an export that was given
 * no name, and this is not set.
 */
const productName = (process.env as Record<string, string | undefined>).TEST_PRODUCT_NAME;

/** The English wording, which is what a browser set to English is shown. */
export const { t } = createTranslator('en', undefined, { productName });
