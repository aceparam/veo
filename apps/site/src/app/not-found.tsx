import type { Metadata } from 'next';
import Link from 'next/link';

import { t } from '../wording';

// Not marked as public content, so the root layout's "do not index" applies.
export const metadata: Metadata = {
  title: t('site.notFound.title'),
};

export default function NotFoundPage() {
  return (
    <main>
      <h1>{t('site.notFound.heading')}</h1>
      <p>{t('site.notFound.body')}</p>
      <p>
        <Link href="/">{t('site.notFound.homeLink')}</Link>
      </p>
    </main>
  );
}
