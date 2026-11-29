import type { ClientPlatform, VersionedPlatform } from '@app/contract';
import { versionSchema } from '@app/contract';
import { Platform } from 'react-native';
import { z } from 'zod';

import appConfig from '../../app.json';

/** What the app needs to know about where it runs. None of it is secret. */
export interface AppEnvironment {
  /** Origin of the API, without the `/v1` prefix. */
  readonly apiBaseUrl: string;
  /** Sent with every API request. */
  readonly platform: ClientPlatform;
  /** The installed app version as a semantic version. Sent with every API request. */
  readonly version: string;
  /** Where the update button sends the person, per app store. */
  readonly storeUrls: Readonly<Record<VersionedPlatform, string>>;
  /** How a person reaches us, shown on the sign-in screen and in the notice at sign-up. */
  readonly contact: ContactDetails;
}

export interface ContactDetails {
  /** The address people write to. The API puts the same one in its emails. */
  readonly email: string;
  /** Within how many working days we reply. */
  readonly replyDays: number;
}

/**
 * Until the app has a store listing, the update button opens the store's
 * front page. Each listing's own address is set at build time once it exists.
 */
export const defaultStoreUrls = {
  android: 'https://play.google.com/store',
  ios: 'https://apps.apple.com',
} as const satisfies Record<VersionedPlatform, string>;

/** The public build-time variables the app reads. See `.env.example`. */
export interface PublicVariables {
  readonly EXPO_PUBLIC_API_BASE_URL?: string | undefined;
  readonly EXPO_PUBLIC_ANDROID_STORE_URL?: string | undefined;
  readonly EXPO_PUBLIC_IOS_STORE_URL?: string | undefined;
  readonly EXPO_PUBLIC_CONTACT_EMAIL?: string | undefined;
  readonly EXPO_PUBLIC_CONTACT_REPLY_DAYS?: string | undefined;
}

/** A variable left empty in an `.env` file counts as not set. */
const emptyAsUnset = (value: unknown) => (value === '' ? undefined : value);

const variablesSchema = z.object({
  EXPO_PUBLIC_API_BASE_URL: z.preprocess(
    emptyAsUnset,
    z.url({ protocol: /^https?$/, error: 'must be an http or https URL' }),
  ),
  EXPO_PUBLIC_ANDROID_STORE_URL: z.preprocess(
    emptyAsUnset,
    z.url({ protocol: /^https$/, error: 'must be an https URL' }).optional(),
  ),
  EXPO_PUBLIC_IOS_STORE_URL: z.preprocess(
    emptyAsUnset,
    z.url({ protocol: /^https$/, error: 'must be an https URL' }).optional(),
  ),
  EXPO_PUBLIC_CONTACT_EMAIL: z.preprocess(
    emptyAsUnset,
    z.email({ error: 'must be an email address' }),
  ),
  EXPO_PUBLIC_CONTACT_REPLY_DAYS: z.preprocess(
    emptyAsUnset,
    z
      .string()
      .regex(/^[1-9][0-9]?$/, { error: 'must be a whole number of days from 1 to 99' })
      .transform(Number),
  ),
});

/**
 * Whether an `http:` address is on the machine the app is being developed on:
 * `localhost`, anything in `127.x.x.x`, `::1`, or `10.0.2.2`, which is what
 * the Android emulator calls the development machine.
 *
 * The host is read with a pattern, not with `URL`, whose parts are not all
 * available on every device. An address the pattern cannot read is not
 * local: one with a user name before the host, for example, which is how
 * `http://localhost@elsewhere.example` would otherwise pass for local.
 */
function isLocalHttpAddress(address: string): boolean {
  const host = /^http:\/\/(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::[0-9]+)?(?:[/?#]|$)/i
    .exec(address)?.[1]
    ?.toLowerCase();
  if (host === undefined) return false;
  return (
    host === 'localhost' ||
    host === '[::1]' ||
    host === '10.0.2.2' ||
    /^127\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$/.test(host)
  );
}

/**
 * What is wrong with the API address for this platform, if anything.
 *
 * In the Android and iOS apps the address must be `https:`. The session
 * token travels in a header on every signed-in request, and over `http:`
 * anyone on the same network could read it. The one exception is a
 * development server on this machine. The web build keeps the looser rule:
 * a browser already refuses to call an `http:` API from a page served over
 * `https:`, and a page on `http://localhost` is development.
 */
function apiAddressProblem(address: string, platform: ClientPlatform): string | null {
  if (platform === 'web') return null;
  if (/^https:/i.test(address) || isLocalHttpAddress(address)) return null;
  return (
    'EXPO_PUBLIC_API_BASE_URL must be an https URL in the Android and iOS apps, ' +
    'unless it is this machine (http://localhost, 127.x.x.x, [::1], or 10.0.2.2 from the Android emulator)'
  );
}

function currentPlatform(): ClientPlatform {
  return Platform.OS === 'android' || Platform.OS === 'ios' ? Platform.OS : 'web';
}

/**
 * Reads and checks the app's configuration.
 *
 * Throws with a message naming the variable when one is missing or invalid.
 * The web export renders every page while it builds, so a bad value stops the
 * build; on Android and iOS it stops the app as soon as it is opened.
 *
 * The defaults are what a real build uses. Expo replaces each
 * `process.env.EXPO_PUBLIC_*` expression with its value when it bundles, which
 * only works when the variable is spelled out in full, as it is here.
 */
export function readEnvironment(
  variables: PublicVariables = {
    EXPO_PUBLIC_API_BASE_URL: process.env.EXPO_PUBLIC_API_BASE_URL as string | undefined,
    EXPO_PUBLIC_ANDROID_STORE_URL: process.env.EXPO_PUBLIC_ANDROID_STORE_URL as string | undefined,
    EXPO_PUBLIC_IOS_STORE_URL: process.env.EXPO_PUBLIC_IOS_STORE_URL as string | undefined,
    EXPO_PUBLIC_CONTACT_EMAIL: process.env.EXPO_PUBLIC_CONTACT_EMAIL as string | undefined,
    EXPO_PUBLIC_CONTACT_REPLY_DAYS: process.env.EXPO_PUBLIC_CONTACT_REPLY_DAYS as
      string | undefined,
  },
  installed: { readonly platform: ClientPlatform; readonly version: string | undefined } = {
    platform: currentPlatform(),
    // The same field Expo writes into the Android and iOS builds as the app's version.
    version: appConfig.expo.version,
  },
): AppEnvironment {
  const parsed = variablesSchema.safeParse(variables);
  const problems = parsed.success
    ? []
    : parsed.error.issues.map((issue) => {
        const name = issue.path.join('.');
        const missing = emptyAsUnset(variables[name as keyof PublicVariables]) === undefined;
        return missing ? `${name} is not set` : `${name} ${issue.message}`;
      });
  if (parsed.success) {
    const problem = apiAddressProblem(parsed.data.EXPO_PUBLIC_API_BASE_URL, installed.platform);
    if (problem) problems.push(problem);
  }
  if (!parsed.success || problems.length > 0) {
    throw new Error(
      `App configuration is not valid: ${problems.join('; ')}. ` +
        'Copy .env.example to .env and set the values.',
    );
  }

  const version = versionSchema.safeParse(installed.version);
  if (!version.success) {
    throw new Error(
      'App configuration is not valid: "version" in app.json must be a semantic version such as 1.4.0.',
    );
  }

  return {
    apiBaseUrl: parsed.data.EXPO_PUBLIC_API_BASE_URL,
    platform: installed.platform,
    version: version.data,
    storeUrls: {
      android: parsed.data.EXPO_PUBLIC_ANDROID_STORE_URL ?? defaultStoreUrls.android,
      ios: parsed.data.EXPO_PUBLIC_IOS_STORE_URL ?? defaultStoreUrls.ios,
    },
    contact: {
      email: parsed.data.EXPO_PUBLIC_CONTACT_EMAIL,
      replyDays: parsed.data.EXPO_PUBLIC_CONTACT_REPLY_DAYS,
    },
  };
}
