/**
 * The fixed values of the clickable demo of the member app, which the Pages
 * preview serves at `/demo/`. See "The demo on the Pages preview" in
 * `../README.md`.
 *
 * Nothing here is a secret or a real address. The demo's API address is
 * under `.invalid`, a name that never resolves, and nothing ever asks for it:
 * every call the app makes is answered in the browser by `fakeApi.ts`, and
 * the page's content security policy allows no connection at all.
 */

/** The API address the demo is built with. Only `fakeApi.ts` answers it. */
export const DEMO_API_BASE_URL = 'https://api.demo.invalid';

/** The address people are told to write to. A placeholder, as in `.env.example`. */
export const DEMO_CONTACT_EMAIL = 'help@example.com';

/**
 * The address of the sample account the index's states start from. Made up,
 * under example.com, a name kept for examples.
 */
export const DEMO_SAMPLE_EMAIL = 'sample.member@example.com';

/** Within how many working days the placeholder address would answer. */
export const DEMO_CONTACT_REPLY_DAYS = 2;

/** The code the demo shows on screen and accepts, for signing in and for deleting the account. */
export const DEMO_CODE = '12345678';

/** The invitation the start page links to. It works while the demo holds no account. */
export const DEMO_INVITATION_CODE = 'demo-invitation';

/** An invitation the demo always answers as not valid: used, expired, revoked or unknown. */
export const DEMO_USED_INVITATION_CODE = 'demo-invitation-already-used';

/** The versions the demo's configuration serves, so the account screen has some to show. */
export const DEMO_DOCUMENT_VERSIONS = {
  terms: 'demo-terms',
  privacyNotice: 'demo-privacy-notice',
  ageDeclaration: 'demo-age-declaration',
} as const;

/**
 * Where the app sits under the demo: the start page is `<site>/demo/` and
 * the app is `<site>/demo/app/`, so that the start page can be a plain page.
 */
export const DEMO_DIRECTORY = 'demo';
export const DEMO_APP_DIRECTORY = 'app';

/** The build settings `app.config.ts` reads. Only `scripts/build-demo.mjs` sets them. */
export const DEMO_BUILD_SETTING = 'MEMBER_DEMO';
export const DEMO_SITE_BASE_PATH_SETTING = 'MEMBER_DEMO_SITE_BASE_PATH';

/**
 * The path prefix of the site the demo is served with: `/name` or empty, as
 * `SITE_BASE_PATH` of the public site. Returns the reason when it is not one.
 */
export function siteBasePathProblem(basePath: string): string | null {
  if (basePath === '' || /^\/[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*$/.test(basePath)) return null;
  return `must be empty or a path such as "/name", with a leading slash and no trailing slash. Received "${basePath}".`;
}

/** The path the app is served under, for a site served under `siteBasePath`. */
export const demoAppPath = (siteBasePath: string): string =>
  `${siteBasePath}/${DEMO_DIRECTORY}/${DEMO_APP_DIRECTORY}`;
