import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import type { StubApi } from './api';
import { t } from './wording';

/** The states of the shell that the web build can be in, and how to get the app into each. */
export const screens = [
  {
    name: 'home',
    testId: 'home-screen',
    arrange: (api: StubApi) => api.respondWithConfig(),
    text: [t('member.home.title'), t('member.home.body')],
    announcement: t('member.home.title'),
  },
  {
    name: 'loading',
    testId: 'loading-screen',
    arrange: (api: StubApi) => api.neverRespond(),
    text: [t('member.loading.label')],
    announcement: t('member.loading.label'),
  },
  {
    name: 'cannot-connect',
    testId: 'cannot-connect-screen',
    arrange: (api: StubApi) => api.failWithNoNetwork(),
    text: [
      t('member.cannotConnect.title'),
      t('member.cannotConnect.body'),
      t('member.cannotConnect.retry'),
    ],
    announcement: t('member.cannotConnect.title'),
  },
] as const;

export type ScreenState = (typeof screens)[number];

/** Waits until the screen is fully shown: its frame and every piece of its text. */
export async function expectScreenShown(page: Page, screen: ScreenState) {
  const shown = page.getByTestId(screen.testId);
  await expect(shown).toBeVisible();
  for (const text of screen.text) {
    await expect(shown.getByText(text, { exact: true })).toBeVisible();
  }
}
