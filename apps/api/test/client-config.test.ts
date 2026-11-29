import type { ConfigResponse } from '@app/contract';
import { apiPaths, configResponseSchema } from '@app/contract';
import { describe, expect, it } from 'vitest';

import { createTestApp, identifiedAs, testConfiguration, webClient } from './support/app.ts';

async function getConfig(headers: Record<string, string>, options = {}) {
  const response = await createTestApp(options).app.request(apiPaths.config, { headers });
  return { response, json: (await response.json()) as unknown };
}

describe('GET /v1/config', () => {
  it('returns the minimum supported version per platform and the feature flags', async () => {
    const { response, json } = await getConfig(webClient);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(json).toEqual({
      minimumVersions: { android: '1.4.0', ios: '1.2.0' },
      featureFlags: { newHome: true, groupChat: false },
    });
  });

  it('answers in the shape the contract publishes, with nothing extra', async () => {
    const { json } = await getConfig(webClient);
    const parsed: ConfigResponse = configResponseSchema.parse(json);
    expect(json).toEqual(parsed);
  });

  it('takes both from the service configuration', async () => {
    const { json } = await getConfig(webClient, {
      configuration: {
        minimumVersions: { android: '3.0.0', ios: '2.5.1' },
        featureFlags: { onlyThis: true },
      },
    });
    expect(json).toEqual({
      minimumVersions: { android: '3.0.0', ios: '2.5.1' },
      featureFlags: { onlyThis: true },
    });
  });

  it('returns an empty set when no flags are configured', async () => {
    const { json } = await getConfig(webClient, { configuration: { featureFlags: {} } });
    expect(configResponseSchema.parse(json).featureFlags).toEqual({});
  });

  it.each([
    ['android', '1.3.9'],
    ['android', '0.0.1'],
    ['ios', '1.1.0'],
    ['ios', '1.2.0-beta.1'],
  ] as const)(
    'still answers 200 to an outdated %s app (%s), so it can learn the minimum version',
    async (platform, version) => {
      const { response, json } = await getConfig(identifiedAs(platform, version));
      expect(response.status).toBe(200);
      expect(configResponseSchema.parse(json).minimumVersions).toEqual(
        testConfiguration.minimumVersions,
      );
    },
  );

  it('requires identification', async () => {
    const { response, json } = await getConfig({});
    expect(response.status).toBe(400);
    expect(json).toMatchObject({ code: 'client_identification_required' });
  });
});
