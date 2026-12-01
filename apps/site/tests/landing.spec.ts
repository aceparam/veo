import { expect, test } from '@playwright/test';

import { t } from '../src/wording';
import { landingPath } from './support/pages';

// Spec: public-site, "Landing page".

test.describe('first visit', () => {
  test('shows what the product is and who it is for, without asking to sign in', async ({
    page,
  }) => {
    const response = await page.goto(landingPath);

    expect(response?.status()).toBe(200);
    // Not redirected to a sign-in page.
    expect(new URL(page.url()).pathname).toBe(landingPath);

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('site.landing.heading'));
    await expect(page.getByText(t('site.landing.description'))).toBeVisible();
    await expect(page.getByText(t('site.landing.audience'))).toBeVisible();
    await expect(page.getByText(t('site.landing.status'))).toBeVisible();

    await expect(page).toHaveTitle(t('site.landing.title'));
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      t('site.landing.metaDescription'),
    );

    // Nothing on the page asks for credentials or any other input.
    await expect(page.locator('form, input, textarea, select')).toHaveCount(0);
  });

  test('does not say that members are verified: nobody is checked during the pilot', async ({
    page,
  }) => {
    await page.goto(landingPath);

    await expect(page.locator('main')).not.toContainText(/verif/i);
    await expect(page.locator('meta[name="description"]')).not.toHaveAttribute('content', /verif/i);
  });

  // The legal review of the drafted text, 2026-11-30: nothing can be posted
  // yet, so the page does not say that the product "is a community"; and it
  // says what is exited, because "voluntary exit" alone can be misread.
  test('says what is being built and for whom, without claiming that it exists already', async ({
    page,
  }) => {
    await page.goto(landingPath);

    const sentence =
      /is being built as a community for people who took early retirement or a voluntary exit from an employer, starting in India\.$/;
    await expect(page.getByText(sentence)).toBeVisible();
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', sentence);
    await expect(page.locator('main')).not.toContainText(/ is a community\b/);
    await expect(page.locator('meta[name="description"]')).not.toHaveAttribute(
      'content',
      / is a community\b/,
    );
  });

  test('is rendered at build time, not per request', async ({ request }) => {
    const response = await request.get(landingPath);

    expect(response.status()).toBe(200);
    // Set by the server only for a page it prerendered during the build.
    expect(response.headers()['x-nextjs-prerender']).toContain('1');
  });
});

test.describe('scripts unavailable', () => {
  test.describe('scripts disabled in the browser', () => {
    test.use({ javaScriptEnabled: false });

    test('the description is still visible', async ({ page }) => {
      await page.goto(landingPath);

      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('site.landing.heading'));
      await expect(page.getByText(t('site.landing.description'))).toBeVisible();
      await expect(page.getByText(t('site.landing.audience'))).toBeVisible();
    });
  });

  test('the description is visible before any script has loaded', async ({ page }) => {
    let blockedScripts = 0;
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() === 'script') {
        blockedScripts += 1;
        await route.abort();
      } else {
        await route.continue();
      }
    });

    await page.goto(landingPath, { waitUntil: 'commit' });

    await expect(page.getByText(t('site.landing.description'))).toBeVisible();
    await expect(page.getByText(t('site.landing.audience'))).toBeVisible();
    // The page does load scripts, so this proves they were held back.
    expect(blockedScripts).toBeGreaterThan(0);
  });
});
