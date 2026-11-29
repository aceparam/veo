import { expect, test } from '@playwright/test';

import { t } from '../src/wording';
import { landingPath, unknownPath } from './support/pages';

// Spec: public-site, "Unknown pages".

for (const path of [unknownPath, '/several/levels/deep', '/admin']) {
  test(`${path} answers 404 with a link to the landing page`, async ({ page }) => {
    const response = await page.goto(path);

    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('site.notFound.heading'));
    await expect(page.getByText(t('site.notFound.body'))).toBeVisible();
    await expect(page).toHaveTitle(t('site.notFound.title'));

    const homeLink = page.getByRole('link', { name: t('site.notFound.homeLink') });
    await expect(homeLink).toHaveAttribute('href', landingPath);

    await homeLink.click();
    await expect(page).toHaveURL(landingPath);
    await expect(page.getByText(t('site.landing.description'))).toBeVisible();
  });
}

test.describe('scripts disabled in the browser', () => {
  test.use({ javaScriptEnabled: false });

  test('the link back still works', async ({ page }) => {
    const response = await page.goto(unknownPath);
    expect(response?.status()).toBe(404);

    await page.getByRole('link', { name: t('site.notFound.homeLink') }).click();
    await expect(page).toHaveURL(landingPath);
    await expect(page.getByText(t('site.landing.description'))).toBeVisible();
  });
});
