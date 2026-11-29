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

/** `GET /v1/config`. */
export const configResponseSchema = z.object({
  minimumVersions: minimumVersionsSchema,
  featureFlags: featureFlagsSchema,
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
