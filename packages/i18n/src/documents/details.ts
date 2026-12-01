import { PRODUCT_NAME_SETTING } from '../product-name.ts';
import {
  RESPONSIBLE_PERSON_CITY_PLACEHOLDER,
  RESPONSIBLE_PERSON_CITY_SETTING,
  RESPONSIBLE_PERSON_NAME_PLACEHOLDER,
  RESPONSIBLE_PERSON_NAME_SETTING,
  responsiblePersonDetailProblem,
} from '../responsible-person.ts';

/**
 * What the two documents say about the person responsible for the service,
 * which is never written in this repository: each is a setting of the build
 * that renders the pages (decision 7 of `add-terms-and-privacy-notice`, and
 * the founder's decision of 2026-11-30).
 *
 * A build that was not given one shows a placeholder in square brackets in
 * its place, which nobody could take for a real name or address. Tests,
 * checks and the public preview are such builds; a document with a
 * placeholder is a draft, whatever its version says, and `placeholders`
 * names what is missing so that a production build can refuse to go on.
 */

/** The details, by the name each has as a placeholder in the documents' entries. */
export const documentDetailNames = [
  'responsibleName',
  'responsibleCity',
  'contactAddress',
  'replyDays',
] as const;
export type DocumentDetailName = (typeof documentDetailNames)[number];

/** The setting of the build each detail is read from. */
export const documentDetailSettings = {
  /** The full legal name of the person responsible for the service. */
  responsibleName: RESPONSIBLE_PERSON_NAME_SETTING,
  /** The city in India where that person is based. */
  responsibleCity: RESPONSIBLE_PERSON_CITY_SETTING,
  /** The contact mailbox: the same setting the deployment's tooling and the API read. */
  contactAddress: 'CONTACT_EMAIL',
  /** The working days within which people are answered: the setting the fact `contact.replyTime` names. */
  replyDays: 'CONTACT_REPLY_DAYS',
} as const satisfies Record<DocumentDetailName, string>;

/** What is shown in place of a detail no setting supplied. */
export const documentDetailPlaceholders = {
  responsibleName: RESPONSIBLE_PERSON_NAME_PLACEHOLDER,
  responsibleCity: RESPONSIBLE_PERSON_CITY_PLACEHOLDER,
  contactAddress: '[contact address]',
  replyDays: '[number]',
} as const satisfies Record<DocumentDetailName, string>;

/** The settings of a build, as its environment gives them. */
export type BuildSettings = Readonly<Record<string, string | undefined>>;

/** The details a document is rendered with. */
export interface DocumentDetails {
  /** The name the build runs under, or nothing for the catalogue's own. */
  readonly productName: string | undefined;
  readonly responsibleName: string;
  readonly responsibleCity: string;
  readonly contactAddress: string;
  /** A whole number of working days; text only when it is a placeholder. */
  readonly replyDays: number | string;
  /** The details no setting supplied, which are shown as placeholders. */
  readonly placeholders: readonly DocumentDetailName[];
}

// The longest reply time a build may state: the range the deployment's
// settings and the API accept.
const LONGEST_REPLY_DAYS = 99;

/**
 * The details as a build's settings give them. A setting that is missing or
 * empty counts as not supplied, and so does a name or a city that is not
 * what `../responsible-person.ts` allows, an address that is longer than a
 * line of text could be or holds something that could be taken for a
 * placeholder, and a reply time that is not a whole number of days from 1
 * to 99.
 */
export function readDocumentDetails(settings: BuildSettings = {}): DocumentDetails {
  const placeholders: DocumentDetailName[] = [];
  const given = (name: DocumentDetailName): string =>
    settings[documentDetailSettings[name]]?.trim() ?? '';
  const orPlaceholder = (name: DocumentDetailName, value: string, usable: boolean): string => {
    if (value !== '' && usable) return value;
    placeholders.push(name);
    return documentDetailPlaceholders[name];
  };
  const person = (name: 'responsibleName' | 'responsibleCity'): string => {
    const value = given(name);
    return orPlaceholder(name, value, responsiblePersonDetailProblem(value) === null);
  };
  const responsibleName = person('responsibleName');
  const responsibleCity = person('responsibleCity');
  // One line, with nothing in it that could be taken for a placeholder.
  const address = given('contactAddress');
  const contactAddress = orPlaceholder(
    'contactAddress',
    address,
    address.length <= 254 && !/[\n\r\t{}[\]<>]/.test(address),
  );

  const days = settings[documentDetailSettings.replyDays]?.trim() ?? '';
  let replyDays: number | string = documentDetailPlaceholders.replyDays;
  if (/^[1-9][0-9]?$/.test(days) && Number(days) <= LONGEST_REPLY_DAYS) replyDays = Number(days);
  else placeholders.push('replyDays');

  return {
    productName: settings[PRODUCT_NAME_SETTING]?.trim() || undefined,
    responsibleName,
    responsibleCity,
    contactAddress,
    replyDays,
    placeholders,
  };
}

/**
 * Stand-ins that are the same in every build, used when a document's
 * fingerprint is worked out: the fingerprint must not depend on a name, a
 * city, an address or a number of days, none of which is in the repository.
 */
export const fingerprintDetails: DocumentDetails = {
  productName: '<productName>',
  responsibleName: '<responsibleName>',
  responsibleCity: '<responsibleCity>',
  contactAddress: '<contactAddress>',
  replyDays: '<replyDays>',
  placeholders: [],
};
