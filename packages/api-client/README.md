# @app/api-client

The typed client that the member app and the public site use to call the API.
It is built on `@app/contract`, so the paths, headers, response shapes and
error codes it uses are the ones the server uses.

Every request:

- carries the client platform and app version (`X-Client-Platform`,
  `X-Client-Version`);
- takes its method, path and the shape of its answer from the route's entry in
  the contract, and sends a body as JSON;
- is abandoned after a fixed limit of 10 seconds (`REQUEST_TIMEOUT_MS`), which
  covers reading the response body as well as waiting for it;
- resolves to a result instead of throwing, and a failure carries a code to
  switch on.

The package uses only `fetch`, `AbortController` and timers, which browsers,
React Native and Node all provide. It is consumed as source: there is no build
step.

## Entry points

### `@app/api-client`

| Export                                     | What it is                                                                                                                                                           |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createApiClient(options)`                 | Creates the client. Throws only if `platform` or `version` is not valid.                                                                                             |
| `ApiClientOptions`                         | `baseUrl` (the API origin, without `/v1`), `platform`, `version`, and optionally `onUpdateRequired`, `onSignInRequired`, `getSessionToken`, `fetch` and `timeoutMs`. |
| `SessionTokenProvider`                     | The type of `getSessionToken`: returns the session token, or nothing, at once or as a promise.                                                                       |
| `ApiClient`                                | The calls, listed below.                                                                                                                                             |
| `ApiResult<T>`                             | `{ ok: true, data }` or `{ ok: false, error }`.                                                                                                                      |
| `ApiError`, `ServerError`, `ClientFailure` | A failure. `error.source` says whether the API answered (`'server'`) or no usable answer arrived (`'client'`).                                                       |
| `clientFailureCodes`, `ClientFailureCode`  | `timeout`, `network_error`, `unexpected_response`.                                                                                                                   |
| `REQUEST_TIMEOUT_MS`                       | The fixed time limit, 10 000 ms.                                                                                                                                     |

## Calls

Each call returns `Promise<ApiResult<...>>` with the type shown. The input and
answer types come from `@app/contract`.

| Call                                    | Route                                 | Session    | Answer               | Failure codes to handle                                                             |
| --------------------------------------- | ------------------------------------- | ---------- | -------------------- | ----------------------------------------------------------------------------------- |
| `getConfig()`                           | `GET /v1/config`                      | no         | `ConfigResponse`     | none of its own                                                                     |
| `getHealth()`                           | `GET /v1/health`                      | no         | `HealthResponse`     | none of its own                                                                     |
| `checkInvitation({ invitationCode })`   | `POST /v1/invitations/check`          | no         | `EmptyResponse`      | `invitation_not_valid`, `too_many_requests`, `invalid_request`                      |
| `requestSignInCode({ email, signUp? })` | `POST /v1/sign-in/codes`              | no         | `EmptyResponse`      | `too_many_requests`, `invalid_request`                                              |
| `verifySignInCode({ email, code })`     | `POST /v1/sign-in/sessions`           | starts one | `SessionResponse`    | `code_not_accepted`, `invitation_not_valid`, `too_many_requests`, `invalid_request` |
| `signOut()`                             | `DELETE /v1/sign-in/sessions/current` | needed     | `EmptyResponse`      | `sign_in_required`                                                                  |
| `getAccount()`                          | `GET /v1/account`                     | needed     | `AccountResponse`    | `sign_in_required`                                                                  |
| `requestAccountDeletionCode()`          | `POST /v1/account/deletion-codes`     | needed     | `EmptyResponse`      | `sign_in_required`, `too_many_requests`                                             |
| `deleteAccount({ code })`               | `DELETE /v1/account`                  | needed     | `EmptyResponse`      | `sign_in_required`, `code_not_accepted`, `invalid_request`                          |
| `getProfile()`                          | `GET /v1/profile`                     | needed     | `OwnProfileResponse` | `sign_in_required`, `too_many_requests`                                             |
| `saveProfile(input)`                    | `PUT /v1/profile`                     | needed     | `Profile`            | `sign_in_required`, `invalid_request`, `not_available`, `too_many_requests`         |
| `deleteProfile()`                       | `DELETE /v1/profile`                  | needed     | `EmptyResponse`      | `sign_in_required`                                                                  |
| `getMembers()`                          | `GET /v1/members`                     | needed     | `MembersResponse`    | `sign_in_required`, `not_available`, `too_many_requests`                            |
| `getMember(profileId)`                  | `GET /v1/members/{profileId}`         | needed     | `Profile`            | `sign_in_required`, `not_found`, `not_available`, `too_many_requests`               |

Every call can also fail with `update_required`, `client_identification_required`,
`internal_error` and the three client failure codes.

`getMember` puts the id into the path encoded, `.` included, so an id can
never lead the request to another path. An id that is empty, `.` or `..`
names another path however it is encoded, so the client refuses it before
sending anything, by throwing: check it with `isPathParameterValue` from
`@app/contract` first and treat it as not found, as the profile screen
does. `not_available` from a profile call
means profiles are switched off: drop the profile controls and go home.

`requestSignInCode` succeeds whether or not a code is sent: the API gives the
same answer for every address. Show the code screen either way.

## Sessions

How the session is carried depends on the platform, and the client takes care
of it for the calls marked "needed" above.

- **Web.** The browser holds the session in a cookie that page scripts cannot
  read. The client sends those calls, and `verifySignInCode`, with
  `credentials: 'include'`, and no other call. It never sends an
  `Authorization` header and never calls `getSessionToken`. The answer to
  `verifySignInCode` has no `sessionToken`.
- **Android and iOS.** The answer to `verifySignInCode` carries `sessionToken`,
  once. The app stores it in the device's protected storage and passes
  `getSessionToken`, which the client asks before each call that needs a
  session and sends as `Authorization: Bearer`. `getSessionToken` may return a
  promise; it returns `null` when there is no token and must not throw. The
  app removes the stored token after `signOut`, after `deleteAccount`
  succeeds, and when `onSignInRequired` is called.

`onSignInRequired` is called whenever any call is answered `sign_in_required`,
and the call itself still resolves with that error. At start-up `getAccount`
is how the app finds out whether the person is signed in, so
`sign_in_required` there means "signed out" and needs no message; later it
means the session ended, and the app returns to the sign-in screen and says
so. The example below shows both.

## Failure codes

`error.code` is one of the API's error codes from `@app/contract` or one of
three codes the client adds for requests that got no usable answer. A server
error also has `status`, `message` (for developers) and `requestId`.

| Code                                                                                            | Source | Meaning                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `update_required`                                                                               | server | The installed Android or iOS version is below the minimum. `onUpdateRequired` is called.                                                                                            |
| `sign_in_required`                                                                              | server | The call needs a session and there is none, or it has ended. `onSignInRequired` is called.                                                                                          |
| `too_many_requests`                                                                             | server | A limit was reached. `error.retryAfterSeconds` says how long to wait, when the API gave it.                                                                                         |
| `code_not_accepted`                                                                             | server | The code did not work: wrong, expired, used, replaced or tried too often. The API does not say which.                                                                               |
| `invitation_not_valid`                                                                          | server | The invitation cannot be used: used, expired, revoked or unknown. The API does not say which.                                                                                       |
| `client_identification_required`, `invalid_request`, `not_found`, `not_ready`, `internal_error` | server | The API's standard error response, with `status`, `message` (for developers) and `requestId`. `invalid_request` adds `fields`.                                                      |
| `timeout`                                                                                       | client | No complete answer within the time limit.                                                                                                                                           |
| `network_error`                                                                                 | client | The request could not be sent or the connection failed.                                                                                                                             |
| `unexpected_response`                                                                           | client | Something answered, but not in the shape of the contract: a proxy error page, a body that fails validation, a success with no JSON body, or an error code this build does not know. |

Show wording from `@app/i18n` chosen by `code`. Never show `message`.

## Examples

Start-up:

```ts
// examples/usage.ts
import { createApiClient } from '@app/api-client';

const api = createApiClient({
  baseUrl: 'https://api.example.test',
  platform: 'android',
  version: '1.4.0',
  onUpdateRequired: () => {
    // Replace the app's content with the update-required screen.
  },
});

/** Decides which screen to show after start-up. Calls never throw for a failed request. */
export async function start() {
  const result = await api.getConfig();
  if (result.ok) {
    return { screen: 'home', featureFlags: result.data.featureFlags } as const;
  }

  switch (result.error.code) {
    case 'update_required':
      return { screen: 'update-required' } as const;
    default:
      // No network, a timeout, or a failure on the server: same message, with retry.
      return { screen: 'cannot-connect' } as const;
  }
}
```

Signing in:

```ts
// examples/sign-in.ts
// Signing in with the client, on any platform.
import type { ApiError } from '@app/api-client';
import { createApiClient } from '@app/api-client';

/** Where an Android or iOS app keeps the session token: the device's protected storage. */
declare const tokenStore: {
  read(): Promise<string | null>;
  write(token: string): Promise<void>;
  remove(): Promise<void>;
};
/** Returns to the sign-in screen and says the person needs to sign in again. */
declare function showSignInAgain(): void;

let signedIn = false;

const api = createApiClient({
  baseUrl: 'https://api.example.test',
  platform: 'ios',
  version: '1.4.0',
  // Android and iOS: asked before every call that needs a session. On web,
  // leave it out: the browser carries the session in a cookie.
  getSessionToken: () => tokenStore.read(),
  // Any call that needs a session and has none, or one that has ended.
  onSignInRequired: () => {
    void tokenStore.remove();
    // At start-up nobody was signed in yet: `start` below shows the sign-in
    // screen with no message. Later, the session ended while it was in use.
    if (signedIn) showSignInAgain();
    signedIn = false;
  },
});

/** At start-up: read the configuration and find out whether the person is signed in. */
export async function start() {
  const [config, account] = await Promise.all([api.getConfig(), api.getAccount()]);
  if (!config.ok) return { screen: 'cannot-connect' } as const;
  if (account.ok) {
    signedIn = true;
    return { screen: 'home', email: account.data.email } as const;
  }
  // `sign_in_required` here simply means signed out. Anything else is a failure.
  return account.error.code === 'sign_in_required'
    ? ({ screen: 'sign-in' } as const)
    : ({ screen: 'cannot-connect' } as const);
}

/** How long to wait after `too_many_requests`, in whole minutes, when the API said. */
function minutesToWait(error: ApiError): number | undefined {
  if (error.source !== 'server' || error.retryAfterSeconds === undefined) return undefined;
  return Math.max(1, Math.ceil(error.retryAfterSeconds / 60));
}

/** The person entered their address. The answer is the same whether or not it has an account. */
export async function askForCode(email: string) {
  const result = await api.requestSignInCode({ email });
  if (result.ok) return { screen: 'enter-code' } as const;
  switch (result.error.code) {
    case 'too_many_requests':
      return { screen: 'sign-in', problem: 'wait', minutes: minutesToWait(result.error) } as const;
    case 'invalid_request':
      return { screen: 'sign-in', problem: 'not-an-email-address' } as const;
    default:
      return { screen: 'sign-in', problem: 'cannot-connect' } as const;
  }
}

/** The person entered the code from the email. */
export async function enterCode(email: string, code: string) {
  const result = await api.verifySignInCode({ email, code });
  if (result.ok) {
    // Android and iOS are given the token once. A browser never is.
    if (result.data.sessionToken) await tokenStore.write(result.data.sessionToken);
    signedIn = true;
    return { screen: 'home', email: result.data.account.email } as const;
  }
  switch (result.error.code) {
    case 'code_not_accepted':
      // One message, whatever was wrong with the code.
      return { screen: 'enter-code', problem: 'code-did-not-work' } as const;
    case 'invitation_not_valid':
      return { screen: 'invitation-not-valid' } as const;
    case 'too_many_requests':
      return {
        screen: 'enter-code',
        problem: 'wait',
        minutes: minutesToWait(result.error),
      } as const;
    default:
      return { screen: 'enter-code', problem: 'cannot-connect' } as const;
  }
}

/** The person chose to sign out. The session ends on the server; the token goes either way. */
export async function signOut() {
  signedIn = false;
  await api.signOut();
  await tokenStore.remove();
  return { screen: 'sign-in' } as const;
}
```

## Calling from a browser

The identification headers are not on the browser's list of simple headers,
and neither is a JSON body, so a cross-origin call from the member web app is
preceded by a preflight request. The API must allow `X-Client-Platform`,
`X-Client-Version` and `Content-Type`, and the `POST` and `DELETE` methods,
for its configured origins.

Calls that carry the session are sent with credentials, so for those the API
must also answer the member web app's origin with
`Access-Control-Allow-Credentials: true`. A call that needs no session is sent
without credentials, so the public site can call `getConfig` without ever
carrying a member's cookie.

## Adding a call

Add the route and its schemas to `@app/contract` first, then add a method next
to `getConfig` in `src/client.ts` that passes the route's entry, and the body
if it has one, to the shared `send` function in `src/send.ts`. Identification,
the session, the time limit and error handling come with it.

## Tests

The unit tests start a real HTTP server on a local port to stand in for the
API, so the time limit and connection failures are exercised for real.
`test/send.test.ts` covers what every call shares; `test/sign-in-calls.test.ts`
covers each sign-in, session and account call.

## Commands

Run from the repository root.

| Command                                   | What it does                                                |
| ----------------------------------------- | ----------------------------------------------------------- |
| `pnpm --filter @app/api-client test`      | Runs the unit tests.                                        |
| `pnpm --filter @app/api-client typecheck` | Type-checks the package, its tests and the README examples. |
