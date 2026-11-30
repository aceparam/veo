export type { Catalogue, Catalogues, Locale, MessageKey } from './catalogues.ts';
export { catalogues, fallbackLocale } from './catalogues.ts';
export { en } from './en.ts';
export type { ProductNameProblem } from './product-name.ts';
export {
  isCatalogueProductName,
  PRODUCT_NAME_MAX_LENGTH,
  PRODUCT_NAME_RULE,
  PRODUCT_NAME_SETTING,
  productNameProblem,
} from './product-name.ts';
export type { LocaleRequest, MessageParams, Translator, TranslatorSettings } from './translator.ts';
export { createTranslator, resolveLocale } from './translator.ts';
