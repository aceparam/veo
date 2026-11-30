/**
 * The claims neither document may make (decision 9 of
 * `add-terms-and-privacy-notice`): that the service complies with a law,
 * that something is required by law, that data is safe beyond doubt or
 * cannot be traced to a person, or that the founder is a company with staff.
 * None may be written unless a qualified lawyer has confirmed the sentence.
 *
 * Each phrase of the decision's list is looked for as a whole word or run of
 * words, so that "never" is not found in "nevertheless". Letter case is
 * ignored except for "the Company", where the capital is the point: "the
 * company that delivers our emails" is an ordinary description, and "the
 * Company" is the founder calling themselves one. A phrase is found in its
 * other forms too ("complies", "securely", "guaranteed", "anonymised"),
 * because the claim is the same. "Security" is not a form of "secure" here:
 * to name a security problem is not to promise that anything is secure.
 */
export const forbiddenClaims = [
  { phrase: 'comply', pattern: /\bcompl(?:y|ies|ied|ying)\b/i },
  { phrase: 'compliant', pattern: /\bcomplian(?:t|ce)\b/i },
  { phrase: 'in accordance with', pattern: /\bin\s+accordance\s+with\b/i },
  { phrase: 'as required by law', pattern: /\brequired\s+by\s+(?:the\s+)?law\b/i },
  { phrase: 'Data Protection Officer', pattern: /\bdata\s+protection\s+officer\b/i },
  { phrase: 'legitimate interest', pattern: /\blegitimate\s+interests?\b/i },
  { phrase: 'anonymous', pattern: /\banonym(?:ous|ously|ity|i[sz]ed?|i[sz]ing)\b/i },
  { phrase: 'secure', pattern: /\bsecure(?:s|d|ly)?\b/i },
  { phrase: 'guarantee', pattern: /\bguarant(?:ee|ees|eed|eeing|y)\b/i },
  { phrase: 'never', pattern: /\bnever\b/i },
  { phrase: 'stored only in India', pattern: /\bstored\s+only\s+in\s+India\b/i },
  { phrase: 'deleted immediately', pattern: /\bdeleted\s+immediately\b/i },
  { phrase: 'our legal team', pattern: /\bour\s+legal\s+team\b/i },
  { phrase: 'the Company', pattern: /\b[Tt]he\s+Company\b/ },
] as const;

/** One of the phrases of the list. */
export type ForbiddenClaim = (typeof forbiddenClaims)[number]['phrase'];

/** The phrases of the list that a text contains, each once, in the list's order. */
export function claimsIn(text: string): ForbiddenClaim[] {
  return forbiddenClaims.filter(({ pattern }) => pattern.test(text)).map(({ phrase }) => phrase);
}
