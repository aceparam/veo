// examples/usage.ts
import { createApiClient } from '@app/api-client';

const api = createApiClient({
  baseUrl: 'https://api.example.test',
  platform: 'android',
  version: '1.4.0',
  onUpdateRequired: () => {
    // Replace the app's content with the update-required screen.
  },
});

/** Decides which screen to show after start-up. Calls never throw for a failed request. */
export async function start() {
  const result = await api.getConfig();
  if (result.ok) {
    return { screen: 'home', featureFlags: result.data.featureFlags } as const;
  }

  switch (result.error.code) {
    case 'update_required':
      return { screen: 'update-required' } as const;
    default:
      // No network, a timeout, or a failure on the server: same message, with retry.
      return { screen: 'cannot-connect' } as const;
  }
}
