import { en } from '@app/i18n';
import { screen } from '@testing-library/react-native';

import { renderApp, testPlatform } from '../test-support/renderApp';
import { stubApi } from '../test-support/stubApi';

// A build that was given a name of its own (the setting PRODUCT_NAME, which
// app.config.ts puts into the configuration Expo compiles into the app) says
// that name on its screens, and never the message catalogue's. The name here
// is made up; a deployment's real name is written nowhere in the repository.
const SUPPLIED_NAME = 'Example Name';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { productName: 'Example Name' } } },
}));

describe(`a build that was given a product name, on ${testPlatform}`, () => {
  it('is given a name that is not the catalogue’s own, or this would prove nothing', () => {
    expect(SUPPLIED_NAME.toLowerCase()).not.toContain(en['product.name'].toLowerCase());
  });

  it('shows that name on the home screen, and the catalogue’s nowhere', async () => {
    await renderApp(stubApi());

    expect(await screen.findByRole('header', { name: SUPPLIED_NAME })).toBeOnTheScreen();
    expect(
      screen.getByText(`We are getting ${SUPPLIED_NAME} ready. Please check back soon.`),
    ).toBeOnTheScreen();
    expect(screen.queryByText(new RegExp(`\\b${en['product.name']}\\b`))).toBeNull();
  });

  it('shows that name on the sign-in screen', async () => {
    await renderApp(stubApi({ signedIn: false }));

    expect(
      await screen.findByRole('header', { name: `Sign in to ${SUPPLIED_NAME}` }),
    ).toBeOnTheScreen();
    expect(screen.queryByText(new RegExp(`\\b${en['product.name']}\\b`))).toBeNull();
  });

  it('shows that name where the service cannot be reached', async () => {
    const api = stubApi();
    api.failWithNoNetwork();
    await renderApp(api);

    expect(
      await screen.findByText(
        `We could not reach ${SUPPLIED_NAME}. Check your internet connection and try again.`,
      ),
    ).toBeOnTheScreen();
  });
});
