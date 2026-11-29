import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { notIndexable } from '../indexing';
import { locale } from '../wording';

import './globals.css';

export const metadata: Metadata = {
  // Every route is closed to search engines unless its page opts in with
  // `publicContent` (see src/indexing.ts).
  robots: notIndexable,
  // There is no icon yet. An empty one stops browsers from requesting
  // /favicon.ico and receiving the not-found page on every visit.
  icons: { icon: 'data:,' },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={locale}>
      <body>{children}</body>
    </html>
  );
}
