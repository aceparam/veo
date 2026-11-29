import { expect, test } from '@playwright/test';

import appConfig from '../app.json' with { type: 'json' };
import { memberAccount, stubApi } from './support/api';
import { t } from './support/wording';

test.describe('start-up on web', () => {
  test('asks the API for its configuration and the account, and shows a signed-in person the home screen', async ({
    page,
  }) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(message.text());
    });
    const api = await stubApi(page);

    await page.goto('/');

    await expect(
      page.getByRole('heading', { level: 1, name: t('member.home.title') }),
    ).toBeVisible();
    await expect(
      page.getByText(t('member.home.signedInAs', { email: memberAccount.email })),
    ).toBeVisible();
    await expect(page.getByText(t('member.home.body'))).toBeVisible();
    await expect(page.getByRole('link', { name: t('member.home.account') })).toBeVisible();
    await expect(page).toHaveTitle(t('product.name'));
    expect(api.routesAsked().sort()).toEqual(['GET /v1/account', 'GET /v1/config']);
    // Nothing went wrong on the way, including when React took over the built page.
    expect(problems).toEqual([]);
  });

  test('shows a person who is not signed in the sign-in screen, with no message about signing in again', async ({
    page,
  }) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    const api = await stubApi(page, { signedIn: false });

    await page.goto('/');

    await expect(
      page.getByRole('heading', { level: 1, name: t('member.signIn.title') }),
    ).toBeVisible();
    await expect(page.getByText(t('member.signIn.again'))).toHaveCount(0);
    await expect(page.getByTestId('home-screen')).toHaveCount(0);
    await expect(page.getByRole('status')).toHaveText(t('member.signIn.title'));
    expect(api.routesAsked().sort()).toEqual(['GET /v1/account', 'GET /v1/config']);
    expect(problems).toEqual([]);
  });

  test('takes a person who is not signed in to sign-in from an address that needs an account', async ({
    page,
  }) => {
    await stubApi(page, { signedIn: false });

    for (const address of ['/account', '/delete-account']) {
      await page.goto(address);

      await expect(page.getByRole('heading', { name: t('member.signIn.title') })).toBeVisible();
      await expect(page).toHaveURL('/');
    }
  });

  test('identifies itself as the web platform with its version on both requests', async ({
    page,
  }) => {
    const api = await stubApi(page);
    await page.goto('/');
    await expect(page.getByTestId('home-screen')).toBeVisible();

    expect(api.requests).toHaveLength(2);
    for (const request of api.requests) {
      const headers = request.headers();
      expect(headers['x-client-platform']).toBe('web');
      expect(headers['x-client-version']).toBe(appConfig.expo.version);
      // A browser never sends the session as a header: it is in a cookie scripts cannot read.
      expect(headers).not.toHaveProperty('authorization');
    }
  });

  test('shows a loading state while the start-up requests have not completed', async ({ page }) => {
    const api = await stubApi(page);
    api.neverRespond();

    await page.goto('/');

    await expect(page.getByTestId('loading-screen')).toBeVisible();
    await expect(page.getByText(t('member.loading.label'))).toBeVisible();
    await expect(page.getByTestId('home-screen')).toHaveCount(0);
  });

  test('shows the loading state in the built page itself, before any script runs', async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();

    await page.goto('/');

    // Never a blank page, even on a slow phone that is still downloading the scripts.
    await expect(page.getByText(t('member.loading.label'))).toBeVisible();
    await context.close();
  });

  test('gives up on the requests after the fixed time limit and shows cannot-connect', async ({
    page,
  }) => {
    await page.clock.install();
    const api = await stubApi(page);
    api.neverRespond();
    await page.goto('/');
    await expect(page.getByTestId('loading-screen')).toBeVisible();
    await expect.poll(() => api.requests.length).toBe(2);

    await page.clock.fastForward(9_000);
    await expect(page.getByTestId('loading-screen')).toBeVisible();

    await page.clock.fastForward(1_000);
    await expect(
      page.getByRole('heading', { name: t('member.cannotConnect.title') }),
    ).toBeVisible();
  });

  test('starts normally when the configuration has flags and fields it does not know', async ({
    page,
  }) => {
    const api = await stubApi(page);
    api.respondWithConfig({
      minimumVersions: { android: '1.0.0', ios: '1.0.0', web: '9.0.0' },
      featureFlags: { flagFromTheFuture: true },
      announcement: { title: 'New in this release' },
    });

    await page.goto('/');

    await expect(page.getByRole('heading', { name: t('member.home.title') })).toBeVisible();
  });

  test('sends an address the app does not have to the home screen', async ({ page }) => {
    await stubApi(page);

    await page.goto('/+not-found');

    await expect(page.getByRole('heading', { name: t('member.home.title') })).toBeVisible();
    await expect(page).toHaveURL('/');
  });
});

test.describe('in a browser set to a language the product has no catalogue for', () => {
  test.use({ locale: 'ta-IN' });

  test('shows English wording', async ({ page }) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(message.text());
    });
    await stubApi(page);

    await page.goto('/');

    expect(await page.evaluate(() => navigator.language)).toBe('ta-IN');
    await expect(page.getByRole('heading', { name: t('member.home.title') })).toBeVisible();
    await expect(page.getByText(t('member.home.body'))).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(problems).toEqual([]);
  });
});
