import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { stubApi } from './support/api';
import type { ScreenState } from './support/screens';
import { expectScreenShown, screens } from './support/screens';
import { t } from './support/wording';

/**
 * Two ways a person makes text twice as large in a browser:
 *
 * - the browser's text size setting, which doubles the default font size and
 *   leaves everything else alone. Shown here on the smallest phone display in
 *   common use, where there is least room and the content has to scroll;
 * - page zoom at 200 percent, which leaves the page half as many CSS pixels in
 *   each direction. A 1280 by 720 window becomes 640 by 360.
 */
const settings = [
  {
    name: 'text size set to 200 percent on a small phone',
    viewport: { width: 320, height: 568 },
    rootFontSize: '200%',
    scale: 2,
  },
  {
    name: 'page zoom at 200 percent on a laptop',
    viewport: { width: 640, height: 360 },
    rootFontSize: null,
    scale: 1,
  },
] as const;

/** Measurements of the page that show whether anything is cut off, overlapping or out of reach. */
function measure(page: Page, testId: string) {
  return page.evaluate((id) => {
    const screen = document.querySelector(`[data-testid="${id}"]`)!;
    const scroller = screen.querySelector('[data-testid="screen-scroll"]')!;
    // Text only: a field also declares its direction, and is measured as a control.
    const texts = [
      ...screen.querySelectorAll<HTMLElement>('[dir="auto"]:not(input):not(textarea)'),
    ].filter((element) => element.closest('[aria-hidden="true"]') === null);
    return {
      viewportWidth: window.innerWidth,
      pageScrollsSideways:
        document.documentElement.scrollWidth > document.documentElement.clientWidth ||
        document.body.scrollWidth > document.body.clientWidth,
      scrollerScrollsSideways: scroller.scrollWidth > scroller.clientWidth,
      texts: texts.map((element) => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          text: element.textContent,
          fontSize: parseFloat(style.fontSize),
          lineHeight: parseFloat(style.lineHeight),
          left: box.left,
          right: box.right,
          // Top and bottom within the scrolling content, so off-screen text still counts.
          top: box.top + scroller.scrollTop,
          bottom: box.bottom + scroller.scrollTop,
          clipped:
            element.scrollWidth > element.clientWidth + 1 ||
            element.scrollHeight > element.clientHeight + 1 ||
            style.textOverflow === 'ellipsis',
        };
      }),
    };
  }, testId);
}

/**
 * Brings the screen up with the text size already set, as it is for a person
 * who has chosen it in their browser, and waits until it is fully shown.
 */
async function openAt(page: Page, screen: ScreenState, rootFontSize: string | null) {
  if (rootFontSize) {
    await page.addInitScript((size) => {
      const apply = () => (document.documentElement.style.fontSize = size);
      if (document.documentElement) apply();
      document.addEventListener('DOMContentLoaded', apply);
    }, rootFontSize);
  }
  const api = await stubApi(page, { ...screen.stub, signedIn: screen.signedIn });
  screen.arrange?.(api);
  await page.goto(screen.path);
  await screen.steps?.(page, api);
  await expectScreenShown(page, screen);
}

test.describe('text at 200 percent on web', () => {
  test('text follows the browser text size setting', async ({ page }) => {
    await stubApi(page);
    await page.goto('/');
    const body = page.getByText(t('member.home.body'));
    await expect(body).toBeVisible();
    const fontSize = () =>
      body.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    const normal = await fontSize();

    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));

    expect(await fontSize()).toBe(normal * 2);
  });

  for (const setting of settings) {
    for (const screen of screens) {
      test(`the ${screen.name} screen stays readable and operable with ${setting.name}`, async ({
        page,
      }) => {
        await page.setViewportSize(setting.viewport);
        await openAt(page, screen, setting.rootFontSize);

        const measured = await measure(page, screen.testId);

        // No horizontal scrolling.
        expect(measured.pageScrollsSideways).toBe(false);
        expect(measured.scrollerScrollsSideways).toBe(false);

        // All of the text is there, at the larger size, inside the width of the display.
        expect(measured.texts.map(({ text }) => text)).toEqual([...screen.text]);
        for (const text of measured.texts) {
          expect(text.fontSize).toBeGreaterThanOrEqual(18 * setting.scale);
          expect(text.lineHeight).toBeGreaterThanOrEqual(text.fontSize * 1.2);
          expect(text.left).toBeGreaterThanOrEqual(0);
          expect(text.right).toBeLessThanOrEqual(measured.viewportWidth);
          expect(text.clipped).toBe(false);
        }

        // Nothing overlaps: each piece of text ends before the next begins.
        for (let index = 1; index < measured.texts.length; index += 1) {
          expect(measured.texts[index]!.top).toBeGreaterThanOrEqual(
            measured.texts[index - 1]!.bottom,
          );
        }

        // Every piece of text can be brought fully into view: all of it at
        // once, or, when it is taller than the display, from its first line
        // to its last by scrolling.
        const displayHeight = setting.viewport.height;
        for (const text of screen.text) {
          const element = page.getByTestId(screen.testId).getByText(text, { exact: true }).first();
          const edges = await element.evaluate((node) => {
            node.scrollIntoView({ block: 'start' });
            const top = node.getBoundingClientRect().top;
            node.scrollIntoView({ block: 'end' });
            return { top, bottom: node.getBoundingClientRect().bottom };
          });
          expect(edges.top).toBeGreaterThanOrEqual(-1);
          expect(edges.top).toBeLessThan(displayHeight);
          expect(edges.bottom).toBeGreaterThan(0);
          expect(edges.bottom).toBeLessThanOrEqual(displayHeight + 1);
        }

        // And the automated accessibility check still passes at this size.
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      });
    }

    test(`the retry button still works with ${setting.name}`, async ({ page }) => {
      await page.setViewportSize(setting.viewport);
      const api = await stubApi(page);
      api.failWithNoNetwork();
      await page.goto('/');
      if (setting.rootFontSize) {
        await page.evaluate(
          (size) => (document.documentElement.style.fontSize = size),
          setting.rootFontSize,
        );
      }
      const retry = page.getByRole('button', { name: t('member.cannotConnect.retry') });
      await expect(retry).toBeVisible();

      // By mouse or touch: the whole button can be brought into view and pressed.
      await retry.scrollIntoViewIfNeeded();
      await expect(retry).toBeInViewport({ ratio: 1 });
      await retry.click();
      // The configuration and the account, asked for a second time.
      await expect.poll(() => api.requests.length).toBe(4);

      // By keyboard: focusing it brings it into view, and Enter presses it.
      await expect(retry).toBeVisible();
      api.respondWithConfig();
      await page.keyboard.press('Tab');
      await expect(retry).toBeFocused();
      await expect(retry).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: t('member.home.title') })).toBeVisible();
    });
  }
});
