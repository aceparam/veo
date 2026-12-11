import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { indexable, notIndexable, publicContent } from '../src/indexing';
import { landingPath, privacyNoticePath, termsPath, unknownPath } from './support/pages';

// Spec: public-site, "Indexing limited to public pages".

/**
 * The routes that are meant to be public content. A page is indexable only if
 * it is built with `publicContent` AND its route is listed here, so opening a
 * page to search engines is a deliberate change in two places.
 */
const publicRoutes: readonly string[] = [landingPath];

/** Every `robots` instruction in the page. A framework may add its own. */
async function robotsInstructions(page: Page): Promise<string[]> {
  return page
    .locator('meta[name="robots"]')
    .evaluateAll((tags) => tags.map((tag) => tag.getAttribute('content') ?? ''));
}

/** The routes in the production build, from the manifest `next build` writes. */
function builtRoutes(): string[] {
  const manifestPath = path.join(import.meta.dirname, '../.next/app-path-routes-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, string>;
  return Object.values(manifest);
}

test('the landing page permits indexing', async ({ page }) => {
  const response = await page.goto(landingPath);

  expect(response?.headers()['x-robots-tag']).toBeUndefined();
  expect(await robotsInstructions(page)).toEqual(['index, follow']);
});

test('a route that is not marked as public content tells search engines not to index it', async ({
  page,
}) => {
  // The not-found page is the one page in the site that is not marked.
  await page.goto(unknownPath);

  const instructions = await robotsInstructions(page);
  // The framework adds a bare "noindex" to every 404 response by itself. The
  // instruction with "nofollow" can only come from the root layout's default,
  // which is what every unmarked route receives.
  expect(instructions).toContain('noindex, nofollow');
  for (const instruction of instructions) {
    expect(instruction).toContain('noindex');
  }
});

// Spec: legal-documents, "The documents stay out of search engines during the pilot".
test('the terms and the privacy notice tell search engines not to index them, and only the landing page is public', async ({
  page,
}) => {
  expect(publicRoutes).toEqual([landingPath]);
  for (const path of [termsPath, privacyNoticePath]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    expect(await robotsInstructions(page), path).toEqual(['noindex, nofollow']);
    expect(builtRoutes(), path).toContain(path);
  }
});

test('every route in the build is indexable only if it is listed as public', async ({ page }) => {
  const routes = builtRoutes();
  expect(routes).toContain(landingPath);

  for (const route of routes) {
    // A route with a parameter has no single address to request. When the
    // first one is added, give this test an example address for it.
    expect(route, 'route with a parameter: add an example address').not.toMatch(/\[/);

    const response = await page.goto(route);
    const status = response?.status() ?? 0;

    if (route.startsWith('/_')) {
      // The framework's own not-found and error routes. They are never
      // served as pages: asking for them by name gives an error status,
      // which search engines do not index.
      expect(status, `${route} status`).toBeGreaterThanOrEqual(400);
      continue;
    }

    expect(status, `${route} status`).toBe(200);
    if (/\.[a-z0-9]+$/.test(route)) {
      // A file the framework serves from a route, such as the icon: not a
      // page, so it carries no instruction of its own. The deployment's web
      // server sends `X-Robots-Tag` with every answer, files included.
      expect(response?.headers()['content-type'], `${route} is not a page`).not.toMatch(/html/);
      continue;
    }
    const instructions = await robotsInstructions(page);
    if (publicRoutes.includes(route)) {
      expect(instructions, `${route} is listed as public`).toEqual(['index, follow']);
    } else {
      expect(instructions, `${route} is not listed as public`).toEqual(['noindex, nofollow']);
    }
  }
});

test.describe('the marking mechanism', () => {
  test('the default applied to every route forbids indexing', () => {
    expect(notIndexable).toEqual({ index: false, follow: false });
  });

  test('publicContent marks a page as indexable and keeps its other metadata', () => {
    expect(publicContent({ title: 'A title', description: 'A description' })).toEqual({
      title: 'A title',
      description: 'A description',
      robots: indexable,
    });
    expect(indexable).toEqual({ index: true, follow: true });
  });

  test('publicContent cannot be handed a robots value that forbids or loosens indexing', () => {
    // @ts-expect-error robots is not accepted: publicContent alone decides it.
    const metadata = publicContent({ title: 'A title', robots: { index: false } });
    expect(metadata.robots).toEqual(indexable);
  });
});
