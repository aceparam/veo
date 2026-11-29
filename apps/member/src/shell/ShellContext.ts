import type { ApiClient } from '@app/api-client';
import type { FeatureFlags } from '@app/contract';
import { isFeatureEnabled } from '@app/contract';
import { createContext, useContext } from 'react';

export interface ShellValue {
  /** The API client. Any call it makes that is answered `update_required` brings up the update screen. */
  readonly api: ApiClient;
  /** The feature flags from the configuration read at start-up. */
  readonly featureFlags: FeatureFlags;
}

export const ShellContext = createContext<ShellValue | null>(null);

function useShell(): ShellValue {
  const value = useContext(ShellContext);
  if (!value) throw new Error('This component must be rendered inside AppShell.');
  return value;
}

/** The API client every screen uses, so identification, the time limit and the update rule apply to each call. */
export function useApi(): ApiClient {
  return useShell().api;
}

/**
 * Whether a feature flag is switched on. A flag the server did not send is
 * off, and flags this build does not ask about are ignored.
 */
export function useFeatureFlag(name: string): boolean {
  return isFeatureEnabled(useShell().featureFlags, name);
}
