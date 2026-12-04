// The web: no polyfill is loaded, so no browser downloads one. Android and
// iOS take `countGraphemes.ts`, which loads a polyfill first (task 1.3 of
// add-member-profiles).
//
// Most browsers have `Intl.Segmenter`, and the count is theirs. Firefox
// before 125 and Safari before 14.1 do not (task 2.8). There the count is
// left to the service: this counts nothing, so the app never refuses a text
// for its length in characters, which it cannot know, and never refuses one
// the service would accept. Every other rule is checked as anywhere else,
// the ceiling in code points among them, so a long text is still caught
// before it is sent; the service applies the count and answers which field
// is too long.
import type { GraphemeCounter } from '@app/contract';
import { segmenterGraphemeCounter } from '@app/contract';

/** Where the browser cannot count characters: none, so that the service's count decides. */
const leaveToTheService: GraphemeCounter = () => 0;

let counter: GraphemeCounter | null = null;

function browserCounter(): GraphemeCounter {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') {
    return leaveToTheService;
  }
  try {
    return segmenterGraphemeCounter();
  } catch {
    return leaveToTheService;
  }
}

/**
 * Counts the characters of a text as people see them, or none where the
 * browser cannot. Never more than the true count. The server's count wins.
 */
export function countGraphemes(text: string): number {
  counter ??= browserCounter();
  return counter(text);
}
