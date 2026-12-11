export type { Catalogue, Catalogues, Locale, MessageKey } from './catalogues.ts';
export { catalogues, fallbackLocale } from './catalogues.ts';
export { isDraftVersion } from './draft-version.ts';
export { en } from './en.ts';
export type { ProductNameProblem } from './product-name.ts';
export {
  isCatalogueProductName,
  PRODUCT_NAME_MAX_LENGTH,
  PRODUCT_NAME_RULE,
  PRODUCT_NAME_SETTING,
  productNameProblem,
} from './product-name.ts';
export type { ResponsiblePersonDetailProblem } from './responsible-person.ts';
export {
  RESPONSIBLE_PERSON_CITY_PLACEHOLDER,
  RESPONSIBLE_PERSON_CITY_SETTING,
  RESPONSIBLE_PERSON_DETAIL_MAX_LENGTH,
  RESPONSIBLE_PERSON_DETAIL_RULE,
  RESPONSIBLE_PERSON_NAME_PLACEHOLDER,
  RESPONSIBLE_PERSON_NAME_SETTING,
  responsiblePersonDetailProblem,
  responsiblePersonNameOrPlaceholder,
} from './responsible-person.ts';
export type { LocaleRequest, MessageParams, Translator, TranslatorSettings } from './translator.ts';
export { createTranslator, resolveLocale } from './translator.ts';
