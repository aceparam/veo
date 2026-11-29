# Tasks

## 1. Shared machinery for routes that change things

- [x] 1.1 Extend the contract's route definition with a method, an optional request schema, the success status and a session rule, key routes by method and path in the contract, the OpenAPI builder and the API's route table, and make every success carry a JSON body; verify the existing routes and tests still pass and the OpenAPI baseline is unchanged
- [x] 1.2 Give the API client a general `send` that carries a body, sends credentials on web, takes a token provider on mobile and calls back on `sign_in_required`; verify with unit tests against a stubbed server for each behaviour
- [x] 1.3 Replace the contract test's bare-GET assumption with a fixture per route; verify it still proves that served routes equal the contract and the OpenAPI document
- [x] 1.4 Give each API test file its own database schema and make the clock, the limit sizes and the network-origin resolver injectable; verify the full API suite passes when files run in parallel

## 2. Contract, wording and client for sign-in

- [x] 2.1 Add the seven new routes, their schemas, the four new error codes and the optional `documents` field of `/v1/config` to `packages/contract`, with placeholder handlers in the API that answer "not implemented"; regenerate the OpenAPI baseline and verify the contract check reports the change as compatible
- [x] 2.2 Add the wording for every new screen, the short notice, every error message, the advice to use a personal address, and the sign-in and deletion emails with neutral subjects to `packages/i18n`; verify by test that each new key has English wording, that no subject contains a code placeholder, and that the product name still appears in one entry only
- [x] 2.3 Add typed sign-in, session and account calls to `packages/api-client` on top of `send`; verify with unit tests for each call, including `sign_in_required`, `too_many_requests` and `code_not_accepted`
- [x] 2.4 Update the READMEs of the three packages for the additions and verify their examples compile

## 3. API: storage, secrets, limits and retention

- [x] 3.1 Add the migration creating the member, invitation, sign-in code, session, agreement, closed-account, account-event and rate-limit tables; verify it applies to an empty database and is safe to run twice
- [x] 3.2 Add secret generation (unbiased digits), SHA-256 hashing, the HMAC over purpose, address and code, the daily-derived limit key and constant-time comparison, with the required `SIGN_IN_CODE_KEY`; verify by test that stored values never equal the secrets, that a code's HMAC differs by purpose and by address, that a short key or the placeholder on a non-local address stops start-up with a message naming it, and document key rotation in the README
- [x] 3.3 Add the rate-limit module counting in Postgres per purpose, with the required `TRUSTED_PROXY_HEADER` when not listening locally and a shared bucket when the origin is unknown; verify by test the limits, the reset after the window, separate counts for sign-in and deletion, and that no email address or network address is stored
- [x] 3.4 Add opportunistic purging and the `data:purge` command covering pending codes, limit rows, old sessions, old invitations, account events and closed accounts; verify by test with an injected clock that each is removed at its stated age and not before
- [x] 3.5 Add the account-event module; verify by test that each event stores only the account identifier, the kind and the time

## 4. API: invitations, sign-in and sessions

- [x] 4.1 Add `invite:create` with the constrained label, `invite:revoke`, and the invitation check route with its limit; verify by test that links carry the code in the fragment, that used, expired, revoked and unknown codes are refused alike, that a bad label is refused, and that no client route can create one
- [x] 4.2 Add the email sender interface, the required `EMAIL_SENDER` setting, the development sender and the test double, and the two emails built from the catalogue; verify by test the email content, that start-up refuses a missing setting, and that it refuses the development sender on any non-local address whatever `NODE_ENV` says
- [x] 4.3 Add the drainable background helper that catches failures, makes the code unusable and logs without the address, and drain it on `SIGTERM`; verify by test a delivery failure leaves no usable code and shutdown waits for a send in progress
- [x] 4.4 Add the request-a-code route: shape-only validation, identical work, 202, then the background decision; verify by test that member, invited newcomer, unknown address, suspended member and invalid invitation all receive the same response, that the response is returned before anything is stored or sent, that nothing is stored or sent for the last three, and that out-of-date agreement versions are refused as `invalid_request`
- [x] 4.5 Add the verify-a-code route with full re-checks, the atomic attempt count, and the single transaction that creates the account, claims the invitation and stores the agreements; verify by test: correct, wrong, expired, reused, superseded, wrong purpose, issued before suspension, twenty parallel wrong guesses allowing at most five, and two sign-ups racing for one invitation
- [x] 4.6 Add sessions: cookie delivery whenever an `Origin` header is present, bearer delivery otherwise, the `__Host-` cookie attributes, channel binding, the 90-day and 180-day limits, the hourly last-used update and `Cache-Control: no-store`; verify by test `sign_in_required` for missing, ended, expired and wrong-channel sessions, and that a request with an `Origin` header claiming a mobile platform never receives the secret in the body
- [x] 4.7 Add the origin rule for cookie requests with the separate `MEMBER_APP_ORIGIN` setting, allow the new methods and `Content-Type` cross-origin, and keep `Authorization` out of the allowed headers; verify by test that the member app origin succeeds with credentials, that the public site's origin and an unknown origin are refused, and that every state-changing route requires client identification
- [x] 4.8 Add sign-out; verify by test that the session is refused afterwards
- [x] 4.9 Add `account:suspend`, `account:restore` and `account:end-sessions`; verify by test that suspension ends sessions at once, that a suspended address is sent no code, and that each command records an account event
- [x] 4.10 Verify by test that codes, invitation codes, session secrets and email addresses appear in no log line and no error response across the flows above, apart from the development sender's output
- [x] 4.11 Update `apps/api/README.md` and `.env.example` for the new settings and commands, and verify each documented command runs as written

## 5. API: account

- [x] 5.1 Add the account route returning email, join date and agreements; verify by test with and without a session
- [x] 5.2 Add the deletion-code route with its own limit and the delete-account route; verify by test that a correct fresh code ends every session, removes the member, codes and agreements, writes one closed-account record with the purge date, and leaves the invitation used; that a wrong code or a sign-in code deletes nothing; that no route returns anything from a closed-account record; and that the address can join again with a new invitation and is unlinked

## 6. Member app: screens

- [x] 6.1 Change start-up to request configuration and the account together, show sign-in silently to a signed-out person and the home screen with their email address to a signed-in one, and return to sign-in with a message when a later call answers `sign_in_required`; verify with component tests on Android and iOS, including retry after cannot-connect
- [x] 6.2 Build the invitation, sign-up (email, the short notice, three unticked boxes with links, advice to use a personal address) and sign-in (with the contact address and reply time) screens; verify with component tests that a missing box is named, that an invalid address is refused beside the field, that the notice is on the screen itself, and that nothing typed is lost on an error
- [x] 6.3 Build the code entry screen with a numeric keypad, paste support, send-again, its own ten-minute timer, and the single not-accepted message; verify with component tests for not-accepted, expiry by the timer and too-many-requests with the wait shown
- [x] 6.4 Build the account screen showing email, join date and agreements with sign-out, and the delete-account screens that say what is removed, what is kept, for how long and why before a code is requested; verify with component tests including a wrong confirmation code
- [x] 6.5 Mobile: keep the session in protected device storage and send it as a bearer header; verify with component tests that it is read at start-up, removed on sign-out and never written to ordinary storage
- [x] 6.6 Verify by component test that every new control has a role and a spoken name, that errors are announced, that touch targets are at least 48 by 48, and that every screen shows its full text at the largest font scale

## 7. Member app: web and phone width

- [x] 7.1 Web: add a phone-sized project (360 by 740, touch) to the member web browser tests and run every existing and new screen in it; verify there is no sideways scrolling and every control is usable
- [x] 7.2 Web: add browser tests for the full sign-up, sign-in, sign-out and delete-account journeys with the API stubbed, in both sizes, with axe; verify no violations and that keyboard-only use works
- [x] 7.3 Web: verify by browser test that the code field asks for a numeric keypad and stays visible with the continue control when focused at phone size
- [ ] 7.5 Web: add a CI job that runs the member web browser tests in WebKit at iPhone size, since iPhone browsers all use that engine; verify the job is green on the branch. It cannot be run on the development machine, which has only Chromium
- [ ] 7.4 Update `apps/member/README.md` for the new screens, settings and test commands, and verify the documented commands run as written

## 8. Integration checks

- [x] 8.1 Serve the integration stack's page and API on the same host name, pass the new settings to the API it starts, and migrate its database; verify the existing integration tests still pass
- [x] 8.2 Extend the real-API integration test: create an invitation with the command, sign up through the member web app at phone size reading the code from the API's output, reload and remain signed in, sign out, sign in again, and delete the account, using a random address per run; verify it passes against a real Postgres
- [x] 8.3 Verify in the same test, against the real API, that page scripts cannot read the session and that a request from another origin carrying the cookie is refused
- [ ] 8.4 Run the full check set (`pnpm lint`, `pnpm typecheck`, `pnpm test`, member browser and integration tests, contract check, licence check, secret scan, `openspec validate --all --strict`) and verify everything passes, then confirm a green CI run on the branch
- [ ] 8.5 Have the security-engineer persona review the finished code and the privacy-specialist persona check the stored data against the specs, record what they raise in the Review section of `design.md`, and resolve or record every blocker

## 9. Checks that need a person

- [ ] 9.1 Web: on a real Android phone and a real iPhone, go through sign-up, sign-in and delete account in the phone's browser and confirm every screen is readable and usable, and on the iPhone that the person is still signed in after eight days. Needs the deployment change, since a phone cannot reach a development machine

## Workflow follow-up

- `establish-product-foundation` was archived on 2026-11-29, so the `member-app-shell` spec this change modifies now exists in `openspec/specs/`.
- The terms and privacy notice, the email delivery service and deployment are separate changes that must land before the pilot opens. The design lists what the deployment change must satisfy.
