import { createTranslator } from '@app/i18n';
import { screen } from '@testing-library/react-native';

import { AppButton } from '../components/AppButton';
import { HomeScreen } from '../screens/HomeScreen';
import { useApi } from '../shell/ShellContext';
import {
  installedVersion,
  renderApp,
  testEnvironment,
  testPlatform,
} from '../test-support/renderApp';
import { announcements, openUrlSpy } from '../test-support/spies';
import { user } from '../test-support/user';
import { stubApi, supportedConfig } from '../test-support/stubApi';

const { t } = createTranslator('en');

const storeButtonLabel = {
  android: 'Update on Google Play',
  ios: 'Update on the App Store',
}[testPlatform];

/** Stands for any later screen that calls the API while the app is in use. */
function ScreenThatCallsTheApi() {
  const api = useApi();
  return (
    <>
      <HomeScreen />
      <AppButton label="Call the API" onPress={() => void api.getHealth()} />
    </>
  );
}

async function expectUpdateRequiredScreenOnly() {
  expect(await screen.findByTestId('update-required-screen')).toBeOnTheScreen();
  expect(screen.getByRole('header', { name: t('member.updateRequired.title') })).toBeOnTheScreen();
  expect(screen.getByText(t('member.updateRequired.body'))).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: storeButtonLabel })).toBeOnTheScreen();

  // It replaces the app's content: nothing else is on the screen.
  expect(screen.queryByTestId('home-screen')).not.toBeOnTheScreen();
  expect(screen.queryByTestId('cannot-connect-screen')).not.toBeOnTheScreen();
  expect(screen.queryByTestId('loading-screen')).not.toBeOnTheScreen();
  expect(screen.getAllByRole('button')).toHaveLength(1);
}

describe(`update required on ${testPlatform}`, () => {
  it('shows the update-required screen and nothing else when the configuration reports a newer minimum version', async () => {
    const api = stubApi();
    api.respondWithConfig({
      ...supportedConfig,
      minimumVersions: { ...supportedConfig.minimumVersions, [testPlatform]: '1.4.1' },
    });
    await renderApp(api);

    await expectUpdateRequiredScreenOnly();
  });

  it('shows the update-required screen when a call made during use is answered update_required', async () => {
    const api = stubApi();
    await renderApp(api, { children: <ScreenThatCallsTheApi /> });
    const callTheApi = await screen.findByRole('button', { name: 'Call the API' });
    expect(screen.getByTestId('home-screen')).toBeOnTheScreen();

    api.respondWithError(426, 'update_required');
    await user().press(callTheApi);

    await expectUpdateRequiredScreenOnly();
    expect(api.requests.at(-1)?.url).toBe('https://api.example.test/v1/health');
  });

  it('shows the update-required screen when the configuration request itself is answered update_required', async () => {
    const api = stubApi();
    api.respondWithError(426, 'update_required');
    await renderApp(api);

    await expectUpdateRequiredScreenOnly();
  });

  it('opens the store for this platform when the update button is pressed', async () => {
    const api = stubApi();
    api.respondWithConfig({
      ...supportedConfig,
      minimumVersions: { android: '2.0.0', ios: '2.0.0' },
    });
    await renderApp(api);

    await user().press(await screen.findByRole('button', { name: storeButtonLabel }));

    expect(openUrlSpy().mock.calls).toEqual([[testEnvironment().storeUrls[testPlatform]]]);
  });

  it('stays on the screen without showing anything technical when the store cannot be opened', async () => {
    openUrlSpy().mockRejectedValue(new Error('No Activity found to handle Intent'));
    const api = stubApi();
    api.respondWithError(426, 'update_required');
    await renderApp(api);

    await user().press(await screen.findByRole('button', { name: storeButtonLabel }));

    await expectUpdateRequiredScreenOnly();
    expect(screen.getByTestId('update-required-screen')).not.toHaveTextContent('Intent', {
      exact: false,
    });
  });

  it('announces the screen to the screen reader', async () => {
    const api = stubApi();
    api.respondWithError(426, 'update_required');
    await renderApp(api);
    await screen.findByTestId('update-required-screen');

    expect(announcements().at(-1)).toBe(t('member.updateRequired.title'));
  });

  it.each([
    ['the same as the installed version', installedVersion],
    ['older than the installed version', '1.3.9'],
  ])('shows the home screen when the minimum version is %s', async (_name, minimum) => {
    const api = stubApi();
    api.respondWithConfig({
      ...supportedConfig,
      minimumVersions: { android: minimum, ios: minimum },
    });
    await renderApp(api);

    expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
    expect(screen.queryByTestId('update-required-screen')).not.toBeOnTheScreen();
  });

  it('is not shown because of a newer minimum version for the other platform', async () => {
    const otherPlatform = testPlatform === 'android' ? 'ios' : 'android';
    const api = stubApi();
    api.respondWithConfig({
      ...supportedConfig,
      minimumVersions: { ...supportedConfig.minimumVersions, [otherPlatform]: '99.0.0' },
    });
    await renderApp(api);

    expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
    expect(screen.queryByTestId('update-required-screen')).not.toBeOnTheScreen();
  });
});
