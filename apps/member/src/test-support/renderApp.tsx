import type { ClientPlatform } from '@app/contract';
import { Slot } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { Platform } from 'react-native';

import AccountRoute from '../app/account';
import DeleteAccountRoute from '../app/delete-account';
import IndexRoute from '../app/index';
import InvitationRoute from '../app/invitation';
import MemberRoute from '../app/members/[id]';
import MembersLayout from '../app/members/_layout';
import MembersRoute from '../app/members/index';
import ProfileRoute from '../app/profile';
import { AppShell } from '../shell/AppShell';
import type { AppEnvironment } from '../shell/environment';
import { secureItems, SESSION_TOKEN_KEY } from './secureStore';
import type { StubApi } from './stubApi';

/** The platform this test run stands for: the Jest project is either Android or iOS. */
export const testPlatform = Platform.OS as Extract<ClientPlatform, 'android' | 'ios'>;

export const installedVersion = '1.4.0';

export function testEnvironment(overrides: Partial<AppEnvironment> = {}): AppEnvironment {
  return {
    apiBaseUrl: 'https://api.example.test',
    platform: testPlatform,
    version: installedVersion,
    storeUrls: {
      android: 'https://play.example.test/app',
      ios: 'https://apps.example.test/app',
    },
    contact: { email: 'help@example.com', replyDays: 2 },
    ...overrides,
  };
}

export interface RenderAppOptions {
  readonly environment?: Partial<AppEnvironment>;
  /** The address the app is opened at. The front door by default. */
  readonly path?: string;
  /** Replaces the front door's own content, for a test that needs a screen of its own inside the shell. */
  readonly children?: ReactNode;
  /**
   * What the device's protected storage holds when the app opens. By default
   * it holds the token of the stub's session when the stub has one, as it
   * would on a phone where the person signed in earlier. Pass `null` for a
   * phone that holds nothing.
   */
  readonly storedToken?: string | null;
}

/**
 * Starts the app as a person would open it: the shell around the real
 * routes, talking to the stubbed API.
 *
 * The router's test renderer switches Jest to fake timers, with the clock
 * left at the present time. Tests therefore press with `user()` from
 * `./user`, which moves those timers along.
 */
export function renderApp(api: StubApi, options: RenderAppOptions = {}) {
  const storedToken =
    options.storedToken === undefined
      ? api.sessionIsLive
        ? api.sessionToken
        : null
      : options.storedToken;
  if (storedToken !== null) secureItems.set(SESSION_TOKEN_KEY, storedToken);

  const environment = testEnvironment(options.environment);
  const { children } = options;

  return renderRouter(
    {
      // The same wrapping as `src/app/_layout.tsx`, with the test's
      // environment and API in place of the build's.
      _layout: () => (
        <AppShell environment={environment} fetch={api.fetch}>
          <Slot />
        </AppShell>
      ),
      index: children === undefined ? IndexRoute : () => <>{children}</>,
      invitation: InvitationRoute,
      account: AccountRoute,
      'delete-account': DeleteAccountRoute,
      profile: ProfileRoute,
      'members/_layout': MembersLayout,
      'members/index': MembersRoute,
      'members/[id]': MemberRoute,
    },
    { initialUrl: options.path ?? '/' },
  );
}
