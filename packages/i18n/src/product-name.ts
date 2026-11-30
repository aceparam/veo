import { en } from './en.ts';

/**
 * The product's display name as a build setting.
 *
 * The catalogue's `product.name` entry is a codename and the default. A
 * deployment runs under another name, which is written nowhere in the
 * repository: it is handed to each build as the setting named below, and
 * each surface creates its lookup with it (`createTranslator`, third
 * argument). What a supplied name may be is decided here, once, for the
 * tool that builds a deployment and for the API, so that a name one of them
 * accepts is never refused by the other.
 */

/** The name of the setting, wherever a build or the API reads the name from its environment. */
export const PRODUCT_NAME_SETTING = 'PRODUCT_NAME';

/** The longest name a build may supply, in characters. */
export const PRODUCT_NAME_MAX_LENGTH = 30;

/**
 * Words of unaccented letters and digits, joined by single spaces or single
 * hyphens. The name is shown on every screen and is also the name emails are
 * sent under, written before the sending address without quoting: none of
 * these characters needs quoting there, whoever reads the line.
 */
const SUPPLIED_NAME = /^[A-Za-z0-9]+(?:[ -][A-Za-z0-9]+)*$/;

/** Why a supplied name cannot be used: what it is made of, or how long it is. */
export type ProductNameProblem = 'characters' | 'too_long';

/** What is wrong with the form of a supplied name, or `null` when it can be used. */
export function productNameProblem(name: string): ProductNameProblem | null {
  if (!SUPPLIED_NAME.test(name)) return 'characters';
  if (name.length > PRODUCT_NAME_MAX_LENGTH) return 'too_long';
  return null;
}

/** What a supplied name may be, as one sentence for a message about a setting. */
export const PRODUCT_NAME_RULE = `may hold only unaccented letters and digits, in words joined by single spaces or single hyphens, and at most ${PRODUCT_NAME_MAX_LENGTH} characters`;

/**
 * Whether a name is the catalogue's own name, or has it as one of its words,
 * in any letter case. A deployment must not run under the codename, so its
 * build and its API refuse a name for which this is true.
 */
export function isCatalogueProductName(name: string): boolean {
  const catalogueName = en['product.name'].toLowerCase();
  const said = name.trim().toLowerCase();
  return said === catalogueName || said.split(/[ -]+/).includes(catalogueName);
}
