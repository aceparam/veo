import { en } from '@app/i18n';

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Every message of the English catalogue as a pattern: the product name
 * filled in, and any other placeholder standing for whatever value the
 * screen supplied, such as an email address or a date.
 */
const cataloguePatterns = Object.values(en).map((message) => {
  const withName = message.replaceAll('{productName}', en['product.name']);
  const pattern = withName
    .split(/\{[a-zA-Z]+\}/)
    .map(escape)
    .join('(.+)');
  return new RegExp(`^${pattern}$`, 's');
});

/** True when the words are a message of the catalogue, with its values filled in. */
export function isCatalogueWording(words: string): boolean {
  return cataloguePatterns.some((pattern) => pattern.test(words));
}

/**
 * Values a screen shows that are not wording: what the person typed and what
 * the account holds. A test names the ones its screen is allowed to show.
 */
export function isWordingOrOneOf(words: string, values: readonly string[]): boolean {
  return values.includes(words) || isCatalogueWording(words);
}
