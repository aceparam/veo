import { createApiClient } from '@app/api-client';
import type {
  ClientPlatform,
  ConfigResponse,
  Documents,
  FeatureFlags,
  VersionedPlatform,
} from '@app/contract';
import { isUpdateRequired, versionedPlatforms } from '@app/contract';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ScreenAnnouncer } from '../components/ScreenAnnouncer';
import { CannotConnectScreen } from '../screens/CannotConnectScreen';
import { LoadingScreen } from '../screens/LoadingScreen';
import { UpdateRequiredScreen } from '../screens/UpdateRequiredScreen';
import type { AppEnvironment } from './environment';
import { readEnvironment } from './environment';
import { sessionTokenStore } from './sessionTokenStore';
import type { Session, ShellValue } from './ShellContext';
import { ShellContext } from './ShellContext';

export interface AppShellProps {
  /** Replaces the configuration read from the build. For tests. */
  readonly environment?: AppEnvironment;
  /** Replaces the global `fetch`. For tests. */
  readonly fetch?: typeof fetch;
  /** The app itself, shown once start-up has succeeded. */
  readonly children: ReactNode;
}

type StartUp =
  | { readonly status: 'loading' }
  | { readonly status: 'failed' }
  | {
      readonly status: 'ready';
      readonly featureFlags: FeatureFlags;
      readonly documents: Documents | undefined;
    };

const signedOut: Session = { status: 'signedOut', endedDuringUse: false };

/** Android and iOS installs can fall behind; web is always the current version. */
function isVersioned(platform: ClientPlatform): platform is VersionedPlatform {
  return (versionedPlatforms as readonly ClientPlatform[]).includes(platform);
}

/**
 * The documents a sign-up can show, or nothing when the configuration has
 * none or gives an address that is not a web address. The addresses become
 * links, so anything else is refused here.
 */
function usableDocuments(config: ConfigResponse): Documents | undefined {
  const { documents } = config;
  if (!documents) return undefined;
  const isWebAddress = (url: string) => /^https?:\/\//i.test(url);
  return isWebAddress(documents.terms.url) && isWebAddress(documents.privacyNotice.url)
    ? documents
    : undefined;
}

/**
 * The frame around the whole app.
 *
 * On launch it asks the API for the configuration and, at the same time, for
 * the person's account, which is how it learns whether they are signed in.
 * It shows a loading state until both answers arrive or the requests time
 * out. Then it shows one of:
 *
 * - the app (`children`), when the configuration was read. The app shows the
 *   home screen to a signed-in person and the sign-in screen to anyone else.
 *   An answer of `sign_in_required` to the account request just means signed
 *   out, and nothing is said about it;
 * - the cannot-connect screen with a retry button, when start-up failed,
 *   whatever the reason: no network, a timeout, or a failure on the server;
 * - on Android and iOS only, the update-required screen, when the
 *   configuration names a minimum version newer than the installed one, or
 *   when any later call is answered `update_required`. It replaces everything
 *   else and stays until the app is updated.
 *
 * When any later call is answered `sign_in_required`, the session has ended
 * during use: the person is signed out here and the sign-in screen says they
 * need to sign in again.
 *
 * On Android and iOS the session token is kept in the device's protected
 * storage and sent with each call that needs it. On web the browser carries
 * the session in a cookie this code cannot read.
 */
export function AppShell({ environment, fetch: fetchOverride, children }: AppShellProps) {
  const [{ apiBaseUrl, platform, version, storeUrls, contact }] = useState(
    () => environment ?? readEnvironment(),
  );
  const [startUp, setStartUp] = useState<StartUp>({ status: 'loading' });
  const [session, setSession] = useState<Session>(signedOut);
  const [attempt, setAttempt] = useState(0);
  const [mustUpdate, setMustUpdate] = useState(false);

  // What the API client's callbacks need, which must not make a new client.
  const isSignedIn = useRef(false);
  // The token for this run of the app, so the device's storage is read once.
  // `undefined` means it has not been read yet.
  const token = useRef<string | null | undefined>(undefined);

  const forgetToken = useCallback(() => {
    token.current = null;
    void sessionTokenStore.remove();
  }, []);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: apiBaseUrl,
        platform,
        version,
        onUpdateRequired: () => setMustUpdate(true),
        onSignInRequired: () => {
          // Whatever token there was, the API no longer accepts it.
          forgetToken();
          // At start-up nobody was signed in yet, and after choosing to sign
          // out nothing needs saying. Only a session that ended under a
          // signed-in person is announced.
          if (!isSignedIn.current) return;
          isSignedIn.current = false;
          setSession({ status: 'signedOut', endedDuringUse: true });
        },
        // Android and iOS only: the client never asks on web.
        getSessionToken: async () => {
          if (token.current === undefined) token.current = await sessionTokenStore.read();
          return token.current;
        },
        ...(fetchOverride ? { fetch: fetchOverride } : {}),
      }),
    [apiBaseUrl, platform, version, fetchOverride, forgetToken],
  );

  useEffect(() => {
    let stale = false;
    // Both at once, so start-up waits for the slower of the two, not their sum.
    void Promise.all([api.getConfig(), api.getAccount()]).then(([config, account]) => {
      if (stale) return;
      if (!config.ok) {
        setStartUp({ status: 'failed' });
        return;
      }
      // The server enforces the minimum version. This only shows the prompt
      // straight away instead of on the first refused call.
      if (isUpdateRequired({ platform, version }, config.data.minimumVersions)) {
        setMustUpdate(true);
      }
      if (account.ok) {
        isSignedIn.current = true;
        setSession({ status: 'signedIn', account: account.data });
      } else if (account.error.code === 'sign_in_required') {
        // Simply not signed in. No message.
        setSession(signedOut);
      } else {
        // Whether the person is signed in could not be found out.
        setStartUp({ status: 'failed' });
        return;
      }
      setStartUp({
        status: 'ready',
        featureFlags: config.data.featureFlags,
        documents: usableDocuments(config.data),
      });
    });
    return () => {
      stale = true;
    };
  }, [api, platform, version, attempt]);

  const retry = useCallback(() => {
    setStartUp({ status: 'loading' });
    setAttempt((count) => count + 1);
  }, []);

  const startSession = useCallback<ShellValue['startSession']>((response) => {
    if (response.sessionToken) {
      token.current = response.sessionToken;
      void sessionTokenStore.write(response.sessionToken);
    }
    isSignedIn.current = true;
    setSession({ status: 'signedIn', account: response.account });
  }, []);

  const sessionEnded = useCallback(() => {
    isSignedIn.current = false;
    forgetToken();
    setSession(signedOut);
  }, [forgetToken]);

  const signOut = useCallback<ShellValue['signOut']>(async () => {
    // Before the call: if the API answers that the session had already
    // ended, the person asked to be signed out and needs no message.
    isSignedIn.current = false;
    const result = await api.signOut();
    // On Android and iOS the token is removed whatever the answer, so the
    // device is signed out even with no network. A browser keeps its cookie
    // until the API tells it otherwise, so there a failed request means the
    // person is still signed in.
    const stillSignedIn =
      !result.ok && result.error.code !== 'sign_in_required' && platform === 'web';
    if (stillSignedIn) {
      isSignedIn.current = true;
      return result.error;
    }
    sessionEnded();
    return null;
  }, [api, platform, sessionEnded]);

  const refreshDocuments = useCallback(async () => {
    const config = await api.getConfig();
    if (!config.ok) return;
    setStartUp((current) =>
      current.status === 'ready'
        ? { ...current, documents: usableDocuments(config.data) }
        : current,
    );
  }, [api]);

  const featureSwitchedOff = useCallback((name: string) => {
    setStartUp((current) =>
      current.status === 'ready'
        ? { ...current, featureFlags: { ...current.featureFlags, [name]: false } }
        : current,
    );
  }, []);

  const refreshAccount = useCallback(async () => {
    const account = await api.getAccount();
    // A session that ended is handled by the client's own callback.
    if (!account.ok || !isSignedIn.current) return;
    setSession({ status: 'signedIn', account: account.data });
  }, [api]);

  const shell = useMemo<ShellValue | null>(
    () =>
      startUp.status === 'ready'
        ? {
            api,
            featureFlags: startUp.featureFlags,
            documents: startUp.documents,
            contact,
            session,
            startSession,
            signOut,
            sessionEnded,
            refreshDocuments,
            featureSwitchedOff,
            refreshAccount,
          }
        : null,
    [
      api,
      startUp,
      contact,
      session,
      startSession,
      signOut,
      sessionEnded,
      refreshDocuments,
      featureSwitchedOff,
      refreshAccount,
    ],
  );

  let content: ReactNode;
  if (mustUpdate && isVersioned(platform)) {
    content = <UpdateRequiredScreen platform={platform} storeUrl={storeUrls[platform]} />;
  } else if (startUp.status === 'loading') {
    content = <LoadingScreen />;
  } else if (shell === null) {
    content = <CannotConnectScreen onRetry={retry} />;
  } else {
    content = <ShellContext.Provider value={shell}>{children}</ShellContext.Provider>;
  }

  return <ScreenAnnouncer>{content}</ScreenAnnouncer>;
}
