import { createTranslator, responsiblePersonNameOrPlaceholder } from '@app/i18n';

/**
 * The name the app under test was built under, when that is not the message
 * catalogue's own. Only the one-origin run says one (scripts/one-origin.mts):
 * the web image it tests is built under a made-up name, as a deployment is
 * built under its real one. Every other run tests an export that was given
 * no name, and this is not set.
 */
const environment = process.env as Record<string, string | undefined>;
const productName = environment.TEST_PRODUCT_NAME;

/** The English wording, which is what a browser set to English is shown. */
export const { t } = createTranslator('en', undefined, { productName });

/**
 * The name of the person who runs the service, as the sign-up screen of the
 * app under test says it. Like the product's name, only the one-origin run
 * says one, made up as every name here is. Every other run tests an export
 * that was given none, which shows the placeholder.
 */
export const responsibleName = responsiblePersonNameOrPlaceholder(
  environment.TEST_RESPONSIBLE_PERSON_NAME,
);
