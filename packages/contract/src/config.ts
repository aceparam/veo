import { z } from 'zod';

import type { ClientIdentification } from './client.ts';
import { SIGN_IN_CODE_MAX_INPUT_LENGTH } from './sign-in.ts';
import { isVersionAtLeast, versionSchema } from './version.ts';

/** The oldest app version the API still serves, for each versioned platform. */
export const minimumVersionsSchema = z.object({
  android: versionSchema,
  ios: versionSchema,
});
export type MinimumVersions = z.infer<typeof minimumVersionsSchema>;

/**
 * Named switches that change behaviour without an app release. A client reads
 * the flags it knows with `isFeatureEnabled` and ignores every other name.
 */
export const featureFlagsSchema = z.record(z.string(), z.boolean());
export type FeatureFlags = z.infer<typeof featureFlagsSchema>;

/** A document a person can read, at the version that is current. */
export const documentSchema = z.object({
  version: z.string().meta({
    description: 'The current version. Sent back at sign-up to say which version was shown.',
  }),
  url: z.string().meta({ description: 'Where the document can be read.' }),
});
export type DocumentReference = z.infer<typeof documentSchema>;

/**
 * What a person is shown at sign-up, each at its current version: the terms
 * and the privacy notice, which are documents with an address, and the
 * declaration of being 18 or older, whose wording is in the app.
 *
 * The app sends back the versions it showed as the three agreements (see
 * `acceptedAgreementsSchema`), and the API refuses a sign-up whose versions
 * are not these.
 */
export const documentsSchema = z.object({
  terms: documentSchema,
  privacyNotice: documentSchema,
  ageDeclaration: z.object({
    version: z.string().meta({ description: 'The current version of the declaration wording.' }),
  }),
});
export type Documents = z.infer<typeof documentsSchema>;

/**
 * `GET /v1/config`. `documents` is optional: a server that has no documents
 * configured leaves it out, and sign-up cannot be offered until it is there.
 * `signInCodeLength` is always sent by this service; a later change of the
 * code's length depends on clients that read it.
 */
export const configResponseSchema = z.object({
  minimumVersions: minimumVersionsSchema,
  featureFlags: featureFlagsSchema,
  documents: documentsSchema.optional(),
  signInCodeLength: z.number().int().min(1).max(SIGN_IN_CODE_MAX_INPUT_LENGTH).optional().meta({
    description:
      'How many digits the codes the service sends by email have: SIGN_IN_CODE_LENGTH. This service always sends it; it is optional so that a client still reads the answer of a server built before it was added.',
  }),
});
export type ConfigResponse = z.infer<typeof configResponseSchema>;

/**
 * True when the client is an Android or iOS app older than the minimum
 * supported version for its platform. Always false for web.
 *
 * The server is what enforces the rule. Clients call this only to show the
 * update prompt as soon as they have read the configuration.
 */
export function isUpdateRequired(
  identification: ClientIdentification,
  minimumVersions: MinimumVersions,
): boolean {
  if (identification.platform === 'web') return false;
  return !isVersionAtLeast(identification.version, minimumVersions[identification.platform]);
}

/** True only when the flag is present and switched on. An unknown flag is off. */
export function isFeatureEnabled(flags: FeatureFlags, name: string): boolean {
  return Object.prototype.hasOwnProperty.call(flags, name) && flags[name] === true;
}
