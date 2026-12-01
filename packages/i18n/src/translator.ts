import type { Catalogues, MessageKey } from './catalogues.ts';
import { catalogues as shippedCatalogues, fallbackLocale } from './catalogues.ts';

/** Values for the `{name}` placeholders of a message. */
export type MessageParams = Readonly<Record<string, string | number>>;

export interface Translator<L extends string = string, Key extends string = MessageKey> {
  /**
   * The locale whose catalogue is used, after matching the requested one
   * against what is supported. Use it for the declared page language.
   */
  readonly locale: L;
  /**
   * The wording for a key, with placeholders filled in. The keys are those
   * of the English catalogue the lookup was created with: the product's
   * own, unless it was given catalogues that hold more.
   */
  readonly t: (key: Key, params?: MessageParams) => string;
}

/** A locale request: one language tag, a list in order of preference, or nothing. */
export type LocaleRequest = string | readonly string[] | null | undefined;

/** What a build can give the lookup besides the catalogues. */
export interface TranslatorSettings {
  /**
   * The product's display name, where the build was given one (see
   * `product-name.ts`). Nothing, or only spaces, means the catalogue's own
   * `product.name` entry.
   */
  readonly productName?: string | null | undefined;
}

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
 * or a blank.
 *
 * The product's name is the one the lookup is created with
 * (`settings.productName`), and otherwise the catalogue's `product.name`
 * entry. It is what `t('product.name')` returns and what fills
 * `{productName}` in every other message, unless the caller of `t` supplies
 * its own value. Pass `undefined` for the catalogues to use the shipped ones.
 */
export function createTranslator<C extends Catalogues>(
  requested: LocaleRequest,
  all: C,
  settings?: TranslatorSettings,
): Translator<Extract<keyof C, string>, Extract<keyof C['en'], string>>;
export function createTranslator(
  requested?: LocaleRequest,
  all?: undefined,
  settings?: TranslatorSettings,
): Translator<keyof typeof shippedCatalogues>;
export function createTranslator(
  requested?: LocaleRequest,
  all: Catalogues = shippedCatalogues,
  settings: TranslatorSettings = {},
): Translator {
  const locale = resolveLocale(requested, all);
  const preferred = hasCatalogue(all, locale) ? all[locale] : undefined;
  const suppliedName = settings.productName?.trim() || undefined;

  const wording = (key: MessageKey): string =>
    key === 'product.name' && suppliedName !== undefined
      ? suppliedName
      : (preferred?.[key] ?? all.en[key]);

  return {
    locale,
    t: (key, params) => fill(wording(key), { productName: wording('product.name'), ...params }),
  };
}
