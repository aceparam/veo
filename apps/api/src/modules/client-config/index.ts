import type { ConfigResponse, FeatureFlags, MinimumVersions } from '@app/contract';

import type { AppContext } from '../request-context/index.ts';

export interface ClientConfigSource {
  readonly minimumVersions: MinimumVersions;
  readonly featureFlags: FeatureFlags;
}

/**
 * `GET /v1/config`: the minimum supported app version per platform and the
 * feature flags. Both come from the service's environment configuration for
 * now; moving them to the database later does not change the response.
 */
export function createConfigHandler(source: ClientConfigSource) {
  return (c: AppContext) => {
    const body: ConfigResponse = {
      minimumVersions: { ...source.minimumVersions },
      featureFlags: { ...source.featureFlags },
    };
    return c.json(body);
  };
}
