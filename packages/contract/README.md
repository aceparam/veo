# @app/contract

The API contract, defined once and used by the server and by every client:
[zod](https://zod.dev) schemas for requests and responses, the closed list of
error codes, the client identification headers, a version comparison helper,
and the OpenAPI document generated from them.

The package is plain TypeScript with no dependency on Node or the browser, so
it runs unchanged in the API, the member app (Android, iOS, web) and the
public site. It is consumed as source: there is no build step.

## Rules this package enforces

- **Requests are strict.** Request input is parsed with strict schemas, and
  the server validates again whatever a client already checked.
- **Responses are read leniently.** Response schemas drop properties they do
  not define, and a client ignores feature flags it does not know, so a newer
  server never breaks an installed app.
- **Changes are additive only.** A released field, route or error code is
  never removed, renamed or retyped. `openapi/v1.json` is the published
  baseline that the compatibility check compares against.
- **Identifiers and cursors are opaque strings.** Use `opaqueIdSchema` and
  `cursorSchema`, and never add a format, pattern or length to them.
- **Clients switch on error codes,** never on message text. `message` is for
  developers and logs.

## Entry points

### `@app/contract`

| Export                                                                                  | What it is                                                                                                                                |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `API_PREFIX`, `apiPaths`, `routes`, `routeErrorCodes`                                   | The `/v1` prefix, the path of each route, and each route's method, identification rule, response and error codes.                         |
| `errorCodes`, `ErrorCode`, `errorCodeSchema`, `isErrorCode`                             | The closed list: `not_found`, `invalid_request`, `internal_error`, `not_ready`, `client_identification_required`, `update_required`.      |
| `errorStatus`                                                                           | The HTTP status sent with each code (404, 400, 500, 503, 400, 426).                                                                       |
| `errorResponseSchema`, `ErrorResponse`, `invalidFieldSchema`, `InvalidField`            | The body of every error: `code`, `message`, `requestId`, and `fields` for `invalid_request`.                                              |
| `receivedErrorResponseSchema`                                                           | The same body as a released client reads it: an unknown `code` is kept as a string instead of failing the parse.                          |
| `healthResponseSchema`, `readinessResponseSchema`                                       | `GET /v1/health` answers `{ status: 'ok' }`; `GET /v1/health/ready` answers `{ status: 'ready' }`, or 503 with `not_ready`.               |
| `configResponseSchema`, `minimumVersionsSchema`, `featureFlagsSchema`                   | `GET /v1/config`: `minimumVersions` for `android` and `ios`, and `featureFlags` as named booleans.                                        |
| `isUpdateRequired`, `isFeatureEnabled`                                                  | Whether an Android or iOS version is below its minimum (never true for web), and whether a flag is present and on.                        |
| `CLIENT_PLATFORM_HEADER`, `CLIENT_VERSION_HEADER`, `REQUEST_ID_HEADER`                  | `X-Client-Platform`, `X-Client-Version`, `X-Request-Id`.                                                                                  |
| `clientPlatforms`, `ClientPlatform`, `versionedPlatforms`                               | `android`, `ios`, `web`; the first two are held to a minimum version.                                                                     |
| `clientIdentificationSchema`, `clientIdentificationHeaders`, `readClientIdentification` | The strict identification schema, the headers a client sends, and the server-side reader that reports which header is missing or invalid. |
| `versionSchema`, `parseVersion`, `compareVersions`, `isVersionAtLeast`                  | Semantic Versioning 2.0.0 validation and ordering. `compareVersions` throws on input that is not a version.                               |
| `opaqueIdSchema`, `cursorSchema`                                                        | Plain string schemas for identifiers and pagination cursors.                                                                              |

### `@app/contract/openapi`

`buildOpenApiDocument()` builds the OpenAPI 3.0 document from `routes`, and
`serializeOpenApiDocument()` gives its exact published text. Only the server
and tooling import this entry point; clients do not need it.

### `@app/contract/openapi/v1.json`

The committed document. It is generated, so do not edit it by hand.

## Examples

On the server:

```ts
// examples/server.ts
// How the API uses the contract to check who is calling and to answer in the
// standard error shape. `getHeader` is whatever the server framework offers
// for reading a request header.
import type { ErrorCode, ErrorResponse, MinimumVersions } from '@app/contract';
import { errorStatus, isUpdateRequired, readClientIdentification } from '@app/contract';

function refuse(code: ErrorCode, message: string, requestId: string) {
  const body: ErrorResponse = { code, message, requestId };
  return { status: errorStatus[code], body };
}

/** Returns the error to send, or `null` when the request may proceed. */
export function checkClient(
  getHeader: (name: string) => string | undefined,
  minimumVersions: MinimumVersions,
  requestId: string,
) {
  const result = readClientIdentification(getHeader);
  if (!result.ok) {
    const headers = result.problems.map((problem) => problem.header).join(', ');
    return refuse('client_identification_required', `Send ${headers}.`, requestId);
  }
  if (isUpdateRequired(result.identification, minimumVersions)) {
    return refuse('update_required', 'This app version is no longer supported.', requestId);
  }
  return null;
}
```

In a client:

```ts
// examples/client.ts
// How a client reads a response: parse it with the schema, which drops
// anything this build does not know, then act only on what it recognises.
import { configResponseSchema, isFeatureEnabled, isUpdateRequired } from '@app/contract';

export function readConfig(body: unknown) {
  const parsed = configResponseSchema.safeParse(body);
  if (!parsed.success) return null;

  const { minimumVersions, featureFlags } = parsed.data;
  return {
    mustUpdate: isUpdateRequired({ platform: 'android', version: '1.4.0' }, minimumVersions),
    showNewHome: isFeatureEnabled(featureFlags, 'newHome'),
  };
}
```

Generating the document:

```ts
// examples/openapi.ts
// The OpenAPI document as text, exactly as it is committed in openapi/v1.json.
import { buildOpenApiDocument, serializeOpenApiDocument } from '@app/contract/openapi';

export const publishedDocument = serializeOpenApiDocument(buildOpenApiDocument());
```

## Adding to the contract

1. Add or extend a schema under `src/`. New response fields must be optional
   for clients that do not know them; new request fields must be optional so
   older apps can keep calling.
2. For a new route, add an entry to `routes` in `src/routes.ts` and its path
   to `apiPaths`.
3. Run `pnpm --filter @app/contract openapi:generate` and commit the updated
   `openapi/v1.json` with the change.

## Commands

Run from the repository root.

| Command                                        | What it does                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------- |
| `pnpm --filter @app/contract test`             | Runs the unit tests, including the check that `openapi/v1.json` matches the contract. |
| `pnpm --filter @app/contract typecheck`        | Type-checks the package, its tests and the README examples.                           |
| `pnpm --filter @app/contract openapi:generate` | Rewrites `openapi/v1.json` from the contract.                                         |
| `pnpm --filter @app/contract openapi:check`    | Fails if `openapi/v1.json` is out of date.                                            |
