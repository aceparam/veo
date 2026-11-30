import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import type { StubApi } from './support/api';
import { answers, memberAccount, stubApi } from './support/api';
import { t } from './support/wording';

async function expectCannotConnectScreen(page: Page) {
  await expect(
    page.getByRole('heading', { level: 1, name: t('member.cannotConnect.title') }),
  ).toBeVisible();
  await expect(page.getByText(t('member.cannotConnect.body'))).toBeVisible();
  await expect(page.getByRole('button', { name: t('member.cannotConnect.retry') })).toBeVisible();
  await expect(page.getByTestId('home-screen')).toHaveCount(0);
  await expect(page.getByTestId('sign-in-screen')).toHaveCount(0);
}

const failures: [name: string, arrange: (api: StubApi) => void][] = [
  ['there is no network', (api) => api.failWithNoNetwork()],
  ['the API answers with a server error', (api) => api.respondWithError(500, 'internal_error')],
  ['the API is not ready', (api) => api.respondWithError(503, 'not_ready')],
];

test.describe('service unreachable on web', () => {
  for (const [name, arrange] of failures) {
    test(`shows the cannot-connect message and a retry button when ${name}`, async ({ page }) => {
      const api = await stubApi(page);
      arrange(api);

      await page.goto('/');

      await expectCannotConnectScreen(page);
      // Nothing technical reaches the person.
      const shown = page.getByTestId('cannot-connect-screen');
      for (const detail of [
        'internal_error',
        'not_ready',
        'network_error',
        '500',
        '503',
        'SELECT',
      ]) {
        await expect(shown).not.toContainText(detail);
      }
    });
  }

  test('loads the configuration and shows the home screen when retry is pressed after the connection returns', async ({
    page,
  }) => {
    const api = await stubApi(page);
    api.failWithNoNetwork();
    await page.goto('/');
    await expectCannotConnectScreen(page);

    api.respondWithConfig();
    await page.getByRole('button', { name: t('member.cannotConnect.retry') }).click();

    await expect(page.getByRole('heading', { name: t('member.home.title') })).toBeVisible();
    await expect(
      page.getByText(t('member.home.signedInAs', { email: memberAccount.email })),
    ).toBeVisible();
    await expect(page.getByTestId('cannot-connect-screen')).toHaveCount(0);
    // The configuration and the account, asked for twice.
    expect(api.routesAsked().sort()).toEqual([
      'GET /v1/account',
      'GET /v1/account',
      'GET /v1/config',
      'GET /v1/config',
    ]);
  });

  test('shows the sign-in screen to a person who is not signed in when retry succeeds', async ({
    page,
  }) => {
    const api = await stubApi(page, { signedIn: false });
    api.failWithNoNetwork();
    await page.goto('/');
    await expectCannotConnectScreen(page);

    api.respondWithConfig();
    await page.getByRole('button', { name: t('member.cannotConnect.retry') }).click();

    await expect(page.getByRole('heading', { name: t('member.signIn.title') })).toBeVisible();
    await expect(page.getByText(t('member.signIn.again'))).toHaveCount(0);
  });

  test('shows the same screen when only the account request fails', async ({ page }) => {
    const api = await stubApi(page);
    api.on('GET /v1/account', answers.error(500, 'internal_error'));

    await page.goto('/');

    await expectCannotConnectScreen(page);
  });

  test('shows the same screen again when the retry fails too', async ({ page }) => {
    const api = await stubApi(page);
    api.failWithNoNetwork();
    await page.goto('/');
    await expectCannotConnectScreen(page);

    await page.getByRole('button', { name: t('member.cannotConnect.retry') }).click();

    await expect.poll(() => api.requests.length).toBe(4);
    await expectCannotConnectScreen(page);
  });
});
