# Spec Delta

## Purpose

How the product is served to people on the internet and kept running: the
addresses it answers on, the protections the serving arrangement adds, what
the hosting keeps about people and for how long, and how the operator
deploys, watches and repairs it.

## ADDED Requirements

### Requirement: One address for the member app and the API

Surface: web. The member web app and the API SHALL be served from the same
origin, with the API under `/v1`. The API SHALL NOT be reachable from the
internet except through that origin.

#### Scenario: Signed-in use on a phone

- **WHEN** a member opens the member web app's address in a phone browser and signs in
- **THEN** every API call the app makes goes to the same origin, and the member stays signed in after closing and reopening the browser

#### Scenario: API reached directly

- **WHEN** anyone tries to reach the API process other than through the member app's origin
- **THEN** the connection is refused

#### Scenario: Unknown path

- **WHEN** a person opens an address under the member app's origin that is neither a screen nor an API route
- **THEN** they are shown the member app's own page for an unknown address, not a server error

### Requirement: Encrypted connections only

Surface: web. Every address the product answers on SHALL be served over
HTTPS with a certificate browsers trust, and a request over plain HTTP SHALL
be redirected to HTTPS without being served.

#### Scenario: Plain HTTP

- **WHEN** a person opens the member app's address with `http://`
- **THEN** they are redirected to the same address with `https://` and no page content or cookie is sent over the plain connection

#### Scenario: Certificate renewal

- **WHEN** the certificate nears its expiry
- **THEN** it is renewed without action by the operator, and the uptime check fails if a certificate is within seven days of expiring

### Requirement: Browser security headers

Surface: web. Responses from the member app's origin SHALL forbid framing by
any other page, restrict scripts to the app's own, tell browsers to use HTTPS
only, forbid content-type guessing and limit what is sent as a referrer. API
responses SHALL carry the HTTPS-only and no-guessing headers.

#### Scenario: Framing attempt

- **WHEN** another website tries to show the member app inside a frame
- **THEN** the browser refuses to display it

#### Scenario: Headers do not break the app

- **WHEN** the full sign-up, sign-in and delete-account journey is run in a browser with the headers in force
- **THEN** it completes with no script blocked

### Requirement: The caller's network address cannot be forged

Surface: web. The API SHALL learn a caller's network address only from a
value set by the product's own web server from the connection itself. A value
sent by the caller SHALL be discarded.

#### Scenario: Forged address

- **WHEN** a caller sends a request that claims a different network address in a header
- **THEN** the limits on requesting codes count it against the caller's real address

#### Scenario: Limits are per caller

- **WHEN** two people on different networks each request a code
- **THEN** each is counted separately and neither uses up the other's allowance

### Requirement: What request logs hold and for how long

Surface: web. Personal data: the web server SHALL NOT keep an access log.
The API's log lines hold no email address, network address, code or secret,
as the sign-in capability requires, and SHALL be deleted after 30 days. They
are kept to investigate faults by request identifier.

#### Scenario: Looking up a failed request

- **WHEN** a member reports a problem and gives the request identifier shown with the error
- **THEN** the operator can find that request's log lines for 30 days, and they contain nothing that identifies the member

#### Scenario: Old logs

- **WHEN** a log line is more than 30 days old
- **THEN** it no longer exists on the server

### Requirement: Data is stored in India and backed up

Surface: web. Personal data: the database and its backups SHALL be stored in
India. The database SHALL accept connections only from the product's server.
Backups SHALL be taken daily and kept for no more than 7 days, so data a
member deleted is gone from backups within 7 days.

#### Scenario: Database reached from elsewhere

- **WHEN** anything other than the product's server tries to connect to the database
- **THEN** the connection is refused

#### Scenario: Restore

- **WHEN** the database is lost or damaged
- **THEN** the operator can restore it from a backup no more than 24 hours old by following the runbook, and this has been done once before the pilot opens

### Requirement: Retention periods are enforced every day

Surface: web. The purge that removes records at the end of their stated
periods SHALL run at least once a day without action by the operator, whether
or not anyone signs in that day.

#### Scenario: A quiet week

- **WHEN** nobody requests a code for seven days
- **THEN** records that passed their retention period during that week were still removed within a day of doing so

#### Scenario: The purge fails

- **WHEN** a daily purge run fails
- **THEN** the failure is visible to the operator and the next run still happens

### Requirement: Operator commands leave no trace of people

Surface: web. The operator SHALL be able to create and revoke invitations,
suspend and restore accounts and end sessions on the running service. Running
them SHALL NOT leave email addresses or invitation codes in a command history
or a stored log.

#### Scenario: Creating an invitation

- **WHEN** the operator creates an invitation on the running service
- **THEN** the link is shown once to the operator and is stored nowhere on the server in readable form

#### Scenario: Suspending by address

- **WHEN** the operator suspends an account by its email address
- **THEN** the address does not remain in the server's command history

### Requirement: Deploying and going back

Surface: web. A new version SHALL reach the running service only through a
deploy that the founder approves, after the checks on that version have
passed. The previous version SHALL be restorable in one step. A deploy SHALL
NOT sign members out or lose a sign-in email being sent.

#### Scenario: Unapproved deploy

- **WHEN** a change is merged without the founder approving a deploy
- **THEN** the running service does not change

#### Scenario: Bad version

- **WHEN** a deployed version fails its check after starting
- **THEN** the deploy is reported as failed and the operator can return to the previous version with one action

#### Scenario: Deploy during use

- **WHEN** a member is signed in while a new version is deployed
- **THEN** they are still signed in afterwards, and a code requested just before the deploy still arrives

### Requirement: Secrets stay out of the repository and out of conversation

Surface: web. Production secrets SHALL exist only in the deploy system's
protected store and on the server. The API SHALL refuse to start in
production with a placeholder secret.

#### Scenario: Placeholder key

- **WHEN** the service is started with the real email sender and the example signing key
- **THEN** it refuses to start with a message naming the setting

#### Scenario: Secret scan

- **WHEN** any commit contains something that looks like a credential
- **THEN** the existing secret scan fails the checks

### Requirement: The operator knows when the service is down

Surface: web. An automatic check SHALL ask the running service whether it is
ready at least every 15 minutes and SHALL notify the founder when it is not.

#### Scenario: Service down

- **WHEN** the service stops answering or reports that it cannot reach its database
- **THEN** the founder is notified within 30 minutes

#### Scenario: Service back

- **WHEN** the service answers as ready again
- **THEN** the check passes again without action

### Requirement: The pilot stays out of search engines

Surface: web. While the product runs under a holding name, every response
from every address SHALL tell search engines not to index it.

#### Scenario: Crawler visit

- **WHEN** a search engine's crawler requests any page of the public site or the member app
- **THEN** the response tells it not to index the page or follow its links
