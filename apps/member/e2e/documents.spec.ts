// Task 4.4 of add-terms-and-privacy-notice, in a real browser at desktop and
// phone size. Scenarios from specs/legal-documents: "Opened from sign-up on
// a phone", "A document cannot be opened", "A member after joining", "A
// person who is not signed in" and "Documents not configured".
//
// The documents are pages of the public site, at the addresses the API
// serves. Here they are answered by the test, at the made-up addresses the
// stubbed API gives; the app itself never carries their text.
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { currentDocuments, invitationCode, stubApi, supportedConfig } from './support/api';
import { box, field, link, press } from './support/screens';
import { t } from './support/wording';

const address = 'asha@example.com';

/** Answers the two document addresses with a page of their own, or not at all. */
async function serveDocuments(context: BrowserContext, { reachable }: { reachable: boolean }) {
  const asked: string[] = [];
  await context.route('https://documents.example.com/**', async (route) => {
    asked.push(route.request().url());
    if (!reachable) return route.abort('internetdisconnected');
    return route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html lang="en"><title>A document</title><h1>A document</h1></html>',
    });
  });
  return asked;
}

/** What the page has put in the browser's storage. */
const storedBy = (page: Page) =>
  page.evaluate(() => ({
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
    cookie: document.cookie,
  }));

const nothingStored = { local: [], session: [], cookie: '' };

test.describe('the sign-up screen', () => {
  test.beforeEach(async ({ page }) => {
    await stubApi(page, { signedIn: false });
    await page.goto(`/invitation#${invitationCode}`);
    await expect(page.getByTestId('sign-up-screen')).toBeVisible();
  });

  for (const [label, document] of [
    ['member.documents.terms', currentDocuments.terms],
    ['member.documents.privacyNotice', currentDocuments.privacyNotice],
  ] as const) {
    test(`opens ${document.url} in a new tab, and what was typed and ticked is still there on return, with nothing stored`, async ({
      page,
      context,
    }) => {
      const asked = await serveDocuments(context, { reachable: true });
      await field(page, t('member.email.label')).fill(address);
      await press(page, box(page, 'age'));
      await press(page, box(page, 'terms'));

      const [opened] = await Promise.all([
        context.waitForEvent('page'),
        press(page, link(page, t(label))),
      ]);
      await opened.waitForLoadState();
      expect(opened.url()).toBe(document.url);
      await expect(opened.getByRole('heading', { name: 'A document' })).toBeVisible();
      expect(asked).toEqual([document.url]);
      // The new tab cannot reach back into the form.
      expect(await opened.evaluate(() => window.opener === null)).toBe(true);

      await opened.close();
      await page.bringToFront();

      // The same screen, as it was left: nothing was reloaded or lost.
      expect(page.url()).toMatch(/\/invitation/);
      await expect(page.getByTestId('sign-up-screen')).toBeVisible();
      await expect(field(page, t('member.email.label'))).toHaveValue(address);
      await expect(box(page, 'age')).toBeChecked();
      await expect(box(page, 'emailUse')).not.toBeChecked();
      await expect(box(page, 'terms')).toBeChecked();
      expect(await storedBy(page)).toEqual(nothingStored);
    });
  }

  test('says what to do when a document does not open, and keeps the form as it was', async ({
    page,
    context,
  }) => {
    await serveDocuments(context, { reachable: false });
    const advice = page.getByTestId('documents-cannot-open');
    await expect(advice).toHaveText(
      t('member.documents.cannotOpen', { contactAddress: 'help@example.com' }),
    );
    await field(page, t('member.email.label')).fill(address);
    await press(page, box(page, 'emailUse'));

    const [opened] = await Promise.all([
      context.waitForEvent('page'),
      press(page, link(page, t('member.documents.terms'))),
    ]);
    // The browser shows that the page could not be loaded.
    await opened.waitForLoadState().catch(() => undefined);
    await opened.close();
    await page.bringToFront();

    await expect(page.getByTestId('sign-up-screen')).toBeVisible();
    await expect(advice).toBeVisible();
    await expect(field(page, t('member.email.label'))).toHaveValue(address);
    await expect(box(page, 'emailUse')).toBeChecked();
    expect(await storedBy(page)).toEqual(nothingStored);
  });
});

for (const [screen, testId, signedIn, path] of [
  ['sign-in', 'sign-in-screen', false, '/'],
  ['account', 'account-screen', true, '/account'],
] as const) {
  test.describe(`the ${screen} screen`, () => {
    test('links to both documents at the addresses the API served, each opening in a new tab', async ({
      page,
      context,
    }) => {
      const served = {
        ...currentDocuments,
        terms: { version: '2027-01-terms', url: 'https://documents.example.com/terms-2027' },
      };
      const api = await stubApi(page, { signedIn });
      api.respondWithConfig({ ...supportedConfig, documents: served });
      const asked = await serveDocuments(context, { reachable: true });
      await page.goto(path);
      await expect(page.getByTestId(testId)).toBeVisible();

      for (const [label, document] of [
        ['member.documents.terms', served.terms],
        ['member.documents.privacyNotice', served.privacyNotice],
      ] as const) {
        await expect(link(page, t(label))).toHaveAttribute('href', document.url);
        await expect(link(page, t(label))).toHaveAttribute('target', '_blank');
        await expect(link(page, t(label))).toHaveAttribute('rel', /noopener/);
      }
      const [opened] = await Promise.all([
        context.waitForEvent('page'),
        press(page, link(page, t('member.documents.terms'))),
      ]);
      await opened.waitForLoadState();
      expect(asked).toEqual([served.terms.url]);
      await opened.close();
      await expect(page.getByTestId(testId)).toBeVisible();
      expect(await storedBy(page)).toEqual(nothingStored);
    });

    test('shows neither link when the service serves no documents', async ({ page }) => {
      const api = await stubApi(page, { signedIn });
      const { documents: _none, ...withoutDocuments } = supportedConfig;
      api.respondWithConfig(withoutDocuments);
      await page.goto(path);
      await expect(page.getByTestId(testId)).toBeVisible();

      await expect(link(page, t('member.documents.terms'))).toHaveCount(0);
      await expect(link(page, t('member.documents.privacyNotice'))).toHaveCount(0);
    });
  });
}
