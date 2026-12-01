/** The landing page. */
export const landingPath = '/';

/** A path the site does not serve, to reach the not-found page. */
export const unknownPath = '/a-page-that-does-not-exist';

/** The two documents a person agrees to (deploy/tools/settings.mjs, `DOCUMENT_PATHS`). */
export const termsPath = '/terms';
export const privacyNoticePath = '/privacy';

/** Every page the site has, for checks that apply to all of them. */
export const pages = [
  { name: 'landing page', path: landingPath },
  { name: 'not-found page', path: unknownPath },
  { name: 'terms', path: termsPath },
  { name: 'privacy notice', path: privacyNoticePath },
] as const;
