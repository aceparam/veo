import { PRODUCT_NAME_SETTING } from '../product-name.ts';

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
  responsibleName: 'RESPONSIBLE_PERSON_NAME',
  /** The city in India where that person is based. */
  responsibleCity: 'RESPONSIBLE_PERSON_CITY',
  /** The contact mailbox: the same setting the deployment's tooling and the API read. */
  contactAddress: 'CONTACT_EMAIL',
  /** The working days within which people are answered: the setting the fact `contact.replyTime` names. */
  replyDays: 'CONTACT_REPLY_DAYS',
} as const satisfies Record<DocumentDetailName, string>;

/** What is shown in place of a detail no setting supplied. */
export const documentDetailPlaceholders = {
  responsibleName: '[full name]',
  responsibleCity: '[city]',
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
 * The details as a build's settings give them. A setting that is missing,
 * empty, longer than a line of text could be, or (for the reply time) not a
 * whole number of days from 1 to 99 counts as not supplied.
 */
export function readDocumentDetails(settings: BuildSettings = {}): DocumentDetails {
  const placeholders: DocumentDetailName[] = [];
  const text = (name: Exclude<DocumentDetailName, 'replyDays'>): string => {
    const value = settings[documentDetailSettings[name]]?.trim() ?? '';
    // One line, with nothing in it that could be taken for a placeholder.
    if (value !== '' && value.length <= 254 && !/[\n\r\t{}[\]<>]/.test(value)) return value;
    placeholders.push(name);
    return documentDetailPlaceholders[name];
  };
  const responsibleName = text('responsibleName');
  const responsibleCity = text('responsibleCity');
  const contactAddress = text('contactAddress');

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
