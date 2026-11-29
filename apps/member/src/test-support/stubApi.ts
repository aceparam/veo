import type { AccountResponse, ConfigResponse, Documents } from '@app/contract';

/** One request the app made, as the stub saw it. */
export interface ReceivedRequest {
  /** The method and path together, as the contract names a route: `GET /v1/config`. */
  readonly route: string;
  readonly url: string;
  readonly method: string | undefined;
  readonly headers: Readonly<Record<string, string>>;
  /** The JSON body, parsed. `undefined` when the request carried none. */
  readonly body: unknown;
  /** `include` when the request was sent with the browser's cookies. */
  readonly credentials: RequestCredentials | undefined;
  readonly signal: AbortSignal | undefined;
}

type Answer = (request: ReceivedRequest) => Promise<Response>;

/** The documents a sign-up shows, as the API serves them. The addresses are placeholders. */
export const currentDocuments: Documents = {
  terms: { version: '2026-11-terms', url: 'https://documents.example.com/terms' },
  privacyNotice: { version: '2026-11-privacy', url: 'https://documents.example.com/privacy' },
  ageDeclaration: { version: '2026-11-age' },
};

/** A configuration every app version is allowed to run against. */
export const supportedConfig: ConfigResponse = {
  minimumVersions: { android: '1.0.0', ios: '1.0.0' },
  featureFlags: {},
  documents: currentDocuments,
};

/** The account the stub answers with. Not a real person: the address is under example.com. */
export const memberAccount: AccountResponse = {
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

function jsonResponse(status: number, body: unknown): Response {
  // The API client reads only these three members.
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

function errorResponse(status: number, code: string, extra: object = {}): Response {
  return jsonResponse(status, {
    code,
    message: `Developer detail for ${code}: SELECT 1 failed at pool.ts:42`,
    requestId: 'req_stub_1',
    ...extra,
  });
}

/** Ready-made answers for `stubApi().on(route, answer)`. */
export const answers = {
  json:
    (status: number, body: unknown): Answer =>
    () =>
      Promise.resolve(jsonResponse(status, body)),
  /** An error in the API's standard shape. `extra` adds fields such as `retryAfterSeconds`. */
  error:
    (status: number, code: string, extra: object = {}): Answer =>
    () =>
      Promise.resolve(errorResponse(status, code, extra)),
  /** Something that is not the API at all, such as a proxy's error page. */
  garbage:
    (status: number): Answer =>
    () =>
      Promise.resolve({
        ok: false,
        status,
        json: () => Promise.reject(new SyntaxError('Unexpected token < in JSON')),
      } as Response),
  /** Fails the way `fetch` does when the device has no network. */
  noNetwork: (): Answer => () => Promise.reject(new TypeError('Network request failed')),
  /** Never answers. Like `fetch`, the request ends only when the caller gives up on it. */
  never:
    (): Answer =>
    ({ signal }) =>
      new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      }),
};

export interface StubApiOptions {
  /**
   * Whether the stub starts with a live session for `memberAccount`. On
   * Android and iOS that session is only honoured for a request carrying its
   * token, which `renderApp` puts in the device's protected storage.
   */
  readonly signedIn?: boolean;
}

/**
 * Stands in for the API at the `fetch` boundary, so a test exercises the real
 * API client: its headers, its session handling, its time limit and its
 * mapping of failures.
 *
 * It behaves as the contract says the API does. A route that needs a session
 * answers `sign_in_required` unless the request carries one: the bearer token
 * from an Android or iOS app, the browser's credentials from the web app. A
 * correct code starts a session, signing out and deleting the account end
 * it. A test changes any of this with `on`, or everything at once with the
 * `respondWith...` and `failWith...` methods.
 */
export function stubApi({ signedIn = true }: StubApiOptions = {}) {
  const requests: ReceivedRequest[] = [];
  let config: unknown = supportedConfig;
  let sessionIsLive = signedIn;
  let issued = 1;
  const tokenNumber = (count: number) => `stub-session-token-${count}`;

  const carriesSession = ({ headers, credentials }: ReceivedRequest) => {
    if (!sessionIsLive) return false;
    return headers['X-Client-Platform'] === 'web'
      ? credentials === 'include'
      : headers.Authorization === `Bearer ${tokenNumber(issued)}`;
  };
  const signInRequired = () => errorResponse(401, 'sign_in_required');
  const codeOf = (body: unknown) => (body as { code?: string } | undefined)?.code;

  const defaults: Record<string, (request: ReceivedRequest) => Response> = {
    'GET /v1/config': () => jsonResponse(200, config),
    'GET /v1/health': () => jsonResponse(200, { status: 'ok' }),
    'POST /v1/invitations/check': () => jsonResponse(200, {}),
    'POST /v1/sign-in/codes': () => jsonResponse(202, {}),
    'POST /v1/sign-in/sessions': (request) => {
      if (codeOf(request.body) !== correctCode) return errorResponse(400, 'code_not_accepted');
      sessionIsLive = true;
      issued += 1;
      const onWeb = request.headers['X-Client-Platform'] === 'web';
      return jsonResponse(200, {
        account: memberAccount,
        // A browser is never given the token.
        ...(onWeb ? {} : { sessionToken: tokenNumber(issued) }),
      });
    },
    'DELETE /v1/sign-in/sessions/current': (request) => {
      if (!carriesSession(request)) return signInRequired();
      sessionIsLive = false;
      return jsonResponse(200, {});
    },
    'GET /v1/account': (request) =>
      carriesSession(request) ? jsonResponse(200, memberAccount) : signInRequired(),
    'POST /v1/account/deletion-codes': (request) =>
      carriesSession(request) ? jsonResponse(202, {}) : signInRequired(),
    'DELETE /v1/account': (request) => {
      if (!carriesSession(request)) return signInRequired();
      if (codeOf(request.body) !== correctCode) return errorResponse(400, 'code_not_accepted');
      sessionIsLive = false;
      return jsonResponse(200, {});
    },
  };

  const overrides = new Map<string, Answer>();
  let everything: Answer | null = null;

  // The API client always calls `fetch` with the address as text.
  const fetchStub = jest.fn((url: string, init?: RequestInit) => {
    const method = init?.method;
    const request: ReceivedRequest = {
      route: `${method ?? 'GET'} ${new URL(url).pathname}`,
      url,
      method,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      credentials: init?.credentials,
      signal: init?.signal ?? undefined,
    };
    requests.push(request);

    const answer = everything ?? overrides.get(request.route);
    if (answer) return answer(request);
    const handler = defaults[request.route];
    return Promise.resolve(handler ? handler(request) : errorResponse(404, 'not_found'));
  });

  return {
    /** Give this to `AppShell`. */
    fetch: fetchStub as unknown as typeof fetch,
    /** Every request received so far, oldest first. */
    requests,
    /** The requests received for one route, oldest first: `requestsTo('POST /v1/sign-in/codes')`. */
    requestsTo: (route: string) => requests.filter((request) => request.route === route),

    /** The token an Android or iOS app must hold for the session to be honoured. */
    get sessionToken() {
      return tokenNumber(issued);
    },
    /** Whether the stub currently has a live session. */
    get sessionIsLive() {
      return sessionIsLive;
    },
    /** Ends the session on the server, as an expiry, a suspension or signing out elsewhere would. */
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

    /**
     * The service is reachable again and answers `GET /v1/config` with this
     * body. Pass any shape to imitate a newer server.
     */
    respondWithConfig(body: unknown = supportedConfig) {
      everything = null;
      config = body;
    },
    /** Every route answers with an error in the API's standard shape. */
    respondWithError(status: number, code: string) {
      everything = answers.error(status, code);
    },
    /** Every route answers with something that is not the API at all. */
    respondWithGarbage(status: number) {
      everything = answers.garbage(status);
    },
    /** Every request fails the way `fetch` does when the device has no network. */
    failWithNoNetwork() {
      everything = answers.noNetwork();
    },
    /** No request is ever answered. */
    neverRespond() {
      everything = answers.never();
    },
  };
}

export type StubApi = ReturnType<typeof stubApi>;
