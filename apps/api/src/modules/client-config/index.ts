import type { ConfigResponse, Documents, FeatureFlags, MinimumVersions } from '@app/contract';

import type { AppContext } from '../request-context/index.ts';

export interface ClientConfigSource {
  readonly minimumVersions: MinimumVersions;
  readonly featureFlags: FeatureFlags;
  /** What is shown at sign-up, at its current versions, or `null` when none is configured. */
  readonly documents: Documents | null;
}

/**
 * `GET /v1/config`: the minimum supported app version per platform, the
 * feature flags, and the documents a person is shown at sign-up with their
 * current versions. All come from the service's environment configuration
 * for now; moving them to the database later does not change the response.
 *
 * `documents` is left out when none is configured. The app then cannot offer
 * sign-up, and the API refuses a request for a sign-up code.
 */
export function createConfigHandler(source: ClientConfigSource) {
  return (c: AppContext) => {
    const body: ConfigResponse = {
      minimumVersions: { ...source.minimumVersions },
      featureFlags: { ...source.featureFlags },
      ...(source.documents
        ? {
            documents: {
              terms: { ...source.documents.terms },
              privacyNotice: { ...source.documents.privacyNotice },
              ageDeclaration: { ...source.documents.ageDeclaration },
            },
          }
        : {}),
    };
    return c.json(body);
  };
}
