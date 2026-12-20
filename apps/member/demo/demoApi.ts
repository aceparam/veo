import Constants from 'expo-constants';

import type { DemoApi, DemoStorage } from './fakeApi';
import { createDemoApi } from './fakeApi';
import { DEMO_STATE_PARAMETER } from './states';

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

/**
 * The state the page was opened in from the start page's index
 * (`?state=<id>`, see `states.ts`), or nothing. Read only when the page was
 * opened from a link: a reload, or coming back from a document the app
 * linked to, carries on from what the tab kept instead of starting over.
 */
function openedInState(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const [entry] = window.performance.getEntriesByType(
      'navigation',
    ) as PerformanceNavigationTiming[];
    if (entry !== undefined && entry.type !== 'navigate') return null;
    return new URLSearchParams(window.location.search).get(DEMO_STATE_PARAMETER);
  } catch {
    return null;
  }
}

let shared: DemoApi | undefined;

/** The one stand-in for the API for this page. */
export function demoApi(): DemoApi {
  shared ??= createDemoApi({
    documentsBaseUrl: documentsBaseUrl(),
    storage: sessionStorageOrNothing(),
    state: openedInState(),
  });
  return shared;
}
