import { publicContent } from '../indexing';
import { t } from '../wording';

// The landing page is rendered once, at build time. The build fails if a
// later edit makes it depend on the request.
export const dynamic = 'error';

export const metadata = publicContent({
  title: t('site.landing.title'),
  description: t('site.landing.metaDescription'),
});

export default function LandingPage() {
  return (
    <main>
      <h1>{t('site.landing.heading')}</h1>
      <p className="lead">{t('site.landing.description')}</p>
      <p>{t('site.landing.audience')}</p>
      <p>{t('site.landing.status')}</p>
    </main>
  );
}
