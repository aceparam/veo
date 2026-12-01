/**
 * The person responsible for the service, as two settings of a build: the
 * full legal name, and the city in India where that person is based.
 *
 * Neither is written anywhere in this repository. A deployment's build is
 * given both (`deploy/tools/settings.mjs` refuses to build without them);
 * the terms and the privacy notice say them, and the member app's sign-up
 * screen says the name, because the sentence a person agrees to there names
 * only a product. Every other build (a developer's machine, the tests, the
 * public preview) is given neither and shows a placeholder in square
 * brackets, which nobody could take for a real name.
 *
 * What a supplied name or city may be is decided here, once, for the tool
 * that builds a deployment and for the code that renders the documents, so
 * that a value one of them accepts is never shown as a placeholder by the
 * other.
 */

/** The setting that holds the full legal name of the person responsible. */
export const RESPONSIBLE_PERSON_NAME_SETTING = 'RESPONSIBLE_PERSON_NAME';

/** The setting that holds the city in India where that person is based. */
export const RESPONSIBLE_PERSON_CITY_SETTING = 'RESPONSIBLE_PERSON_CITY';

/** What is shown in place of the name by a build that was given none. */
export const RESPONSIBLE_PERSON_NAME_PLACEHOLDER = '[full name]';

/** What is shown in place of the city by a build that was given none. */
export const RESPONSIBLE_PERSON_CITY_PLACEHOLDER = '[city]';

/** The longest name or city a build may supply, in characters. */
export const RESPONSIBLE_PERSON_DETAIL_MAX_LENGTH = 100;

/**
 * Words of letters in any script, with the full stops, apostrophes and
 * hyphens a name can hold ("A. K. Example", "D'Example", "Asha-Devi"),
 * joined by single spaces. Nothing else: no digit, no bracket and no line
 * break, so that a value can never pass for a placeholder, be written over
 * more than one line, or mean anything to a tool that reads `NAME=value`.
 */
const SUPPLIED_DETAIL = /^[\p{L}\p{M}][\p{L}\p{M}.'’-]*(?: [\p{L}\p{M}][\p{L}\p{M}.'’-]*)*$/u;

/** Why a supplied name or city cannot be used: what it is made of, or how long it is. */
export type ResponsiblePersonDetailProblem = 'characters' | 'too_long';

/** What is wrong with the form of a supplied name or city, or `null` when it can be used. */
export function responsiblePersonDetailProblem(
  value: string,
): ResponsiblePersonDetailProblem | null {
  if (!SUPPLIED_DETAIL.test(value)) return 'characters';
  if (value.length > RESPONSIBLE_PERSON_DETAIL_MAX_LENGTH) return 'too_long';
  return null;
}

/** What a supplied name or city may be, as one sentence for a message about a setting. */
export const RESPONSIBLE_PERSON_DETAIL_RULE = `may hold only letters, full stops, apostrophes and hyphens, in words joined by single spaces, and at most ${RESPONSIBLE_PERSON_DETAIL_MAX_LENGTH} characters`;

/**
 * The name to show: the one a build supplied, where it supplied one that can
 * be used, and the placeholder otherwise.
 */
export function responsiblePersonNameOrPlaceholder(supplied: unknown): string {
  const name = typeof supplied === 'string' ? supplied.trim() : '';
  return name !== '' && responsiblePersonDetailProblem(name) === null
    ? name
    : RESPONSIBLE_PERSON_NAME_PLACEHOLDER;
}
