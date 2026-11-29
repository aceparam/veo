/** The landing page. */
export const landingPath = '/';

/** A path the site does not serve, to reach the not-found page. */
export const unknownPath = '/a-page-that-does-not-exist';

/** Every page the site has, for checks that apply to all of them. */
export const pages = [
  { name: 'landing page', path: landingPath },
  { name: 'not-found page', path: unknownPath },
] as const;
