/**
 * The states the clickable demo can be opened in, which the start page's
 * screen index links to. See "The demo on the Pages preview" in
 * `../README.md`.
 *
 * A link carries the state as `?state=<id>`. The demo reads it once, when the
 * page is opened from a link (not on a reload or on going back), and the
 * stand-in for the API (`fakeApi.ts`) starts from it: signed in or not, with
 * the sample account, with a code waiting, with the profiles preview on.
 * Where the app reaches a screen only by a step inside a flow (the code
 * screens, the confirmation of a deletion) or never on web (the update
 * screen), the demo's layout shows that screen first (`DemoStepScreen.tsx`).
 *
 * This file has no imports, so that the start page's build script can read
 * it as it is.
 */

/** The query parameter a link of the index carries. */
export const DEMO_STATE_PARAMETER = 'state';

/** A screen the demo's layout shows before the app's own routes take over. */
export type DemoStep =
  'codeAfterSignIn' | 'codeAfterSignUp' | 'deleteAccountCode' | 'accountDeleted' | 'updateRequired';

/** The headings of the index, in order. */
export const demoStateGroups = ['joining', 'signedIn', 'shell', 'profiles'] as const;
export type DemoStateGroup = (typeof demoStateGroups)[number];

export interface DemoState {
  /** The value of `?state=`, and the end of its wording keys: `demo.state.<id>.label`. */
  readonly id: string;
  readonly group: DemoStateGroup;
  /** The app's address, after the demo's app prefix: `/`, `/account`, `/members/`. */
  readonly path: string;
  /** The part after `#`, as an invitation link carries it. */
  readonly fragment?: string;
  /** The screen it opens, by the screen's test id. */
  readonly screen: string;
  /** The screen the demo's layout shows first, if the app's routes alone cannot. */
  readonly step?: DemoStep;
  /**
   * An address inside the app to go on to once it has started, for a page
   * the static host does not have: one member's profile is a single page
   * for every id, which only the app's own navigation reaches.
   */
  readonly open?: string;
}

/** The invitation the demo accepts, as in `settings.ts`. Repeated so this file needs no import. */
const invitation = 'demo-invitation';
const usedInvitation = 'demo-invitation-already-used';

/** Every state of the index, in the order it lists them. */
export const demoStates: readonly DemoState[] = [
  // Joining and signing in.
  {
    id: 'start',
    group: 'joining',
    path: '/invitation',
    fragment: invitation,
    screen: 'sign-up-screen',
  },
  { id: 'invitation-typed', group: 'joining', path: '/invitation', screen: 'invitation-screen' },
  {
    id: 'invitation-not-valid',
    group: 'joining',
    path: '/invitation',
    fragment: usedInvitation,
    screen: 'invitation-not-valid-screen',
  },
  {
    id: 'sign-up-unavailable',
    group: 'joining',
    path: '/invitation',
    fragment: invitation,
    screen: 'sign-up-unavailable-screen',
  },
  {
    id: 'code-after-sign-up',
    group: 'joining',
    path: '/invitation',
    fragment: invitation,
    screen: 'code-screen',
    step: 'codeAfterSignUp',
  },
  { id: 'signed-out', group: 'joining', path: '/', screen: 'sign-in-screen' },
  {
    id: 'code-after-sign-in',
    group: 'joining',
    path: '/',
    screen: 'code-screen',
    step: 'codeAfterSignIn',
  },

  // Signed in.
  { id: 'home', group: 'signedIn', path: '/', screen: 'home-screen' },
  { id: 'account', group: 'signedIn', path: '/account', screen: 'account-screen' },
  {
    id: 'delete-account',
    group: 'signedIn',
    path: '/delete-account',
    screen: 'delete-account-screen',
  },
  {
    id: 'delete-account-code',
    group: 'signedIn',
    path: '/delete-account',
    screen: 'delete-account-code-screen',
    step: 'deleteAccountCode',
  },
  {
    id: 'account-deleted',
    group: 'signedIn',
    path: '/delete-account',
    screen: 'account-deleted-screen',
    step: 'accountDeleted',
  },

  // What the app shows instead of everything else.
  { id: 'cannot-connect', group: 'shell', path: '/', screen: 'cannot-connect-screen' },
  {
    id: 'update-required',
    group: 'shell',
    path: '/',
    screen: 'update-required-screen',
    step: 'updateRequired',
  },

  // The profiles preview: built, and switched off in the pilot.
  { id: 'profiles-home', group: 'profiles', path: '/', screen: 'home-screen' },
  { id: 'members', group: 'profiles', path: '/members/', screen: 'members-screen' },
  { id: 'members-none', group: 'profiles', path: '/members/', screen: 'members-screen' },
  {
    id: 'member-profile',
    group: 'profiles',
    path: '/members/',
    open: '/members/sample-2',
    screen: 'member-profile-screen',
  },
  {
    id: 'report-profile',
    group: 'profiles',
    path: '/members/',
    open: '/members/sample-1',
    screen: 'member-profile-screen',
  },
  {
    id: 'member-profile-gone',
    group: 'profiles',
    path: '/members/',
    open: '/members/sample-gone',
    screen: 'member-profile-not-available-screen',
  },
  { id: 'profile-new', group: 'profiles', path: '/profile', screen: 'profile-screen' },
  { id: 'profile-edit', group: 'profiles', path: '/profile', screen: 'profile-screen' },
  { id: 'profile-agreement-again', group: 'profiles', path: '/profile', screen: 'profile-screen' },
  { id: 'profiles-account', group: 'profiles', path: '/account', screen: 'account-screen' },
];

/** The state with this id, or nothing for an id the demo does not have. */
export function demoStateById(id: string | null | undefined): DemoState | undefined {
  return demoStates.find((state) => state.id === id);
}

/** The address of a state, under the demo's app path (`demoAppPath` in `settings.ts`). */
export function demoStateHref(appPath: string, state: DemoState): string {
  const fragment = state.fragment === undefined ? '' : `#${state.fragment}`;
  return `${appPath}${state.path}?${DEMO_STATE_PARAMETER}=${state.id}${fragment}`;
}
