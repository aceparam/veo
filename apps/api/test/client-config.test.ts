import type { ConfigResponse } from '@app/contract';
import { apiPaths, configResponseSchema, SIGN_IN_CODE_LENGTH } from '@app/contract';
import { describe, expect, it } from 'vitest';

import type { TestAppOptions } from './support/app.ts';
import {
  createTestApp,
  identifiedAs,
  TEST_DOCUMENTS,
  testConfiguration,
  webClient,
} from './support/app.ts';

async function getConfig(headers: Record<string, string>, options: TestAppOptions = {}) {
  const response = await createTestApp(options).app.request(apiPaths.config, { headers });
  return { response, json: (await response.json()) as unknown };
}

describe('GET /v1/config', () => {
  it('returns the minimum supported version per platform, the feature flags and the documents', async () => {
    const { response, json } = await getConfig(webClient);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(json).toEqual({
      minimumVersions: { android: '1.4.0', ios: '1.2.0' },
      // `profiles` is the switch in the code, off (add-member-profiles).
      featureFlags: { newHome: true, groupChat: false, profiles: false },
      documents: {
        terms: { version: '2026-12-01', url: 'https://site.example.test/terms' },
        privacyNotice: { version: '2026-12-02', url: 'https://site.example.test/privacy' },
        ageDeclaration: { version: '2026-12-03' },
      },
      signInCodeLength: 8,
    });
  });

  it('takes the documents shown at sign-up, with their current versions, from the service configuration', async () => {
    const documents = {
      terms: { version: 'terms-7', url: 'https://site.example.test/terms/7' },
      privacyNotice: { version: 'privacy-4', url: 'https://site.example.test/privacy/4' },
      ageDeclaration: { version: 'age-2' },
    };
    const { json } = await getConfig(webClient, { configuration: { documents } });
    expect(configResponseSchema.parse(json).documents).toEqual(documents);
  });

  it('leaves the documents out altogether when none is configured, so the app knows sign-up is unavailable', async () => {
    const { response, json } = await getConfig(webClient, { configuration: { documents: null } });
    expect(response.status).toBe(200);
    expect(json).toEqual({
      minimumVersions: { android: '1.4.0', ios: '1.2.0' },
      featureFlags: { newHome: true, groupChat: false, profiles: false },
      signInCodeLength: 8,
    });
    expect(json).not.toHaveProperty('documents');
  });

  it('says how many digits a code has, the length the contract issues', async () => {
    const { json } = await getConfig(webClient, { configuration: { documents: null } });
    expect(json).toHaveProperty('signInCodeLength', SIGN_IN_CODE_LENGTH);
  });

  it('carries no cookie and needs no session, so it is sent without credentials', async () => {
    const { response } = await getConfig(webClient);
    expect(response.headers.get('Set-Cookie')).toBeNull();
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
      featureFlags: { onlyThis: true, profiles: false },
      documents: TEST_DOCUMENTS,
      signInCodeLength: 8,
    });
  });

  it('returns only the profiles switch when no flags are configured', async () => {
    const { json } = await getConfig(webClient, { configuration: { featureFlags: {} } });
    expect(configResponseSchema.parse(json).featureFlags).toEqual({ profiles: false });
  });

  it('reports the profiles switch as it is in the code, whatever flags are configured', async () => {
    const on = await getConfig(webClient, {
      profilesOn: true,
      configuration: { featureFlags: { profiles: false } },
    });
    expect(configResponseSchema.parse(on.json).featureFlags).toEqual({ profiles: true });
    const off = await getConfig(webClient, {
      configuration: { featureFlags: { profiles: true } },
    });
    expect(configResponseSchema.parse(off.json).featureFlags).toEqual({ profiles: false });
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
