import { describe, expect, it } from 'vitest';

import {
  CLIENT_PLATFORM_HEADER,
  CLIENT_VERSION_HEADER,
  clientIdentificationHeaders,
  clientIdentificationSchema,
  clientPlatforms,
  readClientIdentification,
} from '../src/index.ts';

function headerLookup(headers: Record<string, string>) {
  const lowered = new Map(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
  );
  return (name: string) => lowered.get(name.toLowerCase());
}

describe('client identification is request input and parses strictly', () => {
  it('accepts each known platform with a semantic version', () => {
    for (const platform of clientPlatforms) {
      expect(clientIdentificationSchema.parse({ platform, version: '1.4.0' })).toEqual({
        platform,
        version: '1.4.0',
      });
    }
  });

  it('rejects a key the contract does not define', () => {
    const result = clientIdentificationSchema.safeParse({
      platform: 'android',
      version: '1.4.0',
      deviceId: 'abc',
    });
    expect(result.success).toBe(false);
  });

  it.each(['windows', 'Android', '', undefined])('rejects the platform %j', (platform) => {
    expect(clientIdentificationSchema.safeParse({ platform, version: '1.4.0' }).success).toBe(
      false,
    );
  });

  it.each(['1.4', 'v1.4.0', '1.4.0.0', '01.4.0', 'latest', '', undefined, 140])(
    'rejects the version %j',
    (version) => {
      expect(clientIdentificationSchema.safeParse({ platform: 'ios', version }).success).toBe(
        false,
      );
    },
  );
});

describe('readClientIdentification', () => {
  it('uses the documented header names', () => {
    expect(CLIENT_PLATFORM_HEADER).toBe('X-Client-Platform');
    expect(CLIENT_VERSION_HEADER).toBe('X-Client-Version');
  });

  it('reads back the headers a client sends', () => {
    const sent = clientIdentificationHeaders({ platform: 'android', version: '2.0.1' });
    expect(sent).toEqual({ 'X-Client-Platform': 'android', 'X-Client-Version': '2.0.1' });
    expect(readClientIdentification(headerLookup(sent))).toEqual({
      ok: true,
      identification: { platform: 'android', version: '2.0.1' },
    });
  });

  it('names both headers when neither is sent', () => {
    expect(readClientIdentification(() => undefined)).toEqual({
      ok: false,
      problems: [
        { header: 'X-Client-Platform', problem: 'missing' },
        { header: 'X-Client-Version', problem: 'missing' },
      ],
    });
  });

  it('treats an empty header as missing', () => {
    const result = readClientIdentification(
      headerLookup({ 'X-Client-Platform': '  ', 'X-Client-Version': '1.0.0' }),
    );
    expect(result).toEqual({
      ok: false,
      problems: [{ header: 'X-Client-Platform', problem: 'missing' }],
    });
  });

  it('reports a value it cannot accept as invalid', () => {
    const result = readClientIdentification(
      headerLookup({ 'X-Client-Platform': 'web', 'X-Client-Version': 'newest' }),
    );
    expect(result).toEqual({
      ok: false,
      problems: [{ header: 'X-Client-Version', problem: 'invalid' }],
    });
  });

  it('rejects a version longer than the limit without accepting it', () => {
    const result = readClientIdentification(
      headerLookup({ 'X-Client-Platform': 'ios', 'X-Client-Version': `1.0.0-${'a'.repeat(80)}` }),
    );
    expect(result.ok).toBe(false);
  });
});
