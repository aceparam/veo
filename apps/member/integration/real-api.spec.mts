import { createTranslator } from '@app/i18n';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import type { RunningApi } from '../scripts/lib/real-api-stack.mts';
import {
  REAL_API_BASE_URL,
  REAL_WEB_ORIGIN,
  startRealApi,
} from '../scripts/lib/real-api-stack.mts';

// Task 8.1: the web export in a browser against the real API process and the
// real Postgres. Nothing is stubbed, so this is also the only test in which a
// browser sends the API its real cross-origin preflight for the client
// identification headers.
//
// Specs: member-app-shell "Start-up" and "Service unreachable"; api-platform
// "Browser access limited to known origins".

/** The English wording, which is what a browser set to English is shown. */
const { t } = createTranslator('en');

interface LoggedRequest {
  readonly event?: string;
  readonly method?: string;
  readonly route?: string;
  readonly status?: number;
}

/** The request lines the API has logged so far. */
function loggedRequests(api: RunningApi): LoggedRequest[] {
  return api
    .output()
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as LoggedRequest)
    .filter((entry) => entry.event === 'request');
}

async function expectHomeScreen(page: Page) {
  await expect(page.getByRole('heading', { level: 1, name: t('member.home.title') })).toBeVisible();
  await expect(page.getByText(t('member.home.body'))).toBeVisible();
  await expect(page.getByTestId('cannot-connect-screen')).toHaveCount(0);
}

async function expectCannotConnectScreen(page: Page) {
  await expect(
    page.getByRole('heading', { level: 1, name: t('member.cannotConnect.title') }),
  ).toBeVisible();
  await expect(page.getByText(t('member.cannotConnect.body'))).toBeVisible();
  await expect(page.getByRole('button', { name: t('member.cannotConnect.retry') })).toBeVisible();
  await expect(page.getByTestId('home-screen')).toHaveCount(0);
}

test.describe('the web app against the real API', () => {
  let api: RunningApi | undefined;

  test.afterEach(async () => {
    await api?.stop();
    api = undefined;
  });

  test('reaches the home screen through the real API, which is reading the real database', async ({
    page,
    request,
  }) => {
    api = await startRealApi();
    // The service is really connected to Postgres, not merely running.
    const ready = await request.get(`${REAL_API_BASE_URL}/v1/health/ready`);
    expect(ready.status()).toBe(200);

    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(message.text());
    });
    const configuration = page.waitForResponse(`${REAL_API_BASE_URL}/v1/config`);

    await page.goto('/');

    await expectHomeScreen(page);
    const response = await configuration;
    expect(response.status()).toBe(200);
    // The API let this origin, and only this origin, read the answer.
    expect(response.headers()['access-control-allow-origin']).toBe(REAL_WEB_ORIGIN);
    expect(problems).toEqual([]);

    // The browser asked permission to send the identification headers before
    // it sent them, and the API granted it: the real preflight. (The log
    // names a preflight's route "unmatched", since no route answers OPTIONS.)
    const requests = loggedRequests(api);
    expect(requests).toContainEqual(expect.objectContaining({ method: 'OPTIONS', status: 204 }));
    expect(requests).toContainEqual(
      expect.objectContaining({ method: 'GET', route: '/v1/config', status: 200 }),
    );
  });

  test('shows cannot-connect when the API is stopped, and retry reaches the home screen once it is back', async ({
    page,
  }) => {
    api = await startRealApi();
    await page.goto('/');
    await expectHomeScreen(page);

    await api.stop();
    api = undefined;
    await page.reload();
    await expectCannotConnectScreen(page);

    api = await startRealApi();
    await page.getByRole('button', { name: t('member.cannotConnect.retry') }).click();
    await expectHomeScreen(page);
    expect(loggedRequests(api)).toContainEqual(
      expect.objectContaining({ method: 'GET', route: '/v1/config', status: 200 }),
    );
  });

  test('a page on an origin the API was not told about cannot read its answers', async ({
    page,
  }) => {
    api = await startRealApi();
    // The same export, reached by another name for this machine: a different origin.
    await page.goto(REAL_WEB_ORIGIN.replace('localhost', '127.0.0.1'));

    await expectCannotConnectScreen(page);
  });
});
