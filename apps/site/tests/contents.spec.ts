import { expect, test, type Page } from '@playwright/test';

import { t } from '../src/wording';
import { privacyNoticePath, termsPath } from './support/pages';

// Spec: legal-documents, "Both documents are published and readable on a
// phone". The list of sections is a numbered list with a hanging indent:
// each number stands in the list's indent, beside the first line of its
// entry, and an entry that wraps continues under its own first word, never
// under the number. Checked at desktop and phone widths, at 100 and at 200
// percent text size.

interface Line {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
}

interface Entry {
  readonly text: string;
  /** Each line of the entry's text, top to bottom, in page coordinates. */
  readonly lines: readonly Line[];
  /** Where the item's own content starts; the number is drawn left of it. */
  readonly contentLeft: number;
  /** The strip left of the item where its number is drawn, in page coordinates. */
  readonly markerStrip: { x: number; y: number; width: number; height: number };
}

/** Every entry of the list of sections that holds no list of its own, measured. */
async function entries(page: Page): Promise<Entry[]> {
  return page.evaluate((name) => {
    const nav = [...document.querySelectorAll('nav')].find(
      (element) =>
        document.getElementById(element.getAttribute('aria-labelledby') ?? '')?.textContent ===
        name,
    );
    if (!nav) throw new Error('there is no list of sections');
    return [...nav.querySelectorAll('li')]
      .filter((item) => item.querySelector('ol') === null)
      .map((item) => {
        const link = item.querySelector('a');
        if (!link) throw new Error('an entry has no link');
        const range = document.createRange();
        range.selectNodeContents(link);
        const lines: { top: number; bottom: number; left: number }[] = [];
        for (const rect of range.getClientRects()) {
          if (rect.width === 0 || rect.height === 0) continue;
          const top = rect.top + window.scrollY;
          const same = lines.find((line) => Math.abs(line.top - top) < 2);
          if (same) same.left = Math.min(same.left, rect.left);
          else lines.push({ top, bottom: rect.bottom + window.scrollY, left: rect.left });
        }
        lines.sort((a, b) => a.top - b.top);
        const box = item.getBoundingClientRect();
        const list = item.parentElement as HTMLElement;
        const listLeft = list.getBoundingClientRect().left;
        return {
          text: (link.textContent ?? '').trim(),
          lines,
          contentLeft: box.left + Number.parseFloat(getComputedStyle(item).paddingLeft),
          markerStrip: {
            x: Math.floor(listLeft),
            y: Math.floor(box.top + window.scrollY),
            width: Math.max(1, Math.floor(box.left - listLeft)),
            height: Math.ceil(box.height),
          },
        };
      });
  }, t('site.document.contents'));
}

/**
 * The rows, in page coordinates, where the number of an entry is drawn. The
 * number is a list marker, which no script can measure, so the strip left
 * of the item is photographed and its dark pixels are found. The entry's
 * own text is made transparent first, so only the number is dark there.
 */
async function numberRows(page: Page, entry: Entry): Promise<{ top: number; bottom: number }> {
  const image = await page.screenshot({ fullPage: true, clip: entry.markerStrip });
  const rows = await page.evaluate(async (data) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${data}`;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = picture.width;
    canvas.height = picture.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    context.drawImage(picture, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const dark: number[] = [];
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        const at = (y * canvas.width + x) * 4;
        if ((pixels[at] ?? 255) + (pixels[at + 1] ?? 255) + (pixels[at + 2] ?? 255) < 384) {
          dark.push(y);
          break;
        }
      }
    }
    return dark;
  }, image.toString('base64'));
  if (rows.length === 0) throw new Error(`no number found beside "${entry.text}"`);
  return {
    top: entry.markerStrip.y + Math.min(...rows),
    bottom: entry.markerStrip.y + Math.max(...rows) + 1,
  };
}

const widths = [
  { size: 'desktop', width: 1280 },
  { size: 'phone, 360 pixels', width: 360 },
  { size: 'phone, 320 pixels', width: 320 },
] as const;

const documents = [
  { name: 'terms', path: termsPath },
  { name: 'privacy notice', path: privacyNoticePath },
] as const;

for (const { size, width } of widths) {
  test.describe(`at ${size}`, () => {
    test.use({
      viewport: { width, height: 800 },
      deviceScaleFactor: 1,
      ...(width < 600 ? { isMobile: true, hasTouch: true } : {}),
    });

    for (const { name, path } of documents) {
      for (const textSize of [100, 200] as const) {
        test(`the ${name}'s list of sections hangs each wrapped entry under its text, not its number, at ${String(textSize)} percent text size`, async ({
          page,
        }) => {
          await page.goto(path);
          if (textSize === 200) {
            await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
          }
          // Only the numbers stay dark in the strip beside each entry.
          await page.addStyleTag({
            content:
              'nav.contents a { color: transparent !important; text-decoration: none !important; }',
          });

          const measured = await entries(page);
          expect(measured.length).toBeGreaterThan(5);
          const wrapped = measured.filter((entry) => entry.lines.length > 1);
          // On a phone, at least one heading is long enough to wrap; on a
          // desktop none may, and every entry is still checked below.
          if (width < 600) expect(wrapped.length).toBeGreaterThan(0);

          for (const entry of wrapped) {
            const [first, ...rest] = entry.lines;
            if (!first) throw new Error('an entry has no line');
            // The text starts right of the item's edge; the number is left of it.
            expect(first.left, entry.text).toBeGreaterThanOrEqual(entry.contentLeft - 1);
            for (const line of rest) {
              expect(
                Math.abs(line.left - first.left),
                `${entry.text}: a wrapped line`,
              ).toBeLessThan(1);
            }
          }

          // Each number stands beside the first line of its entry.
          for (const entry of [...wrapped, ...measured.slice(0, 2)]) {
            const first = entry.lines[0];
            if (!first) throw new Error('an entry has no line');
            const number = await numberRows(page, entry);
            expect(number.top, `${entry.text}: its number`).toBeGreaterThanOrEqual(first.top - 2);
            expect(number.bottom, `${entry.text}: its number`).toBeLessThanOrEqual(
              first.bottom + 2,
            );
          }
        });
      }
    }
  });
}
