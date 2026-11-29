import { createApiClient } from '@app/api-client';
import type { ClientPlatform, FeatureFlags, VersionedPlatform } from '@app/contract';
import { isUpdateRequired, versionedPlatforms } from '@app/contract';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { ScreenAnnouncer } from '../components/ScreenAnnouncer';
import { CannotConnectScreen } from '../screens/CannotConnectScreen';
import { LoadingScreen } from '../screens/LoadingScreen';
import { UpdateRequiredScreen } from '../screens/UpdateRequiredScreen';
import type { AppEnvironment } from './environment';
import { readEnvironment } from './environment';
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
  | { readonly status: 'ready'; readonly featureFlags: FeatureFlags };

/** Android and iOS installs can fall behind; web is always the current version. */
function isVersioned(platform: ClientPlatform): platform is VersionedPlatform {
  return (versionedPlatforms as readonly ClientPlatform[]).includes(platform);
}

/**
 * The frame around the whole app.
 *
 * On launch it asks the API for the configuration and shows a loading state
 * until the answer arrives or the request times out. Then it shows one of:
 *
 * - the app (`children`), when the configuration was read;
 * - the cannot-connect screen with a retry button, when it was not, whatever
 *   the reason: no network, a timeout, or a failure on the server;
 * - on Android and iOS only, the update-required screen, when the
 *   configuration names a minimum version newer than the installed one, or
 *   when any later call is answered `update_required`. It replaces everything
 *   else and stays until the app is updated.
 */
export function AppShell({ environment, fetch: fetchOverride, children }: AppShellProps) {
  const [{ apiBaseUrl, platform, version, storeUrls }] = useState(
    () => environment ?? readEnvironment(),
  );
  const [startUp, setStartUp] = useState<StartUp>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [mustUpdate, setMustUpdate] = useState(false);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: apiBaseUrl,
        platform,
        version,
        onUpdateRequired: () => setMustUpdate(true),
        ...(fetchOverride ? { fetch: fetchOverride } : {}),
      }),
    [apiBaseUrl, platform, version, fetchOverride],
  );

  useEffect(() => {
    let stale = false;
    void api.getConfig().then((result) => {
      if (stale) return;
      if (!result.ok) {
        setStartUp({ status: 'failed' });
        return;
      }
      // The server enforces the minimum version. This only shows the prompt
      // straight away instead of on the first refused call.
      if (isUpdateRequired({ platform, version }, result.data.minimumVersions)) {
        setMustUpdate(true);
      }
      setStartUp({ status: 'ready', featureFlags: result.data.featureFlags });
    });
    return () => {
      stale = true;
    };
  }, [api, platform, version, attempt]);

  const retry = useCallback(() => {
    setStartUp({ status: 'loading' });
    setAttempt((count) => count + 1);
  }, []);

  const shell = useMemo(
    () => (startUp.status === 'ready' ? { api, featureFlags: startUp.featureFlags } : null),
    [api, startUp],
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
