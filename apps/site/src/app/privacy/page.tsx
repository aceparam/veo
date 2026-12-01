import type { Metadata } from 'next';

import { DocumentPage } from '../../components/DocumentPage';
import { documentMeta, documentsOfThisBuild } from '../../documents';

// The privacy notice, rendered once, when the site is built, from the shared
// catalogue, the notice's facts and the build's settings (src/documents.ts).
// The build fails if a later edit makes the page depend on the request.
export const dynamic = 'error';

// Not marked as public content, so the root layout's "do not index" applies.
// The two `<meta>` elements say which document and version this is, for the
// checks of a deployment's build and of the one-origin journey.
export const metadata: Metadata = {
  title: documentsOfThisBuild().privacyNotice.document.title,
  other: documentMeta(documentsOfThisBuild().privacyNotice),
};

export default function PrivacyNoticePage() {
  return <DocumentPage presented={documentsOfThisBuild().privacyNotice} />;
}
