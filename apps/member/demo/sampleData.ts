import type { AccountResponse, Profile } from '@app/contract';

import { DEMO_DOCUMENT_VERSIONS, DEMO_SAMPLE_EMAIL } from './settings';

/**
 * The sample data the demo's states start from (`states.ts`). Every name,
 * employer and address is invented: the people are marked "Sample", the
 * employers are "Example" companies and the addresses are under
 * example.com, a name kept for examples. None is a real person or company.
 */

/** When the sample account joined, and agreed to everything at sign-up. */
const joinedAt = '2026-12-01T09:30:00.000Z';

/** The sample account, with the three agreements at the versions the demo serves. */
export const sampleAccount: AccountResponse = {
  email: DEMO_SAMPLE_EMAIL,
  joinedAt,
  agreements: {
    age18OrOver: { version: DEMO_DOCUMENT_VERSIONS.ageDeclaration, acceptedAt: joinedAt },
    emailUse: { version: DEMO_DOCUMENT_VERSIONS.privacyNotice, acceptedAt: joinedAt },
    terms: { version: DEMO_DOCUMENT_VERSIONS.terms, acceptedAt: joinedAt },
  },
};

/** Other members' profiles in the profiles preview. */
export const sampleMembers: readonly Profile[] = [
  {
    id: 'sample-1',
    displayName: 'Sample Member A',
    formerEmployer: 'Example Industries',
    role: 'Plant engineer',
    yearLeft: 2019,
  },
  {
    id: 'sample-2',
    displayName: 'Priya Sample',
    formerEmployer: 'Example Bank',
    role: 'Branch manager',
    yearLeft: 2021,
  },
  { id: 'sample-3', displayName: 'Rahul Sample', role: 'Sales lead' },
  {
    id: 'sample-4',
    displayName: 'Sample Member B',
    formerEmployer: 'Example Logistics',
    yearLeft: 2016,
  },
];

/** The sample account's own profile, in the states that start with one. */
export const sampleOwnProfile: Profile = {
  id: 'sample-own',
  displayName: 'Sample Member C',
  formerEmployer: 'Example Industries',
  role: 'Analyst',
  yearLeft: 2022,
};

/** When the sample account agreed to show its profile. */
export const sampleProfileAgreedAt = '2026-12-02T10:00:00.000Z';

/** Versions of the documents earlier than those the demo serves, for the agreement asked again. */
export const EARLIER_DOCUMENT_VERSIONS = {
  terms: 'demo-terms-earlier',
  privacyNotice: 'demo-privacy-notice-earlier',
} as const;
