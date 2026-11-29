import { REQUEST_TIMEOUT_MS } from '@app/api-client';
import { createTranslator } from '@app/i18n';
import { act, screen } from '@testing-library/react-native';

import { installedVersion, renderApp, testPlatform } from '../test-support/renderApp';
import { announcements } from '../test-support/spies';
import { stubApi } from '../test-support/stubApi';

const { t } = createTranslator('en');

describe(`start-up on ${testPlatform}`, () => {
  it('asks the API for its configuration and then shows the home screen', async () => {
    const api = stubApi();
    await renderApp(api);

    expect(await screen.findByRole('header', { name: t('member.home.title') })).toBeOnTheScreen();
    expect(screen.getByText(t('member.home.body'))).toBeOnTheScreen();

    expect(api.requests).toHaveLength(1);
    expect(api.requests[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.example.test/v1/config',
    });
  });

  it('shows the product name and says the service is being prepared, in catalogue wording', async () => {
    await renderApp(stubApi());

    const productName = t('product.name');
    expect(await screen.findByRole('header', { name: productName })).toBeOnTheScreen();
    expect(screen.getByText(t('member.home.body'))).toHaveTextContent(productName, {
      exact: false,
    });
  });

  it('identifies its platform and installed version on the request', async () => {
    const api = stubApi();
    await renderApp(api);
    await screen.findByTestId('home-screen');

    expect(api.requests[0]?.headers).toMatchObject({
      'X-Client-Platform': testPlatform,
      'X-Client-Version': installedVersion,
    });
  });

  it('announces the home screen to the screen reader when it appears', async () => {
    await renderApp(stubApi());
    await screen.findByTestId('home-screen');

    expect(announcements().at(-1)).toBe(t('member.home.title'));
  });

  describe('while the configuration request has not completed', () => {
    // The request's time limit is a real timer otherwise, and would outlive the test.
    beforeEach(() => jest.useFakeTimers());

    it('shows a loading state and announces it to the screen reader', async () => {
      const api = stubApi();
      api.neverRespond();
      await renderApp(api);

      expect(screen.getByTestId('loading-screen')).toBeOnTheScreen();
      expect(screen.getByText(t('member.loading.label'))).toBeOnTheScreen();
      expect(announcements()).toEqual([t('member.loading.label')]);
      expect(screen.queryByTestId('home-screen')).not.toBeOnTheScreen();
    });

    it('gives up on the request after the fixed time limit instead of waiting indefinitely', async () => {
      const api = stubApi();
      api.neverRespond();
      await renderApp(api);

      // One millisecond short of the limit: still waiting, request still open.
      await act(() => jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1));
      expect(screen.getByTestId('loading-screen')).toBeOnTheScreen();
      expect(api.requests[0]?.signal?.aborted).toBe(false);

      await act(() => jest.advanceTimersByTimeAsync(1));
      expect(api.requests[0]?.signal?.aborted).toBe(true);
      expect(screen.queryByTestId('loading-screen')).not.toBeOnTheScreen();
      expect(screen.getByTestId('cannot-connect-screen')).toBeOnTheScreen();
    });
  });
});
