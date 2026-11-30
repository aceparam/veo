// The watch for problems that the journeys and the start-up tests rely on:
// that it does see an error on the console, and that the one sentence it
// leaves out is left out in WebKit only, and only word for word.
import { expect, test } from '@playwright/test';

import { stubApi } from './support/api';
import { watchForProblems, WEBKIT_VIEWPORT_NOTICE } from './support/problems';
import { t } from './support/wording';

async function openHome(page: Parameters<typeof stubApi>[0]) {
  await stubApi(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: t('member.home.title') })).toBeVisible();
}

/** Writes errors to the page's console and waits until the test has been told of them. */
async function say(page: Parameters<typeof stubApi>[0], lines: readonly string[]) {
  const last = page.waitForEvent('console', (message) => message.text() === 'the last line');
  await page.evaluate((texts) => {
    for (const text of texts) console.error(text);
    console.error('the last line');
  }, lines);
  await last;
}

test.describe('watching a page for problems', () => {
  test('finds nothing on a page that loads as it should', async ({ page }) => {
    const problems = watchForProblems(page);
    await openHome(page);
    expect(problems).toEqual([]);
  });

  test('keeps every error written to the console, and an error nothing caught', async ({
    page,
  }) => {
    const problems = watchForProblems(page);
    await openHome(page);

    const thrown = page.waitForEvent('pageerror');
    await page.evaluate(() => {
      setTimeout(() => {
        throw new Error('nothing caught this');
      }, 0);
    });
    await thrown;
    await say(page, ['something went wrong']);

    expect(problems).toEqual(['nothing caught this', 'something went wrong', 'the last line']);
  });

  test('leaves out what WebKit says about the viewport setting, in WebKit only', async ({
    page,
  }, testInfo) => {
    const problems = watchForProblems(page);
    await openHome(page);
    await say(page, [WEBKIT_VIEWPORT_NOTICE]);

    expect(problems).toEqual(
      testInfo.project.name === 'webkit-iphone'
        ? ['the last line']
        : [WEBKIT_VIEWPORT_NOTICE, 'the last line'],
    );
  });

  test('leaves out that sentence and nothing like it, in any browser', async ({ page }) => {
    const nearly = [
      `${WEBKIT_VIEWPORT_NOTICE} And something else.`,
      WEBKIT_VIEWPORT_NOTICE.replace('interactive-widget', 'user-scalable'),
      WEBKIT_VIEWPORT_NOTICE.toLowerCase(),
      'Viewport argument key "interactive-widget" not recognized',
    ];
    const problems = watchForProblems(page);
    await openHome(page);
    await say(page, nearly);

    expect(problems).toEqual([...nearly, 'the last line']);
  });

  test('leaves out the browser’s own lines about refused requests only when asked to', async ({
    page,
  }) => {
    const line = 'Failed to load resource: the server responded with a status of 401 ()';
    const strict = watchForProblems(page);
    await openHome(page);
    await say(page, [line]);
    expect(strict).toEqual([line, 'the last line']);
  });
});
