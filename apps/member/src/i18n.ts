import { createTranslator } from '@app/i18n';
import Constants from 'expo-constants';
import { getLocales } from 'expo-localization';

const deviceLanguages = getLocales().map((entry) => entry.languageTag);

/**
 * The product's name, where this build was given one: `app.config.ts` puts
 * the build's PRODUCT_NAME setting into the configuration Expo compiles into
 * the app. A build without the setting has none, and the wording then uses
 * the catalogue's own name.
 */
function suppliedProductName(): string | undefined {
  const extra: unknown = Constants.expoConfig?.extra;
  const name = (extra as { readonly productName?: unknown } | null | undefined)?.productName;
  return typeof name === 'string' ? name : undefined;
}

/**
 * Wording for the languages the person has chosen on their device or browser,
 * in their order of preference. A language the product has no catalogue for,
 * and any message a catalogue lacks, comes out in English.
 *
 * Every word a screen shows comes from `t`. Screens contain no wording of
 * their own.
 */
export const { locale, t } = createTranslator(deviceLanguages, undefined, {
  productName: suppliedProductName(),
});

/**
 * The regional form of the wording's language that the person has chosen, if
 * they chose one: `en-IN` writes a date as "1 December 2026", `en-US` as
 * "December 1, 2026". The wording itself is the same for both.
 */
const dateLocale =
  deviceLanguages.find((tag) => tag === locale || tag.startsWith(`${locale}-`)) ?? locale;

/** A date written out in full for the person's locale, from a moment given as ISO 8601 text. */
export function formatDate(timestamp: string): string {
  const date = new Date(timestamp);
  // Never show "Invalid Date": an answer the app cannot read as a date is shown as it came.
  if (Number.isNaN(date.getTime())) return timestamp;
  return new Intl.DateTimeFormat(dateLocale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}
