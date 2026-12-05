// The clickable demo of the member app on the Pages preview: the whole sign-in
// experience tapped through as the founder will on a phone, against what
// `pnpm build:demo` wrote, served the way GitHub Pages serves the preview.
// Every call is answered in the page, so nothing may leave it but the demo's
// own files.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { AxeBuilder } from '@axe-core/playwright';
import { createTranslator, en } from '@app/i18n';
import { demoEn } from '@app/i18n/demo';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { watchForProblems } from '../../e2e/support/problems';
import { box, button, enterCode, field, link, press } from '../../e2e/support/screens';
import { DEMO_STORAGE_KEY } from '../fakeApi';
import { DEMO_CODE, DEMO_DOCUMENT_VERSIONS, DEMO_INVITATION_CODE } from '../settings';

const { t } = createTranslator('en', { en: { ...en, ...demoEn } });

/** The site's path prefix the demo was built for, as in playwright.demo.config.mts. */
const siteBasePath =
  (process.env as Record<string, string | undefined>).SITE_BASE_PATH ?? '/preview';

const demoPath = `${siteBasePath}/demo`;
const appPath = `${demoPath}/app`;
const outputDirectory = path.resolve(__dirname, '../../build/demo-pages');
const email = 'asha@example.com';

/** Records every request the page makes that is not for one of the demo's own files. */
function watchRequests(page: Page, baseURL: string | undefined): string[] {
  const elsewhere: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith(`${baseURL}${demoPath}/`) && !url.startsWith('data:')) elsewhere.push(url);
  });
  page.on('requestfailed', (request) => elsewhere.push(`failed: ${request.url()}`));
  return elsewhere;
}

/** The screen is showing under the demo's band, passes axe, and fits the width of the display. */
async function expectDemoScreen(page: Page, testId: string) {
  await expect(page.getByTestId(testId)).toBeVisible();
  await expect(page.getByTestId('demo-banner')).toContainText(t('demo.banner'));
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const scrollsSideways = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(scrollsSideways).toBe(false);
}

async function robotsOf(page: Page): Promise<string[]> {
  return page
    .locator('meta[name="robots"]')
    .evaluateAll((tags) => tags.map((tag) => tag.getAttribute('content') ?? ''));
}

const codeShown = (page: Page) => page.getByTestId('demo-code');

test('the start page explains the demo and starts it from an invitation link, with no script', async ({
  page,
  baseURL,
}) => {
  const elsewhere = watchRequests(page, baseURL);
  const response = await page.goto(`${demoPath}/`);

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('demo.start.title'));
  await expect(page.getByText(t('demo.banner'))).toBeVisible();
  expect(await robotsOf(page)).toEqual(['noindex, nofollow']);
  expect(await page.locator('script').count()).toBe(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await expect(page.getByRole('link', { name: t('demo.start.preview') })).toHaveAttribute(
    'href',
    `${siteBasePath}/`,
  );

  await press(page, link(page, t('demo.start.begin')));

  await expectDemoScreen(page, 'sign-up-screen');
  expect(new URL(page.url()).pathname).toBe(`${appPath}/invitation`);
  expect(elsewhere).toEqual([]);
});

test('the whole journey: sign up, a wrong code, home, account, sign out, sign in again, delete', async ({
  page,
  baseURL,
}) => {
  const problems = watchForProblems(page);
  const elsewhere = watchRequests(page, baseURL);
  await page.goto(`${demoPath}/`);
  await press(page, link(page, t('demo.start.begin')));

  // Sign-up, with the short notice, the three boxes and the documents.
  await expectDemoScreen(page, 'sign-up-screen');
  await expect(page.getByRole('link', { name: t('member.documents.terms') })).toHaveAttribute(
    'href',
    `${baseURL}${siteBasePath}/terms`,
  );
  await field(page, t('member.email.label')).fill(email);
  for (const key of ['age', 'emailUse', 'terms'] as const) await press(page, box(page, key));
  await expect(codeShown(page)).toHaveCount(0);
  await press(page, button(page, t('member.signUp.submit')));

  // No email: the code is on the screen.
  await expectDemoScreen(page, 'code-screen');
  await expect(codeShown(page)).toHaveText(t('demo.code', { code: DEMO_CODE }));
  await expect(codeShown(page)).toHaveText('Demo code: 12345678');

  // A wrong code gets the app's one refusal.
  await enterCode(page, '87654321', t('member.code.submit'));
  await expect(page.getByTestId('code-field-error')).toHaveText(t('member.code.notAccepted'));
  await expectDemoScreen(page, 'code-screen');

  await enterCode(page, DEMO_CODE, t('member.code.submit'));
  await expectDemoScreen(page, 'home-screen');
  await expect(page.getByText(t('member.home.signedInAs', { email }))).toBeVisible();
  await expect(codeShown(page)).toHaveCount(0);

  // The account, with the agreements at the versions the demo served.
  await press(page, link(page, t('member.home.account')));
  await expectDemoScreen(page, 'account-screen');
  expect(new URL(page.url()).pathname).toBe(`${appPath}/account`);
  await expect(page.getByTestId('account-email')).toHaveText(email);
  await expect(page.getByText(DEMO_DOCUMENT_VERSIONS.terms, { exact: false })).toBeVisible();

  // Still signed in after a reload, as with the real service's cookie.
  await page.reload();
  await expectDemoScreen(page, 'account-screen');

  await press(page, button(page, t('member.account.signOut')));
  await expectDemoScreen(page, 'sign-in-screen');

  // An address with no account: as with the real service, no code would come.
  await field(page, t('member.email.label')).fill('nobody@example.com');
  await press(page, button(page, t('member.signIn.submit')));
  await expectDemoScreen(page, 'code-screen');
  await expect(page.getByTestId('demo-no-code')).toHaveText(t('demo.noCode'));
  await enterCode(page, DEMO_CODE, t('member.code.submit'));
  await expect(page.getByTestId('code-field-error')).toHaveText(t('member.code.notAccepted'));
  await press(page, button(page, t('member.code.changeEmail')));

  // Signing in again with the address that signed up.
  await expectDemoScreen(page, 'sign-in-screen');
  await field(page, t('member.email.label')).fill(email);
  await press(page, button(page, t('member.signIn.submit')));
  await expectDemoScreen(page, 'code-screen');
  await expect(codeShown(page)).toHaveText(t('demo.code', { code: DEMO_CODE }));
  await enterCode(page, DEMO_CODE, t('member.code.submit'));
  await expectDemoScreen(page, 'home-screen');

  // Deleting the account, with its own code.
  await press(page, link(page, t('member.home.account')));
  await press(page, link(page, t('member.account.delete')));
  await expectDemoScreen(page, 'delete-account-screen');
  await press(page, button(page, t('member.deleteAccount.sendCode')));
  await expectDemoScreen(page, 'delete-account-code-screen');
  await expect(codeShown(page)).toHaveText(t('demo.code', { code: DEMO_CODE }));
  await enterCode(page, DEMO_CODE, t('member.deleteAccount.code.submit'));
  await expectDemoScreen(page, 'account-deleted-screen');
  await press(page, button(page, t('member.deleteAccount.done.action')));
  await expectDemoScreen(page, 'sign-in-screen');

  // The account is gone: the address no longer gets a code.
  await field(page, t('member.email.label')).fill(email);
  await press(page, button(page, t('member.signIn.submit')));
  await expect(page.getByTestId('demo-no-code')).toBeVisible();

  // Nothing was kept anywhere but this tab's session storage, and no cookie.
  expect(await page.context().cookies()).toEqual([]);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), DEMO_STORAGE_KEY)).toBe(null);
  expect(elsewhere, 'requests that are not the demo’s own files').toEqual([]);
  expect(problems).toEqual([]);
});

test('an invitation that is no longer valid, from the start page', async ({ page, baseURL }) => {
  const elsewhere = watchRequests(page, baseURL);
  await page.goto(`${demoPath}/`);
  await press(page, link(page, t('demo.start.notValid')));

  await expectDemoScreen(page, 'invitation-not-valid-screen');
  await expect(
    page.getByRole('heading', { name: t('member.invitation.notValid.title') }),
  ).toBeVisible();
  await press(page, link(page, t('member.invitation.signIn')));
  await expectDemoScreen(page, 'sign-in-screen');
  expect(new URL(page.url()).pathname).toBe(`${appPath}/`);
  expect(elsewhere).toEqual([]);
});

test('a new tab starts the demo afresh: nothing outlives the tab', async ({ page, context }) => {
  await page.goto(`${appPath}/invitation#${DEMO_INVITATION_CODE}`);
  await field(page, t('member.email.label')).fill(email);
  for (const key of ['age', 'emailUse', 'terms'] as const) await press(page, box(page, key));
  await press(page, button(page, t('member.signUp.submit')));
  await enterCode(page, DEMO_CODE, t('member.code.submit'));
  await expect(page.getByTestId('home-screen')).toBeVisible();

  // Another tab of the same browser has a session storage of its own.
  const another = await context.newPage();
  await another.goto(`${appPath}/`);
  await expect(another.getByTestId('sign-in-screen')).toBeVisible();
});

test('every page of the demo is kept out of search engines and allows no connection', async ({
  page,
}) => {
  const pages = readdirSync(outputDirectory, { recursive: true, encoding: 'utf8' }).filter((file) =>
    file.endsWith('.html'),
  );
  expect(pages.length).toBeGreaterThan(5);
  for (const file of pages) {
    const html = readFileSync(path.join(outputDirectory, file), 'utf8');
    expect(html, file).toContain('<meta name="robots" content="noindex, nofollow"/>');
    const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
    expect(policy, file).toMatch(/^default-src '(none|self)'; /);
    if (file !== 'index.html') {
      expect(policy, file).toContain("connect-src 'none'");
      expect(policy, file).toMatch(/script-src 'self'( 'sha256-[A-Za-z0-9+/=]+')?;/);
    }
    // No script from anywhere else.
    for (const [, source = ''] of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) {
      expect(source.startsWith(`${appPath}/`), `${file}: ${source}`).toBe(true);
    }
  }

  // And in the browser, on a page the app renders.
  await page.goto(`${appPath}/account`);
  expect(await robotsOf(page)).toEqual(['noindex, nofollow']);
});

test('the policy really refuses a connection from the page', async ({ page }) => {
  await page.goto(`${appPath}/`);
  await expect(page.getByTestId('sign-in-screen')).toBeVisible();
  const outcome = await page.evaluate(async () => {
    try {
      await fetch('/anything');
      return 'connected';
    } catch {
      return 'refused';
    }
  });
  expect(outcome).toBe('refused');
});
