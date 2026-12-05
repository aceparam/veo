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
- **A route is its method and path together.** `GET /v1/account` and
  `DELETE /v1/account` are two routes. `routeKey` gives that pair.
- **Every success has a JSON body,** an empty object when there is nothing to
  return, so a client reads every response the same way.

## Entry points

### `@app/contract`

| Export                                                                                                                                                 | What it is                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `API_PREFIX`, `apiPaths`, `routes`, `RouteName`, `RouteDefinition`                                                                                     | The `/v1` prefix, the path of each route, and the route table: each route's method, path, identification, version and session rules, request body, success status and body, and error codes.                                                                                                                                                                                                                                          |
| `routeMethods`, `RouteMethod`, `routeKey`, `routeErrorCodes`                                                                                           | `GET`, `POST`, `PUT` and `DELETE`; the method and path that identify a route, such as `GET /v1/config`; and every error code a route can answer with, including the ones its rules imply.                                                                                                                                                                                                                                             |
| `PathParameter`, `pathParameterNames`, `fillPath`, `isPathParameterValue`                                                                              | A parameter of a route's path, written `{name}` in the path and described in the route's `params` (what it means is in `routeDocumentation`); the names a path holds; the path with each parameter filled in and encoded (a `.` too), so a value can add no segment, query or fragment; and whether a value can fill one at all: `fillPath` throws for an empty value, `.` or `..`, which name another path however they are encoded. |
| `emptyResponseSchema`, `EmptyResponse`                                                                                                                 | The body of a success with nothing to return: `{}`.                                                                                                                                                                                                                                                                                                                                                                                   |
| `errorCodes`, `ErrorCode`, `errorCodeSchema`, `isErrorCode`                                                                                            | The closed list: `not_found`, `invalid_request`, `internal_error`, `not_ready`, `client_identification_required`, `update_required`, `sign_in_required`, `too_many_requests`, `code_not_accepted`, `invitation_not_valid`, `not_available`.                                                                                                                                                                                           |
| `errorStatus`                                                                                                                                          | The HTTP status sent with each code, in that order: 404, 400, 500, 503, 400, 426, 401, 429, 400, 400, 404. `not_available` is a feature that is switched off.                                                                                                                                                                                                                                                                         |
| `errorResponseSchema`, `ErrorResponse`, `invalidFieldSchema`, `InvalidField`                                                                           | The body of every error: `code`, `message`, `requestId`, with `fields` for `invalid_request` and `retryAfterSeconds` for `too_many_requests`.                                                                                                                                                                                                                                                                                         |
| `receivedErrorResponseSchema`                                                                                                                          | The same body as a released client reads it: an unknown `code` is kept as a string instead of failing the parse.                                                                                                                                                                                                                                                                                                                      |
| `healthResponseSchema`, `readinessResponseSchema`                                                                                                      | `GET /v1/health` answers `{ status: 'ok' }`; `GET /v1/health/ready` answers `{ status: 'ready', lastPurgeAt? }`, or 503 with `not_ready`. `lastPurgeAt` is when the scheduled purge last succeeded, for monitoring; no app reads it.                                                                                                                                                                                                  |
| `configResponseSchema`, `minimumVersionsSchema`, `featureFlagsSchema`                                                                                  | `GET /v1/config`: `minimumVersions` for `android` and `ios`, `featureFlags` as named booleans, optionally `documents`, and `signInCodeLength`, which this service always sends and a client reads as optional.                                                                                                                                                                                                                        |
| `documentsSchema`, `documentSchema`, `Documents`, `DocumentReference`                                                                                  | `documents` in the configuration: `terms` and `privacyNotice`, each with `version` and `url`, and `ageDeclaration` with `version`. What a person is shown at sign-up.                                                                                                                                                                                                                                                                 |
| `isUpdateRequired`, `isFeatureEnabled`                                                                                                                 | Whether an Android or iOS version is below its minimum (never true for web), and whether a flag is present and on.                                                                                                                                                                                                                                                                                                                    |
| `emailAddressSchema`, `EMAIL_ADDRESS_MAX_LENGTH`                                                                                                       | An email address as typed. Checks the shape only, against a deliberately narrow grammar (below); drops surrounding spaces and lowers capitals, so parsing gives the normalised address.                                                                                                                                                                                                                                               |
| `signInCodeSchema`, `SIGN_IN_CODE_LENGTH`, `SIGN_IN_CODE_LIFETIME_MINUTES`, `ACCEPTED_SIGN_IN_CODE_LENGTHS`, `SIGN_IN_CODE_MAX_INPUT_LENGTH`           | A code sent by email: eight digits, usable for 10 minutes. The app counts the 10 minutes itself. In a request: ASCII digits, spaces and hyphens, at most 20 characters, then six or eight digits once spaces and hyphens are dropped; six only for apps built before codes had eight, and no six-digit code is issued.                                                                                                                |
| `invitationCodeSchema`                                                                                                                                 | An invitation code as issued. Opaque; only its length is bounded.                                                                                                                                                                                                                                                                                                                                                                     |
| `checkInvitationRequestSchema`, `CheckInvitationRequest`                                                                                               | `POST /v1/invitations/check`: `{ invitationCode }`.                                                                                                                                                                                                                                                                                                                                                                                   |
| `signInCodeRequestSchema`, `SignInCodeRequest`, `signUpSchema`, `acceptedAgreementsSchema`, `AcceptedAgreements`, `documentVersionSchema`              | `POST /v1/sign-in/codes`: `{ email }` to sign in, or `{ email, signUp: { invitationCode, agreements } }` to create an account. `agreements` gives the version shown for each of `age18OrOver`, `emailUse` and `terms`; all three are required.                                                                                                                                                                                        |
| `verifySignInCodeRequestSchema`, `VerifySignInCodeRequest`, `sessionResponseSchema`, `SessionResponse`                                                 | `POST /v1/sign-in/sessions`: `{ email, code }` in; `{ account, sessionToken? }` out. `sessionToken` is given to Android and iOS only, never to a browser.                                                                                                                                                                                                                                                                             |
| `accountResponseSchema`, `AccountResponse`, `accountAgreementsSchema`, `recordedAgreementSchema`, `agreementKinds`, `AgreementKind`, `timestampSchema` | `GET /v1/account`: `email`, `joinedAt`, and `agreements` with `{ version, acceptedAt }` for each of `age18OrOver`, `emailUse` and `terms`. Times are ISO 8601 text in UTC.                                                                                                                                                                                                                                                            |
| `deleteAccountRequestSchema`, `DeleteAccountRequest`, `CLOSED_ACCOUNT_RETENTION_DAYS`, `EMAIL_SERVICE_RETENTION_DAYS`, `EMAIL_SERVICE_COUNTRY`         | `DELETE /v1/account`: `{ code }`. The closed-account record is kept for 180 days. The email delivery service keeps its own record of an email for up to 30 days, in the country whose code is `EMAIL_SERVICE_COUNTRY`.                                                                                                                                                                                                                |
| `SESSION_IDLE_DAYS`, `SESSION_MAX_DAYS`, `ENDED_SESSION_RETENTION_DAYS`, `ACCOUNT_EVENT_RETENTION_DAYS`                                                | How long a session lasts, and how long the records of sessions and of account events are kept. See [Periods](#periods).                                                                                                                                                                                                                                                                                                               |
| `INVITATION_LIFETIME_DAYS`, `INVITATION_RETENTION_DAYS`, `PENDING_CODE_RETENTION_HOURS`, `LIMIT_COUNT_RETENTION_HOURS`                                 | How long an invitation can be used and its record is kept, and how long an unused code and a limit count stay stored. See [Periods](#periods).                                                                                                                                                                                                                                                                                        |
| `CLIENT_PLATFORM_HEADER`, `CLIENT_VERSION_HEADER`, `REQUEST_ID_HEADER`                                                                                 | `X-Client-Platform`, `X-Client-Version`, `X-Request-Id`.                                                                                                                                                                                                                                                                                                                                                                              |
| `clientPlatforms`, `ClientPlatform`, `versionedPlatforms`                                                                                              | `android`, `ios`, `web`; the first two are held to a minimum version.                                                                                                                                                                                                                                                                                                                                                                 |
| `clientIdentificationSchema`, `clientIdentificationHeaders`, `readClientIdentification`                                                                | The strict identification schema, the headers a client sends, and the server-side reader that reports which header is missing or invalid.                                                                                                                                                                                                                                                                                             |
| `versionSchema`, `parseVersion`, `compareVersions`, `isVersionAtLeast`                                                                                 | Semantic Versioning 2.0.0 validation and ordering. `compareVersions` throws on input that is not a version.                                                                                                                                                                                                                                                                                                                           |
| `opaqueIdSchema`, `cursorSchema`                                                                                                                       | Plain string schemas for identifiers and pagination cursors.                                                                                                                                                                                                                                                                                                                                                                          |
| `profileInputSchema({ currentYear, countGraphemes, productName? })`, `ProfileInput`, `ParsedProfileInput`, `profileInputShapeSchema`                   | `PUT /v1/profile`: the text rules of a profile (below), built with the year in India and a way of counting characters, and the shape the route is published with.                                                                                                                                                                                                                                                                     |
| `profileTextProblems`, `ProfileTextProblem`, `profileTextProblemMessages`, `normaliseProfileText`, `RESERVED_DISPLAY_NAMES`                            | The rules on one field's text, the reasons a text is refused, and NFC with the ends trimmed.                                                                                                                                                                                                                                                                                                                                          |
| `PROFILE_TEXT_LIMITS`, `PROFILE_CODE_POINTS_PER_CHARACTER`, `PROFILE_EARLIEST_YEAR_LEFT`, `PROFILE_MAX_COMBINING_MARKS`                                | 60 characters for the name and 80 for the employer and the role, as people see them, and four code points a character at most; 1960; four marks.                                                                                                                                                                                                                                                                                      |
| `segmenterGraphemeCounter`, `GraphemeCounter`, `currentYearInIndia`                                                                                    | Counting characters with `Intl.Segmenter` (Hermes needs the member app's polyfill), and the year in India at a moment.                                                                                                                                                                                                                                                                                                                |
| `profileSchema`, `Profile`, `ownProfileResponseSchema`, `memberListEntrySchema`, `membersResponseSchema`, `MEMBERS_LIST_MAX`, `profileAgreementSchema` | A profile as members see it; `GET /v1/profile`; one entry and the whole of `GET /v1/members`, at most 500; the agreement to show a profile, as the versions of the terms and the privacy notice shown.                                                                                                                                                                                                                                |
| `FEATURE_PROFILES`, `REMOVED_PROFILE_RETENTION_DAYS`                                                                                                   | The flag `profiles` in `GET /v1/config`, and the 180 days a profile the operator removed is kept.                                                                                                                                                                                                                                                                                                                                     |

### `@app/contract/openapi`

`buildOpenApiDocument()` builds the OpenAPI 3.0 document from `routes` and
`routeDocumentation`, and `serializeOpenApiDocument()` gives its exact
published text. `routeDocumentation` (`RouteDocumentation`) holds the
sentences each route is published with: its summary, what its success
means and what each path parameter is, by route name. They are here, not in
`routes`, because every client imports `routes` and none imports this entry
point, so the member app's first page does not carry them; a new route adds
its sentences here, and the type refuses a route without them. Only the
server and tooling import this entry point; clients do not need it.

### `@app/contract/openapi/v1.json`

The committed document. It is generated, so do not edit it by hand.

## Routes

Every route except the two health routes needs the client identification
headers, and every route except those two and `/v1/config` refuses an outdated
Android or iOS app with `update_required`. Those codes, and `internal_error`,
are left out of the last column.

| Name                         | Route                                 | Session  | Request body         | Success                                                               | Other error codes                                                                   |
| ---------------------------- | ------------------------------------- | -------- | -------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `health`                     | `GET /v1/health`                      | no       | none                 | 200 `{ status }`                                                      | none                                                                                |
| `readiness`                  | `GET /v1/health/ready`                | no       | none                 | 200 `{ status, lastPurgeAt? }`                                        | `not_ready`                                                                         |
| `config`                     | `GET /v1/config`                      | no       | none                 | 200 `{ minimumVersions, featureFlags, documents?, signInCodeLength }` | none                                                                                |
| `checkInvitation`            | `POST /v1/invitations/check`          | no       | `{ invitationCode }` | 200 `{}`                                                              | `invalid_request`, `invitation_not_valid`, `too_many_requests`                      |
| `requestSignInCode`          | `POST /v1/sign-in/codes`              | no       | `{ email, signUp? }` | 202 `{}`                                                              | `invalid_request`, `too_many_requests`                                              |
| `verifySignInCode`           | `POST /v1/sign-in/sessions`           | no       | `{ email, code }`    | 200 `{ account, sessionToken? }`                                      | `invalid_request`, `code_not_accepted`, `invitation_not_valid`, `too_many_requests` |
| `signOut`                    | `DELETE /v1/sign-in/sessions/current` | required | none                 | 200 `{}`                                                              | `sign_in_required`                                                                  |
| `account`                    | `GET /v1/account`                     | required | none                 | 200 `{ email, joinedAt, agreements }`                                 | `sign_in_required`                                                                  |
| `requestAccountDeletionCode` | `POST /v1/account/deletion-codes`     | required | none                 | 202 `{}`                                                              | `sign_in_required`, `too_many_requests`                                             |
| `deleteAccount`              | `DELETE /v1/account`                  | required | `{ code }`           | 200 `{}`                                                              | `sign_in_required`, `invalid_request`, `code_not_accepted`, `too_many_requests`     |
| `profile`                    | `GET /v1/profile`                     | required | none                 | 200 `{ profile }`, `null` when there is none                          | `sign_in_required`, `too_many_requests`                                             |
| `saveProfile`                | `PUT /v1/profile`                     | required | the fields to change | 200 the profile                                                       | `sign_in_required`, `invalid_request`, `not_available`, `too_many_requests`         |
| `deleteProfile`              | `DELETE /v1/profile`                  | required | none                 | 200 `{}`                                                              | `sign_in_required`                                                                  |
| `members`                    | `GET /v1/members`                     | required | none                 | 200 `{ members }`                                                     | `sign_in_required`, `not_available`, `too_many_requests`                            |
| `member`                     | `GET /v1/members/{profileId}`         | required | none                 | 200 the profile                                                       | `sign_in_required`, `not_found`, `not_available`, `too_many_requests`               |

What the sign-in routes are careful about:

- `requestSignInCode` answers 202 with an empty body whatever the address, so
  nobody can learn who has an account. It never answers
  `invitation_not_valid`; only `checkInvitation` and `verifySignInCode` do.
- `code_not_accepted` is the one answer for a code that is wrong, expired,
  used, replaced by a newer one or tried too often. It does not say which.
- `invitation_not_valid` is the one answer for an invitation that is used,
  expired, revoked or unknown.
- A route that needs a session takes it from the session cookie in a browser
  and from `Authorization: Bearer` on Android and iOS. The contract does not
  name the cookie: page scripts never read it.
- The three agreements map to the documents in the configuration:
  `age18OrOver` is sent at `documents.ageDeclaration.version`, `emailUse` at
  `documents.privacyNotice.version`, and `terms` at `documents.terms.version`.

What the profile routes are careful about (`add-member-profiles`):

- `not_available` (404) means profiles are switched off. It is answered
  after the session is checked, so someone signed out is told
  `sign_in_required` whether they are on or off. A member's own `GET` and
  `DELETE` are answered either way.
- `GET /v1/members/{profileId}` answers the one `not_found` for a profile
  that is unknown, deleted, hidden or of a suspended member.
- A member always sees their own profile, in `GET /v1/members` and at
  `GET /v1/members/{profileId}`, whether or not it is hidden, held or
  without a current agreement, and nothing in the answer says which; so a
  member cannot tell from the app that their profile is hidden from others.
- A profile never carries an email address, an account or a time.
- **The text rules**, which the app and the API share through
  `profileInputSchema`: each field is NFC and trimmed; it may not hold a
  control, a lone surrogate, private use, an unassigned code point, a line
  or paragraph separator, or a format character other than the joiners
  U+200C and U+200D (so no character that reverses or hides text); nor a
  default-ignorable character (`DEFAULT_IGNORABLE`, written out and held
  to Unicode's list by a test) other than those joiners and the emoji
  selectors U+FE0E and U+FE0F straight after a character, nor the braille
  blank U+2800, so a name cannot be made of fillers drawn as nothing; a
  character carries at most four combining marks; the name needs a letter
  or digit that is drawn and is not a reserved name; and each field has two limits, in
  characters as people see them and four times that in code points. The
  year is from 1960 to the current year in India. The server's answer
  wins.

### What counts as an email address

`emailAddressSchema` accepts less than the standards for email do, on
purpose. Once surrounding spaces are dropped, an address is:

- before the `@`, one or more of: unaccented letters, digits and `.` `_` `%`
  `+` `-`;
- after it, labels of unaccented letters, digits and `-`, joined by dots, with
  at least one dot and a last label of two or more letters;
- at most 254 characters in all.

So `asha.rao+pilot@example.co.in` is an address, and none of these is:
`a<b>,c;d@x.test`, `victim@x.com,foo.bar`, an address with an accented letter
or in another script, or anything holding a quotation mark, a bracket, a
space or a control character. Those are the characters that mean something in
the header of an email, or that let one mailbox be written in two ways. The
app and the API use this one schema, so they agree; an address it refuses
cannot be used with the service.

A label after the `@` cannot be empty, so a domain never starts or ends with
a dot or has two in a row. Nothing more is policed: not dots before the `@`,
not hyphens at the ends of a label. The pattern is checked before capitals
are lowered, because a few characters outside ASCII turn into ASCII letters
when lowered.

## Periods

How long things last, and how long records are kept, wherever the service
itself enforces the number. The API expires and purges by these constants,
and the inventory in `@app/i18n/facts` refers to them by name, so that the
privacy notice states the number the service works by.

| Constant                         | Value | What it is                                                                       | In               |
| -------------------------------- | ----- | -------------------------------------------------------------------------------- | ---------------- |
| `SIGN_IN_CODE_LIFETIME_MINUTES`  | 10    | A code sent by email can be used for this long.                                  | `src/sign-in.ts` |
| `PENDING_CODE_RETENTION_HOURS`   | 24    | A code that was never used is gone within this long: the purge takes it sooner.  | `src/periods.ts` |
| `LIMIT_COUNT_RETENTION_HOURS`    | 24    | A count kept to limit requests is gone within this long, in the same way.        | `src/periods.ts` |
| `SESSION_IDLE_DAYS`              | 90    | A session ends when it has not been used for this long.                          | `src/periods.ts` |
| `SESSION_MAX_DAYS`               | 180   | A session ends this long after it began, however recently it was used.           | `src/periods.ts` |
| `ENDED_SESSION_RETENTION_DAYS`   | 30    | The record of a session is kept this long after it ended or expired.             | `src/periods.ts` |
| `ACCOUNT_EVENT_RETENTION_DAYS`   | 90    | The record of an account event is kept this long.                                | `src/periods.ts` |
| `INVITATION_LIFETIME_DAYS`       | 14    | An invitation can be used for this long after it was created.                    | `src/periods.ts` |
| `INVITATION_RETENTION_DAYS`      | 30    | An invitation's record is kept this long after it was used or expired.           | `src/periods.ts` |
| `CLOSED_ACCOUNT_RETENTION_DAYS`  | 180   | The closed-account record is kept this long after an account is deleted.         | `src/account.ts` |
| `REMOVED_PROFILE_RETENTION_DAYS` | 180   | A profile the operator removed is kept this long, for the operator alone.        | `src/periods.ts` |
| `EMAIL_SERVICE_RETENTION_DAYS`   | 30    | The email delivery service's own period: not enforced here, and not ours to set. | `src/account.ts` |

A period is given as a whole number and named for its unit; the API turns it
into milliseconds where it uses it. `test/periods.test.ts` writes each number
out a second time, on purpose.

**Changing one** changes what the service does with people's data and what
the privacy notice says. It goes through a change to the specs
(`member-sign-in`, `member-account`), not an edit to one line.
`EMAIL_SERVICE_RETENTION_DAYS` restates a fact about another company, whose
source is recorded in `@app/i18n/facts` (`emailCompany.messageRetention`); a
test there fails when the two differ, so change both together, and only when
the delivery service or its period has changed. `EMAIL_SERVICE_COUNTRY`
(`src/account.ts`) restates the country that company is in
(`emailCompany.country`) in the same way: the sign-up screen states both.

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

Asking for a code to create an account:

```ts
// examples/sign-up.ts
// How the app asks for a code to create an account. The versions it sends
// back are the ones `GET /v1/config` gave it and it showed on the screen.
import type { ConfigResponse, SignInCodeRequest } from '@app/contract';
import { emailAddressSchema } from '@app/contract';

/** Returns the request to send, or `null` when sign-up cannot be offered or the address is not one. */
export function signUpRequest(
  config: ConfigResponse,
  typedEmail: string,
  invitationCode: string,
): SignInCodeRequest | null {
  // A quick check of the shape, to answer beside the field. The API checks again.
  const email = emailAddressSchema.safeParse(typedEmail);
  if (!email.success || !config.documents) return null;

  const { ageDeclaration, privacyNotice, terms } = config.documents;
  return {
    email: email.data,
    signUp: {
      invitationCode,
      // One version for each box the person ticked.
      agreements: {
        age18OrOver: ageDeclaration.version,
        emailUse: privacyNotice.version,
        terms: terms.version,
      },
    },
  };
}
```

Serving a route from the table:

```ts
// examples/route.ts
// How the API serves a route from the contract's table: the method, the path,
// the request schema and the success status all come from the route's entry.
import type { ErrorCode } from '@app/contract';
import { errorStatus, routeErrorCodes, routeKey, routes } from '@app/contract';

const route = routes.verifySignInCode;

/** "POST /v1/sign-in/sessions": a route is its method and its path together. */
export const key = routeKey(route);

/** Reads the body strictly: a field the contract does not define is refused. */
export function readBody(json: unknown) {
  const parsed = route.request.schema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** The status to answer with: the route's own for a success, the code's for an error. */
export function statusFor(outcome: 'success' | ErrorCode): number {
  if (outcome === 'success') return route.success.status;
  if (!routeErrorCodes(route).includes(outcome)) {
    throw new Error(`${key} does not publish ${outcome}`);
  }
  return errorStatus[outcome];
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
   older apps can keep calling. A request schema is a `z.strictObject`; a
   response schema is a `z.object`.
2. For a new route, add an entry to `routes` in `src/routes.ts` and its path
   to `apiPaths`. The entry gives the method, the path, whether client
   identification and a session are needed, the request body if there is one,
   the success status (200, or 202 when the work happens after the answer) and
   its body, and the error codes particular to the route. Use
   `emptyResponseSchema` when there is nothing to return. A route that
   changes something always requires client identification; a test fails
   otherwise.
3. For a new error code, add it to `errorCodes` and `errorStatus` in
   `src/errors.ts`. A code is never removed, so do not add one for a
   temporary state.
4. Run `pnpm --filter @app/contract openapi:generate` and commit the updated
   `openapi/v1.json` with the change.
5. In `apps/api`, give the route a handler in `src/app.ts` and a fixture in
   `test/support/route-fixtures.ts`. TypeScript refuses to compile until both
   exist.

## Commands

Run from the repository root.

| Command                                        | What it does                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------- |
| `pnpm --filter @app/contract test`             | Runs the unit tests, including the check that `openapi/v1.json` matches the contract. |
| `pnpm --filter @app/contract typecheck`        | Type-checks the package, its tests and the README examples.                           |
| `pnpm --filter @app/contract openapi:generate` | Rewrites `openapi/v1.json` from the contract.                                         |
| `pnpm --filter @app/contract openapi:check`    | Fails if `openapi/v1.json` is out of date.                                            |
