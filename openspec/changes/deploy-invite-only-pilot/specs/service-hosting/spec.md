# Spec Delta

## Purpose

How the product is served to people on the internet and kept running: the
addresses it answers on, the protections the serving arrangement adds, what
the hosting keeps about people and for how long, and how the operator
deploys, watches and repairs it.

## ADDED Requirements

### Requirement: One address for the member app and the API

Surface: web. The member web app and the API SHALL be served from the same
origin, with the API under `/v1`. From outside the server, only the web
ports SHALL answer, and the API SHALL be reachable only through the member
app's origin.

#### Scenario: Signed-in use on a phone

- **WHEN** a member opens the member web app in a phone browser and signs in
- **THEN** every request the app makes goes to its own origin, with no preflight request, and the member stays signed in after closing and reopening the browser

#### Scenario: Reading the account without an Origin header

- **WHEN** the signed-in app reads the member's account and the browser sends the session cookie with no `Origin` header, as browsers do for a same-origin read
- **THEN** the account is returned

#### Scenario: API reached another way

- **WHEN** anyone tries to reach the API on any port other than the web ports, or through the public site's name
- **THEN** the attempt does not succeed

#### Scenario: Unknown API address

- **WHEN** a client requests an address under `/v1` that is not a route
- **THEN** it receives the API's standard error in JSON, not a web page

### Requirement: Each screen has an address that can be opened directly

Surface: web. Every member app screen that has its own address SHALL load
when that address is opened directly or reloaded, and an address that is not
a screen SHALL show the app's own not-found page with a not-found status.

#### Scenario: Invitation link

- **WHEN** an invited person opens their invitation link in a new browser tab
- **THEN** the invitation screen loads

#### Scenario: Reload

- **WHEN** a signed-in member reloads the account screen
- **THEN** the account screen loads again

#### Scenario: Unknown address

- **WHEN** a person opens an address that is not a screen
- **THEN** they see the app's not-found page, not a server error

### Requirement: Encrypted connections only

Surface: web. Every address the product answers on SHALL be served over
HTTPS with a certificate browsers trust, and a request over plain HTTP SHALL
be redirected to HTTPS without being served.

#### Scenario: Plain HTTP

- **WHEN** a person opens the member app's address with `http://`
- **THEN** they are redirected to the same address with `https://` and no page content or cookie is sent over the plain connection

#### Scenario: Certificate renewal

- **WHEN** the certificate nears its expiry
- **THEN** it is renewed without action by the operator, and the monitoring check fails if a certificate is within seven days of expiring

#### Scenario: Deploy does not ask for a new certificate

- **WHEN** a new version is deployed
- **THEN** the existing certificate is still in use

### Requirement: Browser security headers

Surface: web. Responses from the member app's origin SHALL forbid framing by
any other page, allow only the app's own scripts, forbid content-type
guessing, send no referrer, deny camera, microphone, location and payment,
and tell browsers to use HTTPS only. API responses SHALL carry the
HTTPS-only and no-guessing headers. The policy SHALL be enforced, not only
reported.

#### Scenario: Framing attempt

- **WHEN** another website tries to show the member app inside a frame
- **THEN** the browser refuses to display it

#### Scenario: Injected script

- **WHEN** a page of the member app contains a script that is not part of the built app
- **THEN** the browser refuses to run it

#### Scenario: Headers do not break the app

- **WHEN** the full sign-up, sign-in and delete-account journey is run in a browser with the headers in force
- **THEN** it completes, and the browser reports no blocked script other than the validation library's own probe

#### Scenario: Headers on every kind of answer

- **WHEN** the member app's origin answers with a page, a script file, the not-found page, an API success, an API error or the web server's own error
- **THEN** the headers that apply to that kind of answer are present

#### Scenario: A new inline script in the build

- **WHEN** a build of the member app contains an inline script the policy does not already allow
- **THEN** the build fails

### Requirement: Fast, fresh pages

Surface: web. Pages SHALL always be fetched fresh, so that a deploy or a
return to a previous version takes effect on the next load. Script and style
files whose names change with their content SHALL be cached by the browser.
Text responses SHALL be compressed.

#### Scenario: After a deploy

- **WHEN** a member opens the app after a new version was deployed
- **THEN** they get the new version without clearing anything

#### Scenario: A tab left open across a deploy

- **WHEN** a member with the app open from before a deploy moves to another screen and its script file no longer exists
- **THEN** reloading the page brings the app back; the missing file is not cached as if it were permanent

#### Scenario: Compression

- **WHEN** a browser that accepts compressed responses requests the app's scripts
- **THEN** they are sent compressed

### Requirement: The caller's network address cannot be forged

Surface: web. The API SHALL learn a caller's network address only from a
value the product's own web server sets from the connection itself. Any
value the caller sent SHALL be discarded.

#### Scenario: Forged address

- **WHEN** a caller makes more requests than the hourly allowance, each on a new connection and each claiming a different network address in every header commonly used for it
- **THEN** the request beyond the allowance is refused as too many

#### Scenario: Limits are per caller

- **WHEN** one caller has used up their allowance
- **THEN** a caller on a different network address is not refused

#### Scenario: Address missing or malformed

- **WHEN** a request reaches the API with no usable caller address
- **THEN** it is counted against a single shared allowance and a warning is logged without the value

### Requirement: What logs hold and for how long

Surface: web. Personal data: the web server SHALL NOT record a caller's
network address, user agent or requested address in any log. The API's log
lines hold no email address, network address, code or secret, and SHALL be
deleted after 180 days. They are kept to investigate faults, found by the
time of a request or by its identifier. No member data SHALL reach the deploy or monitoring system.

#### Scenario: Looking up a failed request

- **WHEN** a member reports a problem and says when it happened
- **THEN** the operator can find the log lines of the requests made at that time for 180 days, including after a deploy, and they contain nothing that identifies the member

#### Scenario: API down

- **WHEN** a person makes a request while the API is stopped
- **THEN** nothing the web server records holds their network address, their cookie or the address they asked for

#### Scenario: Old logs

- **WHEN** a log line is more than 180 days old
- **THEN** it no longer exists on the server

#### Scenario: Deploy output

- **WHEN** a deploy or a migration fails
- **THEN** the deploy system is told only that it failed; any detail stays on the server

### Requirement: Data is stored in India and backed up

Surface: web. Personal data: the database and its backups SHALL be stored in
India, confirmed in writing by the host. The database SHALL accept
connections only from the product's server, over a connection whose
certificate is verified. Backups SHALL be taken daily, kept no more than 7
days, and used only to restore the whole database.

#### Scenario: Database reached from elsewhere

- **WHEN** anything other than the product's server tries to connect to the database
- **THEN** the attempt does not succeed

#### Scenario: Deleted data in backups

- **WHEN** a member deletes their account
- **THEN** what was removed is gone from every backup within 8 days, and the delete-account screen says so

#### Scenario: Restore

- **WHEN** the database is lost or damaged
- **THEN** the operator can restore it to a moment no more than 24 hours old by following the runbook, and this has been done once before anyone but the founder has an account

#### Scenario: Restore brings back deleted accounts

- **WHEN** the database is restored to a moment before an account was deleted or suspended
- **THEN** the service stays closed until the purge has run and every later deletion and suspension has been applied again; if one cannot be identified, all members are told that a restore happened

### Requirement: Retention periods are enforced every day

Surface: web. The purge that removes records at the end of their stated
periods SHALL run at least every six hours while the service runs, without
action by the operator and whether or not anyone signs in. The service SHALL
report when the purge last succeeded.

#### Scenario: A quiet week

- **WHEN** nobody requests a code for seven days
- **THEN** records that passed their retention period during that week were still removed within a day of doing so

#### Scenario: The purge stops working

- **WHEN** no purge has succeeded for 26 hours
- **THEN** the monitoring check fails

#### Scenario: A late purge does not stop the service

- **WHEN** the purge is late
- **THEN** the service still reports itself ready to serve

### Requirement: Operator commands leave no trace of people

Surface: web. The operator SHALL be able to create and revoke invitations,
suspend, restore and delete accounts and end sessions on the running
service. Running them SHALL NOT leave an email address or an invitation code
in a command history, a process list, a log or any stored record on the
server.

#### Scenario: Creating an invitation

- **WHEN** the operator creates an invitation on the running service
- **THEN** the link is shown once in the operator's terminal and is stored nowhere on the server in readable form

#### Scenario: Suspending by address

- **WHEN** the operator suspends an account by its email address
- **THEN** the address was typed at a prompt and is afterwards in no history, log or record on the server

#### Scenario: Deleting on request

- **WHEN** a member who cannot sign in asks by email, from the account's own address, for their account to be deleted
- **THEN** the operator deletes it with a command, with the same result as deletion from inside the app

### Requirement: Deploying and going back

Surface: web. A new version SHALL reach the running service only through a
deploy of the head of the main branch that the founder approves, after the
checks on that commit have passed. The version deployed immediately before
SHALL be restorable in one step, unless a migration since is marked as not
reversible. A deploy SHALL NOT sign members out.

#### Scenario: Unapproved deploy

- **WHEN** a change is merged without the founder approving a deploy
- **THEN** the running service does not change

#### Scenario: An agent tries to release

- **WHEN** an automated agent's credential tries to approve a deploy, change the approval rule, or deploy from another branch
- **THEN** it is refused

#### Scenario: A deploy for an earlier commit

- **WHEN** a deploy is started again, or approved, after the main branch has moved on from the commit it was started for
- **THEN** it is refused before the server is contacted, and the founder starts a new one

#### Scenario: Bad version

- **WHEN** a deployed version does not report ready
- **THEN** the previous version is running again without action by the operator, and the deploy is reported as failed

#### Scenario: Deploy during use

- **WHEN** a member is signed in while a new version is deployed
- **THEN** they are still signed in afterwards; a request made during the restart either waits and succeeds or shows the cannot-connect screen, and retry succeeds

#### Scenario: Email in flight

- **WHEN** a code was requested just before a deploy
- **THEN** its email is still handed to the delivery service

#### Scenario: A migration that cannot be undone

- **WHEN** a change alters or removes existing database structure, or edits a migration that was already applied
- **THEN** the checks fail unless the migration is marked, and the runbook says that going back past a marked migration means restoring a backup

### Requirement: Secrets live on the server only

Surface: web. Production secrets SHALL exist only on the server, readable by
its administrator alone. The deploy system SHALL hold only the credential
that asks the server to deploy. No secret SHALL be in the repository, an
image, a start-up script or a command line.

#### Scenario: Setting a secret

- **WHEN** the operator sets or replaces a secret
- **THEN** it is typed at a hidden prompt on the server, or generated there without being shown

#### Scenario: Asking for help

- **WHEN** the operator collects information to diagnose a fault
- **THEN** what is collected contains no secret and no member data

#### Scenario: Secret scan

- **WHEN** a commit contains something in the form of the vendors' credentials
- **THEN** the secret scan fails the checks

### Requirement: The operator knows when the service is unwell

Surface: web. An automatic check from outside SHALL, about every 15 minutes,
confirm that the service reports ready, that the purge is not overdue, that
the certificate is not near expiry, that only the web ports answer and that
the security headers are present. When any fails it SHALL notify the
founder, normally within an hour.

#### Scenario: Service down

- **WHEN** the service stops answering or reports that it cannot reach its database
- **THEN** the founder is notified, normally within an hour

#### Scenario: Service back

- **WHEN** the service is well again
- **THEN** the check passes again without action

#### Scenario: Another port answers

- **WHEN** a port other than the web ports and the operator's login answers from outside
- **THEN** the check fails

### Requirement: The pilot stays out of search engines

Surface: web. While the product runs under a holding name, every page and
file served from every address SHALL tell search engines not to index it,
and nothing SHALL stop a crawler from seeing that instruction.

#### Scenario: Crawler visit

- **WHEN** a search engine's crawler requests any page of the public site or the member app
- **THEN** the response tells it not to index the page or follow its links
