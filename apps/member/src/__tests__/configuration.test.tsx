import { createTranslator } from '@app/i18n';
import { screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { HomeScreen } from '../screens/HomeScreen';
import { useFeatureFlag } from '../shell/ShellContext';
import { renderApp, testPlatform } from '../test-support/renderApp';
import { stubApi, supportedConfig } from '../test-support/stubApi';

const { t } = createTranslator('en');

/** Stands for a later screen that asks about flags. */
function FlagProbe({ name }: { name: string }) {
  return <Text testID={`flag-${name}`}>{useFeatureFlag(name) ? 'on' : 'off'}</Text>;
}

describe(`tolerance of unknown configuration on ${testPlatform}`, () => {
  it('starts normally when the configuration has a feature flag this version does not know', async () => {
    const api = stubApi();
    api.respondWithConfig({
      ...supportedConfig,
      featureFlags: { flagFromTheFuture: true, anotherOne: false },
    });
    await renderApp(api);

    expect(await screen.findByRole('header', { name: t('member.home.title') })).toBeOnTheScreen();
    expect(screen.getByText(t('member.home.body'))).toBeOnTheScreen();
  });

  it('starts normally when the configuration has fields this version does not know', async () => {
    const api = stubApi();
    api.respondWithConfig({
      minimumVersions: { ...supportedConfig.minimumVersions, web: '9.0.0', watch: '2.0.0' },
      featureFlags: {},
      announcement: { title: 'New in this release', priority: 3 },
      maintenanceWindow: null,
    });
    await renderApp(api);

    expect(await screen.findByRole('header', { name: t('member.home.title') })).toBeOnTheScreen();
  });

  it('treats a flag the server did not send as off, and reads the ones it did send', async () => {
    const api = stubApi();
    api.respondWithConfig({
      ...supportedConfig,
      featureFlags: { known: true, switchedOff: false, flagFromTheFuture: true },
    });
    await renderApp(api, {
      children: (
        <>
          <HomeScreen />
          <FlagProbe name="known" />
          <FlagProbe name="switchedOff" />
          <FlagProbe name="neverSent" />
        </>
      ),
    });

    expect(await screen.findByTestId('flag-known')).toHaveTextContent('on');
    expect(screen.getByTestId('flag-switchedOff')).toHaveTextContent('off');
    expect(screen.getByTestId('flag-neverSent')).toHaveTextContent('off');
  });
});
