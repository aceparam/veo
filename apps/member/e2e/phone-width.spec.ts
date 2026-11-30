// Task 7.1. Members mostly open the web app on a phone, so every screen has
// to work in a phone browser: nothing cut off, no sideways scrolling, and
// every control usable. The `phone` project runs these, and every other
// browser test, in a window 360 by 740 CSS pixels with a touch screen; the
// desktop project runs the same checks at desktop size.
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import type { ScreenState } from './support/screens';
import { controlsOn, openScreen, screens } from './support/screens';

/** What shows whether anything is wider than the display or cut off. */
function measure(page: Page, screen: ScreenState) {
  return page.evaluate((testId) => {
    const shown = document.querySelector(`[data-testid="${testId}"]`)!;
    const scroller = shown.querySelector('[data-testid="screen-scroll"]')!;
    const texts = [
      ...shown.querySelectorAll<HTMLElement>('[dir="auto"]:not(input):not(textarea)'),
    ].filter((element) => element.closest('[aria-hidden="true"]') === null);
    return {
      width: window.innerWidth,
      pageScrollsSideways:
        document.documentElement.scrollWidth > document.documentElement.clientWidth ||
        document.body.scrollWidth > document.body.clientWidth,
      scrollerScrollsSideways: scroller.scrollWidth > scroller.clientWidth,
      texts: texts.map((element) => {
        const box = element.getBoundingClientRect();
        return {
          text: element.textContent,
          left: box.left,
          right: box.right,
          cutOff:
            element.scrollWidth > element.clientWidth + 1 ||
            element.scrollHeight > element.clientHeight + 1 ||
            getComputedStyle(element).textOverflow === 'ellipsis',
        };
      }),
    };
  }, screen.testId);
}

test.describe('the phone project', () => {
  test('is a phone browser: 360 CSS pixels wide, a touch screen, a phone user agent', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'Describes the phone project only.');
    await page.goto('/');

    const browser = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
      touchPoints: navigator.maxTouchPoints,
      userAgent: navigator.userAgent,
      // The page is laid out at the width of the device, not zoomed out.
      layoutWidth: document.documentElement.clientWidth,
    }));

    expect(browser.width).toBe(360);
    expect(browser.height).toBe(740);
    expect(browser.layoutWidth).toBe(360);
    expect(browser.touchPoints).toBeGreaterThan(0);
    expect(browser.userAgent).toMatch(/Android.*Mobile/);
  });
});

test.describe('every screen fits the width of the display', () => {
  for (const screen of screens) {
    test(`the ${screen.name} state has no sideways scrolling and nothing cut off`, async ({
      page,
    }) => {
      await openScreen(page, screen);

      const measured = await measure(page, screen);

      expect(measured.pageScrollsSideways).toBe(false);
      expect(measured.scrollerScrollsSideways).toBe(false);
      expect(measured.texts.map(({ text }) => text)).toEqual([...screen.text]);
      for (const text of measured.texts) {
        expect(text.left).toBeGreaterThanOrEqual(0);
        expect(text.right).toBeLessThanOrEqual(measured.width);
        expect(text.cutOff).toBe(false);
      }
    });

    test(`every control of the ${screen.name} state can be reached and used`, async ({ page }) => {
      await openScreen(page, screen);
      const width = page.viewportSize()!.width;
      const hasTouch = await page.evaluate(() => navigator.maxTouchPoints > 0);

      for (const control of await controlsOn(page, screen).all()) {
        // It can be brought wholly into view, inside the width of the display.
        await control.scrollIntoViewIfNeeded();
        await expect(control).toBeInViewport({ ratio: 1 });
        const box = (await control.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        // Large enough for a thumb: 48 by 48, twice the 24 the web minimum asks.
        expect(box.width).toBeGreaterThanOrEqual(48);
        expect(box.height).toBeGreaterThanOrEqual(48);
        // And nothing lies over it: a press would reach it. This goes through
        // every check of a real press, without pressing.
        if (hasTouch) await control.tap({ trial: true });
        else await control.click({ trial: true });
      }
    });
  }
});
