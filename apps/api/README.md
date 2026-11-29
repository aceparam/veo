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
starts `{"event":"development_email"`. So, with the service running:

```sh
# 1. Create an invitation. The command prints a link and a code.
pnpm --filter @app/api invite:create --count 1

# 2. Ask for a code to create an account. Replace INVITATION with the code
#    from step 1. The versions are the DOCUMENT_ values of .env.example.
curl -i http://127.0.0.1:3001/v1/sign-in/codes \
  -H 'X-Client-Platform: android' -H 'X-Client-Version: 1.0.0' \
  -H 'Content-Type: application/json' \
  -d '{"email":"asha@example.com","signUp":{"invitationCode":"INVITATION","agreements":{"age18OrOver":"draft-1","emailUse":"draft-1","terms":"draft-1"}}}'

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

| Variable                           | Required               | What it is                                                                                                                                                                                         |
| ---------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                     | yes                    | Postgres connection string.                                                                                                                                                                        |
| `CORS_ALLOWED_ORIGINS`             | yes                    | Browser origins allowed to call the API, separated by commas: the member web app and the public site. No path or trailing slash.                                                                   |
| `MINIMUM_VERSION_ANDROID`          | yes                    | Oldest Android app version still served, as a semantic version.                                                                                                                                    |
| `MINIMUM_VERSION_IOS`              | yes                    | Oldest iOS app version still served, as a semantic version.                                                                                                                                        |
| `SIGN_IN_CODE_KEY`                 | yes                    | The secret that sign-in codes and limit counts are hashed with: at least 32 characters. The placeholder from `.env.example` is refused unless `HOST` is this machine alone. See below.             |
| `EMAIL_SENDER`                     | yes, no default        | How email is sent. The only value so far is `development`, which prints each message to standard output and is refused unless `HOST` is this machine alone. The real sender comes with deployment. |
| `MEMBER_APP_ORIGIN`                | yes                    | The one browser origin that may make signed-in requests: the member web app. Must also be in `CORS_ALLOWED_ORIGINS`. Never the public site.                                                        |
| `MEMBER_APP_URL`                   | yes                    | Where the member web app is served, on `MEMBER_APP_ORIGIN`. Invitation links are this address, `/invitation#` and the code.                                                                        |
| `CONTACT_EMAIL`                    | yes                    | The address people can write to. Every email ends with it. Set the member app's `EXPO_PUBLIC_CONTACT_EMAIL` to the same.                                                                           |
| `CONTACT_REPLY_DAYS`               | yes                    | Working days within which a reply can be expected, 1 to 99. Set the member app's `EXPO_PUBLIC_CONTACT_REPLY_DAYS` to the same.                                                                     |
| `TRUSTED_PROXY_HEADER`             | unless `HOST` is local | The request header in which the host reports the client's address, which the limits count by. Name one the host sets and a client cannot. Without it, every caller shares one count.               |
| `DOCUMENT_TERMS_VERSION`           | all five, or none      | Current version of the terms. Sent to clients in `/v1/config` and recorded when a person accepts them.                                                                                             |
| `DOCUMENT_TERMS_URL`               | all five, or none      | Where the terms can be read.                                                                                                                                                                       |
| `DOCUMENT_PRIVACY_NOTICE_VERSION`  | all five, or none      | Current version of the privacy notice. Consent to the use of the email address is recorded at this version.                                                                                        |
| `DOCUMENT_PRIVACY_NOTICE_URL`      | all five, or none      | Where the privacy notice can be read.                                                                                                                                                              |
| `DOCUMENT_AGE_DECLARATION_VERSION` | all five, or none      | Current version of the wording of the declaration of being 18 or older, which is in the app.                                                                                                       |
| `FEATURE_FLAGS`                    | no                     | JSON object of flag names to `true` or `false`, sent to clients by `/v1/config`. Default: no flags.                                                                                                |
| `HOST`                             | no                     | Address to listen on. Default `127.0.0.1`.                                                                                                                                                         |
| `PORT`                             | no                     | Port to listen on. Default `3001`.                                                                                                                                                                 |
| `TEST_DATABASE_URL`                | tests                  | Database the tests run against. The service itself never reads it.                                                                                                                                 |

With none of the five `DOCUMENT_` variables set, `/v1/config` leaves
`documents` out, the app cannot offer sign-up, and the API refuses a request
for a sign-up code. Signing in still works.

**Listening on another address.** While `HOST` is `127.0.0.1`, `::1` or
`localhost`, only this machine can reach the service, and three conveniences
are allowed: the placeholder key, the development email sender, and no
`TRUSTED_PROXY_HEADER`. On any other address, `0.0.0.0` included, the service
refuses to start with any of the three. That is decided from `HOST` alone;
`NODE_ENV` is never read. Since `development` is the only email sender so
far, the service cannot yet run on an address other machines can reach: that
needs the sender the deployment change adds.

**Loopback behind a proxy or a tunnel is not local.** "Local" here means
that nothing but this machine can reach the service. If a reverse proxy or a
tunnel on the same machine passes requests from the internet to
`127.0.0.1:3001`, `HOST` still says `127.0.0.1`, the service still believes
it is alone, and all three conveniences stay switched on although the whole
internet can reach it: every caller shares one limit count, so anyone can
lock everyone out, the key is the public placeholder, and every code is
printed instead of sent. Nothing in the service can notice this. **Do not
put this service behind a reverse proxy or a tunnel on the same machine**,
not even to show it to someone for an hour. That stays forbidden until the
deployment change adds a real email sender and makes these guards depend on
the sender instead of on `HOST`.

Raising a minimum version or switching a flag is a change of environment and a
restart; no app release is needed.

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
  only while `HOST` is this machine alone (`127.0.0.1`, `::1` or
  `localhost`), and refuses to start with it on any other address.
- **To change it (rotate it), set the new value and restart.** There is
  nothing to migrate and no old key to keep. Codes that were sent and not yet
  used stop working, and whoever was waiting asks for a new one. The limit
  counts start again from zero, as they do every midnight (UTC) anyway.
  Sessions, invitations and accounts are not affected.
- Change it at once if it may have been seen by anyone, and whenever a copy
  of the database and the key may have been taken together.

## What it serves

| Route                                 | Session  | Answer                                                                                                      |
| ------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| `GET /v1/health`                      | no       | 200 `{ "status": "ok" }` while the service is running.                                                      |
| `GET /v1/health/ready`                | no       | 200 `{ "status": "ready" }`, or 503 `not_ready` if the database is not reachable.                           |
| `GET /v1/config`                      | no       | 200 with `minimumVersions`, `featureFlags` and, when configured, `documents`.                               |
| `POST /v1/invitations/check`          | no       | 200 `{}` for an invitation that can be used now; 400 `invitation_not_valid` otherwise, without saying why.  |
| `POST /v1/sign-in/codes`              | no       | 202 `{}` always. A code is sent afterwards, or nothing is; the answer does not say which.                   |
| `POST /v1/sign-in/sessions`           | no       | 200 with the account and a session; 400 `code_not_accepted` or `invitation_not_valid`.                      |
| `DELETE /v1/sign-in/sessions/current` | required | 200 `{}`: signed out.                                                                                       |
| `GET /v1/account`                     | required | 200 with `email`, `joinedAt` and `agreements`.                                                              |
| `POST /v1/account/deletion-codes`     | required | 202 `{}`: a code to confirm deletion is sent to the account's address.                                      |
| `DELETE /v1/account`                  | required | 200 `{}` with that code: the account is deleted. 400 `code_not_accepted` otherwise, and nothing is deleted. |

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
   `X-Request-Id`. One sent by the client is ignored.
2. **Request log.** One JSON line per request: `requestId`, `method`, `route`,
   `status`, `durationMs`. `route` is the route as defined, or `unmatched`.
   Nothing else is logged: no IP address, no user agent, no headers, no query
   string, no typed address.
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

Every answer under `/v1/sign-in`, `/v1/invitations` and `/v1/account`, errors
included, carries `Cache-Control: no-store`.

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
six-digit code that works for ten minutes, and exchanges it for a session. An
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
address; the person sees the same screen and asks again.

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

Beyond a limit the answer is 429 `too_many_requests` with the seconds to wait,
the same for every address. The network origin is the value of
`TRUSTED_PROXY_HEADER`, the last entry if it holds a list; with no header
configured, or none on a request, callers share one count. An IPv4 address
is counted as itself. An IPv6 address is counted by its network, the first
64 bits (its /64), because one subscriber is normally given a whole such
network and can use any address in it. An IPv4 address written as IPv6
(`::ffff:203.0.113.7`) is counted as that IPv4 address. What is stored is a
keyed hash of the address or network under a key that changes daily, never
the email address or the network address. The table has an index on the
start of each count's hour, which is what the purge deletes by.

### What is stored, and for how long

| Record           | Holds                                                                                            | Deleted                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `member`         | Email address, status (`active` or `suspended`), date of joining.                                | When the account is deleted.                                  |
| `agreement`      | The three agreements: kind, version shown, time.                                                 | With the member.                                              |
| `session`        | Hash of the secret, channel, kind of client, start, last use, expiry. No address, no device.     | With the member; otherwise 30 days after it ended or expired. |
| `sign_in_code`   | Address, keyed hash of the code, purpose; for sign-up the invitation and the versions agreed to. | When the code is used; otherwise within 24 hours.             |
| `invitation`     | Hash of the code, an optional label, dates, the account it created.                              | 30 days after it was used or expired.                         |
| `rate_limit`     | Keyed hash, start of the hour, count.                                                            | Within 24 hours.                                              |
| `account_event`  | Account identifier, kind of event, time.                                                         | After 90 days, or with the account: see below.                |
| `closed_account` | After deletion: address, dates of joining and deletion, the three agreements. No identifier.     | 180 days after the account was deleted.                       |

There is no scheduler. Every request for a code first deletes whatever is
past its time, one statement per table, and `data:purge` does the same on
demand. Until a daily run of `data:purge` exists, purging happens only while
people sign in.

`closed_account` is written when an account is deleted and deleted 180 days
later, by the `accounts` module. No route and no other module reads it.

Deleting an account also deletes the events recorded for it until then, in
the same transaction, and then records the deletion. So after a deletion two
things are left: the closed-account record, which does not hold the account's
identifier, and one `account_deleted` event, which holds the identifier and
not the address. Nothing links the two but the time.

Codes, invitation codes, session secrets and email addresses are never
logged and never appear in an error answer. The one place an address and a
code are written out is the development email sender's line on standard
output, which is not a log line.

## Operator commands

Run from the repository root, with the service's own configuration
(`apps/api/.env`, or the environment). They are the only way to create or
revoke an invitation and to suspend an account: no route does either.

| Command                                                          | What it does                                                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @app/api invite:create --count 3`                 | Creates invitations (1 to 50) and prints a link and a code for each. They work once, for 14 days.             |
| `pnpm --filter @app/api invite:create --count 1 --label pilot-1` | The same, with a label: 1 to 24 lower-case letters, digits or hyphens. A note for you; never a person's name. |
| `pnpm --filter @app/api invite:revoke CODE`                      | Revokes an unused invitation, given its code or its whole link. It is refused from then on.                   |
| `pnpm --filter @app/api account:suspend asha@example.com`        | Suspends the account and ends its sessions at once. The address is sent no codes until it is restored.        |
| `pnpm --filter @app/api account:restore asha@example.com`        | Lifts the suspension.                                                                                         |
| `pnpm --filter @app/api account:end-sessions asha@example.com`   | Signs the person out everywhere. They can sign in again.                                                      |
| `pnpm --filter @app/api data:purge`                              | Deletes everything that is past its time, and says how much.                                                  |

A link is `MEMBER_APP_URL/invitation#CODE`. The code is in the fragment, which
a browser does not send to a server or put in a referrer header. Codes are
shown once: only their hashes are stored. The three account commands record
an account event, and none of them prints the address it was given. A command
exits 0 when it did what was asked and 1 when it was asked wrongly or found
nothing to act on, in which case nothing was changed.

Three things to know before running them anywhere but on your own machine:

- **The email address is a command-line argument.** The three account
  commands take it after their name, so it is written to the shell's history
  and can be read in the machine's process list while the command runs. Run
  them where neither is kept or watched, and clear the history afterwards if
  it is kept.
- **`invite:create` prints invitation codes.** Whoever reads its output can
  create an account. Copy each link to the person it is for and keep the
  output nowhere: not in a file, a log, a chat or a terminal recording.
- **A label must not be a person's name**, or anything else that describes
  one, such as initials or a place of work. An invitation record is meant to
  hold nothing about the invited person, and the command cannot tell a name
  from a note: `asha-rao` passes its check. Use `pilot-1`, `batch-2`.

## Database migrations

```sh
pnpm --filter @app/api migrate
```

applies the migrations in `apps/api/drizzle` that have not been applied yet.
It is safe to run any number of times. The first migration,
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

| Option               | Default in tests                                                                                                                                    | In the running service                                                |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `clock`              | A clock that stands still at `TEST_START_TIME` until the test calls `testApp.clock.advance(ms)` or `.set(date)`.                                    | The system time.                                                      |
| `limits`             | `defaultLimitSizes`: 5 codes per address, 20 requests per network origin, 5 wrong attempts per code. Pass smaller numbers to reach a limit quickly. | `defaultLimitSizes`.                                                  |
| `networkOrigin`      | Reads the `X-Test-Network-Origin` header of the request, so one test can act as several callers; unknown without it.                                | The header named by `TRUSTED_PROXY_HEADER`; unknown when none is set. |
| `db`                 | The test file's own schema (`fileTestDatabase()`), opened on first use and closed when the file ends.                                               | The database in `DATABASE_URL`.                                       |
| `emails`             | A stand-in that keeps what it is asked to send (`testApp.emails.sent`), can refuse (`failWith`) and can be slow (`hold`).                           | The sender chosen by `EMAIL_SENDER`.                                  |
| `emailSendTimeoutMs` | 20 seconds, as in the service.                                                                                                                      | 20 seconds.                                                           |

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
`test/support/operator.ts` runs an operator command against a test API.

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
src/main.ts        starts the service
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

| Module                 | What it owns                                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `configuration`        | Reading and validating the environment, including the rules that depend on whether the service listens on this machine alone.      |
| `logging`              | The structured logger.                                                                                                             |
| `request-context`      | The request identifier and the request log.                                                                                        |
| `errors`               | The standard error shape, input validation, 404, 429 and 500 handling, and what may be logged about a failure.                     |
| `browser-access`       | Which browser origins may read responses, and which one may send credentials.                                                      |
| `client-compatibility` | Client identification and the minimum-version rule.                                                                                |
| `database`             | The Postgres connection, the readiness probe and running migrations.                                                               |
| `health`               | `GET /v1/health` and `GET /v1/health/ready`.                                                                                       |
| `client-config`        | `GET /v1/config`.                                                                                                                  |
| `clock`                | The time now, as something a test can replace.                                                                                     |
| `secrets`              | Generating secrets and codes, their stored forms, the daily key for the limits, constant-time comparison. No database, no logging. |
| `rate-limits`          | The `rate_limit` table: counting per address and per network origin (an IPv6 origin by its /64), and how the origin is found.      |
| `accounts`             | The `member`, `agreement` and `closed_account` tables, and `GET /v1/account`.                                                      |
| `invitations`          | The `invitation` table: creating, checking, claiming and revoking, and `POST /v1/invitations/check`.                               |
| `sign-in`              | The `sign_in_code` table, the email sender and the two emails, and the routes that ask for a code and exchange one for a session.  |
| `sessions`             | The `session` table, the cookie, and reading a session from a request.                                                             |
| `signed-in`            | The check that a request is made by an active member with an acceptable session, and `DELETE /v1/sign-in/sessions/current`.        |
| `account-deletion`     | `POST /v1/account/deletion-codes` and `DELETE /v1/account`.                                                                        |
| `account-events`       | The `account_event` table.                                                                                                         |
| `background`           | Running work after a response: failures caught and logged, and a way to wait for it all.                                           |
| `retention`            | Purging what is past its time, by calling each module in turn.                                                                     |
| `shutdown`             | Stopping in order: no new requests, background work finished, database closed.                                                     |
| `operator`             | The operator commands.                                                                                                             |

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
