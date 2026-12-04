// Android and iOS: counts characters as people see them for the profile
// text rules (`profileInputSchema` in @app/contract; task 1.3 of
// add-member-profiles).
//
// Hermes, which runs the app on Android and iOS, has no `Intl.Segmenter`:
// the engine React Native 0.88.1 pins (hermes-android 260318099.0.5) has
// only Intl.Collator, Intl.DateTimeFormat and Intl.NumberFormat. So the
// polyfill is loaded here, in the native build alone, and installs itself
// only where `Intl.Segmenter` is missing. The web build takes
// `countGraphemes.web.ts` instead, which loads nothing, so no browser
// downloads the polyfill. Only the profile screens import this file, so
// the app's start does not pay for it either.
import '@formatjs/intl-segmenter/polyfill.js';

import type { GraphemeCounter } from '@app/contract';
import { segmenterGraphemeCounter } from '@app/contract';

let counter: GraphemeCounter | null = null;

/** Counts the characters of a text as people see them. The server's count wins. */
export function countGraphemes(text: string): number {
  counter ??= segmenterGraphemeCounter();
  return counter(text);
}
