import type { ErrorCode, RouteName } from '@app/contract';

import type { TestApp, TestAppOptions } from './app.ts';

/** What `prepare` adds to a call once the API it will be made against exists. */
export interface PreparedCall {
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
}

/**
 * One way of calling a route. The test adds the client identification, the
 * method and the path from the contract; a call says only what is particular
 * to it.
 */
export interface RouteCall {
  /** Builds the API differently for this call, for example with a database that cannot be reached. */
  readonly app?: TestAppOptions;
  /** Headers sent besides the client identification. */
  readonly headers?: Readonly<Record<string, string>>;
  /** The JSON body to send. Left out for a route that takes none. */
  readonly body?: unknown;
  /**
   * Runs against the API before the call, for what cannot be written down in
   * advance, such as a session that has to exist first. What it returns is
   * added to the call and wins over `headers` and `body`.
   */
  readonly prepare?: (testApp: TestApp) => PreparedCall | Promise<PreparedCall>;
}

/**
 * How to call one route, so that the contract test can check every route the
 * same way whatever its method, body or needs.
 */
export interface RouteFixture {
  /**
   * `placeholder` while the route is in the contract but answers "not
   * implemented". The contract test then checks only what already holds: the
   * route is served, it follows the identification and version rules, and
   * `success` carries a body the contract accepts. Change it to `implemented`
   * together with the handler; the test then asks for the rest.
   */
  readonly handler: 'implemented' | 'placeholder';
  /**
   * A call the route answers with its success status. For a route that needs
   * a session, `prepare` creates one and returns the header that carries it;
   * the test also makes this call without what `prepare` returns and expects
   * `sign_in_required`.
   */
  readonly success: RouteCall;
  /**
   * For each error code particular to the route (`errors` in the contract), a
   * call the route answers with that code. The codes a route has through its
   * rules are produced by the test itself: no identification, an outdated
   * app, no session. Left empty for a placeholder.
   */
  readonly failures: Readonly<Partial<Record<ErrorCode, RouteCall>>>;
}

// Values for the calls below. None belongs to a real person or was ever issued.
const EMAIL = 'asha@example.com';
const AGREEMENTS = { age18OrOver: '2026-12-01', emailUse: '2026-12-01', terms: '2026-12-01' };

/**
 * One fixture per route in the contract. TypeScript refuses to compile until
 * a new route has one, and `contract-routes.test.ts` fails until the fixture
 * fits the route: a body where the contract asks for one, and a failing call
 * for each of its error codes.
 */
export const routeFixtures: Readonly<Record<RouteName, RouteFixture>> = {
  health: { handler: 'implemented', success: {}, failures: {} },
  readiness: {
    handler: 'implemented',
    success: {},
    failures: { not_ready: { app: { database: { isReachable: () => Promise.resolve(false) } } } },
  },
  config: { handler: 'implemented', success: {}, failures: {} },

  checkInvitation: {
    handler: 'placeholder',
    success: { body: { invitationCode: 'example-invitation-code' } },
    failures: {},
  },
  requestSignInCode: {
    handler: 'placeholder',
    success: {
      body: {
        email: EMAIL,
        signUp: { invitationCode: 'example-invitation-code', agreements: AGREEMENTS },
      },
    },
    failures: {},
  },
  verifySignInCode: {
    handler: 'placeholder',
    success: { body: { email: EMAIL, code: '012345' } },
    failures: {},
  },
  signOut: { handler: 'placeholder', success: {}, failures: {} },
  account: { handler: 'placeholder', success: {}, failures: {} },
  requestAccountDeletionCode: { handler: 'placeholder', success: {}, failures: {} },
  deleteAccount: { handler: 'placeholder', success: { body: { code: '012345' } }, failures: {} },
};
