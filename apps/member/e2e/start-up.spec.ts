import { expect, test } from '@playwright/test';

import appConfig from '../app.json' with { type: 'json' };
import { stubApi } from './support/api';
import { t } from './support/wording';

test.describe('start-up on web', () => {
  test('asks the API for its configuration and then shows the home screen', async ({ page }) => {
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
    await expect(page.getByText(t('member.home.body'))).toBeVisible();
    await expect(page).toHaveTitle(t('product.name'));
    expect(api.requests).toHaveLength(1);
    expect(new URL(api.requests[0]!.url()).pathname).toBe('/v1/config');
    // Nothing went wrong on the way, including when React took over the built page.
    expect(problems).toEqual([]);
  });

  test('identifies itself as the web platform with its version', async ({ page }) => {
    const api = await stubApi(page);
    await page.goto('/');
    await expect(page.getByTestId('home-screen')).toBeVisible();

    const headers = api.requests[0]!.headers();
    expect(headers['x-client-platform']).toBe('web');
    expect(headers['x-client-version']).toBe(appConfig.expo.version);
  });

  test('shows a loading state while the configuration request has not completed', async ({
    page,
  }) => {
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

  test('gives up on the request after the fixed time limit and shows cannot-connect', async ({
    page,
  }) => {
    await page.clock.install();
    const api = await stubApi(page);
    api.neverRespond();
    await page.goto('/');
    await expect(page.getByTestId('loading-screen')).toBeVisible();
    await expect.poll(() => api.requests.length).toBe(1);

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
