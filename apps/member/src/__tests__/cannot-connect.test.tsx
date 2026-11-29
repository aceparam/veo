import { REQUEST_TIMEOUT_MS } from '@app/api-client';
import { errorCodes } from '@app/contract';
import { createTranslator } from '@app/i18n';
import { act, screen, userEvent } from '@testing-library/react-native';

import { renderApp, testPlatform } from '../test-support/renderApp';
import { announcements } from '../test-support/spies';
import type { StubApi } from '../test-support/stubApi';
import { stubApi } from '../test-support/stubApi';

const { t } = createTranslator('en');

/** The whole of what the cannot-connect screen says, and nothing else. */
async function expectCannotConnectScreen() {
  expect(await screen.findByTestId('cannot-connect-screen')).toBeOnTheScreen();
  expect(screen.getByRole('header', { name: t('member.cannotConnect.title') })).toBeOnTheScreen();
  expect(screen.getByText(t('member.cannotConnect.body'))).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: t('member.cannotConnect.retry') })).toBeOnTheScreen();
  expect(screen.queryByTestId('home-screen')).not.toBeOnTheScreen();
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

  it('shows the same screen when the request times out', async () => {
    jest.useFakeTimers();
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

  it('loads the configuration and shows the home screen when retry is pressed after the connection returns', async () => {
    const api = stubApi();
    api.failWithNoNetwork();
    await renderApp(api);
    const retry = await screen.findByRole('button', { name: t('member.cannotConnect.retry') });

    api.respondWithConfig();
    await userEvent.setup().press(retry);

    expect(await screen.findByRole('header', { name: t('member.home.title') })).toBeOnTheScreen();
    expect(screen.queryByTestId('cannot-connect-screen')).not.toBeOnTheScreen();
    expect(api.requests).toHaveLength(2);
  });

  it('shows the loading state while a retry is in progress, and the same screen again if it fails', async () => {
    jest.useFakeTimers();
    const api = stubApi();
    api.failWithNoNetwork();
    await renderApp(api);
    const retry = await screen.findByRole('button', { name: t('member.cannotConnect.retry') });

    api.neverRespond();
    await userEvent.setup({ advanceTimers: jest.advanceTimersByTime }).press(retry);
    expect(screen.getByTestId('loading-screen')).toBeOnTheScreen();

    await act(() => jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS));
    await expectCannotConnectScreen();
  });
});
