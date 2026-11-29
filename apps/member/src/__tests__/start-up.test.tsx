// Task 6.1: start-up asks for the configuration and the account together,
// shows the home screen to a signed-in person and sign-in to anyone else, and
// returns to sign-in with a message when a later call says the session ended.
import { REQUEST_TIMEOUT_MS } from '@app/api-client';
import { createTranslator } from '@app/i18n';
import { act, screen } from '@testing-library/react-native';

import { installedVersion, renderApp, testPlatform } from '../test-support/renderApp';
import { announcements } from '../test-support/spies';
import { answers, memberAccount, stubApi } from '../test-support/stubApi';
import { user } from '../test-support/user';

const { t } = createTranslator('en');

describe(`start-up on ${testPlatform}`, () => {
  it('asks the API for its configuration and for the account, both at once', async () => {
    const api = stubApi();
    api.neverRespond();
    await renderApp(api);

    // Neither has been answered, and both have been asked.
    expect(api.requests.map(({ route }) => route)).toEqual(['GET /v1/config', 'GET /v1/account']);
    expect(api.requests[0]?.url).toBe('https://api.example.test/v1/config');
    expect(api.requests[1]?.url).toBe('https://api.example.test/v1/account');
  });

  it('identifies its platform and installed version on both requests', async () => {
    const api = stubApi();
    await renderApp(api);
    await screen.findByTestId('home-screen');

    expect(api.requests).toHaveLength(2);
    for (const request of api.requests) {
      expect(request.headers).toMatchObject({
        'X-Client-Platform': testPlatform,
        'X-Client-Version': installedVersion,
      });
    }
  });

  describe('for a signed-in person', () => {
    it('shows the home screen with the product name and their email address', async () => {
      await renderApp(stubApi());

      const productName = t('product.name');
      expect(await screen.findByRole('header', { name: productName })).toBeOnTheScreen();
      expect(screen.getByText(`You are signed in as ${memberAccount.email}.`)).toBeOnTheScreen();
      expect(screen.getByText(t('member.home.body'))).toHaveTextContent(productName, {
        exact: false,
      });
      expect(screen.queryByTestId('sign-in-screen')).not.toBeOnTheScreen();
    });

    it('offers a way to reach their account, which opens it', async () => {
      const app = await renderApp(stubApi());

      const link = await screen.findByRole('link', { name: t('member.home.account') });
      await user().press(link);

      expect(await screen.findByTestId('account-screen')).toBeOnTheScreen();
      expect(app.getPathname()).toBe('/account');
    });

    it('announces the home screen to the screen reader when it appears', async () => {
      await renderApp(stubApi());
      await screen.findByTestId('home-screen');

      expect(announcements().at(-1)).toBe(t('member.home.title'));
    });
  });

  describe('for a person who is not signed in', () => {
    it('shows the sign-in screen, with no message about signing in again', async () => {
      await renderApp(stubApi({ signedIn: false }));

      expect(
        await screen.findByRole('header', { name: t('member.signIn.title') }),
      ).toBeOnTheScreen();
      expect(screen.queryByText(t('member.signIn.again'))).not.toBeOnTheScreen();
      expect(screen.queryByTestId('home-screen')).not.toBeOnTheScreen();
      expect(screen.queryByTestId('cannot-connect-screen')).not.toBeOnTheScreen();
    });

    it('announces the sign-in screen, and nothing about having been signed out', async () => {
      await renderApp(stubApi({ signedIn: false }));
      await screen.findByTestId('sign-in-screen');

      expect(announcements().at(-1)).toBe(t('member.signIn.title'));
      expect(announcements()).not.toContain(t('member.signIn.again'));
    });

    it.each(['/account', '/delete-account'])(
      'takes them to sign-in from %s, which needs an account',
      async (path) => {
        const app = await renderApp(stubApi({ signedIn: false }), { path });

        expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
        expect(app.getPathname()).toBe('/');
        expect(screen.queryByText(t('member.signIn.again'))).not.toBeOnTheScreen();
      },
    );
  });

  describe('while the start-up requests have not completed', () => {
    it('shows a loading state and announces it to the screen reader', async () => {
      const api = stubApi();
      api.neverRespond();
      await renderApp(api);

      expect(screen.getByTestId('loading-screen')).toBeOnTheScreen();
      expect(screen.getByText(t('member.loading.label'))).toBeOnTheScreen();
      expect(announcements()).toEqual([t('member.loading.label')]);
      expect(screen.queryByTestId('home-screen')).not.toBeOnTheScreen();
      expect(screen.queryByTestId('sign-in-screen')).not.toBeOnTheScreen();
    });

    it('keeps waiting while only one of the two has answered', async () => {
      const api = stubApi();
      api.on('GET /v1/account', answers.never());
      await renderApp(api);

      await act(() => jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1));
      expect(screen.getByTestId('loading-screen')).toBeOnTheScreen();
    });

    it('gives up on both requests after the fixed time limit instead of waiting indefinitely', async () => {
      const api = stubApi();
      api.neverRespond();
      await renderApp(api);

      // One millisecond short of the limit: still waiting, requests still open.
      await act(() => jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1));
      expect(screen.getByTestId('loading-screen')).toBeOnTheScreen();
      expect(api.requests.map(({ signal }) => signal?.aborted)).toEqual([false, false]);

      await act(() => jest.advanceTimersByTimeAsync(1));
      expect(api.requests.map(({ signal }) => signal?.aborted)).toEqual([true, true]);
      expect(screen.queryByTestId('loading-screen')).not.toBeOnTheScreen();
      expect(screen.getByTestId('cannot-connect-screen')).toBeOnTheScreen();
    });
  });

  describe('when a later call is answered sign_in_required', () => {
    async function useTheAppUntilTheSessionEnds() {
      const api = stubApi();
      const app = await renderApp(api, { path: '/delete-account' });
      const sendCode = await screen.findByRole('button', {
        name: t('member.deleteAccount.sendCode'),
      });

      // The session ends on the server: expired, suspended, or ended elsewhere.
      api.endSession();
      await user().press(sendCode);
      return { api, app };
    }

    it('returns the person to the sign-in screen and says they need to sign in again', async () => {
      const { api, app } = await useTheAppUntilTheSessionEnds();

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
      expect(screen.getByText(t('member.signIn.again'))).toBeOnTheScreen();
      expect(screen.getByText('You have been signed out. Please sign in again.')).toBeOnTheScreen();
      expect(app.getPathname()).toBe('/');
      expect(api.requests.at(-1)?.route).toBe('POST /v1/account/deletion-codes');
      // Nothing of the signed-in app is left on the screen.
      expect(screen.queryByTestId('delete-account-screen')).not.toBeOnTheScreen();
      expect(screen.queryByTestId('home-screen')).not.toBeOnTheScreen();
    });

    it('announces the message to the screen reader', async () => {
      await useTheAppUntilTheSessionEnds();
      await screen.findByTestId('sign-in-screen');

      expect(announcements().at(-1)).toBe(
        `${t('member.signIn.again')} ${t('member.signIn.title')}`,
      );
    });

    it('shows nothing technical', async () => {
      await useTheAppUntilTheSessionEnds();

      const shown = await screen.findByTestId('sign-in-screen');
      for (const detail of ['sign_in_required', '401', 'SELECT', 'pool.ts']) {
        expect(shown).not.toHaveTextContent(detail, { exact: false });
      }
    });
  });
});
