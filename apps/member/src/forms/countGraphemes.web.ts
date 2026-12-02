// The web: every browser the member app supports has `Intl.Segmenter`, so
// nothing is loaded. Android and iOS take `countGraphemes.ts`, which loads
// a polyfill first (task 1.3 of add-member-profiles).
import type { GraphemeCounter } from '@app/contract';
import { segmenterGraphemeCounter } from '@app/contract';

let counter: GraphemeCounter | null = null;

/** Counts the characters of a text as people see them. The server's count wins. */
export function countGraphemes(text: string): number {
  counter ??= segmenterGraphemeCounter();
  return counter(text);
}
