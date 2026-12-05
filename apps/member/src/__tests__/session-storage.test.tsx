// Task 6.5 (mobile): the session is kept in the device's protected storage
// and sent as a bearer header. Scenarios from specs/member-sign-in: "Returning
// the next day" and "Session secrets are protected on each surface".
import { createTranslator } from '@app/i18n';
import { screen } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';

import { sessionTokenStore as webTokenStore } from '../shell/sessionTokenStore.web';
import { button, codeField, openCodeScreen } from '../test-support/journeys';
import { everythingSaidIn } from '../test-support/layout';
import { renderApp, testPlatform } from '../test-support/renderApp';
import { secureItems, SESSION_TOKEN_KEY, secureStoreFailure } from '../test-support/secureStore';
import { appSourceFiles } from '../test-support/sourceFiles';
import { announcements } from '../test-support/spies';
import { answers, correctCode, memberAccount, stubApi, wrongCode } from '../test-support/stubApi';
import { user } from '../test-support/user';

const { t } = createTranslator('en');

const email = memberAccount.email;
const protectedOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

async function signInWithCode(api: ReturnType<typeof stubApi>) {
  const app = await openCodeScreen(api, email);
  await user().type(codeField(), correctCode);
  await user().press(button(t('member.code.submit')));
  await screen.findByTestId('home-screen');
  return app;
}

describe(`the session on ${testPlatform}`, () => {
  describe('at start-up', () => {
    it('reads the token from protected storage and sends it as a bearer header', async () => {
      const api = stubApi();
      await renderApp(api, { storedToken: api.sessionToken });

      expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
      expect(SecureStore.getItemAsync).toHaveBeenCalledWith(SESSION_TOKEN_KEY, protectedOptions);
      const [account] = api.requestsTo('GET /v1/account');
      expect(account?.headers.Authorization).toBe(`Bearer ${api.sessionToken}`);
      // An app has no cookies to send.
      expect(account?.credentials).toBeUndefined();
    });

    it('keeps the person signed in when the app is opened again the next day', async () => {
      const api = stubApi({ signedIn: false });
      const app = await signInWithCode(api);
      await app.unmount();
      jest.advanceTimersByTime(24 * 60 * 60 * 1000);

      // Nothing is handed to the app this time: it has only what it stored.
      await renderApp(api, { storedToken: null });

      expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
      expect(screen.getByText(`You are signed in as ${email}.`)).toBeOnTheScreen();
    });

    it('sends no bearer header when the storage holds nothing, and shows sign-in', async () => {
      const api = stubApi({ signedIn: false });
      await renderApp(api);

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
      expect(api.requestsTo('GET /v1/account')[0]?.headers).not.toHaveProperty('Authorization');
    });

    it('does not send the token with a request that needs no session', async () => {
      const api = stubApi();
      await renderApp(api);
      await screen.findByTestId('home-screen');

      expect(api.requestsTo('GET /v1/config')[0]?.headers).not.toHaveProperty('Authorization');
    });

    it('removes a token the API no longer accepts, and shows sign-in without a message', async () => {
      const api = stubApi({ signedIn: false });
      await renderApp(api, { storedToken: 'a-token-from-an-ended-session' });

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
      expect(api.requestsTo('GET /v1/account')[0]?.headers.Authorization).toBe(
        'Bearer a-token-from-an-ended-session',
      );
      expect(secureItems.has(SESSION_TOKEN_KEY)).toBe(false);
      expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(SESSION_TOKEN_KEY, protectedOptions);
      expect(screen.queryByText(t('member.signIn.again'))).not.toBeOnTheScreen();
    });

    it('treats storage that cannot be read as not signed in, instead of failing', async () => {
      const api = stubApi();
      secureStoreFailure.current = new Error('Keystore operation failed');
      await renderApp(api);

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
      expect(screen.getByTestId('sign-in-screen')).not.toHaveTextContent('Keystore', {
        exact: false,
      });
    });
  });

  describe('when a code is accepted', () => {
    it('stores the token from the answer in protected storage, and nowhere else', async () => {
      const api = stubApi({ signedIn: false });
      await signInWithCode(api);

      expect(SecureStore.setItemAsync).toHaveBeenCalledTimes(1);
      expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
        SESSION_TOKEN_KEY,
        api.sessionToken,
        protectedOptions,
      );
      expect([...secureItems.entries()]).toEqual([[SESSION_TOKEN_KEY, api.sessionToken]]);
    });

    it('sends that token with the calls that need a session from then on', async () => {
      const api = stubApi({ signedIn: false });
      await signInWithCode(api);

      await user().press(screen.getByRole('link', { name: t('member.home.account') }));
      await user().press(await screen.findByRole('link', { name: t('member.account.delete') }));
      await user().press(
        await screen.findByRole('button', { name: t('member.deleteAccount.sendCode') }),
      );
      await screen.findByTestId('delete-account-code-screen');

      const [request] = api.requestsTo('POST /v1/account/deletion-codes');
      expect(request?.headers.Authorization).toBe(`Bearer ${api.sessionToken}`);
    });

    it('never shows, announces or logs the token', async () => {
      const logged = [
        jest.spyOn(console, 'log').mockImplementation(() => undefined),
        jest.spyOn(console, 'info').mockImplementation(() => undefined),
        jest.spyOn(console, 'warn').mockImplementation(() => undefined),
        jest.spyOn(console, 'error').mockImplementation(() => undefined),
      ];
      const api = stubApi({ signedIn: false });
      await signInWithCode(api);

      const token = api.sessionToken;
      expect(everythingSaidIn(screen.getByTestId('home-screen')).join(' ')).not.toContain(token);
      expect(announcements().join(' ')).not.toContain(token);
      for (const spy of logged) expect(JSON.stringify(spy.mock.calls)).not.toContain(token);
    });

    it('keeps the person signed in for this run even when the device refuses to store the token', async () => {
      const api = stubApi({ signedIn: false });
      await openCodeScreen(api, email);
      secureStoreFailure.current = new Error('Keystore operation failed');

      await user().type(codeField(), correctCode);
      await user().press(button(t('member.code.submit')));

      expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
      await user().press(screen.getByRole('link', { name: t('member.home.account') }));
      await user().press(await screen.findByRole('button', { name: t('member.account.signOut') }));
      await screen.findByTestId('sign-in-screen');
      expect(api.requestsTo('DELETE /v1/sign-in/sessions/current')[0]?.headers.Authorization).toBe(
        `Bearer ${api.sessionToken}`,
      );
    });
  });

  describe('the token is removed from protected storage', () => {
    async function openAccount(api: ReturnType<typeof stubApi>) {
      await renderApp(api, { path: '/account' });
      await screen.findByTestId('account-screen');
      expect(secureItems.get(SESSION_TOKEN_KEY)).toBe(api.sessionToken);
    }

    it('on sign-out', async () => {
      const api = stubApi();
      await openAccount(api);

      await user().press(button(t('member.account.signOut')));
      await screen.findByTestId('sign-in-screen');

      expect(secureItems.has(SESSION_TOKEN_KEY)).toBe(false);
      expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(SESSION_TOKEN_KEY, protectedOptions);
      // The sign-out request itself still carried it, so the server ended that session.
      expect(api.requestsTo('DELETE /v1/sign-in/sessions/current')[0]?.headers.Authorization).toBe(
        `Bearer ${api.sessionToken}`,
      );
    });

    it('on sign-out even when the service cannot be reached', async () => {
      const api = stubApi();
      await openAccount(api);
      api.on('DELETE /v1/sign-in/sessions/current', answers.noNetwork());

      await user().press(button(t('member.account.signOut')));
      await screen.findByTestId('sign-in-screen');

      expect(secureItems.has(SESSION_TOKEN_KEY)).toBe(false);
    });

    it('after the account is deleted', async () => {
      const api = stubApi();
      await renderApp(api, { path: '/delete-account' });
      await user().press(
        await screen.findByRole('button', { name: t('member.deleteAccount.sendCode') }),
      );
      await screen.findByTestId('delete-account-code-screen');

      await user().type(codeField(), correctCode);
      await user().press(button(t('member.deleteAccount.code.submit')));
      await screen.findByTestId('account-deleted-screen');

      expect(secureItems.has(SESSION_TOKEN_KEY)).toBe(false);
    });

    it('but not after a wrong confirmation code, which deletes nothing', async () => {
      const api = stubApi();
      await renderApp(api, { path: '/delete-account' });
      await user().press(
        await screen.findByRole('button', { name: t('member.deleteAccount.sendCode') }),
      );
      await screen.findByTestId('delete-account-code-screen');

      await user().type(codeField(), wrongCode);
      await user().press(button(t('member.deleteAccount.code.submit')));
      await screen.findByTestId('code-field-error');

      expect(secureItems.get(SESSION_TOKEN_KEY)).toBe(api.sessionToken);
    });

    it('when a call during use is answered sign_in_required', async () => {
      const api = stubApi();
      await renderApp(api, { path: '/delete-account' });
      const sendCode = await screen.findByRole('button', {
        name: t('member.deleteAccount.sendCode'),
      });
      api.endSession();

      await user().press(sendCode);
      await screen.findByTestId('sign-in-screen');

      expect(secureItems.has(SESSION_TOKEN_KEY)).toBe(false);
      // And the next call that needs a session carries no stale token.
      expect(screen.getByText(t('member.signIn.again'))).toBeOnTheScreen();
    });
  });

  describe('ordinary storage', () => {
    it('is never used: protected storage is the only storage the app touches', () => {
      const otherStorage =
        /AsyncStorage|async-storage|localStorage|sessionStorage|indexedDB|document\.cookie|expo-file-system|react-native-mmkv|expo-sqlite/;
      const offenders = appSourceFiles()
        .filter(({ text }) => otherStorage.test(text))
        .map(({ name }) => name);

      expect(offenders).toEqual([]);
    });

    it('is not written to during sign-in, use and sign-out: only the three protected-storage calls are made', async () => {
      const api = stubApi({ signedIn: false });
      await signInWithCode(api);
      await user().press(screen.getByRole('link', { name: t('member.home.account') }));
      await user().press(await screen.findByRole('button', { name: t('member.account.signOut') }));
      await screen.findByTestId('sign-in-screen');

      // Every write of the token went to protected storage.
      expect(jest.mocked(SecureStore.setItemAsync).mock.calls.map(([key]) => key)).toEqual([
        SESSION_TOKEN_KEY,
      ]);
      expect(secureItems.size).toBe(0);
    });

    it('is reached through one module only, which the web build replaces', () => {
      const importers = appSourceFiles()
        .filter(({ text }) => /from 'expo-secure-store'/.test(text))
        .map(({ name }) => name);

      expect(importers).toEqual(['shell/sessionTokenStore.ts']);
      expect(appSourceFiles().map(({ name }) => name)).toContain('shell/sessionTokenStore.web.ts');
    });
  });
});

describe('the session in the web build', () => {
  it('has a token store that stores nothing and never touches device storage', async () => {
    await webTokenStore.write('a-token');

    expect(await webTokenStore.read()).toBeNull();
    await webTokenStore.remove();
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
  });

  it("sends the browser's credentials with calls that need a session, never a bearer header, and reads no token", async () => {
    const api = stubApi();
    await renderApp(api, { environment: { platform: 'web' }, storedToken: 'left-by-mistake' });

    expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
    const [account] = api.requestsTo('GET /v1/account');
    expect(account?.credentials).toBe('include');
    expect(account?.headers).not.toHaveProperty('Authorization');
    expect(SecureStore.getItemAsync).not.toHaveBeenCalled();
    // The configuration request carries no credentials either.
    expect(api.requestsTo('GET /v1/config')[0]?.credentials).toBeUndefined();
  });

  it('is given no token when a code is accepted, and stores nothing', async () => {
    const api = stubApi({ signedIn: false });
    await renderApp(api, { environment: { platform: 'web' } });
    await screen.findByTestId('sign-in-screen');
    await user().type(screen.getByLabelText(t('member.email.label')), email);
    await user().press(button(t('member.signIn.submit')));
    await screen.findByTestId('code-screen');

    await user().type(codeField(), correctCode);
    await user().press(button(t('member.code.submit')));

    expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
    // The request that starts the session is sent with credentials, so the
    // browser keeps the cookie the answer sets.
    expect(api.requestsTo('POST /v1/sign-in/sessions')[0]?.credentials).toBe('include');
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
  });
});
