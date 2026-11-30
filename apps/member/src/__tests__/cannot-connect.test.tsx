import { REQUEST_TIMEOUT_MS } from '@app/api-client';
import { errorCodes } from '@app/contract';
import { createTranslator } from '@app/i18n';
import { act, screen } from '@testing-library/react-native';

import { renderApp, testPlatform } from '../test-support/renderApp';
import { announcements } from '../test-support/spies';
import type { StubApi } from '../test-support/stubApi';
import { answers, memberAccount, stubApi } from '../test-support/stubApi';
import { user } from '../test-support/user';

const { t } = createTranslator('en');

/** The whole of what the cannot-connect screen says, and nothing else. */
async function expectCannotConnectScreen() {
  expect(await screen.findByTestId('cannot-connect-screen')).toBeOnTheScreen();
  expect(screen.getByRole('header', { name: t('member.cannotConnect.title') })).toBeOnTheScreen();
  expect(screen.getByText(t('member.cannotConnect.body'))).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: t('member.cannotConnect.retry') })).toBeOnTheScreen();
  expect(screen.queryByTestId('home-screen')).not.toBeOnTheScreen();
  expect(screen.queryByTestId('sign-in-screen')).not.toBeOnTheScreen();
}

/** Nothing technical reaches the person: no error code, status or developer message. */
function expectNoTechnicalDetail() {
  const shown = screen.getByTestId('cannot-connect-screen');
  for (const code of [...errorCodes, 'timeout', 'network_error', 'unexpected_response']) {
    expect(shown).not.toHaveTextContent(code, { exact: false });
  }
  for (const detail of ['500', '502', '503', 'SELECT', 'pool.ts', 'Network request failed']) {
    expect(shown).not.toHaveTextContent(detail, { exact: false });
  }
}

describe(`service unreachable on ${testPlatform}`, () => {
  it('shows the cannot-connect message and a retry button when there is no network', async () => {
    const api = stubApi();
    api.failWithNoNetwork();
    await renderApp(api);

    await expectCannotConnectScreen();
    expectNoTechnicalDetail();
  });

  it('shows the same screen when the requests time out', async () => {
    const api = stubApi();
    api.neverRespond();
    await renderApp(api);

    await act(() => jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS));

    await expectCannotConnectScreen();
    expectNoTechnicalDetail();
  });

  it.each<[string, (api: StubApi) => void]>([
    ['a server error', (api) => api.respondWithError(500, 'internal_error')],
    ['a service that is not ready', (api) => api.respondWithError(503, 'not_ready')],
    ['an error code this version does not know', (api) => api.respondWithError(500, 'brand_new')],
    ['an answer that is not from the API', (api) => api.respondWithGarbage(502)],
    ['a configuration it cannot read', (api) => api.respondWithConfig({ unexpected: true })],
    [
      'a server error on the account request alone',
      (api) => api.on('GET /v1/account', answers.error(500, 'internal_error')),
    ],
    [
      'no network for the account request alone',
      (api) => api.on('GET /v1/account', answers.noNetwork()),
    ],
    [
      'an account it cannot read',
      (api) => api.on('GET /v1/account', answers.json(200, { unexpected: true })),
    ],
    [
      'a server error on the configuration request alone',
      (api) => api.on('GET /v1/config', answers.error(500, 'internal_error')),
    ],
  ])('shows the same screen for %s', async (_name, arrange) => {
    const api = stubApi();
    arrange(api);
    await renderApp(api);

    await expectCannotConnectScreen();
    expectNoTechnicalDetail();
  });

  it('announces the screen, and the retry control as a button named for what it does', async () => {
    const api = stubApi();
    api.failWithNoNetwork();
    await renderApp(api);

    const retry = await screen.findByRole('button', { name: t('member.cannotConnect.retry') });
    expect(retry).toHaveAccessibleName('Try again');
    expect(announcements().at(-1)).toBe(t('member.cannotConnect.title'));
  });

  it('completes start-up and shows the home screen to a signed-in person when retry is pressed after the connection returns', async () => {
    const api = stubApi();
    api.failWithNoNetwork();
    await renderApp(api);
    const retry = await screen.findByRole('button', { name: t('member.cannotConnect.retry') });

    api.respondWithConfig();
    await user().press(retry);

    expect(await screen.findByRole('header', { name: t('member.home.title') })).toBeOnTheScreen();
    expect(
      screen.getByText(t('member.home.signedInAs', { email: memberAccount.email })),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('cannot-connect-screen')).not.toBeOnTheScreen();
    // The configuration and the account, asked for twice.
    expect(api.requests.map(({ route }) => route)).toEqual([
      'GET /v1/config',
      'GET /v1/account',
      'GET /v1/config',
      'GET /v1/account',
    ]);
  });

  it('shows the sign-in screen, with no message, to a person who is not signed in when retry succeeds', async () => {
    const api = stubApi({ signedIn: false });
    api.failWithNoNetwork();
    await renderApp(api);
    const retry = await screen.findByRole('button', { name: t('member.cannotConnect.retry') });

    api.respondWithConfig();
    await user().press(retry);

    expect(await screen.findByRole('header', { name: t('member.signIn.title') })).toBeOnTheScreen();
    expect(screen.queryByText(t('member.signIn.again'))).not.toBeOnTheScreen();
    expect(screen.queryByTestId('cannot-connect-screen')).not.toBeOnTheScreen();
  });

  it('shows the loading state while a retry is in progress, and the same screen again if it fails', async () => {
    const api = stubApi();
    api.failWithNoNetwork();
    await renderApp(api);
    const retry = await screen.findByRole('button', { name: t('member.cannotConnect.retry') });

    api.neverRespond();
    await user().press(retry);
    expect(screen.getByTestId('loading-screen')).toBeOnTheScreen();

    await act(() => jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS));
    await expectCannotConnectScreen();
  });
});
