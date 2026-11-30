# api-platform Specification

## Purpose

The single versioned API that the member app and the public site use to reach
data, and the compatibility rules that keep already-installed app versions
working as the product changes.

## Requirements

### Requirement: Versioned routes
Surface: both. The API SHALL serve every route under the `/v1` path prefix and
SHALL answer any path outside a known route with a not-found error in the
standard error shape.

#### Scenario: Known route under the version prefix
- **WHEN** a client requests `GET /v1/health`
- **THEN** the API responds with status 200

#### Scenario: Unknown route
- **WHEN** a client that has identified itself and is on a supported version requests a path that is not a defined route
- **THEN** the API responds with status 404 and a body in the standard error shape with code `not_found`

#### Scenario: Unknown route from an outdated app
- **WHEN** an Android or iOS app older than the minimum supported version requests a path that is not a defined route
- **THEN** the API responds with status 426 and code `update_required`, so an old app calling a route that no longer exists is told to update

### Requirement: Standard error shape
Surface: both. Every error response SHALL be JSON containing a stable
machine-readable `code`, a human-readable `message`, and the `requestId` of
the request. Error responses SHALL NOT include stack traces, query text or
other internal detail.

#### Scenario: Invalid input
- **WHEN** a client sends a request whose input fails validation
- **THEN** the API responds with status 400, code `invalid_request`, and a list naming each invalid field

#### Scenario: Unexpected failure
- **WHEN** an unhandled failure occurs while serving a request
- **THEN** the API responds with status 500 and code `internal_error`
- **AND** the body contains no stack trace or internal detail

### Requirement: Request identification
Surface: both. The API SHALL attach a unique request identifier to every
response in an `X-Request-Id` header and SHALL write the same identifier to
its log entry for that request. Log entries SHALL NOT contain IP addresses or
device identifiers.

#### Scenario: Identifier returned
- **WHEN** a client makes any request
- **THEN** the response carries an `X-Request-Id` header with a unique value

#### Scenario: Log entry content
- **WHEN** the API logs a served request
- **THEN** the entry contains the request identifier, route, status and duration
- **AND** it contains no IP address or device identifier

### Requirement: Health reporting
Surface: both. The API SHALL expose `GET /v1/health` reporting whether the
service is running, and `GET /v1/health/ready` reporting whether it can reach
its database. Neither SHALL require a client version or sign-in.

#### Scenario: Service and database available
- **WHEN** a monitor requests `GET /v1/health/ready` and the database is reachable
- **THEN** the API responds with status 200

#### Scenario: Database unreachable
- **WHEN** a monitor requests `GET /v1/health/ready` and the database cannot be reached
- **THEN** the API responds with status 503 and code `not_ready`
- **AND** `GET /v1/health` still responds with status 200

### Requirement: Client configuration
Surface: both. The API SHALL expose `GET /v1/config` returning the minimum
supported app version for each platform and a set of named feature flags, so
that behaviour can be switched without releasing a new app version.

#### Scenario: Configuration returned
- **WHEN** a client requests `GET /v1/config`
- **THEN** the API responds with status 200, the minimum supported version per platform, and the current feature flags

### Requirement: Client identification
Surface: both. Clients SHALL send their platform (`android`, `ios` or `web`)
and app version with every request. The API SHALL reject a request that lacks
them, except for the health routes.

#### Scenario: Identification missing
- **WHEN** a client calls a route other than a health route without its platform and version
- **THEN** the API responds with status 400 and code `client_identification_required`

### Requirement: Minimum supported app version
Surface: mobile. The API SHALL refuse requests from an Android or iOS app
version older than the minimum supported version for that platform, so that a
version which can no longer work correctly is told to update instead of
failing unpredictably. Web is always current and is not subject to this rule.

#### Scenario: Outdated app version
- **WHEN** an Android or iOS client sends a version older than the minimum supported version
- **THEN** the API responds with status 426 and code `update_required`

#### Scenario: Supported app version
- **WHEN** an Android or iOS client sends a version equal to or newer than the minimum supported version
- **THEN** the API serves the request normally

#### Scenario: Configuration stays reachable for outdated apps
- **WHEN** an outdated app requests `GET /v1/config`
- **THEN** the API responds with status 200 so the app can learn the minimum version and show an update prompt

### Requirement: Backward-compatible contract
Surface: both. Once a `/v1` route has been released, changes to it SHALL be
additive only: no field, route or enumeration value that a released client
relies on may be removed, renamed or have its type changed. The published
contract SHALL be checked automatically, and a breaking change SHALL fail the
check before it can be merged.

#### Scenario: Additive change
- **WHEN** a change adds an optional field to a response
- **THEN** the compatibility check passes

#### Scenario: Breaking change
- **WHEN** a change removes or renames a field or route in the published contract
- **THEN** the compatibility check fails and names the breaking difference

### Requirement: Opaque identifiers and cursors
Surface: both. Identifiers and pagination cursors returned by the API SHALL be
opaque strings that clients store and return unchanged, so that their internal
form can change without breaking released clients.

#### Scenario: Identifier format in the contract
- **WHEN** the published contract describes an identifier or cursor field
- **THEN** the field is typed as a string with no documented internal structure

### Requirement: Browser access limited to known origins
Surface: web. The API SHALL allow cross-origin browser requests only from the
configured origins of the member app and the public site.

#### Scenario: Unknown origin
- **WHEN** a browser page on an origin that is not configured calls the API
- **THEN** the response carries no header permitting that origin to read it

#### Scenario: Configured origin
- **WHEN** the member web app on its configured origin calls the API
- **THEN** the response permits that origin to read it
