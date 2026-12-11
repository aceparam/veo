import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { notIndexable } from '../indexing';
import { locale } from '../wording';

import './globals.css';

export const metadata: Metadata = {
  // Every route is closed to search engines unless its page opts in with
  // `publicContent` (see src/indexing.ts).
  robots: notIndexable,
  // The icon is `icon.svg` beside this file, which Next.js links from every
  // page (under the build's base path): two overlapping circles, no letters.
  // The same drawing is the member app's favicon
  // (apps/member/scripts/render-favicon.mjs).
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={locale}>
      <body>{children}</body>
    </html>
  );
}
