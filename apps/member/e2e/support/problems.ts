import type { Page } from '@playwright/test';
import { test } from '@playwright/test';

/**
 * The one thing a browser says on the console that is expected, and in one
 * browser only.
 *
 * The page's viewport setting carries `interactive-widget=resizes-content`
 * (`src/app/+html.tsx`), which keeps the code field and its button above the
 * keyboard in Chrome on Android. WebKit does not know that key, ignores it,
 * and says so on the console of every page it loads. Nothing is wrong: the
 * setting is wanted, and WebKit carries on without it.
 *
 * So this exact sentence is left out of the problems, and only in the
 * `webkit-iphone` project. In Chromium the same sentence would be news and
 * is kept. Nothing wider is ignored: not other viewport messages, and not
 * this one with anything added to it.
 */
export const WEBKIT_VIEWPORT_NOTICE =
  'Viewport argument key "interactive-widget" not recognized and ignored.';

const WEBKIT_PROJECT = 'webkit-iphone';

/**
 * The browser itself logs every refusal it receives. A journey expects them:
 * a 401 is how the app learns that a person is not signed in, and a 400 is
 * the answer to a wrong code.
 */
const refusal = /Failed to load resource: the server responded with a status of 4\d\d/;

export interface WatchOptions {
  /** Leaves out the browser's own lines about answers with a 4xx status. */
  readonly expectRefusals?: boolean;
}

/**
 * Collects anything that goes wrong in the page itself: an error that
 * nothing caught, and every error written to the console. Call it before the
 * page is opened, and expect the result to be empty at the end.
 */
export function watchForProblems(page: Page, options: WatchOptions = {}): string[] {
  const inWebKit = test.info().project.name === WEBKIT_PROJECT;
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (inWebKit && text === WEBKIT_VIEWPORT_NOTICE) return;
    if (options.expectRefusals && refusal.test(text)) return;
    problems.push(text);
  });
  return problems;
}
