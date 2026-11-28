import { z } from 'zod';

import { CLIENT_PLATFORM_HEADER, CLIENT_VERSION_HEADER } from './headers.ts';
import { versionSchema } from './version.ts';

/** Every platform a client can run on. */
export const clientPlatforms = ['android', 'ios', 'web'] as const;
export type ClientPlatform = (typeof clientPlatforms)[number];
export const clientPlatformSchema = z.enum(clientPlatforms);

/**
 * Platforms whose installed versions can fall behind and are therefore held
 * to a minimum supported version. Web is always current and is never held.
 */
export const versionedPlatforms = ['android', 'ios'] as const;
export type VersionedPlatform = (typeof versionedPlatforms)[number];

/**
 * How a client identifies itself on every request.
 *
 * This is request input, so it is strict: an unknown platform, a version that
 * is not a semantic version, or an unexpected key is rejected.
 */
export const clientIdentificationSchema = z.strictObject({
  platform: clientPlatformSchema,
  version: versionSchema,
});
export type ClientIdentification = z.infer<typeof clientIdentificationSchema>;

/** The request headers a client sends to identify itself. */
export function clientIdentificationHeaders(
  identification: ClientIdentification,
): Record<string, string> {
  return {
    [CLIENT_PLATFORM_HEADER]: identification.platform,
    [CLIENT_VERSION_HEADER]: identification.version,
  };
}

export interface ClientIdentificationProblem {
  /** The header at fault. */
  readonly header: typeof CLIENT_PLATFORM_HEADER | typeof CLIENT_VERSION_HEADER;
  readonly problem: 'missing' | 'invalid';
}

export type ClientIdentificationResult =
  | { readonly ok: true; readonly identification: ClientIdentification }
  | { readonly ok: false; readonly problems: readonly ClientIdentificationProblem[] };

/**
 * Reads and validates the identification headers of a request.
 *
 * `getHeader` returns the value of a header by name, or nothing if the request
 * does not carry it. Header names are case-insensitive in HTTP; the lookup the
 * caller supplies is expected to honour that, as every server framework does.
 */
export function readClientIdentification(
  getHeader: (name: string) => string | null | undefined,
): ClientIdentificationResult {
  const problems: ClientIdentificationProblem[] = [];

  const platformValue = getHeader(CLIENT_PLATFORM_HEADER)?.trim();
  const platform = clientPlatformSchema.safeParse(platformValue);
  if (!platformValue) {
    problems.push({ header: CLIENT_PLATFORM_HEADER, problem: 'missing' });
  } else if (!platform.success) {
    problems.push({ header: CLIENT_PLATFORM_HEADER, problem: 'invalid' });
  }

  const versionValue = getHeader(CLIENT_VERSION_HEADER)?.trim();
  const version = versionSchema.safeParse(versionValue);
  if (!versionValue) {
    problems.push({ header: CLIENT_VERSION_HEADER, problem: 'missing' });
  } else if (!version.success) {
    problems.push({ header: CLIENT_VERSION_HEADER, problem: 'invalid' });
  }

  if (!platform.success || !version.success) return { ok: false, problems };
  return { ok: true, identification: { platform: platform.data, version: version.data } };
}
