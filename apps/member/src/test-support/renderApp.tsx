import type { ClientPlatform } from '@app/contract';
import { render } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Platform } from 'react-native';

import { HomeScreen } from '../screens/HomeScreen';
import { AppShell } from '../shell/AppShell';
import type { AppEnvironment } from '../shell/environment';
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
    ...overrides,
  };
}

/**
 * Starts the app as a person would open it: the shell around the home screen,
 * talking to the stubbed API.
 */
export function renderApp(
  api: StubApi,
  options: { environment?: Partial<AppEnvironment>; children?: ReactNode } = {},
) {
  return render(
    <AppShell environment={testEnvironment(options.environment)} fetch={api.fetch}>
      {options.children ?? <HomeScreen />}
    </AppShell>,
  );
}
