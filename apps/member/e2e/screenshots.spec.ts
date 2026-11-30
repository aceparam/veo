// Not a test: takes a picture of every screen at phone size, from the same
// stubbed states the tests use, for a person to look at.
//
//   SCREENSHOT_DIR=/some/folder pnpm --filter @app/member test:e2e screenshots --project phone
//
// It is skipped unless SCREENSHOT_DIR is set. The pictures are not kept in
// the repository.
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { openScreen, screens, showWholeScreen } from './support/screens';

const directory = (process.env as Record<string, string | undefined>).SCREENSHOT_DIR;

test.describe('pictures of every screen at phone size', () => {
  test.skip(!directory, 'Set SCREENSHOT_DIR to take the pictures.');
  // 360 by 740 CSS pixels, drawn at twice that so the picture is sharp.
  test.use({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 });

  for (const screen of screens) {
    test(`the ${screen.name} state`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'phone', 'Taken in the phone project only.');
      await openScreen(page, screen);
      // A long screen scrolls on a phone. The picture shows all of it.
      await showWholeScreen(page, screen);
      // Nothing has focus in the picture, and the pointer is out of the way.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

      const name = screen.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      const file = path.join(directory!, `${name}.png`);
      await page.screenshot({ path: file });
      expect(file).toMatch(/\.png$/);
    });
  }
});
