import type { ApiClient, ApiError } from '@app/api-client';
import type { AccountResponse, Documents, FeatureFlags, SessionResponse } from '@app/contract';
import { isFeatureEnabled } from '@app/contract';
import { createContext, useContext } from 'react';

import type { ContactDetails } from './environment';

/** Whether a person is signed in, and as whom. */
export type Session =
  | { readonly status: 'signedIn'; readonly account: AccountResponse }
  | {
      readonly status: 'signedOut';
      /**
       * True when the session ended while the person was using the app, so
       * the sign-in screen says they need to sign in again. False for
       * someone who simply is not signed in, or who chose to sign out.
       */
      readonly endedDuringUse: boolean;
    };

export interface ShellValue {
  /** The API client. Any call it makes that is answered `update_required` brings up the update screen. */
  readonly api: ApiClient;
  /** The feature flags from the configuration read at start-up. */
  readonly featureFlags: FeatureFlags;
  /**
   * The documents shown at sign-up, each at its current version. Absent when
   * the service has not said which are current: sign-up cannot be offered.
   */
  readonly documents: Documents | undefined;
  /** How a person reaches us. */
  readonly contact: ContactDetails;
  readonly session: Session;
  /**
   * Call with the answer to a correct code. The person is signed in from
   * then on; on Android and iOS the session token goes into the device's
   * protected storage.
   */
  readonly startSession: (response: SessionResponse) => void;
  /**
   * Signs out. Resolves to `null` when the person is signed out, and to the
   * failure when they are not: on web the browser still holds the session if
   * the request did not get through, so the person has to be told.
   */
  readonly signOut: () => Promise<ApiError | null>;
  /** Call after the account was deleted: every session has ended. No "sign in again" message follows. */
  readonly sessionEnded: () => void;
  /** Reads the configuration again, after the API said the documents shown at sign-up are out of date. */
  readonly refreshDocuments: () => Promise<void>;
  /**
   * The service answered `not_available`: a feature this app thought was on
   * has been switched off. Its flag is off from now on, so every control of
   * it disappears, until the configuration is read again at the next start.
   */
  readonly featureSwitchedOff: (name: string) => void;
  /**
   * Reads the account again, after something on it changed during use, such
   * as the agreement to show a profile. Nothing changes if it cannot be read.
   */
  readonly refreshAccount: () => Promise<void>;
}

export const ShellContext = createContext<ShellValue | null>(null);

export function useShell(): ShellValue {
  const value = useContext(ShellContext);
  if (!value) throw new Error('This component must be rendered inside AppShell.');
  return value;
}

/** The API client every screen uses, so identification, the time limit, the session and the update rule apply to each call. */
export function useApi(): ApiClient {
  return useShell().api;
}

/** Whether the person is signed in, and their account when they are. */
export function useSession(): Session {
  return useShell().session;
}

/**
 * Whether a feature flag is switched on. A flag the server did not send is
 * off, and flags this build does not ask about are ignored.
 */
export function useFeatureFlag(name: string): boolean {
  return isFeatureEnabled(useShell().featureFlags, name);
}
