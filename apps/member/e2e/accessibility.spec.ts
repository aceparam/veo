import { AxeBuilder } from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { stubApi } from './support/api';
import { controlsOn, openScreen, screens, showWholeScreen } from './support/screens';
import { t } from './support/wording';

/** Contrast ratio between two CSS colours, as WCAG defines it, worked out in the page. */
function contrastBetween(page: Page, first: string, second: string): Promise<number> {
  return page.evaluate(
    ([a, b]) => {
      const luminance = (colour: string) => {
        const context = document.createElement('canvas').getContext('2d')!;
        context.fillStyle = colour;
        context.fillRect(0, 0, 1, 1);
        const [red, green, blue] = [...context.getImageData(0, 0, 1, 1).data].map((channel) => {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        }) as [number, number, number];
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      };
      const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
        number,
        number,
      ];
      return (lighter + 0.05) / (darker + 0.05);
    },
    [first, second] as const,
  );
}

const outlineOf = (control: Locator) =>
  control.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      style: style.outlineStyle,
      width: parseFloat(style.outlineWidth),
      colour: style.outlineColor,
    };
  });

test.describe('accessibility on web', () => {
  for (const screen of screens) {
    test.describe(`the ${screen.name} state`, () => {
      test.beforeEach(async ({ page }) => {
        await openScreen(page, screen);
      });

      test('passes the automated accessibility check, contrast included', async ({ page }) => {
        // First as the person sees it, with a long screen scrolling.
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        // Then with all of it in view, so the contrast of every text is judged.
        await showWholeScreen(page, screen);
        const results = await new AxeBuilder({ page }).analyze();

        expect(results.violations).toEqual([]);
        // The contrast rule really looked at this screen's text, and found
        // none of it too hard to judge.
        const contrast = results.passes.find((rule) => rule.id === 'color-contrast');
        expect(contrast?.nodes.length).toBeGreaterThanOrEqual(screen.text.length);
        expect(results.incomplete.filter((rule) => rule.id === 'color-contrast')).toEqual([]);
      });

      test('is announced to screen readers when it appears', async ({ page }) => {
        const announcer = page.getByRole('status');

        await expect(announcer).toHaveAttribute('aria-live', 'polite');
        await expect(announcer).toHaveText(screen.announcement);
      });

      test('gives every control a role and a name that says what it does', async ({ page }) => {
        const controls = await controlsOn(page, screen).all();

        for (const control of controls) {
          await expect(control).toHaveAccessibleName(/\S/);
          const role = await control.evaluate(
            (element) =>
              element.getAttribute('role') ??
              { A: 'link', BUTTON: 'button', INPUT: 'textbox' }[element.tagName] ??
              '',
          );
          expect(['button', 'link', 'checkbox', 'textbox']).toContain(role);
        }
        // One heading says what the screen is.
        await expect(
          page.getByTestId(screen.testId).getByRole('heading', { level: 1 }),
        ).toHaveCount(1);
      });

      test('declares its language and lets the person zoom', async ({ page }) => {
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
        expect(viewport).not.toMatch(/user-scalable|maximum-scale/);
      });
    });
  }

  test('a new screen is announced when it replaces another', async ({ page }) => {
    const api = await stubApi(page);
    api.failWithNoNetwork();
    await page.goto('/');
    const announcer = page.getByRole('status');
    await expect(announcer).toHaveText(t('member.cannotConnect.title'));

    api.respondWithConfig();
    await page.getByRole('button', { name: t('member.cannotConnect.retry') }).click();

    await expect(announcer).toHaveText(t('member.home.title'));
  });

  test.describe('using only the keyboard', () => {
    test('every control can be reached with Tab, and nothing else takes focus', async ({
      page,
    }) => {
      const api = await stubApi(page);
      api.failWithNoNetwork();
      await page.goto('/');
      const retry = page.getByRole('button', { name: t('member.cannotConnect.retry') });
      await expect(retry).toBeVisible();
      const controls = page.locator('button, a[href], input, select, textarea, [tabindex="0"]');
      await expect(controls).toHaveCount(1);

      await page.keyboard.press('Tab');

      await expect(retry).toBeFocused();
    });

    test('the focused control is visibly marked', async ({ page }) => {
      const api = await stubApi(page);
      api.failWithNoNetwork();
      await page.goto('/');
      const retry = page.getByRole('button', { name: t('member.cannotConnect.retry') });
      await expect(retry).toBeVisible();
      expect((await outlineOf(retry)).style).toBe('none');
      const before = await retry.screenshot();

      await page.keyboard.press('Tab');
      await expect(retry).toBeFocused();

      // A solid outline, thick enough to see, in a colour that stands out
      // from the page it is drawn on.
      const outline = await outlineOf(retry);
      expect(outline.style).toBe('solid');
      expect(outline.width).toBeGreaterThanOrEqual(2);
      const pageColour = await page
        .getByTestId('cannot-connect-screen')
        .evaluate((element) => getComputedStyle(element).backgroundColor);
      expect(await contrastBetween(page, outline.colour, pageColour)).toBeGreaterThanOrEqual(3);

      // And it is not only in the style sheet: the pixels around the button changed.
      const box = (await retry.boundingBox())!;
      const margin = 8;
      const clip = {
        x: box.x - margin,
        y: box.y - margin,
        width: box.width + 2 * margin,
        height: box.height + 2 * margin,
      };
      await page.keyboard.press('Shift+Tab');
      await expect(retry).not.toBeFocused();
      const unfocused = await page.screenshot({ clip });
      await page.keyboard.press('Tab');
      await expect(retry).toBeFocused();
      const focused = await page.screenshot({ clip });
      expect(focused.equals(unfocused)).toBe(false);
      expect(before.length).toBeGreaterThan(0);
    });

    for (const key of ['Enter', 'Space']) {
      test(`the retry button can be pressed with ${key}`, async ({ page }) => {
        const api = await stubApi(page);
        api.failWithNoNetwork();
        await page.goto('/');
        await expect(
          page.getByRole('button', { name: t('member.cannotConnect.retry') }),
        ).toBeVisible();

        api.respondWithConfig();
        await page.keyboard.press('Tab');
        await page.keyboard.press(key);

        await expect(page.getByRole('heading', { name: t('member.home.title') })).toBeVisible();
      });
    }
  });

  test('the retry button is larger than the 24 by 24 pixel minimum target', async ({ page }) => {
    const api = await stubApi(page);
    api.failWithNoNetwork();
    await page.goto('/');

    const box = await page
      .getByRole('button', { name: t('member.cannotConnect.retry') })
      .boundingBox();

    expect(box!.width).toBeGreaterThanOrEqual(24);
    expect(box!.height).toBeGreaterThanOrEqual(24);
  });
});
