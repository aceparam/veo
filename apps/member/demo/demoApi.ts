import Constants from 'expo-constants';

import type { DemoApi, DemoStorage } from './fakeApi';
import { createDemoApi } from './fakeApi';

/** The browser's session storage, or nothing where it cannot be had. */
function sessionStorageOrNothing(): DemoStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * The address of the site the demo is served with, whose `/terms` and
 * `/privacy` pages the app links to. `app.config.ts` puts the site's path
 * prefix into the configuration of a demo build. While the pages are
 * rendered ahead of time there is no window, and no call is answered, so
 * the address is never used then.
 */
function documentsBaseUrl(): string {
  const extra = Constants.expoConfig?.extra as { demo?: { siteBasePath?: unknown } } | undefined;
  const siteBasePath = extra?.demo?.siteBasePath;
  const origin = typeof window === 'undefined' ? 'https://demo.invalid' : window.location.origin;
  return `${origin}${typeof siteBasePath === 'string' ? siteBasePath : ''}`;
}

let shared: DemoApi | undefined;

/** The one stand-in for the API for this page. */
export function demoApi(): DemoApi {
  shared ??= createDemoApi({
    documentsBaseUrl: documentsBaseUrl(),
    storage: sessionStorageOrNothing(),
  });
  return shared;
}
