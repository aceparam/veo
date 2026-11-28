# @app/api-client

The typed client that the member app and the public site use to call the API.
It is built on `@app/contract`, so the paths, headers, response shapes and
error codes it uses are the ones the server uses.

Every request:

- carries the client platform and app version (`X-Client-Platform`,
  `X-Client-Version`);
- is abandoned after a fixed limit of 10 seconds (`REQUEST_TIMEOUT_MS`), which
  covers reading the response body as well as waiting for it;
- resolves to a result instead of throwing, and a failure carries a code to
  switch on.

The package uses only `fetch`, `AbortController` and timers, which browsers,
React Native and Node all provide. It is consumed as source: there is no build
step.

## Entry points

### `@app/api-client`

| Export                                     | What it is                                                                                                                                                                                                      |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createApiClient(options)`                 | Creates the client. Options: `baseUrl` (the API origin, without `/v1`), `platform`, `version`, and optionally `onUpdateRequired`, `fetch` and `timeoutMs`. Throws only if `platform` or `version` is not valid. |
| `ApiClient`                                | `getConfig()` for `GET /v1/config` and `getHealth()` for `GET /v1/health`.                                                                                                                                      |
| `ApiResult<T>`                             | `{ ok: true, data }` or `{ ok: false, error }`.                                                                                                                                                                 |
| `ApiError`, `ServerError`, `ClientFailure` | A failure. `error.source` says whether the API answered (`'server'`) or no usable answer arrived (`'client'`).                                                                                                  |
| `clientFailureCodes`, `ClientFailureCode`  | `timeout`, `network_error`, `unexpected_response`.                                                                                                                                                              |
| `REQUEST_TIMEOUT_MS`                       | The fixed time limit, 10 000 ms.                                                                                                                                                                                |

## Failure codes

`error.code` is one of the API's error codes from `@app/contract` or one of
three codes the client adds for requests that got no usable answer.

| Code                                                                                            | Source | Meaning                                                                                                                                                |
| ----------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `update_required`                                                                               | server | The installed Android or iOS version is below the minimum. `onUpdateRequired` is called.                                                               |
| `client_identification_required`, `invalid_request`, `not_found`, `not_ready`, `internal_error` | server | The API's standard error response, with `status`, `message` (for developers) and `requestId`.                                                          |
| `timeout`                                                                                       | client | No complete answer within the time limit.                                                                                                              |
| `network_error`                                                                                 | client | The request could not be sent or the connection failed.                                                                                                |
| `unexpected_response`                                                                           | client | Something answered, but not in the shape of the contract: a proxy error page, a body that fails validation, or an error code this build does not know. |

Show wording from `@app/i18n` chosen by `code`. Never show `message`.

## Example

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

## Calling from a browser

The identification headers are not on the browser's list of simple headers, so
a cross-origin call from the member web app is preceded by a preflight
request. The API must allow `X-Client-Platform` and `X-Client-Version` for its
configured origins.

## Adding a call

Add the route and its response schema to `@app/contract` first, then add a
method next to `getConfig` in `src/client.ts` that passes the path and schema
to the shared `get` function. Identification, the time limit and error
handling come with it.

## Tests

The unit tests start a real HTTP server on a local port to stand in for the
API, so the time limit and connection failures are exercised for real.

## Commands

Run from the repository root.

| Command                                   | What it does                                               |
| ----------------------------------------- | ---------------------------------------------------------- |
| `pnpm --filter @app/api-client test`      | Runs the unit tests.                                       |
| `pnpm --filter @app/api-client typecheck` | Type-checks the package, its tests and the README example. |
