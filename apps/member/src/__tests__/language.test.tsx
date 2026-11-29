import { en } from '@app/i18n';
import { screen } from '@testing-library/react-native';

import { renderApp, testPlatform } from '../test-support/renderApp';
import { stubApi } from '../test-support/stubApi';

// The device is set to Tamil first and Bengali second. The product has a
// catalogue for neither.
jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'ta-IN' }, { languageTag: 'bn-IN' }],
}));

describe(`device language without a catalogue on ${testPlatform}`, () => {
  it('shows English wording on the home screen', async () => {
    await renderApp(stubApi());

    const productName = en['product.name'];
    expect(await screen.findByRole('header', { name: productName })).toBeOnTheScreen();
    expect(
      screen.getByText(`We are getting ${productName} ready. Please check back soon.`),
    ).toBeOnTheScreen();
  });

  it('shows English wording on the cannot-connect screen', async () => {
    const api = stubApi();
    api.failWithNoNetwork();
    await renderApp(api);

    expect(await screen.findByRole('header', { name: 'Cannot connect' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  });

  it('shows English wording on the update-required screen', async () => {
    const api = stubApi();
    api.respondWithError(426, 'update_required');
    await renderApp(api);

    expect(await screen.findByRole('header', { name: 'Update required' })).toBeOnTheScreen();
  });
});
