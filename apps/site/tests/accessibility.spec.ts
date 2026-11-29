import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { locale, t } from '../src/wording';
import { contrastRatio } from './support/contrast';
import { landingPath, pages, unknownPath } from './support/pages';

// Spec: public-site, "Accessibility" (WCAG 2.2 level AA).

const wcag22aa = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

const interactive =
  'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

/** Colour and background of every element that directly contains text. */
async function textColours(page: Page) {
  return page.evaluate(() => {
    const transparent = 'rgba(0, 0, 0, 0)';
    const backgroundOf = (element: Element | null): string => {
      for (let current = element; current; current = current.parentElement) {
        const colour = getComputedStyle(current).backgroundColor;
        if (colour !== transparent) return colour;
      }
      return 'rgb(255, 255, 255)';
    };

    return [...document.body.querySelectorAll('*')]
      .filter((element) =>
        [...element.childNodes].some(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        ),
      )
      .filter((element) => !['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(element.tagName))
      .map((element) => ({
        text: element.textContent?.trim().slice(0, 40) ?? '',
        colour: getComputedStyle(element).color,
        background: backgroundOf(element),
      }));
  });
}

/** The rendered font size, in CSS pixels, of each matched element. */
async function fontSizes(text: Locator): Promise<number[]> {
  return text.evaluateAll((elements) =>
    elements.map((element) => Number.parseFloat(getComputedStyle(element).fontSize)),
  );
}

for (const { name, path } of pages) {
  test.describe(name, () => {
    test('the automated accessibility check reports no violations', async ({ page }, testInfo) => {
      await page.goto(path);

      const results = await new AxeBuilder({ page }).withTags(wcag22aa).analyze();

      await testInfo.attach('axe-results.json', {
        body: JSON.stringify(results, null, 2),
        contentType: 'application/json',
      });
      expect(results.violations).toEqual([]);
      // The check did look at the page.
      expect(results.passes.length).toBeGreaterThan(0);
    });

    test('declares the language its wording is written in', async ({ page }) => {
      await page.goto(path);

      await expect(page.locator('html')).toHaveAttribute('lang', locale);
    });

    test('has one top-level heading and no skipped heading levels', async ({ page }) => {
      await page.goto(path);

      const levels = await page
        .locator('h1, h2, h3, h4, h5, h6')
        .evaluateAll((headings) => headings.map((heading) => Number(heading.tagName.slice(1))));

      expect(levels.filter((level) => level === 1)).toHaveLength(1);
      expect(levels[0]).toBe(1);
      levels.forEach((level, index) => {
        if (index > 0) expect(level - (levels[index - 1] ?? 0)).toBeLessThanOrEqual(1);
      });
      await expect(page.getByRole('main')).toHaveCount(1);
    });

    test('all text has a contrast of at least 4.5 to 1', async ({ page }) => {
      await page.goto(path);

      const colours = await textColours(page);

      expect(colours.length).toBeGreaterThan(0);
      for (const { text, colour, background } of colours) {
        expect(contrastRatio(colour, background), `"${text}"`).toBeGreaterThanOrEqual(4.5);
      }
    });

    test('every control is reached with the keyboard and shows where focus is', async ({
      page,
    }) => {
      await page.goto(path);
      const controls = page.locator(interactive);
      const count = await controls.count();

      // The landing page has no controls yet, so there this loop does not
      // run. It starts checking as soon as a link or button is added.
      for (let index = 0; index < count; index += 1) {
        await page.keyboard.press('Tab');
        const control = controls.nth(index);
        await expect(control).toBeFocused();

        const focus = await control.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            matchesFocusVisible: element.matches(':focus-visible'),
            outlineStyle: style.outlineStyle,
            outlineWidth: Number.parseFloat(style.outlineWidth),
            outlineColour: style.outlineColor,
            pageBackground: getComputedStyle(document.body).backgroundColor,
          };
        });
        expect(focus.matchesFocusVisible).toBe(true);
        expect(focus.outlineStyle).toBe('solid');
        expect(focus.outlineWidth).toBeGreaterThanOrEqual(2);
        expect(contrastRatio(focus.outlineColour, focus.pageBackground)).toBeGreaterThanOrEqual(3);
      }

      // One more Tab leaves the page's controls: focus is not trapped.
      await page.keyboard.press('Tab');
      await expect(page.locator(`:is(${interactive}):focus`)).toHaveCount(0);
    });

    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 360, height: 740 },
      { width: 320, height: 568 },
    ]) {
      test(`is readable at 200 percent text size, ${viewport.width} wide`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.goto(path);

        const text = page.locator('h1, p, a');
        const before = await fontSizes(text);

        // A browser's text-size setting changes the size that 100% and 1rem
        // stand for. Doubling the root font size does the same thing.
        await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

        const after = await fontSizes(text);
        expect(before.length).toBeGreaterThan(0);
        // Every piece of text really is twice as large: nothing is fixed in px.
        after.forEach((size, index) => expect(size).toBeCloseTo((before[index] ?? 0) * 2, 1));

        // No horizontal scrolling, and no text cut off or pushed off-screen.
        const layout = await page.evaluate(() => ({
          pageWidth: document.documentElement.scrollWidth,
          viewportWidth: document.documentElement.clientWidth,
        }));
        expect(layout.pageWidth).toBeLessThanOrEqual(layout.viewportWidth);

        const boxes = await text.evaluateAll((elements) =>
          elements.map((element) => {
            const box = element.getBoundingClientRect();
            return {
              text: element.textContent?.trim().slice(0, 40) ?? '',
              left: box.left,
              right: box.right,
              // Inline elements report no width of their own to clip.
              clipped: element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1,
            };
          }),
        );
        for (const box of boxes) {
          expect(box.left, `"${box.text}" left edge`).toBeGreaterThanOrEqual(0);
          expect(box.right, `"${box.text}" right edge`).toBeLessThanOrEqual(viewport.width);
          expect(box.clipped, `"${box.text}" clipped`).toBe(false);
        }
        for (const element of await text.all()) {
          await expect(element).toBeVisible();
        }
      });
    }
  });
}

test('the link on the not-found page works from the keyboard alone', async ({ page }) => {
  await page.goto(unknownPath);

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: t('site.notFound.homeLink') })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(landingPath);
  await expect(page.getByText(t('site.landing.description'))).toBeVisible();
});
