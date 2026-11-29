// examples/client.ts
// How a client reads a response: parse it with the schema, which drops
// anything this build does not know, then act only on what it recognises.
import { configResponseSchema, isFeatureEnabled, isUpdateRequired } from '@app/contract';

export function readConfig(body: unknown) {
  const parsed = configResponseSchema.safeParse(body);
  if (!parsed.success) return null;

  const { minimumVersions, featureFlags } = parsed.data;
  return {
    mustUpdate: isUpdateRequired({ platform: 'android', version: '1.4.0' }, minimumVersions),
    showNewHome: isFeatureEnabled(featureFlags, 'newHome'),
  };
}
