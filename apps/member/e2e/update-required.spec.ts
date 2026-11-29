// The web build is always the current version, so the update-required screen
// must never appear in it.
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { stubApi } from './support/api';
import { t } from './support/wording';

async function expectNoUpdateRequiredScreen(page: Page) {
  await expect(page.getByTestId('update-required-screen')).toHaveCount(0);
  await expect(page.getByText(t('member.updateRequired.title'))).toHaveCount(0);
  await expect(page.getByText(t('member.updateRequired.body'))).toHaveCount(0);
  await expect(page.getByRole('button', { name: /update/i })).toHaveCount(0);
}

test.describe('update required on web', () => {
  test('shows the home screen even when the configuration reports a newer minimum version', async ({
    page,
  }) => {
    const api = await stubApi(page);
    api.respondWithConfig({
      minimumVersions: { android: '99.0.0', ios: '99.0.0', web: '99.0.0' },
      featureFlags: {},
    });

    await page.goto('/');

    await expect(page.getByRole('heading', { name: t('member.home.title') })).toBeVisible();
    await expectNoUpdateRequiredScreen(page);
  });

  test('does not show it even if the API answers update_required', async ({ page }) => {
    const api = await stubApi(page);
    api.respondWithError(426, 'update_required');

    await page.goto('/');

    // The API never refuses web for its version. If it somehow did, the person
    // gets the cannot-connect screen with retry, not a store button.
    await expect(
      page.getByRole('heading', { name: t('member.cannotConnect.title') }),
    ).toBeVisible();
    await expectNoUpdateRequiredScreen(page);
  });
});
