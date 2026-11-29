import type { Page, Request, Route } from '@playwright/test';

/** The documents a sign-up shows, as the API serves them. The addresses are placeholders. */
export const currentDocuments = {
  terms: { version: '2026-11-terms', url: 'https://documents.example.com/terms' },
  privacyNotice: { version: '2026-11-privacy', url: 'https://documents.example.com/privacy' },
  ageDeclaration: { version: '2026-11-age' },
};

/** A configuration every app version is allowed to run against. */
export const supportedConfig = {
  minimumVersions: { android: '1.0.0', ios: '1.0.0' },
  featureFlags: {},
  documents: currentDocuments,
};

/** The account the stub answers with. Not a real person: the address is under example.com. */
export const memberAccount = {
  email: 'asha@example.com',
  joinedAt: '2026-12-01T09:30:00.000Z',
  agreements: {
    age18OrOver: { version: '2026-11-age', acceptedAt: '2026-12-01T09:30:00.000Z' },
    emailUse: { version: '2026-11-privacy', acceptedAt: '2026-12-01T09:30:00.000Z' },
    terms: { version: '2026-11-terms', acceptedAt: '2026-12-01T09:30:00.000Z' },
  },
};

/** The code the stub accepts, for signing in and for deleting the account. Every other code is refused. */
export const correctCode = '123456';

/** An invitation code as the operator's command prints it. Not a real one. */
export const invitationCode = 'kV3q-example-invitation-code_0001';

type Answer = (route: Route) => Promise<void>;

/**
 * The web app calls the API on another origin, and sends the calls that need
 * a session with the browser's credentials. The browser only lets the app
 * read an answer that names the app's own origin and allows credentials, as
 * the real API's does for the member web app. A wildcard would be refused.
 */
function corsFor(request: Request): Record<string, string> {
  return {
    'access-control-allow-origin': request.headers().origin ?? '*',
    'access-control-allow-credentials': 'true',
    'access-control-allow-headers': 'content-type, x-client-platform, x-client-version',
    'access-control-allow-methods': 'GET, POST, DELETE',
  };
}

const json =
  (status: number, body: unknown): Answer =>
  (route) =>
    route.fulfill({
      status,
      headers: { ...corsFor(route.request()), 'cache-control': 'no-store' },
      contentType: 'application/json',
      json: body,
    });

const errorBody = (code: string, extra: object = {}) => ({
  code,
  message: `Developer detail for ${code}: SELECT 1 failed at pool.ts:42`,
  requestId: 'req_stub_1',
  ...extra,
});

/** Ready-made answers for `stubApi(page).on(route, answer)`. */
export const answers = {
  json,
  /** An error in the API's standard shape. `extra` adds fields such as `retryAfterSeconds`. */
  error: (status: number, code: string, extra: object = {}): Answer =>
    json(status, errorBody(code, extra)),
  /** Fails the way the browser does when the device is offline. */
  noNetwork: (): Answer => (route) => route.abort('internetdisconnected'),
  /** Leaves the request unanswered, as a very slow connection would. */
  never: (): Answer => () => Promise.resolve(),
};

export interface StubApiOptions {
  /** Whether the stub starts with a live session for `memberAccount`. */
  readonly signedIn?: boolean;
}

/**
 * Stands in for the API. Call it before the page is opened: every request the
 * app makes to `/v1/...` is answered here.
 *
 * It behaves as the contract says the API does: a correct code starts a
 * session, signing out and deleting the account end it, and a route that
 * needs a session answers `sign_in_required` without one. The session lives
 * in the stub, not in a cookie, so these tests do not depend on how a browser
 * treats cookies; that is checked against the real API by the integration
 * test. A test changes any answer with `on`, or everything at once with the
 * `respondWith...` and `failWith...` methods.
 */
export async function stubApi(page: Page, { signedIn = true }: StubApiOptions = {}) {
  const requests: Request[] = [];
  let config: unknown = supportedConfig;
  let sessionIsLive = signedIn;

  const signInRequired = answers.error(401, 'sign_in_required');
  const codeOf = (request: Request) => (request.postDataJSON() as { code?: string } | null)?.code;
  const routeOf = (request: Request) => `${request.method()} ${new URL(request.url()).pathname}`;

  const defaults: Record<string, Answer> = {
    'GET /v1/config': (route) => json(200, config)(route),
    'GET /v1/health': json(200, { status: 'ok' }),
    'POST /v1/invitations/check': json(200, {}),
    'POST /v1/sign-in/codes': json(202, {}),
    'POST /v1/sign-in/sessions': (route) => {
      if (codeOf(route.request()) !== correctCode) {
        return answers.error(400, 'code_not_accepted')(route);
      }
      sessionIsLive = true;
      // A browser is never given the token: the answer holds the account alone.
      return json(200, { account: memberAccount })(route);
    },
    'DELETE /v1/sign-in/sessions/current': (route) => {
      if (!sessionIsLive) return signInRequired(route);
      sessionIsLive = false;
      return json(200, {})(route);
    },
    'GET /v1/account': (route) =>
      sessionIsLive ? json(200, memberAccount)(route) : signInRequired(route),
    'POST /v1/account/deletion-codes': (route) =>
      sessionIsLive ? json(202, {})(route) : signInRequired(route),
    'DELETE /v1/account': (route) => {
      if (!sessionIsLive) return signInRequired(route);
      if (codeOf(route.request()) !== correctCode) {
        return answers.error(400, 'code_not_accepted')(route);
      }
      sessionIsLive = false;
      return json(200, {})(route);
    },
  };

  const overrides = new Map<string, Answer>();
  let everything: Answer | null = null;

  await page.route('**/v1/**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsFor(request) });
      return;
    }
    requests.push(request);
    const answer =
      everything ??
      overrides.get(routeOf(request)) ??
      defaults[routeOf(request)] ??
      answers.error(404, 'not_found');
    await answer(route);
  });

  return {
    /** Every request the app made, oldest first. */
    requests,
    /** The requests made to one route, oldest first: `requestsTo('POST /v1/sign-in/codes')`. */
    requestsTo: (route: string) => requests.filter((request) => routeOf(request) === route),
    /** The routes asked for so far, oldest first, as `GET /v1/config`. */
    routesAsked: () => requests.map(routeOf),

    /** Whether the stub currently has a live session. */
    get sessionIsLive() {
      return sessionIsLive;
    },
    /** Ends the session on the server, as an expiry or a suspension would. */
    endSession() {
      sessionIsLive = false;
    },

    /** Answers one route differently from now on. See `answers`. */
    on(route: string, answer: Answer) {
      overrides.set(route, answer);
    },
    /** Goes back to the stub's own answer for a route. */
    reset(route: string) {
      overrides.delete(route);
    },

    /** The service is reachable again and answers `GET /v1/config` with this body. */
    respondWithConfig(body: unknown = supportedConfig) {
      everything = null;
      config = body;
    },
    /** Every route answers with an error in the API's standard shape. */
    respondWithError(status: number, code: string) {
      everything = answers.error(status, code);
    },
    /** Every request fails the way the browser does when the device is offline. */
    failWithNoNetwork() {
      everything = answers.noNetwork();
    },
    /** Leaves every request unanswered, as a very slow connection would. */
    neverRespond() {
      everything = answers.never();
    },
  };
}

export type StubApi = Awaited<ReturnType<typeof stubApi>>;
