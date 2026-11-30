import { z } from 'zod';

import type { ClientIdentification } from './client.ts';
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
 */
export const configResponseSchema = z.object({
  minimumVersions: minimumVersionsSchema,
  featureFlags: featureFlagsSchema,
  documents: documentsSchema.optional(),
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
