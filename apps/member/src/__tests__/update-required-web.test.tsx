// The web build is always the current version, so it must never show the
// update-required screen. These tests drive the shell with the platform set to
// web; `e2e/update-required.spec.ts` checks the same in the real web build.
import { createTranslator } from '@app/i18n';
import { screen } from '@testing-library/react-native';

import { AppButton } from '../components/AppButton';
import { HomeScreen } from '../screens/HomeScreen';
import { useApi } from '../shell/ShellContext';
import { renderApp } from '../test-support/renderApp';
import { user } from '../test-support/user';
import { stubApi } from '../test-support/stubApi';

const { t } = createTranslator('en');

function ScreenThatCallsTheApi() {
  const api = useApi();
  return (
    <>
      <HomeScreen />
      <AppButton label="Call the API" onPress={() => void api.getHealth()} />
    </>
  );
}

describe('update required on web', () => {
  it('shows the home screen even when the configuration reports a newer minimum version', async () => {
    const api = stubApi();
    api.respondWithConfig({
      minimumVersions: { android: '99.0.0', ios: '99.0.0', web: '99.0.0' },
      featureFlags: {},
    });
    await renderApp(api, { environment: { platform: 'web' } });

    expect(await screen.findByRole('header', { name: t('member.home.title') })).toBeOnTheScreen();
    expect(screen.queryByTestId('update-required-screen')).not.toBeOnTheScreen();
    expect(api.requests[0]?.headers).toMatchObject({ 'X-Client-Platform': 'web' });
  });

  it('keeps showing the app when a call made during use is answered update_required', async () => {
    const api = stubApi();
    await renderApp(api, {
      environment: { platform: 'web' },
      children: <ScreenThatCallsTheApi />,
    });
    const callTheApi = await screen.findByRole('button', { name: 'Call the API' });

    api.respondWithError(426, 'update_required');
    await user().press(callTheApi);

    expect(api.requests.at(-1)?.route).toBe('GET /v1/health');
    expect(screen.getByTestId('home-screen')).toBeOnTheScreen();
    expect(screen.queryByTestId('update-required-screen')).not.toBeOnTheScreen();
  });

  it('shows cannot-connect, not update-required, if the configuration request is answered update_required', async () => {
    const api = stubApi();
    api.respondWithError(426, 'update_required');
    await renderApp(api, { environment: { platform: 'web' } });

    expect(await screen.findByTestId('cannot-connect-screen')).toBeOnTheScreen();
    expect(screen.queryByTestId('update-required-screen')).not.toBeOnTheScreen();
  });
});
