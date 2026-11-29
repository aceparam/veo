import type { Metadata } from 'next';

/**
 * Which pages search engines may index.
 *
 * Nothing on the site is indexable unless it says so. The root layout applies
 * `notIndexable` to every route, so a new page tells search engines to stay
 * away without its author doing anything. A page becomes indexable only by
 * building its metadata with `publicContent`, which is the explicit mark that
 * the page is public content.
 *
 * `tests/indexing.spec.ts` lists the routes that are meant to be public and
 * checks every route in the build against that list, so marking a page public
 * is a deliberate change in two places.
 *
 * A preview build is the one exception in the other direction: in it no page
 * is indexable at all, whatever it is marked as (see `isPreviewBuild`).
 */

type Robots = NonNullable<Metadata['robots']>;

/** The default for every route: do not index, do not follow links. */
export const notIndexable = { index: false, follow: false } as const satisfies Robots;

/** What `publicContent` sets: the page may be indexed. */
export const indexable = { index: true, follow: true } as const satisfies Robots;

/**
 * Marks a page as public content that search engines may index. Use it for
 * the page's `metadata` export:
 *
 *     export const metadata = publicContent({ title, description });
 *
 * `robots` cannot be passed in: this function is the only place that sets it.
 */
export function publicContent(metadata: Omit<Metadata, 'robots'>): Metadata {
  return { ...metadata, robots: isPreviewBuild() ? notIndexable : indexable };
}

/**
 * Whether this build is a preview (`SITE_PREVIEW=1` when it is built).
 *
 * A preview shows unfinished work at a public address, so nothing in it may
 * be indexed: `publicContent` then leaves even public pages closed to search
 * engines.
 */
export function isPreviewBuild(): boolean {
  return process.env.SITE_PREVIEW === '1';
}
