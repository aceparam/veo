# @app/api

The API service. It is the only path to data: the member app and the public
site call it over HTTP, and nothing else holds database credentials. It is
built with [Hono](https://hono.dev) on Node, Postgres and
[Drizzle](https://orm.drizzle.team), and it serves the contract defined in
[`@app/contract`](../../packages/contract/README.md).

Run every command below from the repository root.

## Set up

You need Node 22.20 or later, pnpm, and a Postgres 16 server on this machine.

1. Install dependencies:

   ```sh
   pnpm install
   ```

2. Create the local databases, one for running the service and one for the
   tests. The password is a placeholder for a database that only listens on
   this machine; it is the one `.env.example` uses.

   ```sh
   sudo -u postgres psql -c "CREATE ROLE app LOGIN PASSWORD 'local-dev-only'"
   sudo -u postgres createdb --owner app app_dev
   sudo -u postgres createdb --owner app app_test
   ```

3. Create your local configuration. `.env` is ignored by git.

   ```sh
   cp apps/api/.env.example apps/api/.env
   ```

4. Apply the database migrations:

   ```sh
   pnpm --filter @app/api migrate
   ```

## Run

```sh
pnpm --filter @app/api dev
```

The service listens on `http://127.0.0.1:3001` and restarts when a source file
changes. `pnpm --filter @app/api start` runs it without watching. Check it:

```sh
curl http://127.0.0.1:3001/v1/health
curl -H 'X-Client-Platform: web' -H 'X-Client-Version: 1.0.0' http://127.0.0.1:3001/v1/config
```

### Signing in on your own machine

No email is sent in development. With `EMAIL_SENDER=development` the service
prints each message, with its code, to its standard output, as one line that
starts `{"event":"development_email"`. The other sender, `resend`, really
sends; see [Sending email](#sending-email). So, with the service running:

```sh
# 1. Create an invitation. The command prints a link and a code. The
#    documents are drafts, so it is for the founder: at a terminal it asks
#    you to type FOUNDER; --founder-only says so where it cannot ask.
pnpm --filter @app/api invite:create --count 1 --founder-only

# 2. Ask for a code to create an account. Replace INVITATION with the code
#    from step 1. The versions are the DOCUMENT_ values of .env.example.
curl -i http://127.0.0.1:3001/v1/sign-in/codes \
  -H 'X-Client-Platform: android' -H 'X-Client-Version: 1.0.0' \
  -H 'Content-Type: application/json' \
  -d '{"email":"asha@example.com","signUp":{"invitationCode":"INVITATION","agreements":{"age18OrOver":"draft-1","emailUse":"draft-8","terms":"draft-3"}}}'

# 3. Read the six digits from the development_email line the service printed,
#    and exchange them for a session. Replace CODE.
curl -i http://127.0.0.1:3001/v1/sign-in/sessions \
  -H 'X-Client-Platform: android' -H 'X-Client-Version: 1.0.0' \
  -H 'Content-Type: application/json' \
  -d '{"email":"asha@example.com","code":"CODE"}'

# 4. Use the session. Replace TOKEN with sessionToken from step 3.
curl -i http://127.0.0.1:3001/v1/account \
  -H 'X-Client-Platform: android' -H 'X-Client-Version: 1.0.0' \
  -H 'Authorization: Bearer TOKEN'
```

These requests carry no `Origin` header, so the service treats them as coming
from an app and returns the session as `sessionToken`. A request with an
`Origin` header is treated as a browser and gets the session as a cookie
instead; see [Sessions](#sessions).

### Configuration

All configuration comes from environment variables, read from `apps/api/.env`
when that file exists. They are checked at start-up: if a required variable is
missing or unusable, the service prints which one and exits without listening.

| Variable                           | Required                                                 | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                     | yes                                                      | Postgres connection string. With any sender but `development` it must say `sslmode=verify-full`, so that the database's certificate is checked; see below.                                                                                                                                                                                                                                                                                  |
| `CORS_ALLOWED_ORIGINS`             | yes                                                      | Browser origins allowed to call the API, separated by commas: the member web app and the public site. No path or trailing slash.                                                                                                                                                                                                                                                                                                            |
| `MINIMUM_VERSION_ANDROID`          | yes                                                      | Oldest Android app version still served, as a semantic version.                                                                                                                                                                                                                                                                                                                                                                             |
| `MINIMUM_VERSION_IOS`              | yes                                                      | Oldest iOS app version still served, as a semantic version.                                                                                                                                                                                                                                                                                                                                                                                 |
| `SIGN_IN_CODE_KEY`                 | yes                                                      | The secret that sign-in codes and limit counts are hashed with: at least 32 characters. The placeholder from `.env.example` is accepted only with the `development` sender while `HOST` is this machine alone. See below.                                                                                                                                                                                                                   |
| `EMAIL_SENDER`                     | yes, no default                                          | How email is sent. `development` prints each message to standard output and is refused unless `HOST` is this machine alone. `resend` hands each message to the email delivery service, and makes the service refuse to start with anything unsafe; see below.                                                                                                                                                                               |
| `RESEND_API_KEY`                   | with `resend`                                            | The credential the email delivery service issued, limited to sending from the one domain. 8 to 200 characters with no spaces. A secret: it is never logged and never in an error.                                                                                                                                                                                                                                                           |
| `EMAIL_FROM`                       | with `resend`                                            | The address email is sent from, at the product's own domain, such as `signin@example.com`. One plain address, with no name around it: the service puts the product's name before it itself. See [Sending email](#sending-email).                                                                                                                                                                                                            |
| `PRODUCT_NAME`                     | with `resend`; optional with `development`               | The name the product runs under: the name email is sent under and the name in the text of every email. Unaccented letters and digits, in words joined by single spaces or single hyphens, 30 characters at the most. Left out, it is the name in the message catalogue, which is a codename and which a service with a real sender refuses. A deployment's name is written nowhere in this repository. See [Sending email](#sending-email). |
| `MEMBER_APP_ORIGIN`                | yes                                                      | The one browser origin that may make signed-in requests: the member web app. Must also be in `CORS_ALLOWED_ORIGINS`. Never the public site.                                                                                                                                                                                                                                                                                                 |
| `MEMBER_APP_URL`                   | yes                                                      | Where the member web app is served, on `MEMBER_APP_ORIGIN`. Invitation links are this address, `/invitation#` and the code.                                                                                                                                                                                                                                                                                                                 |
| `CONTACT_EMAIL`                    | yes                                                      | The address people can write to. Every email ends with it. Set the member app's `EXPO_PUBLIC_CONTACT_EMAIL` to the same.                                                                                                                                                                                                                                                                                                                    |
| `CONTACT_REPLY_DAYS`               | yes                                                      | Working days within which a reply can be expected, 1 to 99. Set the member app's `EXPO_PUBLIC_CONTACT_REPLY_DAYS` to the same.                                                                                                                                                                                                                                                                                                              |
| `TRUSTED_PROXY_HEADER`             | with `resend`; with `development` unless `HOST` is local | The request header in which the web server in front reports the caller's network address, which the limits count by. Name one that server sets from the connection itself and a client cannot set: `X-Caller-Address` in the deployed arrangement. Its value must be an address and nothing more, without a port. Without the setting, every caller shares one count.                                                                       |
| `SIGN_IN_ANSWER_FLOOR_MS`          | no                                                       | Development and tests only: the deployment never passes it. The time in milliseconds before which requesting a code, trying one and confirming a deletion give no answer, 100 to 3000. Default `500`. See [How long an answer takes](#how-long-an-answer-takes).                                                                                                                                                                            |
| `DOCUMENT_TERMS_VERSION`           | all five, or none                                        | Current version of the terms. Sent to clients in `/v1/config` and recorded when a person accepts them.                                                                                                                                                                                                                                                                                                                                      |
| `DOCUMENT_TERMS_URL`               | all five, or none                                        | Where the terms can be read.                                                                                                                                                                                                                                                                                                                                                                                                                |
| `DOCUMENT_PRIVACY_NOTICE_VERSION`  | all five, or none                                        | Current version of the privacy notice. Consent to the use of the email address is recorded at this version.                                                                                                                                                                                                                                                                                                                                 |
| `DOCUMENT_PRIVACY_NOTICE_URL`      | all five, or none                                        | Where the privacy notice can be read.                                                                                                                                                                                                                                                                                                                                                                                                       |
| `DOCUMENT_AGE_DECLARATION_VERSION` | all five, or none                                        | Current version of the wording of the declaration of being 18 or older, which is in the app.                                                                                                                                                                                                                                                                                                                                                |
| `FEATURE_FLAGS`                    | no                                                       | JSON object of flag names to `true` or `false`, sent to clients by `/v1/config`. Default: no flags.                                                                                                                                                                                                                                                                                                                                         |
| `HOST`                             | no                                                       | Address to listen on. Default `127.0.0.1`.                                                                                                                                                                                                                                                                                                                                                                                                  |
| `PORT`                             | no                                                       | Port to listen on. Default `3001`.                                                                                                                                                                                                                                                                                                                                                                                                          |
| `TEST_DATABASE_URL`                | tests                                                    | Database the tests run against. The service itself never reads it.                                                                                                                                                                                                                                                                                                                                                                          |

With none of the five `DOCUMENT_` variables set, `/v1/config` leaves
`documents` out, the app cannot offer sign-up, and the API refuses a request
for a sign-up code. Signing in still works.

**In the deployed arrangement nobody types these.** Everything that is not a
secret is derived from the deployment's settings by
`deploy/tools/settings.mjs`, travels inside the web image, and is given to the
API's container by the deploy script; the three secrets (`DATABASE_URL`,
`SIGN_IN_CODE_KEY`, `RESEND_API_KEY`) are set on the server with
`pilot-set-secret`. See [`deploy/README.md`](../../deploy/README.md). What
differs there from a development machine:

- `CORS_ALLOWED_ORIGINS` holds the member app's origin alone. The member app
  and the API share one origin, and leaving the public site out is what stops
  a script on it from calling the API.
- `EMAIL_SENDER` is `resend`, `EMAIL_FROM` is `signin@` the domain, and
  `TRUSTED_PROXY_HEADER` is `X-Caller-Address`.
- `PRODUCT_NAME` is the name the deployment runs under, the same one the
  site and the member app in that web image were built with. It is a secret
  of the GitHub environment that builds the images, so that no public log
  shows it, and is written nowhere in the repository.
- `DATABASE_URL` always ends in `sslmode=verify-full` and `sslrootcert`,
  naming the file of the database host's authority, which the API reads again
  at every new connection.
- `HOST` is `0.0.0.0`, set by the image. `PORT` is left at its default.
- `FEATURE_FLAGS` cannot be set: it is not among the names the server accepts
  from a web image (`API_SETTING_NAMES` in `deploy/server/lib.sh`). Switching
  a flag there needs that list, and `deploy/tools/settings.mjs`, to learn it
  first.

### What the service refuses to start with

The rules depend on the email sender, and with the `development` sender also
on `HOST`. `NODE_ENV` is never read. Each refusal is one line that names the
setting, as `- NAME problem`, under `The API cannot start.`; the process
exits with status 1 and does not listen. A value is never repeated in the
message.

**With the `development` sender.** While `HOST` is `127.0.0.1` (or any other
`127.x.x.x` address), `::1` or `localhost`, only this machine can reach the
service, and two conveniences are allowed besides the sender itself: the
placeholder key, and no `TRUSTED_PROXY_HEADER`. On any other address,
`0.0.0.0` included, the service refuses to start, naming:

| Setting                | Refused when `HOST` is not this machine alone               |
| ---------------------- | ----------------------------------------------------------- |
| `EMAIL_SENDER`         | It is `development`: every sign-in code would be printed.   |
| `SIGN_IN_CODE_KEY`     | It is the placeholder from `.env.example`, which is public. |
| `TRUSTED_PROXY_HEADER` | It is not set: every caller would share one limit.          |

So the `development` sender can never run on an address other machines can
reach, and the container image, which sets `HOST` to all of the container's
addresses, cannot start with it.

**With any other sender (`resend`).** A service that sends real email is in
use by real people, so nothing is left to `HOST`: the same refusals apply on
`127.0.0.1` as on `0.0.0.0`.

| Setting                        | Refused when                                                                                                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SIGN_IN_CODE_KEY`             | It is the placeholder from `.env.example`.                                                                                                                                            |
| `TRUSTED_PROXY_HEADER`         | It is not set.                                                                                                                                                                        |
| `RESEND_API_KEY`, `EMAIL_FROM` | Either is not set (each is named).                                                                                                                                                    |
| `PRODUCT_NAME`                 | It is not set, or it is the name in the message catalogue, in any letter case, alone or as one of the words: a service that sends real email never does so under the codename.        |
| `DATABASE_URL`                 | It sets `sslmode`, or `ssl`, to `disable`, `allow`, `prefer` or `no-verify` (in any capitals, anywhere in the address, even beside another `sslmode`), or sets `uselibpqcompat=true`. |
| `DATABASE_URL`                 | It does not say `sslmode=verify-full`: it says nothing about `sslmode`, or says `require`, `verify-ca` or anything else, or says `verify-full` beside another value.                  |
| `PGSSLMODE`                    | The environment sets it to `disable`, `allow`, `prefer` or `no-verify`. The database driver reads this variable when the address says nothing about encryption.                       |
| `NODE_TLS_REJECT_UNAUTHORIZED` | The environment sets it to `0`, which switches off certificate checking for every connection the process makes, the one to the email delivery service included.                       |

About the database address:

- **The address must ask for the check by name:** `sslmode=verify-full`,
  written exactly so, with `sslrootcert` naming the file that holds the
  database host's authority certificate when that authority is not a public
  one. Not switching the check off is not enough. An address that says
  nothing about `sslmode` makes the driver connect without encryption to any
  database that lets it, and the installed driver's `require` and `verify-ca`
  mean full verification today and, by its own warning, will not in its next
  major version. So all of those are refused, each with
  `DATABASE_URL must say sslmode=verify-full`.
- `uselibpqcompat=true` is refused because it makes `sslmode=require` mean
  what it means to libpq: encrypt, and do not check the certificate.
- With the `development` sender none of this applies: the database on a
  developer's machine has no certificate, and its address says nothing.
- A check that runs the service with the real sender therefore gives it a
  database whose certificate it can verify. The tests here put an encrypted
  door in front of the test database (`test/support/encrypted-database.ts`);
  the container checks in `deploy/test` run Postgres with a certificate.

`migrate` and the operator commands do not apply these rules: they read only
`DATABASE_URL` (and `MEMBER_APP_URL` for `invite:create`) and do not know
which sender the service uses. On the server all three are given the one
stored address, and the deploy script refuses to run any of them unless that
address ends in `sslmode=verify-full` and the authority's file, as
`pilot-set-secret` writes it (`deploy/server/deploy.sh`).

**Profiles switched on too early.** `PROFILES_ON` in
`packages/i18n/src/documents/versions.ts` is the switch (decision 6 of
`add-member-profiles`); `FEATURE_FLAGS` may not name `profiles`. While it is
`true` the service refuses to start, with one line after `The API cannot
start.`, when the terms or the privacy notice in force is a draft, has not
taken effect on today's date in India, or does not describe profiles (no
version `adds` them), or when the `DOCUMENT_` versions it is configured with
are not those in force. `GET /v1/config` reports the switch as
`featureFlags.profiles`.

**Profiles on for a test on this machine.** `PROFILES_ON_FOR_LOCAL_TESTS=yes`
switches profiles on for one run whatever `PROFILES_ON` and the documents
say, and the service logs `profiles_on_for_local_tests` once at start. It
exists for the member app's integration test (`apps/member`,
`scripts/lib/real-api-stack.mts`), which starts this service on this machine
with the development sender. It is refused, and the service does not start,
with any other sender or on an address other machines can reach: the
container image listens on every address and sends real email, so no
deployment can use it. `NODE_ENV` changes nothing about it. It is not in
`.env.example`.

**A failure that nothing catches.** An exception thrown outside any request,
or a rejected promise that nobody waits for, ends the process with status 1
and one log line: the event (`uncaught_exception` or `unhandled_rejection`),
the error's name and its code. Never its message or anything attached to it:
a failed database statement carries the statement's values there, an email
address included, and Node left to itself would print all of it
(`src/modules/last-resort`). Whatever runs the service starts it again.

**Loopback behind a proxy or a tunnel.** Whether this is guarded now depends
on the sender:

- _With a real sender it is covered._ The refusals above do not look at
  `HOST`, so a service that listens on `127.0.0.1` behind a reverse proxy or
  a tunnel must have a real key and a `TRUSTED_PROXY_HEADER` like any other.
  What is still not checked is that the proxy really sets that header from
  the connection, replacing whatever the caller sent, and that it sends the
  address without a port. The service cannot see that. If the header is
  missing or is not an address, every such request shares one limit and the
  log gets a `caller_address_unusable` warning per request; if a proxy
  passed a caller's own header through, callers could choose their limit
  bucket and nothing here would notice. That is tested where the web
  server's configuration is, in the deployment's own checks, not here.
- _With the `development` sender it is not covered, and cannot be._ `HOST`
  still says `127.0.0.1`, the service still believes it is alone, and its
  conveniences stay switched on although the whole internet can reach it:
  every code is printed instead of sent, the key may be the public
  placeholder, and with no header every caller shares one limit count, so
  anyone can lock everyone out. Nothing in the service can notice a proxy or
  a tunnel on its own machine. **Do not put a service that runs the
  `development` sender behind a reverse proxy or a tunnel**, not even to show
  it to someone for an hour. To show it to someone, run it with the real
  sender.

Raising a minimum version or switching a flag is a change of environment and a
restart; no app release is needed. On the server the minimum versions are
settings of the deployment, so raising one is a new deploy; see above for
flags.

### The sign-in code key, and changing it

`SIGN_IN_CODE_KEY` is the one secret the service holds besides the database
password. Sign-in codes are six digits, too few to protect with a plain hash,
so each is stored as an HMAC-SHA-256 keyed with this secret, over what the
code is for, the address it was sent to and the code. The counts behind the
limits are stored the same way, under a key derived from this secret and the
date. Invitation codes and session secrets do not use it: they are 32 random
bytes each and are stored as plain SHA-256 hashes.

- It must be at least 32 characters. Generate one with
  `openssl rand -base64 48` and give it to the service through its
  environment, never through the repository.
- The value in `.env.example` is a public placeholder. The service accepts it
  only with the `development` sender while `HOST` is this machine alone
  (`127.0.0.1`, `::1` or `localhost`). It refuses to start with it on any
  other address, and with a real sender on every address.
- **To change it (rotate it), set the new value and restart.** There is
  nothing to migrate and no old key to keep. Codes that were sent and not yet
  used stop working, and whoever was waiting asks for a new one. The limit
  counts start again from zero, as they do every midnight (UTC) anyway.
  Sessions, invitations and accounts are not affected.
- Change it at once if it may have been seen by anyone, and whenever a copy
  of the database and the key may have been taken together.

## What it serves

| Route                                 | Session  | Answer                                                                                                                                                        |
| ------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/health`                      | no       | 200 `{ "status": "ok" }` while the service is running.                                                                                                        |
| `GET /v1/health/ready`                | no       | 200 `{ "status": "ready" }`, with `lastPurgeAt` once the scheduled purge has succeeded; or 503 `not_ready` if the database is not reachable.                  |
| `GET /v1/config`                      | no       | 200 with `minimumVersions`, `featureFlags`, `signInCodeLength` and, when configured, `documents`.                                                             |
| `POST /v1/invitations/check`          | no       | 200 `{}` for an invitation that can be used now; 400 `invitation_not_valid` otherwise, without saying why.                                                    |
| `POST /v1/sign-in/codes`              | no       | 202 `{}` always. A code is sent afterwards, or nothing is; the answer does not say which.                                                                     |
| `POST /v1/sign-in/sessions`           | no       | 200 with the account and a session; 400 `code_not_accepted` or `invitation_not_valid`; 429 `too_many_requests` during a wait after wrong codes.               |
| `DELETE /v1/sign-in/sessions/current` | required | 200 `{}`: signed out.                                                                                                                                         |
| `GET /v1/account`                     | required | 200 with `email`, `joinedAt` and `agreements`; `agreements.profileShownToMembers` (both versions and the time) while the member has a profile.                |
| `POST /v1/account/deletion-codes`     | required | 202 `{}`: a code to confirm deletion is sent to the account's address.                                                                                        |
| `DELETE /v1/account`                  | required | 200 `{}` with that code: the account is deleted. 400 `code_not_accepted` otherwise, and nothing is deleted; 429 `too_many_requests` during a wait.            |
| `GET /v1/profile`                     | required | 200 `{ profile }`, `null` when there is none. Served while profiles are off.                                                                                  |
| `PUT /v1/profile`                     | required | 200 the profile as stored. 400 `invalid_request` naming each field, `agreement` too; 404 `not_available` while profiles are off.                              |
| `DELETE /v1/profile`                  | required | 200 `{}`: the profile and its agreement are deleted, or there was none. Served while profiles are off, and never limited.                                     |
| `GET /v1/members`                     | required | 200 `{ members }`: up to 500 shown profiles and the member's own whatever its state, by lower-cased name then id. 404 `not_available` while profiles are off. |
| `GET /v1/members/{profileId}`         | required | 200 the profile, or the member's own whatever its state. 404 `not_found` for any profile that cannot be shown, `not_available` while profiles are off.        |

`lastPurgeAt` is the time, as ISO 8601 in UTC, at which the purge the service
runs on its own schedule last succeeded (see [What is stored, and for how
long](#what-is-stored-and-for-how-long)). It is absent until that has happened
once since the process started: about five seconds after start, or, when the
first run fails, once one of the retries that follow every five minutes has
succeeded. It is there for monitoring from outside, which should ask a second
time after a pause before it takes a missing time for a fault. Readiness never answers `not_ready` because a
purge is late or has failed: a deploy waits on this route, and members can be
served all the same.

The two health routes need no client identification and are not held to the
minimum version. `/v1/config` needs identification and is served to an
outdated app. Every other route needs identification and refuses an outdated
Android or iOS app.

The routes, their paths and these rules come from the `routes` table in
`@app/contract`. The service registers one handler per entry, and a test fails
if what it serves differs from the contract or from the published OpenAPI
document. A route is its method and path together, so `GET /v1/account` and
`DELETE /v1/account` are two entries with a handler each. A route the contract
marks as needing a session can only be registered through the check for one:
`src/app.ts` keeps those handlers in a table of their own, typed from the
contract.

Every request passes through the same steps, in this order:

1. **Request identifier.** A new identifier is generated and returned in
   `X-Request-Id`. One sent by the client is ignored. The client library
   keeps it on the error it hands a screen, but no screen of the member app
   shows it today, so a member cannot read one out; `deploy/RUNBOOK.md`
   (section 10) says how the operator finds a request's log lines by time
   instead.
2. **Request log.** One JSON line per request: `requestId`, `method`, `route`,
   `status`, `durationMs`. `route` is the route as defined, or `unmatched`.
   Nothing else is logged about a request: no IP address, no user agent, no
   headers, no query string, no typed address.
3. **Browser access.** Only the origins in `CORS_ALLOWED_ORIGINS` are told they
   may read a response. They may use `GET`, `POST` and `DELETE`, send
   `X-Client-Platform`, `X-Client-Version` and `Content-Type`, and read
   `X-Request-Id`. Only `MEMBER_APP_ORIGIN` is also told it may send
   credentials, which is the session cookie. `Authorization` is never an
   allowed header: a page carries its session in the cookie and in no other
   way.
4. **Client identification and minimum version.** The health routes skip this
   step entirely, as `GET` requests (and `HEAD`, which `GET` serves); any
   other method on those paths is held to it. Every other request must send
   `X-Client-Platform`
   (`android`, `ios` or `web`) and `X-Client-Version` (a semantic version), or
   it is refused with 400 `client_identification_required`; a value that is
   present but not valid is refused the same way. An Android or iOS version
   below the configured minimum is refused with 426 `update_required`, except
   on `/v1/config`, so an outdated app can still learn the minimum. Web is
   never refused for its version.
5. **The session**, for a route that needs one: 401 `sign_in_required` unless
   the request carries an acceptable session of an active member. See
   [Sessions](#sessions).
6. **The route**, or 404 `not_found` for any path that is not a defined route.

Every answer under `/v1/sign-in`, `/v1/invitations` and `/v1/account`, and
every answer of a route the contract says needs a session, errors included,
carries `Cache-Control: no-store`. The second list is read from the
contract, so a new route that needs a session cannot miss it.

Step 4 comes before the route, and a path the contract does not list is held
to both rules. So a request with no identification gets 400, and an outdated app
gets 426, on any path outside the health routes and `/v1/config`, whether or
not the path exists. A new route is protected by default.

Every error is JSON in the standard shape, `{ code, message, requestId }`,
with `fields` added for `invalid_request` and `retryAfterSeconds` (also sent
as the `Retry-After` header) for `too_many_requests`. An unexpected failure is
answered with 500 `internal_error` and nothing more; its cause is written to
the log under the same request identifier. For a failed database statement
the log gets the error code and where it happened, and not the statement or
its values, which can hold an email address.

**Request bodies.** A route that takes a body reads it only from a request
that says `Content-Type: application/json`, in any capitals, with or without
a parameter such as `charset=utf-8`. Anything else (`text/plain`, a form, no
header at all) is refused as `invalid_request` before the body is read. A
page on another site can make a browser send plain text or a form anywhere
without asking; it cannot send JSON without the browser asking this service
first. This is a second lock behind the identification headers of step 4. A
body larger than 16 KB is not read either, and is refused the same way. A
route that takes no body, such as signing out, needs no `Content-Type`.

An email address is accepted only in the narrow form the contract defines:
unaccented letters, digits and `. _ % + -` before the `@`, and a plain domain
after it. See "What counts as an email address" in the contract's README.

## Sign-in

There are no passwords. A person enters their email address, is sent a
eight-digit code that works for ten minutes, and exchanges it for a session. An
account can only be created with an invitation, which only the operator can
create.

**Nobody can learn from the API whether an address is a member.**
`POST /v1/sign-in/codes` checks the shape of the request and nothing else,
counts it against the limits, then does the same work whatever it will find:
it purges stale records, looks up the member, looks up the invitation if one
was sent, generates a code and computes its stored forms. It answers 202 with
an empty body. Only after that, in the background, does it decide:

- an active member is sent a code to sign in;
- an address with no account, with a usable invitation and the current
  versions of the three agreements, is sent a code to sign up;
- anyone else (an unknown address without an invitation, a suspended member,
  an invitation that is not valid) is sent nothing, and nothing is stored.

`invalid_request` is decided from the request alone: for a sign-up it includes
agreement versions that are not the ones in `/v1/config`. If the email cannot
be delivered, the code is removed again and the failure is logged without the
address; the person sees the same screen and asks again. See [Sending
email](#sending-email).

**Verification checks everything again.** `POST /v1/sign-in/sessions` counts
the attempt first, in one conditional update that commits on its own, so no
more than five attempts are ever compared however many arrive together. The
code must have been issued for that address, to sign in or sign up, and not
be expired or replaced. To sign in, the address must still belong to an
active member. To sign up, using up the code, creating the member, claiming
the invitation (a conditional update, so two people cannot share one),
storing the three agreements and starting the session are one transaction.
Whatever is wrong with a code, the answer is the one `code_not_accepted`.

**One thing at a time for one member.** Signing in, `account:suspend`,
`account:restore`, `account:end-sessions` and deleting the account each begin
their transaction by locking the member's row (`select … for update`), and
only then touch the member's codes and sessions. So for one member they run
one after another. A sign-in that is under way when the operator suspends
the account either finishes first, and its session is ended with the others,
or waits, finds the account suspended and is refused: it can never leave a
session behind that the command did not see. The member's row is always
locked first, and that same order everywhere is what keeps two of them from
waiting on each other for ever. `lockMemberByEmail` and `lockMemberById` in
the `accounts` module take the lock; anything new that ends sessions or
changes a member's status must start with one of them.

A code works only for what it was sent for. The stored form covers the
purpose and the address, and each route looks only at codes of its own
purpose: a sign-in code does not delete an account, and a deletion code does
not sign anyone in.

### Sessions

A session is one record, carried one of two ways, fixed when it starts:

- **A browser** is any request with an `Origin` header, whatever platform it
  claims. It gets the session as the cookie `__Host-session`: `HttpOnly`,
  `Secure`, `SameSite=Strict`, `Path=/`, no `Domain`, kept for 180 days. The
  secret is never in a response body sent to a browser. The cookie is always
  `Secure`; Chromium accepts that on `http://localhost`, Safari does not.
- **An app** is a request without `Origin`. It gets the secret once, as
  `sessionToken` in the body, and sends it as `Authorization: Bearer`.

A session is accepted only the way it was issued: a cookie's secret is
refused as a bearer token and the reverse. It lasts until sign-out, 90 days
without use, or 180 days since it began; the time of last use is written at
most once an hour.

A request that carries the cookie is accepted only from `MEMBER_APP_ORIGIN`.
From any other origin, the public site included, it is answered
`sign_in_required`, on top of the browser being told nothing about
credentials for that origin. A request with the cookie and no `Origin` header
is accepted for `GET` and `HEAD` only: that is how a page reads from an API
served on its own host, where browsers leave `Origin` out of a `GET` and put
it in every request that changes something. If such a request carries
`Sec-Fetch-Site`, in which a browser says where the request started and
which no page script can set, it must say `same-origin`; `same-site`,
`cross-site` and `none` are answered `sign_in_required`. A request without
that header is judged by its method alone, because older browsers do not
send it. A request that has an `Origin` header is judged by the `Origin`,
whatever `Sec-Fetch-Site` says, so the member web app may be served from a
sibling host. A request with an `Origin` header is never signed in by an
`Authorization` header.

### Limits

Counted in Postgres, per hour:

| What                                                                                                                              | Limit                        |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Codes requested for one email address, to sign in or sign up                                                                      | 5                            |
| Codes requested for one email address, to delete the account (counted separately)                                                 | 5                            |
| Requests from one network origin to each of: asking for a code, trying a code, checking an invitation, asking for a deletion code | 20                           |
| Wrong attempts on one code                                                                                                        | 5, then the code is finished |
| Wrong codes for one email address, signing in and deleting the account counted apart (see below)                                  | 3, then a wait               |
| Profile saves by one member (`PUT /v1/profile`)                                                                                   | 20                           |
| Profile reads by one member (`GET /v1/profile`, `/v1/members`, `/v1/members/{profileId}`), counted together                       | 300                          |

Beyond a limit the answer is 429 `too_many_requests` with the seconds to wait,
the same for every address. The network origin is the value of
`TRUSTED_PROXY_HEADER`, the last entry if it holds a list. An IPv4 address
is counted as itself. An IPv6 address is counted by its network, the first
64 bits (its /64), because one subscriber is normally given a whole such
network and can use any address in it. An IPv4 address written as IPv6
(`::ffff:203.0.113.7`) is counted as that IPv4 address. What is stored is a
keyed hash of the address or network under a key that changes daily, never
the email address or the network address. The table has an index on the
start of each count's hour, which is what the purge deletes by.

**Per member** (decision 8 of `add-member-profiles`): the count is stored
under the same daily keyed hash, of the limit's name and the account
identifier, never the identifier itself. A route is counted after the
session and the switch, before its handler, so a save refused for its body
is still counted. While profiles are off, a member's own `GET /v1/profile`
is not counted: the notice in force does not describe counts per member.

**The header must hold an address and nothing more.** A value that is not an
IPv4 or an IPv6 address has no known origin: text, an empty value, an address
in square brackets, and an address with its port, such as `203.0.113.7:44321`.
With the port included, every new connection would be a caller of its own
and the limits would count nothing, so such a value is not counted as it is.
Requests with no known origin share one count for each limited route: those
whose header is missing or is not an address, and all requests when no header
is configured. For the first two the service also writes one warning for
each such request to a limited route:

```json
{ "level": "warn", "time": "…", "event": "caller_address_unusable", "reason": "not_an_address" }
```

`reason` is `missing` or `not_an_address`. The value is never logged. One of
these lines means the web server in front is not set up as the service was
told; many of them means every caller is sharing one allowance of 20 an hour,
and people will soon be refused. With no header configured, which only the
`development` sender on this machine allows, nothing is logged.

### Waits after wrong codes

Decision 2 of `harden-sign-in`. Each try of a code for an address, on
`POST /v1/sign-in/sessions` or on `DELETE /v1/account` (two separate
counts), is counted in `code_failure` before any code is looked at, the
same for an address with an account or without; a correct code takes the
count away again, so what is left counts wrong codes. After the third wrong
code, the address waits 1 minute before the next try; each wrong code after that doubles the wait, up to 60 minutes. A
wait ends on the whole minute. During it, a try of that kind for that
address is answered 429 `too_many_requests` with the seconds left, whatever
the code, before any code is looked at. A count runs for 11 hours less a
minute from its first wrong code; a correct code ends it at once, in the same transaction as
the sign-in or the deletion. One statement counts and decides, so tries
sent together cannot slip past it.

The count is stored under the same daily keyed hash as the other counts, of
the day the count began; a lookup tries today's key and yesterday's. Each
wrong code that sets a wait (the third in a count, and each one after it,
which sets a longer one) writes one line naming the route and the group and
nothing about the address:

```json
{
  "level": "info",
  "time": "…",
  "event": "wrong_code_wait_set",
  "route": "POST /v1/sign-in/sessions",
  "group": "sign_in"
}
```

Many such lines over a few days mean somebody is trying codes for an
address. Anyone who knows a member's address can keep that member waiting;
the design's accepted trade-off says why this is no worse than today.

Codes have eight digits. The contract still accepts six in a request, with
spaces and hyphens taken out, for apps built when codes had six, so that
`/v1` changes only by adding; no six-digit code is issued any more, so one is
refused as not accepted, like any wrong code. The member app asks for
exactly `signInCodeLength` digits.

### How long an answer takes

Decision 3 of `harden-sign-in`. Requesting a code, trying one and confirming
a deletion give no answer sooner than 500 ms
(`DEFAULT_SIGN_IN_ANSWER_FLOOR_MS`) after the request arrived, measured on a monotonic timer, so that how long
an answer takes does not say what the database found. A refusal of the
request's shape (`invalid_request`) and a 429 are sent at once: each is
decided the same way for any address. Every other answer, an unexpected
failure included, is held. When the work took longer than the floor, the
answer is sent at once and one line names the route and nothing else:

```json
{
  "level": "info",
  "time": "…",
  "event": "sign_in_answer_late",
  "route": "POST /v1/sign-in/sessions"
}
```

`pilot-diagnose` counts these lines over the last day. On a development
machine the slowest of these answers took about 13 ms with no floor. If the
count is more than a few on the server, raise the default in
`src/modules/answer-floor/index.ts`, reviewed and deployed as any change:
the floor is not a setting of the deployment. `SIGN_IN_ANSWER_FLOOR_MS`
replaces it on a developer's machine, from 100 to 3000, and nowhere else.
`test/answer-floor.test.ts` holds the floor on every outcome and compares
the times of refusals for an address with a code waiting and one without.
The test app runs with no floor unless a test asks for one.

### What is stored, and for how long

| Record                 | Holds                                                                                            | Deleted                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `member`               | Email address, status (`active` or `suspended`), date of joining.                                | When the account is deleted.                                        |
| `agreement`            | The three agreements: kind, version shown, time.                                                 | With the member.                                                    |
| `session`              | Hash of the secret, channel, kind of client, start, last use, expiry. No address, no device.     | With the member; otherwise 30 days after it ended or expired.       |
| `sign_in_code`         | Address, keyed hash of the code, purpose; for sign-up the invitation and the versions agreed to. | When the code is used; otherwise within 24 hours (see below).       |
| `invitation`           | Hash of the code, an optional label, dates, the account it created.                              | 30 days after it was used or expired.                               |
| `rate_limit`           | Keyed hash, start of the hour, count.                                                            | Within 24 hours (see below).                                        |
| `code_failure`         | Keyed hash, when the count began, count of wrong codes, when the next try is allowed.            | Within 24 hours (see below).                                        |
| `account_event`        | Account identifier, kind of event, time.                                                         | After 90 days, or with the account: see below.                      |
| `member_notice`        | Which notice `members:notify` sent to which account, when it was first run, tried and accepted.  | With the member. Nothing about the person but the identifier.       |
| `closed_account`       | After deletion: address, dates of joining and deletion, the three agreements. No identifier.     | 180 days after the account was deleted.                             |
| `former_member_notice` | Which breach notice `members:notify` sent to which closed-account record, and when.              | With the closed-account record.                                     |
| `profile`              | A member's profile: name, and optionally former employer, role, year left; hidden or not; times. | When the member deletes it, or with the member.                     |
| `removed_profile`      | A profile the operator removed: the four fields, the reason, when. Not linked to anyone.         | 180 days after it was removed (the purge is task 2.6).              |
| `profile_hold`         | The operator's hold on a member's profile: account identifier, reason, when.                     | When the operator shows, removes or deletes it, or with the member. |

`agreement` also holds, from the first save of a profile, the agreement that
it may be shown to every signed-in member (`profile_shown_to_members`), whose
`version` is the versions of the terms and the privacy notice shown, as JSON.
Deleting the profile deletes it. Nothing is written to either profile table
while profiles are off, and both items of the privacy notice's inventory name
the version that will describe them, so the notice in force is unchanged.

**Purging.** Whatever is past its time is deleted, one statement per table,
on three occasions:

- **On a schedule, inside the service**: five seconds after it has started
  listening and every six hours from then on, for as long as the process
  runs, whether or not anyone signs in. There is no setting for it and
  nothing outside the process to set up. Each run writes one log line:
  `purge_finished` with how many records of each kind were removed (eight
  numbers), or `purge_failed` with the name and code of the error and
  nothing else. A failed run is tried again five minutes after it failed,
  the first run after start included, and again every five minutes until one
  succeeds; the next run is then six hours after that one, as after any
  success. So a database that was away for a moment costs minutes, not six
  hours, and a `purge_failed` line every five minutes means it is still
  failing. The schedule ends first when the service is told to stop, and a
  run under way is allowed to finish before the database is closed; if that
  run fails, nothing more is scheduled.
- **On every request for a code**, as before, after the limits have passed.
  This is kept: it costs one statement per table, and it means the periods
  hold even if the schedule should stop.
- **By hand**, with `data:purge`.

**Codes and counts are deleted ahead of their 24 hours.** People are told
that an unused code and a limit count are gone within a day (the sign-up
notice, the privacy notice, `specs/member-sign-in`). A purge every six
hours cannot keep that by waiting until a row is 24 hours old: a row a
minute short of that at one run is nearly 30 hours old at the next. So each
purge deletes every code and every count, counts of wrong codes included,
that is **12 hours old or older**:
two turns of the schedule ahead (`PURGE_HEADROOM_MS` in
`src/modules/retention/purge.ts`). The contract's
`PENDING_CODE_RETENTION_HOURS` and `LIMIT_COUNT_RETENTION_HOURS` stay 24 and
mean what they say: gone within that many hours.

- On an ordinary day no such row lives past 18 hours. When a run fails and
  is retried five minutes later, five minutes more. The runs would have to
  fail for six hours on end, with nobody asking for a code in that time,
  before a row reached 24 hours; `purge_failed` lines and the monitoring
  check say so long before.
- Nothing is lost by it, and nothing about codes or limits changed. A code
  can be used for ten minutes. A count runs for one hour, and the next
  request after that starts it again from one whether the old row is still
  there or not; the key the counts are stored under also changes at
  midnight (UTC). Neither row is read again after that. The service refuses
  to start if the numbers are ever changed so that a code that still works,
  or a count that is still running, would be deleted (`earlyPurgeProblem`).
  A count of wrong codes runs for 11 hours less a minute, and its last wait
  for at most one hour more, ending on the whole minute after that, so it
  is never deleted while it can still make anyone wait.
- A service that is not running purges nothing. A row can pass 24 hours
  only if the service is down, or its purges fail, for more than six hours;
  the first purge after it starts, five seconds in, removes it.
- The other four kinds of record are deleted when their days are over, as
  before: up to six hours late.

`test/retention.test.ts` holds the 12 hours and that no limit and no code
behaves differently; `test/purge-schedule.test.ts` watches the oldest row of
each kind through quiet days, with a purge that fails once and with purges
that fail for most of six hours.

`GET /v1/health/ready` reports when the scheduled purge last succeeded, as
`lastPurgeAt`. Only scheduled runs that succeeded count for it, retries
among them, so that it shows whether the schedule itself is alive. It starts
again from nothing when the process restarts, and is back about five seconds
later, or five minutes after that if the first run failed and the retry did
not.

The periods in the table are constants of `@app/contract` (its README lists
them under Periods): each module turns its own into milliseconds, and
`test/stated-periods.test.ts` holds what the modules work by to those
constants, which are also what the privacy notice's inventory refers to.

**When a migration adds a column or a table**, `test/stored-data.test.ts`
fails and names it. The test reads the columns from the database itself,
after the migrations have been applied, and requires each to be mapped in
`test/support/stored-data.ts` to something an item of the privacy notice's
inventory holds (`@app/i18n/facts`), or to be recorded there as not personal
data with the reason. It also fails when the Drizzle definitions and the
migrated database do not list the same columns. Storing something new about
a person means adding it to the inventory first, which changes what the
privacy notice says; `packages/i18n/README.md` describes how.

`closed_account` is written when an account is deleted and deleted 180 days
later, by the `accounts` module. No route and no other module reads it.

Deleting an account also deletes the events recorded for it until then, in
the same transaction, and then records the deletion. So after a deletion two
things are left: the closed-account record, which does not hold the account's
identifier, and one `account_deleted` event, which holds the identifier and
not the address. Nothing links the two but the time.

Codes, invitation codes, session secrets, email addresses, network addresses
and the sending credential are never logged and never appear in an error
answer. The one place an address and a code are written out is the
development email sender's line on standard output, which is not a log line;
with the real sender nothing prints them at all. `test/no-leaks.test.ts`
holds the service to this, through every flow and with both senders.

### Sending email

The `sign-in` module sends through one interface, `EmailSender`, and
`EMAIL_SENDER` chooses what is behind it. Every email is plain text, and its
wording comes from `@app/i18n`.

A sender other than `development` hands every member's address and code to a
company, which the privacy notice must name. `test/email-companies.test.ts`
fails while `emailSenderNames` holds a sender that has no company in
`@app/i18n/facts`.

**What a locked phone shows.** A phone's lock screen and the delivery
service's own list of sent emails show the subject and how the message
starts, about 50 to 140 characters of it. So each of the two emails is put
together, in `src/modules/sign-in/email.ts`, in this order:

1. a neutral subject (`Your sign-in code`, `Your confirmation code`);
2. a neutral first line: `Here is the code you asked for.`;
3. how long the code works;
4. that it must be given to nobody, not even to someone who says they are
   from us;
5. only then the line with the code, which is the first to name the product
   and ends with the code;
6. what to do if the code was not asked for, the contact address and how
   soon a reply can be expected.

Everything before the code is longer than 150 characters, also when a
preview runs the paragraphs together, and holds neither the code nor the
product's name nor a word for what the product is. The email holds exactly
one eight-digit number, the code. `test/email.test.ts` renders both emails with
a code and holds them to all of this.

| Sender        | What it does                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `development` | Sends nothing. Prints the message, with its code, as one `development_email` line on standard output.              |
| `resend`      | Hands the message to [Resend](https://resend.com) with one HTTPS request. Needs `RESEND_API_KEY` and `EMAIL_FROM`. |

What the `resend` sender does, in `src/modules/sign-in/resend.ts`:

- **One request**: `POST https://api.resend.com/emails`, made with Node's own
  `fetch`. There is no vendor library.
- **That address is a constant.** No setting, and nothing else in the
  configuration, changes where a sign-in code is sent. A variable such as
  `RESEND_API_URL` is not read.
- **One recipient.** `to` is a list of exactly one address: the one the code
  was requested for, after it has passed the contract's grammar for an
  address once more. It is never built into a header by hand. A recipient
  that does not pass is not sent to (`EmailRecipientError`, without the
  address).
- **The body** is `from`, `to`, `subject`, `text` and `reply_to`
  (`CONTACT_EMAIL`), and nothing else: no HTML, no tags, no tracking option,
  nothing scheduled. The credential travels as `Authorization: Bearer`.
- **The sender has a name.** `from` is the product's display name, a space,
  and the address from `EMAIL_FROM` in angle brackets: with the name
  `Example Name` and `EMAIL_FROM=signin@example.com` it is
  `Example Name <signin@example.com>`. The name is the setting
  `PRODUCT_NAME`: the name the deployment runs under, which its web image
  hands the service with its other settings, so that the pages, the screens
  and the emails of one deployment cannot say different names. The service
  creates the wording of its emails with that name
  (`createEmailWording(configuration.productName)`, which creates the
  message catalogue's lookup with it), and takes the sender's name from the
  same lookup, so the sender's name and the name in the text cannot differ
  either. With the `development` sender the setting may be left out, and the
  name is then the catalogue's own `product.name`, a codename; with a real
  sender the service refuses to start without `PRODUCT_NAME`, and with the
  catalogue's name in it. The catalogue's name is written nowhere in this
  service, and no deployment's name is written anywhere in the repository.
  `EMAIL_FROM` stays one bare address.
- **A name that would need quoting is refused, not quoted.** The delivery
  service takes that line apart again into a name and an address, so a comma
  in the name could become a second sender, an angle bracket or a quotation
  mark a different address, and a line break a header of its own. The name
  may hold unaccented letters and digits, in words joined by single spaces
  or single hyphens, and nothing else: no other punctuation, no accented or
  non-Latin letter; and 30 characters at the most. (A hyphen, like a letter,
  is one of the characters an unquoted name is made of.) The rule is
  `productNameProblem` in `@app/i18n`, which the tool that builds a
  deployment applies too, so a name one accepts is never refused by the
  other. A `PRODUCT_NAME` that breaks it is refused when the configuration
  is read: the service stops before it listens, naming the setting and
  repeating neither the name nor the address. `senderLine` holds the same
  rule a second time, where the line is written: with any other name it
  throws `EmailSenderLineError` and no sender is built. The address is
  checked against the contract's grammar once more in the same place. A
  name with other punctuation is a decision to take first: quoting it would
  rest on how the delivery service reads a quoted name, which has to be
  tried against the real service. `test/resend-sender.test.ts` starts the
  real service without a name, under the catalogue's name and under names
  of each refused kind, and holds `senderLine` and the rule for the setting
  to the same answers.
- **Redirects are refused** (`redirect: 'error'`), so the credential and the
  message go to that one address or nowhere.
- **Twenty seconds**, then the request is aborted and the send has failed.
  This is the one limit that already applied to every sender
  (`EMAIL_SEND_TIMEOUT_MS`); the request is given its signal.
- **No retry.** "Send again" on the screen is the retry.
- **The answer's body is not read**, on success or failure. It can repeat the
  recipient's address, so it must not reach a log line or an error. Only the
  status is looked at.

A send that fails is logged once, by the background helper, with the kind of
failure and nothing about the person or from the delivery service:

```json
{
  "level": "error",
  "time": "…",
  "event": "background_task_failed",
  "task": "send_sign_in_code",
  "requestId": "…",
  "errorName": "EmailDeliveryError",
  "reason": "email_refused"
}
```

| `reason`                | When                                                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `email_refused`         | The delivery service answered with anything but success or 429: a credential it does not accept, a sending domain that is not verified, a fault of its own (5xx).                   |
| `email_quota_exhausted` | It answered 429. It does that when the day's or the month's allowance is spent, and also when requests come faster than it allows; the body that would tell them apart is not read. |
| `email_timeout`         | It did not answer within 20 seconds (`errorName` is then `EmailTimeoutError`).                                                                                                      |
| `email_network`         | No answer could be had: the name did not resolve, the connection or the certificate failed, or the answer was a redirect.                                                           |

`task` is `send_sign_in_code` or `send_deletion_code`. In every case the code
that was to be sent is removed again, the person has already been answered
as always, and members who are signed in are not affected.

**The delivery service keeps its own record** of each email, with its text
and the recipient's address, for up to 30 days, and deleting an account
cannot remove it. The delete-account screen says so, with the number taken
from `EMAIL_SERVICE_RETENTION_DAYS` in `@app/contract`. Whoever can open the
delivery service's dashboard can read those emails, codes included.

**The delivery service also keeps a do-not-send list**, which is outside
those 30 days: an address to which an email bounced, or whose owner reported
one as unwanted, stays on it until somebody removes it, also after the
account is deleted. Nothing in this service reads or changes that list, and
a send to a listed address looks to it like any other. The operator looks at
the list every week and removes a person's entry when their account is
deleted (`deploy/RUNBOOK.md`, sections 17 and 19).

**Tests never reach the delivery service.** The sender takes the function it
makes its request with as a second argument, which only tests pass: they give
it one that leads to a stub, a real HTTP server on this machine
(`test/support/resend-stub.ts`). The running service creates its sender in
one place, `createConfiguredEmailSender`, from the validated configuration,
which has no field for it. The tests that start the real service with the
real sender replace `fetch` from outside instead, with an option of the node
command (`--import ./test/support/resend-stub-preload.ts`).

## Operator commands

Run from the repository root. They are the only way to create or revoke an
invitation and to suspend an account: no route does either.

**On the server they are run through a wrapper**, `sudo pilot-operator
<command>` (`deploy/server/operator`), in a container that is removed
afterwards and whose output is stored nowhere. `deploy/RUNBOOK.md` (sections
8, 9 and 22) is written for the person who types them there. The wrapper
differs from the commands below in four ways: `--label` takes nothing after
it and the label is asked for at a question, so that it is not typed after a
command; `account:delete` asks for the word `DELETE` before it runs;
`invite:create` refuses to run unless its output is a terminal, and gives
the command a terminal of its own to ask `FOUNDER` on; and `members:notify`
asks its own questions, shows the email with `--dry-run` in that container,
asks for `SEND` (and `AGAIN` when the notice went out before in other
words), and only then runs the command with `--confirmed` in the
one container that holds the sending credential (`notifier` in
`deploy/compose.yaml`), whose output the system journal keeps as the
record of the run.

There is no command that lists accounts (`members:count` counts them and the
open invitations, and prints nothing else), that ends every member's sessions at
once, that produces a copy of what is held about one person, or that revokes
an invitation by anything but its code.

| Command                                                          | What it does                                                                                                                                                                               |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm --filter @app/api invite:create --count 3`                 | Creates invitations (1 to 50) and prints a link and a code for each. They work once, for 14 days. Refused past the pilot's limit (see below).                                              |
| `pnpm --filter @app/api invite:create --count 1 --label pilot-1` | The same, with a label: 1 to 24 lower-case letters, digits or hyphens. A note for you; never a person's name.                                                                              |
| `pnpm --filter @app/api invite:revoke`                           | Asks for an invitation's code, or its whole link, and revokes it if it is unused. It is refused from then on.                                                                              |
| `pnpm --filter @app/api account:suspend`                         | Asks for an email address. Suspends the account and ends its sessions at once. The address is sent no codes until it is restored.                                                          |
| `pnpm --filter @app/api account:restore`                         | Asks for an email address. Lifts the suspension.                                                                                                                                           |
| `pnpm --filter @app/api account:end-sessions`                    | Asks for an email address. Signs the person out everywhere. They can sign in again.                                                                                                        |
| `pnpm --filter @app/api account:delete`                          | Asks for an email address. Deletes the account, exactly as its owner can from the app. It cannot be undone, and it does not ask twice.                                                     |
| `pnpm --filter @app/api data:purge`                              | Deletes everything that is past its time, and says how much. The service also does this by itself every six hours.                                                                         |
| `pnpm --filter @app/api members:count`                           | Counts the accounts and the open invitations against the pilot's limit, says whether one more invitation fits, and counts the profiles: see [Counting the members](#counting-the-members). |
| `pnpm --filter @app/api members:notify --kind K …`               | Sends every member one email of their own, worded from the catalogue: see [Telling every member](#telling-every-member).                                                                   |
| `pnpm --filter @app/api profile:hide --reason R`                 | Asks for an email address or a profile's address. Hides the profile from every other member at once, and prints the email to send: see [Profiles](#profiles).                              |
| `pnpm --filter @app/api profile:show`                            | The same question. Shows a hidden profile again, unchanged, and prints the email to send.                                                                                                  |
| `pnpm --filter @app/api profile:remove --reason R`               | The same question. Removes a profile that broke a rule of the terms, or on an order, keeping a copy for 180 days, and prints the email to send.                                            |
| `pnpm --filter @app/api profile:delete`                          | The same question. Deletes a profile because its member asked, keeping no copy, and prints the email to send.                                                                              |
| `pnpm --filter @app/api profiles:clear-agreements`               | Deletes every member's agreement to show a profile, after a database restore. Prints the count.                                                                                            |
| `pnpm --filter @app/api waits:clear-all`                         | Ends every wait after wrong codes, for every address. Prints the count.                                                                                                                    |

**An email address or an invitation code is read from standard input, never
from the command line.** What is typed after a command stays in the shell's
history and can be read in the machine's list of running programs while the
command runs.

- Run the command by itself. At a terminal it asks, on standard error
  (`Email address of the account:` or `Invitation code or link:`), and you
  type the answer. Only the question is written by the command; what you
  type is shown by the terminal and goes nowhere else.
- Or send it as one line on standard input, which is how a script gives it:
  `printf '%s\n' "$address" | pnpm --filter @app/api account:suspend`, with
  the address read into a variable by the script (`read -r address`) and not
  typed into the command. The first line is taken, with or without a line
  ending, and nothing after it is read. No question is shown.
- An address or a code put after the command is refused, with a message that
  says to use standard input, and nothing is done, even if the same value is
  also on standard input. The message does not repeat what was typed.

**What each command needs from the environment**, which `apps/api/.env`
supplies on a development machine. No command but `members:notify` reads
anything else: not the signing key, not the sending credential, not the
sender. So a command can run in a place that holds no other secret.
`members:notify` sends email through the service's own sender, so a run that
sends reads what the service reads; its dry run reads, of the secrets, only
the database address, as every other command does.

| Command                                                                                         | Needs                                                                                                              |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `migrate`                                                                                       | `DATABASE_URL`                                                                                                     |
| `data:purge`, `members:count`                                                                   | `DATABASE_URL`                                                                                                     |
| `invite:revoke`, `account:suspend`, `account:restore`, `account:end-sessions`, `account:delete` | `DATABASE_URL`, and standard input                                                                                 |
| `invite:create`                                                                                 | `DATABASE_URL`, `MEMBER_APP_URL`, and the three `DOCUMENT_*_VERSION` if set                                        |
| `members:notify --dry-run`                                                                      | `DATABASE_URL`, `CONTACT_EMAIL`, `CONTACT_REPLY_DAYS`, and `PRODUCT_NAME` and the five `DOCUMENT_` settings if set |
| `members:notify`                                                                                | The service's whole configuration, validated as the service validates it; `EMAIL_DAILY_ALLOWANCE` if set           |
| `profile:hide`, `profile:show`, `profile:remove`, `profile:delete`                              | `DATABASE_URL`, `CONTACT_EMAIL`, `CONTACT_REPLY_DAYS`, `PRODUCT_NAME` if set, and standard input                   |
| `profiles:clear-agreements`                                                                     | `DATABASE_URL`                                                                                                     |
| `waits:clear-all`                                                                               | `DATABASE_URL`                                                                                                     |

Without a container's package manager the same commands are
`node src/migrate.ts` and `node src/operator.ts <command>`, run in
`apps/api`. A command that does not exist prints the list of commands and
needs no setting at all.

A link is `MEMBER_APP_URL/invitation#CODE`. The code is in the fragment, which
a browser does not send to a server or put in a referrer header. Codes are
shown once: only their hashes are stored. The four account commands record an
account event, and none of them prints the address it was given. A command
exits 0 when it did what was asked and 1 when it was asked wrongly or found
nothing to act on, in which case nothing was changed.

**`account:delete`** is for a person who asks to have their account deleted
and cannot do it themselves, for example because it is suspended. Be sure
the request comes from the account's own address before running it. It runs
the same code as `DELETE /v1/account`, so it leaves the same behind: the
closed-account record with its date 180 days ahead, and one `account_deleted`
event; the member, the agreements, every session, any code waiting for the
address and every earlier event are gone. It prints the date until which the
closed-account record is kept. It works on a suspended account. It does not
ask for confirmation: an address that has no account changes nothing, and an
address that has one is deleted.

Two things to know before running them anywhere but on your own machine:

- **`invite:create` prints invitation codes.** Whoever reads its output can
  create an account. Copy each link to the person it is for and keep the
  output nowhere: not in a file, a log, a chat or a terminal recording.
- **A label must not be a person's name**, or anything else that describes
  one, such as initials or a place of work. An invitation record is meant to
  hold nothing about the invited person, and the command cannot tell a name
  from a note: `asha-rao` passes its check. Use `pilot-1`, `batch-2`.

### Counting the members

The pilot is for at most ten members besides the founder (decision 1 of
`add-terms-and-privacy-notice`), so at most eleven accounts in all.
`members:count` (decided by the founder on 2026-12-01) is run before each
invitation and prints five lines of numbers, the last the profiles
(add-member-profiles):

```
Accounts: 4, of which suspended: 1. Suspended accounts and the founder’s own count.
Open invitations: 2. These were created in the last 14 days and are not used, revoked or expired.
Accounts, plus open invitations, plus the one about to be created: 7. The limit is 11: ten members besides the founder, and the founder’s own account.
One more invitation fits the limit.
Profiles: 3, of which hidden: 1.
```

or, on the last line, `One more invitation does NOT fit the limit. Do not
create it.` An open invitation is one that could still create an account:
not used, not revoked, not expired (`INVITATION_LIFETIME_DAYS` in
`@app/contract`, 14). A used invitation is not counted, since its account
is. The limit is `PILOT_ACCOUNT_LIMIT` in `src/modules/operator/count.ts`.

- **Numbers only.** No address, code, label or identifier is printed or
  logged.
- **Read-only.** Both counts are read in one read-only transaction, so they
  are of the same moment; nothing is changed or recorded.
- It takes nothing after its name and asks for nothing. It exits 0 whether
  or not one more invitation fits; the last line is the answer.
- It reads `DATABASE_URL` and nothing else, so on the server it runs in the
  `operator` container like `data:purge`.

**`invite:create` holds itself to the same limit.** When the accounts, plus
the open invitations, plus the invitations asked for, would be more than
`PILOT_ACCOUNT_LIMIT`, it creates none of them, exits 1 and says so in one
line, on standard error, of numbers only:

```
Nothing was created: it would pass the pilot’s limit. Accounts: 6, open invitations: 2, asked for: 4, in all: 12. The limit is 11. 3 more invitations fit.
```

(`No more invitations fit.` or `1 more invitation fits.` at the end when
that is so.) It counts as `members:count` does, so a suspended account
counts and a used, revoked or expired invitation does not. A count that
does not all fit is refused whole: `--count 4` with room for 3 creates
nothing. No option overrides it; a place is freed by revoking an open
invitation, by one expiring, or by an account being deleted.

- **It counts before it asks anything**, so that the founder is not asked
  for `FOUNDER` (below) for an invitation that will be refused: at the
  limit it prints neither the drafts' explanation nor the question.
- **It counts again where it creates**, in the one transaction that
  inserts the invitations (`withinThePilotLimit` in
  `src/modules/operator/count.ts`). The transaction first takes a
  transaction-level advisory lock, held until it commits, so two runs that
  overlap count one after the other: the second sees what the first
  created and is refused if it no longer fits. A place taken while the
  founder was typing `FOUNDER` is therefore still caught.
- **The two counts are two statements** in that transaction, at
  READ COMMITTED (a repeatable-read snapshot would be taken by the lock's
  own statement, before the wait). The invitations are counted first, so a
  sign-up that commits between the two is counted twice rather than not at
  all: the count can be one too high for that instant, never too low.
- **Its refusal prints no address, code, label or identifier**, logs
  nothing and changes nothing. `test/invitation-limit.test.ts` holds all of
  this, overlapping runs included.

Counting first with `members:count` is still worth doing: it says where the
count stands before you choose how many to create.

### Nobody is invited on a draft

While the documents are not published, `invite:create` makes an invitation
only for the founder (task 5.2 of `add-terms-and-privacy-notice`; spec
`legal-documents`, "Nobody is invited on a draft"). That is so while any of
these holds (`src/modules/operator/documents-gate.ts`):

- a configured version, `DOCUMENT_TERMS_VERSION`,
  `DOCUMENT_PRIVACY_NOTICE_VERSION` or `DOCUMENT_AGE_DECLARATION_VERSION`,
  begins with `draft`;
- the current version of the text, in `@app/i18n/documents`, is a draft:
  the public site then shows the documents as drafts;
- a fact the terms or the privacy notice state is still marked to confirm
  (`factsToConfirm` over the documents' fact identifiers).

The API reads the documents' data for this; it is a server, and nothing of
it reaches what members are sent. Once an invitation fits the pilot's
limit (above: at the limit it refuses first, and asks nothing), the command
then prints a fixed
explanation (`The documents are drafts / not yet published: only the
founder may use an invitation now.` and two more lines), refuses
`--count` above 1, and:

- at a terminal, asks
  `Type FOUNDER in capital letters if this invitation is for the founder alone, or anything else to stop:`
  and creates nothing unless `FOUNDER` is typed;
- where standard input is not a terminal, creates nothing unless
  `--founder-only` is given, so that a script or a test says it in so many
  words.

It prints nothing it did not print before, and nothing about anyone. Once
the documents are published at the configured versions and every fact is
confirmed, none of this happens: nothing has to be switched off.

`invite:create --gate`, with nothing else, prints `founder-only: yes` or
`founder-only: no` and creates nothing. The server's wrapper asks it before
it runs `invite:create`, and when an invitation was made while the gate was
on, writes one line to the system journal (`pilot-invitations`): the event
`founder_only_invitation`, the count, and whether the founder said so with
the word or the option. Never a code, a link or a label (the compliance
review of task 3.6).

### Telling every member

`members:notify` sends every member one email, to them alone, for each
thing the terms and the privacy notice promise to tell members by email
(task 5.1): `document-change`, `name-change`, `company-takeover`,
`pilot-ending`, `restore` (after which a deletion could not be repeated)
and `breach`. A new email service or a changed period is a
`document-change` of the privacy notice, whose change-log line says what
is changing (the second review of task 3.6). `pnpm --filter
@app/api members:notify` with no `--kind` lists what each takes;
`deploy/RUNBOOK.md`, section 22, says when to send each.

- **Wording** is the catalogue's, `@app/i18n/notices`: a neutral first line
  as in the sign-in emails, the paragraphs of the kind, why the member is
  sent it, the contact address and reply time. Plain text; the only links
  are the documents' pages (`DOCUMENT_TERMS_URL`,
  `DOCUMENT_PRIVACY_NOTICE_URL`). The operator gives typed values: dates,
  which document, why a change comes sooner (`--sooner safety|law|company-failed`,
  and for the end of the pilot alone `pilot-cannot-continue`),
  a new name or a company's name held to the rule for `PRODUCT_NAME`. A
  change to a document takes no date: it announces the version the service
  is configured with (`DOCUMENT_TERMS_VERSION` or
  `DOCUMENT_PRIVACY_NOTICE_VERSION`), takes effect on that version's
  `effectiveDate` in `packages/i18n/src/documents/versions.ts`, and says
  what is changing in its `whatChanged` line. It is refused for a draft (no
  date), a version that needs members to agree again in the app, a
  correction (sent to nobody) and a version the build does not hold. A
  breach notice takes two sentences, and a company taking over a postal
  address, each read from standard input (never the command line) and held
  to tight rules (`noticeTextProblem`: 20 to 400 characters, letters,
  digits and `. , ; : ' ( ) -`, ending with a full stop, no `@`, no web
  address); a refusal never repeats them. A date shorter than the notice
  the documents promise (14 days for a change, a new name included, 30 for
  a company or the end of the pilot) is refused unless `--sooner` says why.
  The days are counted from the first day a notice of the same kind,
  document and date was run, in any words, so that a run again on a later
  day to reach those the first missed is not refused, and the refusal
  never suggests `--sooner` as a way past it.
  A new name is an ordinary change (decided by the founder on 2026-12-01):
  `name-change` takes `--sooner` like `document-change`, and the email then
  says why it comes sooner.
- **Recipients**: every account, suspended ones included; one email each,
  never a shared list. No address is printed, logged or put in an error.
  A breach notice also goes to every former member (decided by the founder
  on 2026-12-01): one email to each address in a closed-account record not
  yet past its time, the latest record where an address has several, and
  none to an address that has an account again. Their email has its own
  words (`notice.formerMember.*`, `notice.breach.formerMember.*`): what the
  closed-account record holds, and no account to delete. They are counted
  apart in what the command prints and in the record of the run.
- **Confirmation**: `--dry-run` shows the email and the number of members
  and sends nothing. Otherwise, at a terminal it shows the email and asks
  for `SEND`; where it cannot ask, it needs `--confirmed`.
- **The same notice in other words**: a notice's name holds a fingerprint
  of its words, so a changed catalogue message, a changed setting (the
  product name, the contact address, a document's address) or a breach
  sentence typed differently between two runs makes a new notice, which
  would go to every member again. So when a notice of the same kind (and
  document, for `document-change`) and the same date has been run under
  another name, and this one has not, the dry run says so plainly, with
  how many members the earlier one reached and for how many it is not
  known, and exits with status 3; a real run then asks for `AGAIN` after
  `SEND` at a terminal, and where it cannot ask, it is refused unless
  `--new-wording` is given. Nothing printed names a member or repeats the
  typed sentences. To finish the earlier notice instead, run it with exactly
  what it was run with. The record of the run says `newWording: true`.
- **The development sender** would print every address, so a run that would
  send with it is refused; the dry run works.
- **Daily allowance**: a run is refused when it and the notice emails of the
  last 24 hours would be more than `EMAIL_DAILY_ALLOWANCE` (default 100, the
  email company's free plan). Sign-in codes are not counted.
- **Record**: each run that sends prints one log line, `member_notice_run`,
  with the notice's name (its kind, dates and a fingerprint of its words),
  the kind, the dates, the version a document change announces, the three
  configured versions, whether it was the first run, and the counts (for a
  breach, `formerRecipients`, `formerSent`, `formerFailed`,
  `formerUncertain` too); never an address, a new name, a company or the
  breach sentences. On the server the `notifier` container's output goes to
  the system journal under `pilot-notices`, kept as the API's lines are.
- **Sending again**: the table `member_notice` holds, for each notice and
  each member of its first run, when it was handed over and when accepted.
  The same command run again with the same values and words sends only to
  members it has not reached, and to nobody who joined since; a row is
  claimed before its email is handed over, so two runs that overlap never
  send one member the same notice twice. A refusal by the email company,
  that is a 4xx answer (including 429, "no more for now", which ends the
  run), is sent again by the next run. An email that got no answer, or a
  409 (the email company's answer to an idempotency key it is still working
  on or has seen) or a 5xx, may have arrived: it is sent again
  only with `--include-uncertain`, with the same idempotency key
  (`Idempotency-Key`, a hash of the notice and the account identifier),
  which the email company honours for a day. The rows are kept with the
  account and deleted with it: the inventory item `account`
  (`whichNoticesWeEmailedYou`), which the privacy notice lists. The former
  members of a breach notice have the same in `former_member_notice`, keyed
  to the closed-account record and deleted with it; they are fixed at the
  notice's first run with the members, so a member who was sent it and then
  deleted their account is not sent it again as a former member.
- Exit status 1 when any member was not reached; 3 from a dry run that
  found the same notice run before in other words.
- The sender tells these answers apart by the status alone
  (`EmailDeliveryError.answered`: `client_error`, `conflict`,
  `rate_limited`, `server_error`, or none when there was no answer); the
  answer's body is never read. Sign-in does not look at it: a code whose
  email got any answer but 429 is `email_refused` there, as before.

### Profiles

Task 2.6 of `add-member-profiles`, as the review of task 4.2 settled it.
The code is `src/modules/operator/profiles.ts`; the wording of every email
is the notices' catalogue (`notice.profile.*`, `@app/i18n/notices`).

- **Which profile.** Each asks `Email address of the account, or the
profile's address:` and reads one line from standard input: an email
  address, or the address "Report this profile" puts in its message
  (`https://app.DOMAIN/members/<id>`, its path, or the id alone). Nothing
  after the command but its options; an address there is refused without
  being repeated.
- **A word first.** At a terminal it asks for `HIDE`, `SHOW`, `REMOVE` or
  `DELETE`; where nobody can be asked it needs `--confirmed`, which the
  server's wrapper passes once it has asked for the word itself.
- **Reasons** (`--reason`), for `profile:hide` and `profile:remove`: one for
  each rule of the terms' "Profiles" section, in the terms' order, and an
  order: `about-someone-else`, `presents-as-someone-else`,
  `false-or-misleading`, `accuses-or-insults`,
  `contact-details-link-or-another-person`, `former-employer-agreement`,
  `abusive-threatening-or-unlawful`, `prohibited-content`,
  `court-or-authority-order`. There is no reason for a member's request (that
  is `profile:delete`, which keeps no copy) or for a complaint (that is what
  hiding is for). `profile:hide` also takes `under-review`, whose email names
  no rule: for a report that has not been read closely yet, or whose subject
  should not be repeated to the member, since hiding comes first and the
  decision later. A named rule is worded "a report that it may break this
  rule"; neither says the profile broke anything.
- **`profile:hide`** sets `hidden_at` and puts a hold on the member
  (`profile_hold`: the member, the reason, the time; the security review of
  task 2.7): no other member sees the profile from their next request; its
  member still does. Because the hold is on the member, a profile they save
  after deleting the hidden one is created hidden too, and the save is
  answered as any other, so the member is not told of a report by an error
  and can still correct or delete what they wrote. Hiding a hidden profile
  changes nothing and exits 1. **`profile:show`** clears both. Given the
  email address of an account whose member deleted the hidden profile, it
  lifts the hold alone and prints that there is no email to send.
  `profile:remove` and `profile:delete` lift the hold too, and deleting the
  account deletes it.
- **`profile:remove`**, in one transaction after locking the member's row,
  copies the four fields to `removed_profile` with the reason, the time and
  `purge_after` 180 days on (`REMOVED_PROFILE_RETENTION_DAYS`), tied to no
  account, then deletes the profile and the profile agreement. The purge
  deletes the copy when its time is up (`data:purge` says how many).
- **`profile:delete`** is a member's own request by email: the profile and
  the agreement go, as from the app, and nothing is copied.
- **The email.** Each prints what it did and the email for the founder to
  send from the contact mailbox: a neutral first line, the paragraphs, the
  contact address and reply time. Hiding and removing say to send it unless a
  law or an order forbids telling the member. It never holds anything the
  profile says. Given the email address, it prints `To: the address you
typed`; given the profile's address, it prints `To:` and the member's
  address, the one address it prints, since the founder could not know it
  otherwise, with the catalogue's warning on the line above
  (`notice.profile.operator.doNotPaste`: "Do not paste this output
  anywhere; it holds a member's email address."). The output goes to the
  terminal only.
- **The record.** The commands log nothing. The server's wrapper writes one
  line to the system journal (`journalctl -t pilot-profiles`): the action
  (`profile_hidden`, `profile_shown`, `profile_removed`,
  `profile_deleted_on_request`) and the reason, nothing else. The founder
  adds the request-list line for a removal or a deletion, so that a restore
  can apply it again.

**`profiles:clear-agreements`** is a step of the restore procedure: it
deletes every `profile_shown_to_members` agreement, so that no profile is
shown until its member checks it and agrees again (a profile is shown to
other members only while its agreement is on record and current:
`membersWithProfileAgreement` in `accounts`). The profiles stay. It asks for
`CLEAR`, or needs `--confirmed`, takes nothing else, and prints one line,
`Profile agreements cleared: N.`, which the wrapper writes to the journal as
`profile_agreements_cleared` with the count.

**`waits:clear-all`** ends every wait after wrong codes (see [Waits after
wrong codes](#waits-after-wrong-codes)): it deletes every `code_failure` row
and nothing else. It takes no address, because the counts are stored under
a keyed hash and an operator command never holds the signing key, so one
address's wait cannot be found. It asks for `CLEAR`, or needs `--confirmed`,
takes nothing else, and prints one line, `Waits cleared: N.`, which the
wrapper writes to the journal (`pilot-sign-in`) as
`wrong_code_waits_cleared` with the count.

**The reminder of the rules.** `members:notify --kind rules-reminder --date D`
sends every member the three-monthly reminder (the rules, that breaking them
can lead to removal or suspension, that some breaches are offences that must
be reported, and where the terms and the notice are). `D` is the day the
round began, today or earlier; run again with the same date it reaches only
those not yet reached. It is refused while profiles are off; its dry run
shows it either way.

## Database migrations

```sh
pnpm --filter @app/api migrate
```

applies the migrations in `apps/api/drizzle` that have not been applied yet.
It is safe to run any number of times. It reads `DATABASE_URL` and nothing
else, so it can run where no other secret is present. The first migration,
`0000_sign_in_and_accounts`, creates the eight tables listed above.

To add a table, declare it in the owning module as
`src/modules/<name>/schema.ts`, then generate the SQL migration and commit it.
A schema file may name another module's table as the target of a foreign
key, and for nothing else:

```sh
pnpm --filter @app/api db:generate
```

Once tables exist, change them in two steps: add the new shape, move clients
over, and remove the old shape only when no supported app version uses it.

## Test

The tests run against a real Postgres, taken from `TEST_DATABASE_URL` in
`apps/api/.env` or in the environment. They also run the contract check, so
install its tool once (see below).

```sh
pnpm --filter @app/api test
pnpm --filter @app/api typecheck
pnpm exec eslint apps/api --max-warnings 0
pnpm exec prettier --check apps/api
```

Scenarios that need the database to be unreachable point the service at a
port where nothing listens. They never stop your Postgres.

### What the tests are given

Test files run at the same moment against the one test database, so each file
works in a Postgres schema of its own. `test/support/isolated-schema.ts`
creates it before the file runs and drops it afterwards, and
`test/support/database.ts` is how a test reaches it:

| Helper                    | What it does                                                                                                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `testDatabaseUrl()`       | The connection string for the running file. Every connection made with it works in the file's schema (`search_path`), so the code under test runs unchanged. Give it to `createDatabase`, to the service or to a command. |
| `createTestDatabase()`    | The service's own database access for the running file. Close it in `afterAll`.                                                                                                                                           |
| `fileTestDatabase()`      | The one database access a test file shares, opened on first use and closed for you when the file ends. `createTestApp` uses it.                                                                                           |
| `migrateTestSchema()`     | Creates the tables in the file's schema by applying the repository's migrations, with the record of what was applied kept in the same schema. Call it in `beforeAll` in a file that needs tables.                         |
| `sharedTestDatabaseUrl()` | The test database with no schema chosen. Only for tests about the database as a whole, such as the migrate command.                                                                                                       |

`migrateTestSchema` applies a copy of the migrations in which `"public".` is
replaced by the file's schema. drizzle-kit writes most names without a schema,
but writes the target of a foreign key as `"public"."table"`, which would
otherwise point out of the file's schema. The migrations in `drizzle/` are
never changed, and `database.test.ts` applies them as they are.

The role in `TEST_DATABASE_URL` must be able to create schemas in the test
database, which it can when it owns the database, as in the set-up above. A
run that is stopped half-way leaves its schemas (`test_...`) behind; the next
run removes those that are more than an hour old.

`createTestApp(options)` in `test/support/app.ts` builds the API with what a
test needs to control:

| Option               | Default in tests                                                                                                                                                                                                  | In the running service                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `clock`              | A clock that stands still at `TEST_START_TIME` until the test calls `testApp.clock.advance(ms)` or `.set(date)`.                                                                                                  | The system time.                                                      |
| `limits`             | `defaultLimitSizes`: 5 codes per address, 20 requests per network origin, 5 wrong attempts per code. Pass smaller numbers to reach a limit quickly.                                                               | `defaultLimitSizes`.                                                  |
| `networkOrigin`      | Reads the `X-Test-Network-Origin` header of the request, so one test can act as several callers; unknown without it.                                                                                              | The header named by `TRUSTED_PROXY_HEADER`; unknown when none is set. |
| `db`                 | The test file's own schema (`fileTestDatabase()`), opened on first use and closed when the file ends.                                                                                                             | The database in `DATABASE_URL`.                                       |
| `emails`             | A stand-in that keeps what it is asked to send (`testApp.emails.sent`), can refuse (`failWith`) and can be slow (`hold`).                                                                                         | The sender chosen by `EMAIL_SENDER`.                                  |
| `emailSender`        | Not set: the stand-in above. A test of the real sender passes `createResendEmailSender(settings, stub.transport)`, which leads to a stub server on this machine; `settings` names the sender itself (`fromName`). | The sender chosen by `EMAIL_SENDER`.                                  |
| `lastPurgeAt`        | Never yet (`null`). A test of readiness passes the function of a purge schedule it drives itself.                                                                                                                 | The schedule the service started.                                     |
| `emailSendTimeoutMs` | 20 seconds, as in the service.                                                                                                                                                                                    | 20 seconds.                                                           |

They reach a handler through `AppDependencies` in `src/app.ts`, never through
the system time, a socket or a real mailbox.

Work the API does after a response runs through the real helper.
`await testApp.settle()` waits for it; `testApp.background.hold()` keeps it
from starting, to look at what exists when the response arrives, until
`release()`.

`test/support/flows.ts` has the steps a person goes through, as requests to
the real routes: `invite`, `requestCode`, `signUp`, `signIn`, `verify`,
`deletionCode`, and `call(testApp, routeName, options)` for a single request
as `browser`, `androidApp` or a signed-in person's `client`. Each call comes
from a network address of its own unless the test names one.
`test/support/operator.ts` runs an operator command against a test API:
`runCommand(testApp, ['account:suspend'], 'asha@example.com')`, where the
third argument is the line the command finds on standard input.
`test/support/process.ts` runs the real commands and the real service as
processes: `runNode` takes what to put on standard input, and can stop a
process that should have ended by itself (`killAfterMs`), so that a failing
test leaves nothing running.

`test/support/encrypted-database.ts` puts an encrypted door, with a
certificate from an authority made for the test, in front of the test
database, for a test that runs the real service with the real sender. It
needs the `openssl` command. `test/support/crash-preload.ts` makes the real
service fail outside any request, the way a database statement fails, for
the test of what is then logged.

`test/support/resend-stub.ts` stands in for the email delivery service: a
real HTTP server on this machine that keeps each request and answers as the
test tells it (accept, refuse with a status, redirect, never answer). Its
refusals repeat the recipient and the credential on purpose, so a test can
check that neither reaches a log line.

`test/contract-routes.test.ts` checks every route in the contract through a
fixture in `test/support/route-fixtures.ts`: the body to send, how to get a
session, and a failing call for each of the route's error codes.

## Contract compatibility check

App versions stay installed for months, so changes within `/v1` are additive
only. The check compares the OpenAPI document generated from the contract with
the published baseline, `packages/contract/openapi/v1.json`, and fails on a
removed or renamed route or field, a changed type, a removed enumeration value
or a new required input. Adding an optional field, a route or an error code
passes.

It uses [oasdiff](https://github.com/oasdiff/oasdiff), pinned to version
1.41.0. oasdiff is a Go program, so installing it needs the Go toolchain:

```sh
pnpm --filter @app/api contract:install-tool
```

Any other way of getting that exact version also works: put `oasdiff` on the
`PATH`, or set `OASDIFF_BIN` to it. Then:

```sh
pnpm --filter @app/api contract:check
```

compares with the baseline in your working tree. A change to the contract also
regenerates that file, so CI compares with the baseline on the main branch
instead:

```sh
pnpm --filter @app/api contract:check --baseline-ref origin/main
```

The command exits 0 when the contract is compatible, 1 when it finds a
breaking change (each one is named with its route), and 2 when it could not
run, for example because oasdiff is missing.

The check fails on everything oasdiff rates as a warning or an error, with the
adjustments listed in `scripts/contract-check/check.ts`: removing an optional
response field, a response header or a response enumeration value, and any
type change, are errors here; adding a response enumeration value is allowed,
because clients keep an error code they do not know and ignore unknown flags.

## Layout

```
src/main.ts        starts the service, and with it the purge schedule
src/migrate.ts     the migrate command
src/operator.ts    the operator commands
src/app.ts         puts the steps and the routes together
src/modules/       one folder per module
drizzle/           SQL migrations and their journal, written by drizzle-kit
scripts/           the contract compatibility check
test/              one file per area, plus shared support
```

A module exposes what others may use from its `index.ts`. A module reaches
another only through those exports, never through its tables.

| Module                 | What it owns                                                                                                                                                                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `configuration`        | Reading and validating the environment, including the rules that depend on the email sender and, with the development sender, on whether the service listens on this machine alone. Also what `migrate` and each operator command read, which is less.                                      |
| `last-resort`          | Ending the process on a failure that nothing caught, with its name and code in the log and nothing else.                                                                                                                                                                                    |
| `logging`              | The structured logger.                                                                                                                                                                                                                                                                      |
| `request-context`      | The request identifier and the request log.                                                                                                                                                                                                                                                 |
| `errors`               | The standard error shape, input validation, 404, 429 and 500 handling, and what may be logged about a failure.                                                                                                                                                                              |
| `browser-access`       | Which browser origins may read responses, and which one may send credentials.                                                                                                                                                                                                               |
| `client-compatibility` | Client identification and the minimum-version rule.                                                                                                                                                                                                                                         |
| `database`             | The Postgres connection, the readiness probe and running migrations.                                                                                                                                                                                                                        |
| `health`               | `GET /v1/health` and `GET /v1/health/ready`, which also reports when the scheduled purge last succeeded.                                                                                                                                                                                    |
| `client-config`        | `GET /v1/config`.                                                                                                                                                                                                                                                                           |
| `clock`                | The time now, as something a test can replace.                                                                                                                                                                                                                                              |
| `secrets`              | Generating secrets and codes, their stored forms, the daily key for the limits, constant-time comparison. No database, no logging.                                                                                                                                                          |
| `rate-limits`          | The `rate_limit` table: counting per address and per network origin (an IPv6 origin by its /64), and how the origin is found: from the trusted header, and only when it holds an address.                                                                                                   |
| `accounts`             | The `member`, `agreement` and `closed_account` tables, and `GET /v1/account`.                                                                                                                                                                                                               |
| `invitations`          | The `invitation` table: creating, checking, claiming and revoking, and `POST /v1/invitations/check`.                                                                                                                                                                                        |
| `sign-in`              | The `sign_in_code` table, the email senders (the development one and the one that sends through Resend), the two emails, the name and address email is sent from, and the routes that ask for a code and exchange one for a session.                                                        |
| `sessions`             | The `session` table, the cookie, and reading a session from a request.                                                                                                                                                                                                                      |
| `signed-in`            | The check that a request is made by an active member with an acceptable session, `requireFeature` and `limitPerMember` after it, and `DELETE /v1/sign-in/sessions/current`.                                                                                                                 |
| `account-deletion`     | `POST /v1/account/deletion-codes` and `DELETE /v1/account`, and the one function that deletes an account, which the operator's `account:delete` uses too.                                                                                                                                   |
| `account-events`       | The `account_event` table.                                                                                                                                                                                                                                                                  |
| `background`           | Running work after a response: failures caught and logged, and a way to wait for it all.                                                                                                                                                                                                    |
| `retention`            | Purging what is past its time, by calling each module in turn, and the schedule that does it inside the service every six hours, and again five minutes after a run that failed.                                                                                                            |
| `shutdown`             | Stopping in order: the purge schedule ended, no new requests, background work finished, database closed.                                                                                                                                                                                    |
| `operator`             | The operator commands, reading the lines a command is given on standard input, whether an invitation may only be for the founder (`documents-gate.ts`), and `members:notify` (`notify.ts`).                                                                                                 |
| `profiles`             | The `profile`, `profile_hold` and `removed_profile` tables and the five profile routes. It reads members only through `accounts` (`activeMemberIds`, `lockMemberById`, the profile agreement). `profilesStartProblems` is what `main.ts` refuses to start with while `PROFILES_ON` is true. |
| `member-notices`       | The `member_notice` and `former_member_notice` tables, the wording of each notice from `@app/i18n/notices`, and sending one notice to every member (and, for a breach, former member) once.                                                                                                 |

To add a route: add it to the contract (see the contract's README), write its
handler in a module, add it to `openRoutes` or `memberRoutes` in `src/app.ts`
(the contract's session rule decides which, and TypeScript holds you to it),
and give it a fixture in `test/support/route-fixtures.ts`. TypeScript refuses to
compile until every route in the contract has a handler and a fixture.
Read the body with `readJsonBody` and validate it with `parseInput`, both from
the `errors` module, and the route's strict request schema from the contract.
`readJsonBody` is also what refuses a body that is not sent as
`application/json`, so never read a body any other way. Answer every success
with a JSON body, `{}` when there is nothing to return, and the status the
contract gives the route.
