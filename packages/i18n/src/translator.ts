import type { Catalogues, MessageKey } from './catalogues.ts';
import { catalogues as shippedCatalogues, fallbackLocale } from './catalogues.ts';

/** Values for the `{name}` placeholders of a message. */
export type MessageParams = Readonly<Record<string, string | number>>;

export interface Translator<L extends string = string> {
  /**
   * The locale whose catalogue is used, after matching the requested one
   * against what is supported. Use it for the declared page language.
   */
  readonly locale: L;
  /** The wording for a key, with placeholders filled in. */
  readonly t: (key: MessageKey, params?: MessageParams) => string;
}

/** A locale request: one language tag, a list in order of preference, or nothing. */
export type LocaleRequest = string | readonly string[] | null | undefined;

function hasCatalogue(all: Catalogues, locale: string): boolean {
  return Object.prototype.hasOwnProperty.call(all, locale);
}

/**
 * Picks the supported locale that best matches what the device or browser
 * asked for. A tag matches exactly (`hi`) or by its language part (`hi-IN`
 * matches `hi`). When nothing matches, the result is English.
 */
export function resolveLocale<C extends Catalogues>(
  requested: LocaleRequest,
  all: C,
): Extract<keyof C, string>;
export function resolveLocale(requested: LocaleRequest): keyof typeof shippedCatalogues;
export function resolveLocale(
  requested: LocaleRequest,
  all: Catalogues = shippedCatalogues,
): string {
  const supported = new Map(
    Object.keys(all)
      .filter((locale) => hasCatalogue(all, locale))
      .map((locale) => [locale.toLowerCase(), locale]),
  );
  const tags = typeof requested === 'string' ? [requested] : (requested ?? []);

  for (const tag of tags) {
    if (typeof tag !== 'string') continue;
    const normalised = tag.trim().toLowerCase().replaceAll('_', '-');
    const language = normalised.split('-')[0] ?? '';
    const match = supported.get(normalised) ?? supported.get(language);
    if (match !== undefined) return match;
  }
  return fallbackLocale;
}

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9]*)\}/g;

function fill(message: string, params: MessageParams): string {
  return message.replace(PLACEHOLDER, (placeholder, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : placeholder,
  );
}

/**
 * Creates the lookup for one locale.
 *
 * A message missing from the locale's catalogue is taken from English, and an
 * unsupported locale uses English throughout, so a screen never shows a key
 * or a blank. `{productName}` is filled from the catalogue's `product.name`
 * entry unless the caller supplies its own value.
 */
export function createTranslator<C extends Catalogues>(
  requested: LocaleRequest,
  all: C,
): Translator<Extract<keyof C, string>>;
export function createTranslator(
  requested?: LocaleRequest,
): Translator<keyof typeof shippedCatalogues>;
export function createTranslator(
  requested?: LocaleRequest,
  all: Catalogues = shippedCatalogues,
): Translator {
  const locale = resolveLocale(requested, all);
  const preferred = hasCatalogue(all, locale) ? all[locale] : undefined;

  const wording = (key: MessageKey): string => preferred?.[key] ?? all.en[key];

  return {
    locale,
    t: (key, params) => fill(wording(key), { productName: wording('product.name'), ...params }),
  };
}
