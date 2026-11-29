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

### Configuration

All configuration comes from environment variables, read from `apps/api/.env`
when that file exists. They are checked at start-up: if a required variable is
missing or unusable, the service prints which one and exits without listening.

| Variable                  | Required | What it is                                                                                                                       |
| ------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`            | yes      | Postgres connection string.                                                                                                      |
| `CORS_ALLOWED_ORIGINS`    | yes      | Browser origins allowed to call the API, separated by commas: the member web app and the public site. No path or trailing slash. |
| `MINIMUM_VERSION_ANDROID` | yes      | Oldest Android app version still served, as a semantic version.                                                                  |
| `MINIMUM_VERSION_IOS`     | yes      | Oldest iOS app version still served, as a semantic version.                                                                      |
| `FEATURE_FLAGS`           | no       | JSON object of flag names to `true` or `false`, sent to clients by `/v1/config`. Default: no flags.                              |
| `HOST`                    | no       | Address to listen on. Default `127.0.0.1`. Use `0.0.0.0` to accept connections from a phone on the same network.                 |
| `PORT`                    | no       | Port to listen on. Default `3001`.                                                                                               |
| `TEST_DATABASE_URL`       | tests    | Database the tests run against. The service itself never reads it.                                                               |

Raising a minimum version or switching a flag is a change of environment and a
restart; no app release is needed.

## What it serves

| Route                  | Client identification | Minimum version enforced | Answer                                                                            |
| ---------------------- | --------------------- | ------------------------ | --------------------------------------------------------------------------------- |
| `GET /v1/health`       | not needed            | no                       | 200 `{ "status": "ok" }` while the service is running.                            |
| `GET /v1/health/ready` | not needed            | no                       | 200 `{ "status": "ready" }`, or 503 `not_ready` if the database is not reachable. |
| `GET /v1/config`       | required              | no                       | 200 with `minimumVersions` and `featureFlags`.                                    |

The routes, their paths and these rules come from the `routes` table in
`@app/contract`. The service registers one handler per entry, and a test fails
if what it serves differs from the contract or from the published OpenAPI
document. A route is its method and path together, so `GET /v1/account` and
`DELETE /v1/account` are two entries with a handler each.

Seven more routes are in the contract and registered, but not built yet: the
sign-in and account routes listed in the
[contract's README](../../packages/contract/README.md#routes). Each is held
to the identification and minimum-version rules like any route, and then
answers 500 `internal_error` with the message "This route is not implemented
yet." from `src/modules/placeholder`. That code is one every route already
publishes; a code of its own would have had to be removed from the contract
later, which the contract does not allow.

Every request passes through the same steps, in this order:

1. **Request identifier.** A new identifier is generated and returned in
   `X-Request-Id`. One sent by the client is ignored.
2. **Request log.** One JSON line per request: `requestId`, `method`, `route`,
   `status`, `durationMs`. `route` is the route as defined, or `unmatched`.
   Nothing else is logged: no IP address, no user agent, no headers, no query
   string, no typed address.
3. **Browser access.** Only the origins in `CORS_ALLOWED_ORIGINS` are told they
   may read a response. They may send `X-Client-Platform` and
   `X-Client-Version` and read `X-Request-Id`.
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
5. **The route**, or 404 `not_found` for any path that is not a defined route.

Step 4 comes before step 5, and a path the contract does not list is held to
both rules. So a request with no identification gets 400, and an outdated app
gets 426, on any path outside the health routes and `/v1/config`, whether or
not the path exists. A new route is protected by default.

Every error is JSON in the standard shape, `{ code, message, requestId }`,
with `fields` added for `invalid_request`. An unexpected failure is answered
with 500 `internal_error` and nothing more; its cause is written to the log
under the same request identifier.

## Database migrations

```sh
pnpm --filter @app/api migrate
```

applies the migrations in `apps/api/drizzle` that have not been applied yet.
It is safe to run any number of times and succeeds when there are none, which
is the case today: no tables exist yet.

To add a table, declare it in the owning module as
`src/modules/<name>/schema.ts`, then generate the SQL migration and commit it:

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

| Option          | Default in tests                                                                                                                                    | In the running service                                           |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `clock`         | A clock that stands still at `TEST_START_TIME` until the test calls `testApp.clock.advance(ms)` or `.set(date)`.                                    | The system time.                                                 |
| `limits`        | `defaultLimitSizes`: 5 codes per address, 20 requests per network origin, 5 wrong attempts per code. Pass smaller numbers to reach a limit quickly. | `defaultLimitSizes`.                                             |
| `networkOrigin` | Reads the `X-Test-Network-Origin` header of the request, so one test can act as several callers; unknown without it.                                | Unknown for every request, until a trusted source is configured. |

They reach a handler through `AppDependencies` in `src/app.ts` (`clock`,
`limits`, `networkOrigin`), never through the system time or a socket.

`test/contract-routes.test.ts` checks every route in the contract through a
fixture in `test/support/route-fixtures.ts`: the body to send, how to get a
session, and a failing call for each of the route's error codes. A route
marked `placeholder` there is checked only for what already holds. Change it
to `implemented` together with its handler, and the test asks for the rest.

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
src/app.ts         puts the steps and the routes together
src/modules/       one folder per module
drizzle/           SQL migrations and their journal, written by drizzle-kit
scripts/           the contract compatibility check
test/              one file per area, plus shared support
```

A module exposes what others may use from its `index.ts`. A module reaches
another only through those exports, never through its tables.

| Module                 | What it owns                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------- |
| `configuration`        | Reading and validating the environment.                                                         |
| `logging`              | The structured logger.                                                                          |
| `request-context`      | The request identifier and the request log.                                                     |
| `errors`               | The standard error shape, input validation, 404 and 500 handling.                               |
| `browser-access`       | Which browser origins may read responses.                                                       |
| `client-compatibility` | Client identification and the minimum-version rule.                                             |
| `database`             | The Postgres connection, the readiness probe and running migrations.                            |
| `health`               | `GET /v1/health` and `GET /v1/health/ready`.                                                    |
| `client-config`        | `GET /v1/config`.                                                                               |
| `clock`                | The time now, as something a test can replace.                                                  |
| `rate-limits`          | The sizes of the limits and how a request's network origin is found. Counting is not built yet. |
| `placeholder`          | The answer of a route that is in the contract but not built yet.                                |

To add a route: add it to the contract (see the contract's README), write its
handler in a module, add it to the `handlers` table in `src/app.ts`, and give
it a fixture in `test/support/route-fixtures.ts`. TypeScript refuses to
compile until every route in the contract has a handler and a fixture.
Validate any input with `parseInput` from the `errors` module and the route's
strict request schema from the contract. Answer every success with a JSON
body, `{}` when there is nothing to return, and the status the contract gives
the route.
