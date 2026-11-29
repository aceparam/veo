import { createTranslator } from '@app/i18n';
import { getLocales } from 'expo-localization';

/**
 * Wording for the languages the person has chosen on their device or browser,
 * in their order of preference. A language the product has no catalogue for,
 * and any message a catalogue lacks, comes out in English.
 *
 * Every word a screen shows comes from `t`. Screens contain no wording of
 * their own.
 */
export const { locale, t } = createTranslator(getLocales().map((entry) => entry.languageTag));
