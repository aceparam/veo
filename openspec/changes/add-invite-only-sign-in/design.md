# Design

## Context

See `proposal.md` for motivation. The foundation exists: an API under `/v1`
that is the only path to data, a member app built once for Android, iOS and
web, shared contract, client and wording packages, and a Postgres database
with migration tooling and no tables yet.

Constraints:

- A solo founder with no registered company, so no SMS sender registration and
  no phone OTP. Sign-in is by email.
- The pilot is on the web, used mostly from phone browsers. The same screens
  ship in the Android and iOS builds, where they are covered by component
  tests only; nothing has run on a device.
- No email delivery service or hosting is chosen yet. This change must run and
  be tested with no external account.
- The contract package, the API's route table and the API client only know
  `GET` routes today. Routes are keyed by path alone, the client has only
  `get`, and the contract test assumes every route answers a bare `GET`.
- There is no scheduler or job queue.

## Goals / Non-Goals

**Goals:**

- Nobody without an invitation can create an account.
- A stolen database copy does not yield a usable session, invitation or code.
- Nobody can learn from the service whether an email address is a member.
- The whole flow works at phone width and with a screen reader.
- Everything is testable locally and in CI against a real Postgres, with no
  external service.

**Non-Goals:**

- Choosing the email delivery service, domain or host.
- Resistance to a determined attacker with many network addresses. The limits
  here suit a pilot of weeks among invited people, and no longer.
- Recovering an account whose email address is lost, or changing an account's
  email address. During the pilot the answer to both is delete and re-invite.
- Listing or ending a person's other sessions one by one.
- Erasing accounts that have gone unused for a long time. No account can be
  old enough for that to matter yet; it is added before any reaches 12 months.

## Decisions

### 1. Build sign-in in the API instead of buying it

Sign-in is implemented in `apps/api` on our own tables.

The CTO persona had recommended buying sign-in from Supabase Auth. That advice
was for phone OTP. For this change, the architect compared the two: a bought
service behind our API would replace roughly one table and two functions, and
would still leave invitations, the agreements, the non-revealing flow, the
limits, both ways of carrying a session, suspension, deletion, the commands
and every screen and test to build. It would also add a container to
development and CI and still need an email provider. An in-process sign-in
library was rejected because it brings its own routes and error shapes, which
conflict with the contract table.

The security persona accepts this for the pilot because the design has no
passwords, no signed tokens and no third-party sign-in, only opaque sessions
in Postgres. It sets conditions, which this design adopts: use a bought
service or a maintained library when phone OTP, passwords, social sign-in or
passkeys are added, or when payments or identity documents sit behind the
session; and have a human security specialist review the code before the
product opens beyond invited people.

### 2. First, teach the contract about routes that change things

Before any new route, the shared machinery is extended, with no new behaviour:

- A route definition gains a method, an optional request schema, the success
  status, and a rule saying whether a session is required. Routes are keyed
  by method and path together.
- The OpenAPI builder and the API's route table follow the same keys, so
  `GET /v1/account` and `DELETE /v1/account` are distinct.
- Every successful response has a JSON body, even if empty, so the client has
  one way to read a response.
- The API client gains a general `send` that carries a body, sends credentials
  on web, takes a token provider on mobile, and calls back when a response is
  `sign_in_required`.
- The contract test is driven by a fixture per route instead of assuming a
  bare `GET`.

The new routes are then registered with placeholder handlers that answer "not
implemented", so that the contract, the client and the wording are fixed
before the API and the app are built in parallel.

### 3. Data model

All identifiers are random UUIDs, exposed to clients as opaque strings.

- `member`: id, email (lower-cased and trimmed, unique), status (`active` or
  `suspended`), created_at.
- `invitation`: id, code_hash (unique), label (1 to 24 characters of `a-z`,
  `0-9`, `-`, or none), created_at, expires_at, revoked_at, used_at,
  used_by_member_id.
- `sign_in_code`: id, email, code_hmac, purpose (`sign_in`, `sign_up`,
  `delete_account`), invitation_id and the three agreement versions (for
  sign-up), expires_at, attempts, created_at. One live code per email and
  purpose. A code is deleted when it is used, when it has had its five
  attempts and when its email could not be sent, so there is no column for
  "used".
- `session`: id, member_id, secret_hash (unique), channel (`cookie` or
  `bearer`), client_platform, created_at, last_used_at, expires_at (90 days
  from last use), absolute_expires_at (180 days from creation), ended_at.
- `agreement`: id, member_id, kind (`age_18_or_over`, `email_use`, `terms`),
  version, accepted_at.
- `closed_account`: id, email, joined_at, deleted_at, the three agreements
  with versions and times, purge_after. It does not hold the old account's
  identifier.
- `account_event`: id, member_id, kind, at. Deleting an account deletes its
  earlier events and records one `account_deleted` event.
- `rate_limit`: key (a keyed hash), window_start, count.

Deleting an account, in one transaction: write the `closed_account` row,
delete the member and with it the sessions, codes and agreements, and clear
`used_by_member_id` on its invitation, which stays used. `closed_account` is
read by no route and by no module other than the one that purges it.

Room for what comes next was checked by the architect: who invited whom,
phone numbers and passkeys are nullable columns or new tables later. No
separate identity table is added now.

Each table belongs to one module under `apps/api/src/modules/`
(`invitations`, `sign-in`, `sessions`, `accounts`, `rate-limits`,
`account-events`); a module reaches another only through its exports.

### 4. Retention without a scheduler

There is no scheduler, so stale rows are removed opportunistically: each
request for a code first deletes, in one statement per table, pending codes
older than 24 hours, limit rows older than 24 hours, sessions ended or
expired more than 30 days ago, invitations used or expired more than 30 days
ago, account events older than 90 days and closed accounts past
`purge_after`. An operator command, `data:purge`, does the same on demand.

This means purging happens only while people are signing in. The deployment
change must add a daily run of `data:purge`, and that is recorded below.

### 5. Secrets: generation and storage

- Invitation codes and session secrets are 32 random bytes from the system's
  secure generator, shown as URL-safe text, and stored only as SHA-256
  hashes, which is sound because the values are long and random.
- Sign-in codes are six digits drawn without bias from the secure generator.
  They are stored as an HMAC-SHA-256 over the purpose, the email address and
  the code, keyed with a server secret (`SIGN_IN_CODE_KEY`), so a code cannot
  be replayed for another address or purpose.
- The key for limit hashes is derived separately from the same secret and the
  current date, so it changes daily.
- Secrets are compared in constant time.
- The server secret is required, has a minimum length, and the placeholder
  value from `.env.example` is refused unless the service listens only on the
  local machine. Rotating it needs no versioning: codes in flight stop
  working and people request new ones. This is documented.

### 6. Sessions on web and on mobile

One session record, carried one of two ways, fixed when it is created:

- **Cookie (web):** whenever a request carries an `Origin` header it is
  treated as coming from a browser, whatever platform it claims. The secret
  is set as a cookie named with the `__Host-` prefix, with no `Domain`,
  `HttpOnly`, `Secure` (always; see decision 14), `SameSite=Strict` and
  `Path=/`. It never appears in the response body.
- **Bearer (mobile):** with no `Origin` header, the secret is returned once
  in the response body, kept in the device's protected storage through
  `expo-secure-store`, and sent as `Authorization: Bearer`.

A session is accepted only through its own channel.

Forged requests from other sites are stopped by these, in order of
importance:

1. Every route requires the client identification headers, which a browser
   will not send to another origin without a preflight request that the API
   answers only for configured origins. This holds as long as no
   state-changing route is exempt from identification, and a test asserts
   that.
2. The API rejects any request carrying the session cookie whose `Origin` is
   not the member web app. This is a separate setting (`MEMBER_APP_ORIGIN`)
   from the general allow-list, which also contains the public site: only the
   member web app may send credentials.
3. The `__Host-` cookie cannot be planted or overwritten by a sibling
   subdomain.

`SameSite=Strict` is kept but not relied on: it treats sibling subdomains as
the same site, so it would not stop the public site or a forgotten subdomain.
`Authorization` is never in the list of headers browsers may send
cross-origin. Sign-in and account responses carry `Cache-Control: no-store`.

For production, the preferred arrangement is one origin: the host serves the
member web app and passes `/v1` through to the API. That removes preflight
requests on phones and avoids a reported Safari behaviour that shortens the
life of cookies set by an API on a different host. Two subdomains of one
domain also work with this design. The choice is the deployment change's.

`last_used_at` is updated at most once an hour.

### 7. One flow for sign-in, sign-up and deletion

New routes, all additive:

| Route | Session | Purpose |
|---|---|---|
| `POST /v1/invitations/check` | no | Whether an invitation code is valid now. |
| `POST /v1/sign-in/codes` | no | Requests a code for an email address, optionally with an invitation code and the three agreement versions. Always 202. |
| `POST /v1/sign-in/sessions` | no | Exchanges email and code for a session; creates the account when the code was issued for sign-up. |
| `DELETE /v1/sign-in/sessions/current` | yes | Signs out. |
| `GET /v1/account` | yes | Email, join date and agreements. |
| `POST /v1/account/deletion-codes` | yes | Sends a fresh code for deletion. Always 202. |
| `DELETE /v1/account` | yes | Deletes the account, given that code. |

`GET /v1/config` gains an optional `documents` field with the current version
and address of the terms, the privacy notice and the age declaration wording.
The app shows those and sends back the versions it showed; the API refuses a
sign-up request whose versions are not current.

When a code is requested, the API validates only the shape of the request,
then does the same work in every case: look up the member, look up the
invitation if one was sent, generate a code and compute its HMAC. It then
answers 202 and hands a decision to a background step, which does one of:

- active member: store the code and send the sign-in email;
- no member, valid invitation, current agreement versions: store the code
  with the invitation and versions, and send the sign-up email;
- anything else: store nothing and send nothing.

`invalid_request` is decided from the request's shape alone, before any
lookup. `invitation_not_valid` is returned only by the invitation check and
by verification, never when a code is requested.

Verification re-checks everything: the code's purpose matches the route, the
member is active, the invitation is still valid. For sign-up, creating the
member, claiming the invitation with a conditional update, and storing the
agreements happen in one transaction, so an unverified address never becomes
an account and two people cannot share an invitation. The wrong-attempt count
is a single conditional update committed on its own, outside that
transaction, so parallel guesses cannot exceed five.

New error codes: `sign_in_required` (401), `too_many_requests` (429),
`code_not_accepted` (400), `invitation_not_valid` (400).

At start-up the app requests `/v1/account` alongside `/v1/config`. A 401
there simply means signed out and shows no message; the "sign in again"
message is for a 401 during use.

The invitation link is `MEMBER_APP_URL/invitation#<code>`. The code is in the
fragment, which browsers do not send to servers or put in referrer headers,
and the web export is static, so a path per code could not be served anyway.

### 8. The background step

There is no queue, and none is added: a code lives ten minutes and "send
again" is the retry. A small tracked helper runs the step after the response,
catches any failure, makes the code unusable and logs the failure without the
address. It can be drained, which the tests use to wait for it and which
shutdown uses on `SIGTERM`. This requires the API to run as a long-lived
process, recorded for the deployment change.

### 9. Limits

Counted in Postgres:

- Five codes per email address per hour, counted separately for sign-in and
  for deletion.
- Twenty requests per network origin per hour on each of: requesting a code,
  verifying, checking an invitation, requesting a deletion code.
- Five wrong attempts per code.

The network origin is the client address as reported by the host, read from
the header named in `TRUSTED_PROXY_HEADER`. That setting is required unless
the service listens only on the local machine: without it every caller would
share one bucket, and trusting a header the client can set would let anyone
bypass the limit. When the address cannot be determined, requests are counted
in one shared bucket.

The clock, the limit sizes and the origin resolver are injectable so tests do
not depend on time or on a socket address.

### 10. Email delivery behind an interface

The `sign-in` module sends through an `EmailSender` interface. The setting
`EMAIL_SENDER` chooses the implementation, is required, and has no default.

- `development` prints the message to standard output for a developer or an
  integration test to read. It is refused unless the service listens only on
  the local machine. There is no HTTP route for reading messages.
- A test double is injected by the API tests.

The production sender is added by the deployment change. Email wording comes
from `packages/i18n`; subjects are neutral and never contain the code; the
deletion email has its own wording.

### 11. Operator commands

In `apps/api`, using the service's own configuration:

- `invite:create --count N [--label x]` and `invite:revoke <code>`.
- `account:suspend <email>`, `account:restore <email>`,
  `account:end-sessions <email>`.
- `data:purge`.

Each records an account event where it acts on an account.

### 12. Screens, and phone width

New screens in `apps/member`, built from the existing shared components:
invitation (from the link on web, or by pasting a code), sign-in, sign-up
(email, the short notice, three unticked boxes), code entry, home (signed
in), account, and delete account.

- The email field carries the advice to use a personal address. The sign-in
  screen shows the contact address and expected reply time, from
  configuration.
- The code field asks for a numeric keypad, accepts a pasted code and lets
  the platform offer the code from the email. The screen runs its own
  ten-minute timer to say when a code has expired.
- Errors appear beside the field and are announced; nothing typed is lost.
- The member web browser tests gain a phone-sized project (360 by 740 CSS
  pixels, touch enabled) and run every screen in it as well as at desktop
  size.

Every rule is enforced by the API. The app checks the shape of an email
address and the three boxes only to respond faster.

### 13. Test isolation

API tests currently share one database. With tables that would let tests
interfere, so each test file gets its own schema, and the integration test
uses a random email address per run. The integration stack serves the page
and the API on the same host name (`localhost`), because the cookie is not
sent between `localhost` and `127.0.0.1`.

### 14. Points settled while building the contract

Raised by the developer who built task groups 1 and 2, and decided before the
API and the app were built in parallel:

- **Where the document versions come from.** The API serves `documents` in
  `/v1/config` from its own settings: the version and address of the terms
  and of the privacy notice, and the version of the age declaration wording.
  Consent to email use is recorded at the privacy notice's version, since
  that is the notice the person was shown. When the settings are absent the
  field is omitted, sign-up is unavailable and the app says so.
- **Contact address and reply time.** Not in the contract. The API reads
  `CONTACT_EMAIL` and `CONTACT_REPLY_DAYS` for its emails; the member app
  reads `EXPO_PUBLIC_CONTACT_EMAIL` and `EXPO_PUBLIC_CONTACT_REPLY_DAYS` at
  build time. Both are required, and the deployment sets them to the same
  values.
- **Two emails, not three.** The sign-in email also serves sign-up; the
  deletion email is separate.
- **The session cookie is always `Secure`.** The `__Host-` prefix requires
  it, so there is no localhost exception. Chromium accepts a secure cookie
  on `http://localhost`, which is what development and the integration test
  use. Safari does not, so signing in against a local development server
  from Safari is not supported; the deployed site uses HTTPS.
- **Credentials only where needed.** The client sends the cookie only on the
  session routes and on verification, so it does not travel on
  `/v1/config`.
- **The client gate is keyed by method and path.** A request with another
  method to a health path, or to `/v1/config` from an outdated app, is now
  answered 400 or 426 where it was answered 404.
- **Verification returns the account** as well as starting the session,
  saving a request.
- **Deleting an account** carries its code in the request body, so the code
  never appears in an address. The wrong-attempt limit on the code protects
  it; the per-origin limit is on requesting the deletion code.
- **Test databases.** Each API test file runs in its own schema. The
  migration tool writes references as `"public"."table"`, so the test helper
  applies a copy of each migration with that prefix removed; the committed
  migration is applied unchanged everywhere else.

The wording of the short notice at sign-up and of the deletion explanation
was drafted by the developer and is read by the privacy persona in task 8.5.

### 15. Points settled while building the API and the screens

Choices the two developers made where the design was silent, kept because
each is the stricter or the simpler reading. The security persona reads the
first group in task 8.5.

API:

- **A cookie on a request with no `Origin` header** is accepted for `GET` and
  `HEAD` only, and refused for anything that changes something. Browsers
  leave `Origin` off a same-origin `GET`, so refusing it would break
  `GET /v1/account` in the one-origin arrangement decision 6 prefers.
- **The origin rule is applied where the session is read.** A session route
  answers `sign_in_required` to a cookie from another origin; a route that
  needs no session ignores the cookie.
- **A request with an `Origin` header is never signed in by a bearer token.**
- **Every attempt at a code is counted before it is compared**, right or
  wrong.
- **Suspending an account also removes its pending codes**, on top of the
  re-check at verification.
- **Purging runs after the limits pass**, so a refused request costs nothing
  more. Requests for a deletion code purge too.
- **Added limits:** 20 seconds to send an email, after which it counts as a
  failure; 16 KB for a request body; addresses with control characters are
  refused as `invalid_request`.
- **Failed database statements are logged without their text and values**,
  because the database layer puts every value, email addresses included, in
  its error message.
- **`TRUSTED_PROXY_HEADER`** uses the last entry when the header holds a
  list. `invite:create` makes at most 50 invitations a run. Sign-out is not
  an account event. The cookie's `Max-Age` is the 180-day absolute limit.
- **"Local" never reads `NODE_ENV`:** it means `HOST` is a loopback address
  or `localhost`. The development sender is the only sender so far, so the
  service cannot start on any other address until the deployment change adds
  a real one.
- **Known weaknesses, not addressed:** verification does slightly different
  work when an address has no pending code; there is no cap on sessions per
  member; the uniqueness
  check on a member's address uses the database's lower-casing, which could
  disagree with the API's for an unusual address and fail a sign-up.

Member app:

- **Steps that share an address are held in memory**, so no email address or
  code appears in an address; reloading in the middle of a step starts that
  step again.
- **Sign-out when the service cannot be reached:** on Android and iOS the
  session is removed from the device and the person sees sign-in. On web the
  account screen says it could not connect and stays, because the browser
  still holds the cookie and only the API can clear it.
- **A sign-up refused for out-of-date documents** makes the app read the
  configuration again and clear the boxes.
- **Document addresses that are not http or https** make sign-up unavailable.
- **A pasted invitation link** has the code taken out of it.
- **Busy buttons on web** ignore presses and say they are busy but are not
  disabled, which had left a focus outline behind.
- **The page asks the browser to shorten it when the keyboard opens**
  (`interactive-widget=resizes-content`), so the code field and its button
  stay in view in Chrome on Android. Safari on iPhone ignores this; whether
  the button stays visible there is checked by hand in task 9.1.
- **First-load script on web** grew from 411.9 kB to 419.9 kB gzipped, about
  2 percent. The device storage module is not in the web build.

## Requirements on the deployment change

Recorded here so they are not lost; each is a condition of opening the pilot.

- Run the API as a long-lived process, and run `data:purge` daily.
- Set `TRUSTED_PROXY_HEADER` to the header the host sets and clients cannot.
- Prefer one origin for the member web app and the API.
- The email delivery service: a contract under which it does not use the data
  for itself; open tracking, click tracking and link rewriting off; what it
  stores and for how long; erasure of a recipient on request; where it
  processes data; breach notice to us; a send-only key; SPF, DKIM and DMARC
  on the sending domain.
- The host: what its request logs contain, how long they are kept, the
  region, and when backups expire.
- A real contact address set identically for the API and the member app, the
  document versions and addresses, and a privacy notice and terms that match
  these specs.
- Confirm the host passes a request body on `DELETE`.
- When the real email sender is added: any `EMAIL_SENDER` other than
  `development` refuses the placeholder key and requires
  `TRUSTED_PROXY_HEADER`, whatever `HOST` is, because a service listening on
  loopback behind a proxy or tunnel is not local. The sender passes the
  address as one structured recipient, never as a header string.
- Check on a real request what the host puts last in the trusted header.
- Browser security headers. Member app host: `Content-Security-Policy` (at
  least `frame-ancestors 'none'` and a script policy the export can meet),
  `Strict-Transport-Security`, `X-Content-Type-Options: nosniff` and
  `Referrer-Policy`. API: `nosniff` and `Strict-Transport-Security`.
- Run the operator commands where their output and the shell history are not
  kept, since they take an email address and print invitation codes.

## Risks / Trade-offs

- [Security-sensitive code written by us] → Small surface, the rules above, a
  test for every scenario, a security review of the finished code, and a
  human specialist's review before opening beyond invited people.
- [Guessing a six-digit code] → One address allows 25 guesses an hour
  whatever the network, which the security persona estimates at about a 20
  percent chance over a year against one targeted member. Acceptable for a
  pilot of weeks. Before opening further: longer codes and delays that grow
  with repeated failures.
- [Locking someone out] → Anyone who knows a member's address can use up its
  five codes an hour, blocking that member from signing in and killing codes
  in flight. Existing sessions survive, and deletion has its own count.
  Tolerable for the pilot.
- [Limits keyed on network address can block several people behind one
  mobile carrier address] → Twenty an hour is generous for a handful of
  people; revisit before opening further.
- [Purging depends on sign-in traffic until a daily run exists] → `data:purge`
  can be run by hand; the daily run is a deployment requirement.
- [The agreement records point at documents that do not exist yet] →
  Versions are configuration. The terms and privacy notice are a separate
  change that must land before the pilot opens.
- [Membership is itself sensitive] → Neutral email subjects, advice to use a
  personal address, no public member lists.
- [The pilot is on the web, where the member app is 2.4 times over its script
  budget, and start-up gains a request] → Accepted by the user for now; the
  two start-up requests run in parallel.
- [A suspended person cannot see or delete their account in the app] → They
  are pointed to the contact address; the operator handles it by hand.

## Migration Plan

The first tables are created by a migration. There is no existing data.
Rollback is reverting the commits and dropping the new tables. Nothing is
deployed.

## Open Questions

For a qualified lawyer, none of which blocks building:

- Is the founder an intermediary once members can post, and does the rule on
  keeping registration details for 180 days after an account closes cover the
  email address and the agreement records in an invite-only pilot?
- From May 2027, does the data protection rule on retaining logs override
  erasure on deletion, for which data, and must such logs be created or only
  kept if they exist?
- How long may evidence of agreement outlive the account?
- Is a self-declared "18 or older" enough beyond people the founder knows?
- What is the founder's personal liability while there is no company?

## Review

Three personas reviewed the written plan on 2026-11-29. None found a reason to
stop. Every point below is reflected in the specs, this design or the tasks
unless marked otherwise.

| Persona | What it raised | Decision |
|---|---|---|
| security-engineer | Building sign-in ourselves is acceptable for this pilot only, with conditions. | Adopted as decision 1. |
| security-engineer | High: the development inbox and sender were guarded only by `NODE_ENV`, so an unset variable on a server would expose every code. | Fixed: `EMAIL_SENDER` is required with no default, the development sender needs a local-only address, and the inbox route is removed. |
| security-engineer | The specs contradicted the goal of identical responses (delivery failure, expired and exhausted codes). | Fixed: one `code_not_accepted`, the app times expiry itself, failures are not shown, identical work before the response. |
| security-engineer | Wrong-attempt counting must be atomic. | Adopted, with a parallel-guess test. |
| security-engineer | The CSRF conclusion was right but the reasoning leaned on `SameSite`, which does nothing between sibling subdomains; the public site would have been a credentialed origin. | Fixed as decision 6: member-app-only credentials, origin check on cookie requests, `__Host-` cookie, channel binding, `no-store`. |
| security-engineer | Guessing odds and lockout; limits per purpose; proxy header required; limits on more routes. | Adopted in decision 9; residual risk recorded. |
| security-engineer | HMAC should cover purpose and address; unbiased digits; separate key for limits; refuse the placeholder key. | Adopted in decision 5. |
| security-engineer | An absolute session cap and a command to end sessions; re-checks at verification; `invite:revoke`; code in the URL fragment; advise a personal address. | Adopted. |
| privacy-specialist | A notice is given, not accepted; "accept the privacy notice" is not specific consent. | Fixed: a short notice on the screen, a specific consent to email use, terms accepted separately, age as a declaration. |
| privacy-specialist | Deletion should not promise to remove everything, and deleting the agreement records defeats their purpose. Recommends a closed-account record kept 180 days. | Written into the plan as recommended. **The retention period is the founder's decision; see below.** |
| privacy-specialist | Undeclared data and missing retention periods (limit hashes of non-members' addresses, pending codes, sessions, invitations, suspension status, logs). | Declared in the specs with periods; purging in decision 4. |
| privacy-specialist | The invitation note would hold details about people not yet told. | Replaced by a constrained label. |
| privacy-specialist | Membership is sensitive: personal address, neutral subject. | Adopted. |
| privacy-specialist | Keep logs free of network addresses; add account events for 90 days. | Adopted. |
| privacy-specialist | Before opening: a contact address reachable when signed out, and the agreements visible in the account. | Adopted. Changing an email address, export and nomination follow later. |
| privacy-specialist | Erase accounts unused for 12 months. | Deferred: no account can be that old yet. Listed under Non-Goals with the condition. |
| privacy-specialist | Checks on the email delivery service and the host. | Recorded as requirements on the deployment change. |
| architect | The contract, route table and client only handle `GET`; the largest piece of work was hidden in one task. | Fixed: decision 2 and a task group of its own. |
| architect | The integration stack put page and API on different host names, so the cookie would never be sent. | Fixed in decision 13 and the tasks. |
| architect | No queue needed, but the background step must catch failures and be drainable; nothing deleted expired rows. | Adopted as decisions 4 and 8. |
| architect | Agreements had nowhere to live between request and verification; where versions come from. | Adopted: stored on the code, served through `/v1/config`. |
| architect | Which routes return `invitation_not_valid`; link shape; how start-up learns sign-in state. | Specified in decision 7. |
| architect | Injectable clock and limits, test isolation. | Adopted as decision 13 and a task. |
| architect | Prefer one origin in production. | Recorded as a deployment requirement. |
| architect | Estimate: two to three days of agent work including reviews, not one. Start the deployment change now, since email, hosting and legal text are the real schedule risk. | Noted. Not part of this change. |

Not reviewed by a persona: this revised text. The legal-counsel and
compliance-officer personas did not review this change; the retention
questions are listed above for a lawyer.

### Review of the finished code

Task 8.5. The privacy-specialist persona read the finished code, the wording
and the phone-size screenshots on 2026-11-29. It ran nothing. Its severity
labels: "blocker" means fix in this change; "before the pilot opens" can land
here or in the notice and deployment changes.

| Persona | What it raised | Decision |
|---|---|---|
| privacy-specialist | Blocker: deleting an account left its account events (up to 90 days of sign-in times), tied to the email address through `former_member_id` in the closed-account record, while the screen says one record is kept. The spec lists no such column. | Fix in this change, the persona's option A: deletion removes the account's earlier events and keeps only the record of the deletion, and `former_member_id` is dropped. This makes the code match the approved spec and the screen. |
| privacy-specialist | The reason shown for keeping the closed-account record reads as "the law requires this", which is an open legal question, and leaves out the second reason (evidence of what was agreed). | Reword now to say both reasons and that we are not yet sure the rule applies. Reword again when a lawyer answers. |
| privacy-specialist | The sign-up notice under-describes what is kept (last-used time, website or app, other account events, the day-long abuse counters) and reads as if deletion removes everything. | Reword the three notice entries as proposed. |
| privacy-specialist | The recorded versions are settings; the words shown are catalogue entries. Nothing fails when the wording changes without the version. | Add a test that pins the notice and consent wording and says to raise the document versions; say so in the i18n README. |
| privacy-specialist | The consent box covers creating the account and signing in; the notice and the spec also say essential messages about the account. | Widen the box and the account screen's wording to match the spec. |
| privacy-specialist | A signed-in member cannot see how to reach the operator or ask for a copy of their data. | Add one line with the contact address to the account screen. |
| privacy-specialist | Every retention period depends on a purge that runs only when someone asks for a code. | Already a requirement on the deployment change (daily `data:purge`). |
| privacy-specialist | Missing from the notice for the law in force from about May 2027: how to complain to the Data Protection Board, Indian-language versions, and who "we" is. | For the privacy notice change; a checklist for it is below. |
| privacy-specialist | The first line of the email, shown on a locked phone, gives the product name and the code. | Adopted after the security review of the deployment plan asked for the same: a neutral first line before the code is a task of `deploy-invite-only-pilot`. |
| privacy-specialist | Notes: operator commands take an address as an argument, which lands in shell history; a label can still be a person's name; "your new account would have no link to this one" overstates, since both carry the address for 180 days; limit keys are pseudonymous, never to be called anonymous. | README lines for the first two; reword the third to "you would start again with a new account". |
| privacy-specialist | Sound: stored data otherwise matches the specs; each table is purged at its stated age; logs carry no personal data; the browser holds only the session cookie; the three boxes are separate and start unticked; emails are plain text with neutral subjects. Not checked: whether Android backup excludes the stored session; anything on a device. | Noted. |

The security-engineer persona reviewed the finished code on the same day. It
read all of the API and the security-relevant parts of the app and the
client, and ran the API on a spare port against its own database with about
2,500 real requests: parallel guessing, racing sign-ups, a 33-case matrix of
origins, methods and credentials, hostile inputs, and timing. Its verdict:
nothing blocks the invite-only pilot, and the core guarantees hold. It forged
headers at the API and did not use a browser; the integration test covers a
real browser.

| Persona | What it raised | Decision |
|---|---|---|
| security-engineer | A sign-in in flight survives `account:suspend` and `account:end-sessions`: the session being created is not yet visible to the command. Reproduced in 64 of 150 deliberately overlapped rounds. Breaks a SHALL in the spec. | Fix in this change: lock the member row in verification and in the operator commands, with a test for the race. |
| security-engineer | "Local" is decided from `HOST` alone. Behind a proxy or tunnel on the same machine the service counts as local while the internet reaches it: no proxy header required (one shared limit bucket, so anyone can lock everyone out), and the placeholder key accepted. Not exploitable today: nothing is deployed and only the development sender exists. | README warning now. Added to the deployment requirements: any sender other than `development` refuses the placeholder key and requires `TRUSTED_PROXY_HEADER`, whatever `HOST` is. |
| security-engineer | No browser security headers anywhere, and none in the deployment requirements. | Added to the deployment requirements. |
| security-engineer | The address grammar accepts `, ; < > " ( )`, non-ASCII text and lone surrogates. Harmless with the development sender; dangerous once a real sender builds a recipient header, and lets one mailbox hold several accounts. | Fix in this change, while the contract can still be tightened freely: a conservative ASCII grammar. The sender requirement (one structured recipient, never a header string) goes to the deployment requirements. |
| security-engineer | Verification takes about 0.4 ms longer when an active member has a code waiting. Not realistic over the internet at 25 samples an hour. | Recorded; fix before going beyond the pilot (an equivalent write when no code matched). |
| security-engineer | Limits keyed on a single IPv6 address do nothing against rotation within a /64; the purge on every code request runs unindexed deletes on a table an attacker can grow. | In this change: key IPv6 by /64 and index the limit table's window start, both small. Throttling the purge waits until beyond the pilot. |
| security-engineer | Hardening: refuse a cookie with no `Origin` when `Sec-Fetch-Site` says the request is not same-origin; require `application/json` on bodies, as a second lock behind the client headers; require https for the API address in Android and iOS builds unless local. | Fix in this change. |
| security-engineer | The public site's origin may call the POST routes, without credentials. | Recorded; fix before going beyond the pilot. The public site has no forms and no script that calls the API. |
| security-engineer | Notes: a code that has used its five attempts stays stored until replaced or purged, where decision 3 says deleted; limit counts restart at midnight UTC as well as hourly; in the one-origin arrangement the cookie travels on every request including `/v1/config`; the invitation code stays in the address bar and history until used; the per-address 429 tells a prober that someone asked for a code for that address this hour. | Decision 3 corrected below. The rest accepted for the pilot. |
| security-engineer | Operator commands: the address is a command-line argument (shell history, process list); invitation codes go to standard output; the commands need the full service configuration wherever they run. | README lines now; where they run is the deployment change's. |
| security-engineer | Decision 15: agrees with every choice, including the cookie with no `Origin` on `GET` and `HEAD` only, which is safe in both deployment arrangements as long as no `GET` changes anything. One change: `HOST` alone must not decide "local" (above). | Adopted. |
| security-engineer | Claims without a real test: the suspension race; any timing; the loopback guard behind a proxy; `HEAD` with a cookie and no `Origin`; everything on a device; what the host puts in the trusted header. | The race and the `HEAD` case get tests in this change. The others are for the deployment change, the hands-on device checks and the human specialist. |
| security-engineer | For the human specialist, in order: `verify-code.ts` with `codes.ts` (isolation and locking); `authenticate` and `channelOf` against the real deployment in real browsers including Safari; configuration and the real sender; the guessing budget and lockout before any wider opening. | Carried forward with the specialist review already owed. |

Correction to decision 3: a code that has had its five attempts is not
deleted at once. It can no longer be used, and it is removed when a new code
replaces it or by the purge within 24 hours.

Checklist for the privacy notice change, from the same review: name who is
responsible (the founder, until there is a company) and the contact address
with its reply time; list every stored item with purpose and period,
including last-used time, kind of client, every account event kind and the
suspended status; say that typing any address into sign-in creates a coded
count for up to a day, even for non-members, and that a pending sign-up holds
the address for up to 24 hours; say what remains after deletion and why; name
the email delivery service and the host, what each receives, where, and for
how long, and that backups are reached only when they expire; state that
there is no tracking, analytics or advertising and that the only cookie is
the sign-in cookie, for up to 180 days; the rights (copy, correction,
deletion, withdrawal, nomination, complaint); that the service is for people
of 18 or over, self-declared; reproduce the short notice and the consent
sentence word for word under a version that changes when they do.

Added to the questions for a lawyer: whether CERT-In's 2022 directions on
keeping logs reach this service; the lawful footing for the abuse counters
and for evidence kept after deletion, since the Act has no general
"legitimate interests" ground; and whether the Board takes complaints before
the Act's main sections start.

The fixes decided above were built and checked on 2026-11-29. Choices made
while building them:

- **The address grammar is checked before lower-casing**, so that a
  character which lower-cases to an unaccented letter (the Kelvin sign, for
  one) is refused. Accepted: unaccented letters, digits and `. _ % + -`
  before the `@`; after it, labels of unaccented letters, digits and `-`
  separated by dots, ending in at least two letters; 254 characters at most.
  The API's `CONTACT_EMAIL` setting is held to the same grammar.
- **The member row is locked first** in sign-in verification, the three
  account commands and deletion. Without it a sign-in racing a deletion
  could also answer with a server error; that is fixed by the same lock.
- **A cookie with no `Origin` is refused when `Sec-Fetch-Site` is present
  and not exactly `same-origin`.** A request that has an `Origin` is judged
  by the `Origin` alone, so a member app on a sibling host still works.
- **A body is read only when the media type is exactly `application/json`**;
  any parameter is ignored and a missing header is refused.
- **IPv6 callers are counted by /64**, IPv4 and IPv4-mapped addresses as the
  IPv4 address. An IPv4 address that arrives with a port is not altered, so
  the deployment must pass the address without the port, which
  `deploy-invite-only-pilot` requires and tests.
- **On Android and iOS the API address must be https** unless the host is
  the device itself or the Android emulator's name for the development
  machine. A real phone can therefore no longer reach a development machine
  over plain http on the local network.
- **Bringing a control into view** no longer relies on the browser's own
  scrolling when focus moves: the app focuses without scrolling, then
  scrolls the control itself into view, immediately and again on the next
  frame. In WebKit the browser had revealed only the caret, leaving the top
  of the field and its label cut off. Chromium tests pass at both sizes;
  WebKit is confirmed only by the CI job.
- **After deletion the database holds**, besides the closed-account record,
  one `account_deleted` event (the old identifier, the kind and the time,
  for 90 days), the used invitation and the day's limit counts, none of
  which is linked to the person. The delete screen's "one record" refers to
  the only thing that still identifies them.
- **The sign-up screen is long**: about 2.7 phone screens at 360 wide, with
  the first box about two screens down, because the notice now says more.
  Nothing is cut off. Shortening it is a question for the privacy notice
  change, which will hold the full text the short notice points to.

CI run 26, on the commit with these fixes, passed all six jobs on
2026-11-29: lint, types, licences and secrets; tests and the contract check;
the member web browser tests and the real-API integration test in Chromium;
the member web browser tests in WebKit at iPhone size; the site's
performance budget; and the Android debug build. The first WebKit run, two
pushes earlier, had failed 6 of 247 tests; this is the first green one.
WebKit in CI is Safari's engine, not Safari on an iPhone, which task 9.1
checks by hand.

Unresolved, visible until settled:

- Nothing is waiting on the founder. Decided on 2026-11-29: the plan is
  approved; a closed-account record is kept for 180 days; and the foundation
  change was archived with its on-device checks carried forward, now covering
  an iPhone as well as an Android phone.
- The questions for a lawyer under Open Questions remain open. They do not
  block building.
