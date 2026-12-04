import { describe, expect, it } from 'vitest';

import {
  configResponseSchema,
  errorCodes,
  errorResponseSchema,
  errorStatus,
  healthResponseSchema,
  isErrorCode,
  isFeatureEnabled,
  isUpdateRequired,
  readinessResponseSchema,
  receivedErrorResponseSchema,
} from '../src/index.ts';

const config = {
  minimumVersions: { android: '1.2.0', ios: '1.3.0' },
  featureFlags: { newHome: true, oldHome: false },
};

describe('responses are parsed leniently by clients', () => {
  it('ignores unknown fields at every level of the configuration', () => {
    const fromNewerServer = {
      minimumVersions: { android: '1.2.0', ios: '1.3.0', web: '9.9.9', tv: { soon: true } },
      featureFlags: { newHome: true, oldHome: false },
      announcement: { text: 'hello' },
      schemaRevision: 7,
    };
    expect(configResponseSchema.parse(fromNewerServer)).toEqual(config);
  });

  it('keeps flags it does not know without acting on them', () => {
    const parsed = configResponseSchema.parse({
      ...config,
      featureFlags: { ...config.featureFlags, somethingFromTheFuture: true },
    });
    expect(isFeatureEnabled(parsed.featureFlags, 'newHome')).toBe(true);
    expect(isFeatureEnabled(parsed.featureFlags, 'oldHome')).toBe(false);
    expect(isFeatureEnabled(parsed.featureFlags, 'neverHeardOf')).toBe(false);
  });

  it('does not mistake an inherited property for a flag', () => {
    expect(isFeatureEnabled({}, 'toString')).toBe(false);
    expect(isFeatureEnabled({}, 'constructor')).toBe(false);
  });

  it('still rejects a configuration that lacks what the client needs', () => {
    expect(configResponseSchema.safeParse({ featureFlags: {} }).success).toBe(false);
    expect(
      configResponseSchema.safeParse({ ...config, minimumVersions: { android: '1', ios: '1.0.0' } })
        .success,
    ).toBe(false);
  });

  it('ignores unknown fields in health and readiness responses', () => {
    expect(healthResponseSchema.parse({ status: 'ok', uptimeSeconds: 12 })).toEqual({
      status: 'ok',
    });
    expect(readinessResponseSchema.parse({ status: 'ready', database: 'ok' })).toEqual({
      status: 'ready',
    });
  });

  it('reads readiness with and without the time of the last purge, which is optional', () => {
    expect(readinessResponseSchema.parse({ status: 'ready' })).toEqual({ status: 'ready' });
    expect(
      readinessResponseSchema.parse({ status: 'ready', lastPurgeAt: '2026-12-01T09:30:00.000Z' }),
    ).toEqual({ status: 'ready', lastPurgeAt: '2026-12-01T09:30:00.000Z' });
    // The time decides nothing: there is no status but ready.
    expect(readinessResponseSchema.safeParse({ status: 'purge_late' }).success).toBe(false);
  });

  it('ignores unknown fields in an error response', () => {
    const parsed = errorResponseSchema.parse({
      code: 'invalid_request',
      message: 'Invalid input',
      requestId: 'req_1',
      fields: [{ field: 'name', message: 'Required', hint: 'extra' }],
      documentationUrl: 'https://example.test/errors',
    });
    expect(parsed).toEqual({
      code: 'invalid_request',
      message: 'Invalid input',
      requestId: 'req_1',
      fields: [{ field: 'name', message: 'Required' }],
    });
  });

  it('carries the time to wait with too_many_requests, and reads an error without it', () => {
    const limited = errorResponseSchema.parse({
      code: 'too_many_requests',
      message: 'Too many requests.',
      requestId: 'req_3',
      retryAfterSeconds: 1800,
    });
    expect(limited.retryAfterSeconds).toBe(1800);

    const other = errorResponseSchema.parse({
      code: 'code_not_accepted',
      message: 'The code was not accepted.',
      requestId: 'req_4',
    });
    expect(other).not.toHaveProperty('retryAfterSeconds');
    expect(errorResponseSchema.safeParse({ ...limited, retryAfterSeconds: 'soon' }).success).toBe(
      false,
    );
  });

  it('lets a released client read an error code added after it shipped', () => {
    const body = { code: 'account_suspended', message: 'Later addition', requestId: 'req_2' };
    expect(errorResponseSchema.safeParse(body).success).toBe(false);
    const received = receivedErrorResponseSchema.parse(body);
    expect(received.code).toBe('account_suspended');
    expect(isErrorCode(received.code)).toBe(false);
  });
});

describe('error codes', () => {
  it('is the closed list the specification names', () => {
    expect([...errorCodes].sort()).toEqual(
      [
        'client_identification_required',
        'internal_error',
        'invalid_request',
        'not_found',
        'not_ready',
        'update_required',
        'sign_in_required',
        'too_many_requests',
        'code_not_accepted',
        'invitation_not_valid',
        'not_available',
      ].sort(),
    );
  });

  it('maps every code to its HTTP status', () => {
    expect(errorStatus).toEqual({
      not_found: 404,
      invalid_request: 400,
      internal_error: 500,
      not_ready: 503,
      client_identification_required: 400,
      update_required: 426,
      sign_in_required: 401,
      too_many_requests: 429,
      code_not_accepted: 400,
      invitation_not_valid: 400,
      not_available: 404,
    });
  });

  it('recognises its own codes and nothing else', () => {
    for (const code of errorCodes) expect(isErrorCode(code)).toBe(true);
    expect(isErrorCode('teapot')).toBe(false);
    expect(isErrorCode(404)).toBe(false);
    expect(isErrorCode(undefined)).toBe(false);
  });
});

describe('isUpdateRequired', () => {
  const minimumVersions = config.minimumVersions;

  it('is true for an Android or iOS app older than its minimum', () => {
    expect(isUpdateRequired({ platform: 'android', version: '1.1.9' }, minimumVersions)).toBe(true);
    expect(isUpdateRequired({ platform: 'ios', version: '1.2.0' }, minimumVersions)).toBe(true);
  });

  it('is false at or above the minimum', () => {
    expect(isUpdateRequired({ platform: 'android', version: '1.2.0' }, minimumVersions)).toBe(
      false,
    );
    expect(isUpdateRequired({ platform: 'ios', version: '2.0.0' }, minimumVersions)).toBe(false);
  });

  it('is never true for web', () => {
    expect(isUpdateRequired({ platform: 'web', version: '0.0.1' }, minimumVersions)).toBe(false);
  });
});
