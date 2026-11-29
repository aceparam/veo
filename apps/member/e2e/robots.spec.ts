import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { stubApi } from './support/api';

const exportDirectory = path.resolve(__dirname, '../dist');

/** Every page in the export, as the address it is served at. */
const pages = readdirSync(exportDirectory, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.html'))
  .map((file) => ({
    file,
    address:
      '/' +
      file
        .split(path.sep)
        .join('/')
        .replace(/(^|\/)index\.html$/, '$1')
        .replace(/\.html$/, ''),
  }));

test.describe('search engines', () => {
  test('the export has pages to check, including the home page', () => {
    expect(pages.map(({ address }) => address)).toContain('/');
  });

  for (const { file, address } of pages) {
    test(`are told not to index or follow ${address}`, async ({ page }) => {
      await stubApi(page);

      const response = await page.goto(address);

      expect(response?.status()).toBe(200);
      const instructions = page.locator('head meta[name="robots"]');
      await expect(instructions).toHaveCount(1);
      const content = (await instructions.getAttribute('content')) ?? '';
      expect(content.split(',').map((part) => part.trim())).toEqual(
        expect.arrayContaining(['noindex', 'nofollow']),
      );
    });

    test(`are told so by ${file} itself, before any script runs`, () => {
      const html = readFileSync(path.join(exportDirectory, file), 'utf8');
      const head = html.slice(0, html.indexOf('</head>'));

      expect(head).toMatch(/<meta name="robots" content="noindex, nofollow"\s*\/?>/);
    });
  }

  test('are given nothing to index at an address the app does not have', async ({ page }) => {
    await stubApi(page);

    const response = await page.goto('/no-such-page/at-all');

    // Either there is no page at all, or it carries the same instruction.
    if (response?.status() !== 404) {
      await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    }
  });
});
