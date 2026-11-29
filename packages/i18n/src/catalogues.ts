import { en } from './en.ts';

/** Every message key. English defines the full set. */
export type MessageKey = keyof typeof en;

/** A complete catalogue: wording for every key. */
export type Catalogue = Readonly<Record<MessageKey, string>>;

/**
 * The catalogues for a set of locales. English must be complete; any other
 * locale may cover only part of the keys, and the rest fall back to English.
 */
export type Catalogues = Readonly<{ en: Catalogue }> &
  Readonly<Record<string, Readonly<Partial<Catalogue>>>>;

/** The locale used when the requested one is not supported or lacks a message. */
export const fallbackLocale = 'en';

/**
 * The catalogues the product ships with. To add a language, add a file like
 * `en.ts`, typed as `Partial<Catalogue>`, and list it here under its language
 * code. No screen changes.
 */
export const catalogues = { en } as const satisfies Catalogues;

/** The locales the product ships wording for. */
export type Locale = keyof typeof catalogues;
