import { expect, test, type Page } from '@playwright/test';

import { t } from '../src/wording';
import { basePath } from '../playwright.preview.config';

// Spec: public-site, "Served under a path prefix" and "Preview builds are not
// indexable". These run against the static export, served as plain files.

const landingUrl = `${basePath}/`;
const unknownUrl = `${basePath}/a-page-that-does-not-exist`;

async function robotsInstructions(page: Page): Promise<string[]> {
  return page
    .locator('meta[name="robots"]')
    .evaluateAll((tags) => tags.map((tag) => tag.getAttribute('content') ?? ''));
}

test('the landing page loads under the path prefix with every asset', async ({ page, baseURL }) => {
  const failures: string[] = [];
  const otherHosts: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
  });
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith(`${baseURL}${basePath}/`) && !url.startsWith('data:')) otherHosts.push(url);
  });

  const response = await page.goto(landingUrl);
  await page.waitForLoadState('networkidle');

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('site.landing.heading'));
  await expect(page.getByText(t('site.landing.description'))).toBeVisible();
  expect(failures, 'requests that failed').toEqual([]);
  expect(otherHosts, 'requests outside the path prefix').toEqual([]);
});

test('the styles are applied, so the stylesheet was found under the prefix', async ({ page }) => {
  await page.goto(landingUrl);

  const stylesheets = await page.locator('link[rel="stylesheet"]').count();
  expect(stylesheets).toBeGreaterThan(0);
  const loaded = await page.evaluate(() =>
    [...document.styleSheets].every((sheet) => sheet.cssRules.length > 0),
  );
  expect(loaded).toBe(true);
});

test('the landing page of a preview tells search engines not to index it', async ({ page }) => {
  await page.goto(landingUrl);

  expect(await robotsInstructions(page)).toEqual(['noindex, nofollow']);
});

test('an unknown address gives the not-found page, whose link returns to the landing page', async ({
  page,
}) => {
  const response = await page.goto(unknownUrl);

  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('site.notFound.heading'));
  for (const instruction of await robotsInstructions(page)) {
    expect(instruction).toContain('noindex');
  }

  await page.getByRole('link', { name: t('site.notFound.homeLink') }).click();

  await expect(page).toHaveURL(new RegExp(`${basePath}/?$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('site.landing.heading'));
});

test('the landing page is readable with scripts disabled', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();

  await page.goto(landingUrl);

  await expect(page.getByText(t('site.landing.description'))).toBeVisible();
  await context.close();
});

// Spec: legal-documents, "The documents stay out of search engines during the
// pilot": the public preview shows both documents as drafts.
for (const [name, path] of [
  ['terms', '/terms'],
  ['privacy notice', '/privacy'],
] as const) {
  test(`the page of the ${name} loads under the path prefix as a draft that no search engine may index`, async ({
    page,
    baseURL,
  }) => {
    const failures: string[] = [];
    const otherHosts: string[] = [];
    page.on('response', (response) => {
      if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
    });
    page.on('request', (request) => {
      const url = request.url();
      if (!url.startsWith(`${baseURL}${basePath}/`) && !url.startsWith('data:'))
        otherHosts.push(url);
    });

    const response = await page.goto(`${basePath}${path}`);
    await page.waitForLoadState('networkidle');

    expect(response?.status()).toBe(200);
    await expect(page.getByTestId('draft-statement')).toBeVisible();
    await expect(page.getByTestId('draft-statement')).toContainText(t('site.document.draft.title'));
    await expect(page.getByTestId('document-version')).toHaveCount(0);
    expect(await robotsInstructions(page)).toEqual(['noindex, nofollow']);
    expect(failures, 'requests that failed').toEqual([]);
    expect(otherHosts, 'requests outside the path prefix').toEqual([]);

    // The link home stays under the prefix.
    await page.getByRole('link', { name: t('site.document.homeLink') }).click();
    await expect(page).toHaveURL(new RegExp(`${basePath}/?$`));
  });
}

test('the landing page links to both documents under the path prefix', async ({ page }) => {
  await page.goto(landingUrl);
  await expect(page.getByRole('link', { name: t('site.landing.documents.terms') })).toHaveAttribute(
    'href',
    `${basePath}/terms`,
  );
  await expect(
    page.getByRole('link', { name: t('site.landing.documents.privacyNotice') }),
  ).toHaveAttribute('href', `${basePath}/privacy`);
});
