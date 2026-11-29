# Design

## Context

See `proposal.md` for why. The constraints that shape the approach:

- The founder runs this alone with an agent's help, is not an operations
  person, has no registered company, and has about USD 50 a month for
  everything.
- A handful of invited people will use the web app on phones. Load is
  nothing; correctness of sign-in, privacy and being able to recover are
  everything.
- The session cookie is `__Host-`, `Secure`, `SameSite=Strict`. The sign-in
  design prefers one origin for the member web app and the API.
- The sign-in change's design lists what this change must satisfy under
  "Requirements on the deployment change", and its security review added to
  that list. Every item there is covered by a decision or a task here.
- The product name is a codename with a trademark conflict, so the final
  domain is unknown.
- The GitHub repository is public. Its code, these plans and its workflow
  logs can be read by anyone.
- The machine agents work on has no container daemon and no systemd. Where a
  task says "in CI", that is why.
- Facts about vendors below were checked on 2026-11-29 from the vendors' own
  pages by the personas named under Review. Prices exclude 18 percent GST.

## Goals / Non-Goals

**Goals:**

- A person signs up and signs in on a phone at a real address, with the code
  in their inbox.
- Everything that protects sign-in is ours to configure and is tested in CI:
  the caller's-address header, the security headers, the single origin.
- The whole arrangement lives in the repository, so an agent can maintain it
  and it can be moved to another host in a day.
- As few bespoke parts as possible on the server, because nobody watches it
  full time: no home-made switching, no timers, no secrets in two places.
- The founder's own steps fit in about four hours over two sittings.

**Non-Goals:**

- Surviving the loss of the server without downtime. One server, rebuilt by
  hand, is accepted for the pilot.
- Deploys without a pause. A few seconds during which requests wait or the
  app shows its cannot-connect screen with a retry is accepted.
- IPv6 and HTTP/3. Both are left off for the pilot (decision 3).
- Anything for Android or iOS.

## Decisions

### 1. One small server and a managed database, at DigitalOcean in Bangalore

A 1 GB virtual server (USD 6 a month) runs two containers: the web server
and the API. A managed Postgres 16 database (USD 15 a month, daily backups
and seven days of point-in-time recovery) sits beside it in the same region
and accepts connections only from the server, over the private network.

Why a server and not a platform that hides it: the security review requires
a caller's-address header that clients cannot set, security headers on the
member app's address, and knowledge of what request logs hold. On our own
web server each is a line we write and test. On the platforms compared, the
header's trustworthiness is undocumented and static hosting cannot set
response headers. Encrypted connections end on our machine, so no third
party other than the host sees request content.

Why Bangalore and not Mumbai: of the simple hosts, only this one has an
India region for both the server and managed Postgres, and it is Bangalore.
The host's terms do not themselves promise that backups stay in the chosen
region, so the founder asks for that in writing (task 1.7).

The database connection uses full certificate verification
(`sslmode=verify-full` with the host's authority certificate mounted
read-only), over the private host name. The installed driver treats
`sslmode=require` as full verification, so the host's default connection
string would fail; the tempting fixes (`no-verify`, or switching off
certificate checks for the whole process) are refused at start-up (decision
6). The app uses its own role, which owns only its own database. The
database's admin password never reaches the server.

Alternatives considered:

- **The same design on AWS Lightsail in Mumbai** (USD 22): the fallback if
  DigitalOcean refuses the founder's card. Its small database plan is listed
  without encryption at rest.
- **DigitalOcean App Platform** (USD 25): no server to look after, but the
  header question is unproven and a web server is needed anyway.
- **Fly.io, Railway, Render, Neon**: no India region today.
- **Supabase in Mumbai for Postgres**, which the foundation design named as
  the intended provider: its free plan has no backups and pauses after a
  week of inactivity; the paid plan is USD 25 against USD 15 here, and
  sign-in was built in-house, so its other features are unused. This
  reverses the foundation's intention and is recorded as such.

The debt: a hand-provisioned single server. Pay it back before opening
beyond invited people. Destroying the database cluster destroys its backups
with it; accepted, and the runbook says so.

### 2. One origin, served by Caddy

Caddy answers three names, all taken from settings so that the same
configuration runs in CI under `*.localhost` names with Caddy's own
certificates:

- `app.<domain>`: requests under `/v1/` go to the API container, which
  listens only on the containers' private network and publishes no port.
  Everything else is the member web app's static export.
- `<domain>`: the public site's static export, built as a preview in the
  sense of the `public-site` capability, so that nothing is indexable.
- `www.<domain>`: a redirect to the bare domain.

Serving details that the export requires:

- An address such as `/invitation` is answered from `invitation.html`; an
  unknown address gets the export's own not-found page with status 404; an
  unknown address under `/v1/` gets the API's JSON error, never an HTML page.
- HTML is sent with `Cache-Control: no-cache`. Files under `/_expo/static/`
  and the site's `/_next/static/` are sent as long-lived and immutable. A
  missing file under those paths answers 404 without the long-lived header.
- Responses are compressed. The member app's scripts are 1.7 MB before
  compression.
- Caddy's data directory is a persistent volume, so a deploy does not ask
  for a new certificate.
- While the API restarts, Caddy holds a request for up to eight seconds,
  under the client's ten-second limit, before answering that it cannot
  connect.

Settings under one origin: `CORS_ALLOWED_ORIGINS` holds the member app's
origin alone, which also stops the public site calling the API from a
script. `MEMBER_APP_ORIGIN` stays in force, because a browser sends `Origin`
on a same-origin `POST` and `DELETE`. The member build keeps an absolute API
address, which native builds need anyway. The contact address and reply
time reach the API and the member build from one settings file, so they
cannot differ.

On one origin the browser attaches the session cookie to every request to
that host, static files included. That makes the sign-in design's note that
the cookie "does not travel on `/v1/config`" untrue here. It is harmless:
the cookie is `HttpOnly`, Caddy never logs it, and nothing but the API reads
it.

A tab opened before a deploy may fail to open another screen until it is
reloaded, because each screen loads its own script file. Accepted.

### 3. The caller's network address

Caddy sets one dedicated header on every request it passes to the API, from
the connection's address without the port, replacing anything the caller
sent under that name: `header_up X-Caller-Address {remote_host}`.
`TRUSTED_PROXY_HEADER` names it. Not `X-Forwarded-For`, and no trusted-proxy
list, since there is exactly one hop. With the port included every new
connection would be its own limit bucket and the limits would vanish.

For the pilot the domain has no IPv6 record and the server has IPv6 off:
with the container runtime's default networking, IPv6 callers would all
appear as one address and share one allowance. Cloudflare's DNS stays
"DNS only": proxying would put a third party in the encrypted path and make
every caller appear as Cloudflare. HTTP/3 is off, since the firewall admits
only TCP 80 and 443.

A header value that is not a network address is counted in the shared
bucket and logged as a warning without the value.

### 4. Security headers, set in Caddy and enforced

The member app's export has exactly one inline script, the same on every
page, and inline styles. So the policy is enforced, not report-only:

`default-src 'self'; script-src 'self' '<hash of that script>'; style-src
'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src
'self'; object-src 'none'; base-uri 'none'; form-action 'self';
frame-ancestors 'none'`

A build step computes the hash from the export and fails on any other
inline script, so an Expo upgrade that changes it fails in CI, not in
production. `'unsafe-eval'` is never added; the validation library's probe
for it is switched off or expected by the test.

Also on the member app's address: `X-Frame-Options: DENY`,
`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
`Permissions-Policy` denying camera, microphone, location and payment,
`Cross-Origin-Opener-Policy: same-origin`,
`Cross-Origin-Resource-Policy: same-origin`, `X-Robots-Tag: noindex,
nofollow`, and `Strict-Transport-Security` starting at one day and raised
after the first deploy is confirmed, without preload. `/v1` responses carry
`nosniff` and `Strict-Transport-Security`. The public site carries
`frame-ancestors 'none'; object-src 'none'; base-uri 'self'`, `nosniff`,
`Strict-Transport-Security` and `X-Robots-Tag`; its export has
page-specific inline scripts, so it gets no script policy. No `robots.txt`
forbids crawling, or the no-index header would never be seen.

### 5. The real email sender

A second sender behind the existing interface, chosen with
`EMAIL_SENDER=resend`: one HTTPS request per email, the recipient given as
a one-element list equal to the address the code was requested for, plain
text, a fixed reply-to of the contact address, no retry, redirects refused,
aborted at the existing 20-second limit. The vendor's answer is never
logged or thrown onward, since it can repeat the address. Settings: the
sending credential and the "from" address. No vendor library, and no setting
that changes where the request goes.

The choice of vendor is the founder's. What each keeps matters more than
where:

| | Resend | ZeptoMail, registered in India |
|---|---|---|
| Starts | At once | After a manual account review; users report three to six days or more |
| Processes in | United States | India |
| Keeps | Every email with its text and recipient for 30 days, on every plan. Switching that off needs a paid plan and a USD 50 a month add-on. | A log of sends for 60 days. Message text only if switched on. |
| Erasing one person's records | Not by us; a support request | Not verified |
| Cost at pilot volume | Free up to 100 a day | First 10,000 free |
| Not verified | Which of its 22 sub-processors see message text | Sub-processors, tracking defaults |

With either, the vendor's dashboard is as sensitive as the database: whoever
can open it can ask for a code for a member's address, read it and sign in
as them, and can read who received email, which is the member list. So the
account has two-step sign-in, one user, a credential that can only send
from the one domain, and no other feature switched on (decision 9).

Whichever is chosen, the founder starts the other's account set-up as well,
so that changing is real. Changing vendor means an approved account, new
DNS records, a repeat of the delivery check, a new privacy notice version
and a message to members; the code change is about an hour.

Amazon SES in Mumbai was rejected for this founder: new accounts are held
in a sandbox until a review that can refuse without reasons.

Five codes an hour for one address is 120 a day, above Resend's free 100.
One hostile person who knows a member's address could stop sign-in email
for everyone for a day. Accepted for the pilot; existing sessions are
unaffected and the lever is the paid plan.

### 6. Start-up guards

With any sender other than `development`, the service refuses to start
with: the example signing key; no `TRUSTED_PROXY_HEADER`; a database
address that switches certificate checking off; or certificate checking
switched off for the process. The image sets `HOST` to listen on all of the
container's addresses, so the development sender, which needs a loopback
address, can never start in it; a test asserts that.

In CI the production arrangement runs the image with the real sender. The
vendor's host name resolves, inside the CI network only, to a stub that
records messages and holds a certificate from the CI's own authority. No
setting changes the vendor's address, so nothing exists that could point
production email somewhere else.

### 7. Images and deploying

Two images per commit on `main`, built by CI only after that commit's
checks pass, and run on the server by digest, never by tag:

- **API image.** A multi-stage build from the repository root that keeps
  the workspace layout, because the shared packages export TypeScript
  sources and Node will not run those from inside `node_modules`: install
  production dependencies for `@app/api` and what it depends on, then copy
  the sources of the API, its migrations, the contract and the wording. The
  final stage has no package manager, runs as a non-root user and starts
  `node src/main.ts`. One-off commands are `node src/migrate.ts` and
  `node src/operator.ts <command>`. A root `.dockerignore` keeps `.env`
  files, tests and build output out.
- **Web image.** The pinned Caddy image plus the Caddy configuration and
  both static exports. Replacing static files is then replacing a
  container, and CI tests exactly what ships.

Base images are pinned by digest and the Node version equals
`.node-version`; a tool test enforces both.

A deploy, run by one root-owned script on the server given two digests:

1. Pull the two images.
2. Run the migrations in a one-off container that is given only the
   database address. If they fail, stop; the running version is untouched.
3. Bring the two containers up and wait for the API to report ready.
4. If it does not, bring the previous pair up again and fail.
5. Record the current and previous pair and remove older images.

The API is given 30 seconds to stop, longer than the 20-second email limit,
so an email being sent is delivered. Sessions live in the database, so a
deploy signs nobody out. Going back is deploying the previous pair.

How the workflow reaches the server: SSH, hardened. This was the security
persona's recommendation over the server polling for a version, which is
only stricter if the server verifies a signature, fails silently, and adds
parts the founder cannot debug.

- Port 22 is open; keys only; no passwords; no root login. The founder uses
  the host's web console, which connects over SSH.
- A `deploy` user whose key can run only the deploy script, which accepts
  only two digests of the expected form.
- The server's host key is pinned in the workflow.
- The deploy key is generated by the founder and exists only as a secret of
  the GitHub `production` environment. The job that holds it has no other
  permission, checks out nothing and runs no third-party action.
- The `production` environment is restricted to `main`, has the founder as
  its only required approver, and has administrator bypass off. The
  workflow deploys only the head of `main`, and only when CI succeeded for
  that commit. A check confirms the agent's credential is refused when it
  tries to approve a deployment, change the environment, or run the deploy
  from another branch.

Migrations: until the first invitation goes to someone other than the
founder, the production database may be dropped and recreated. From then on
migration files are append-only. A CI check against `main` fails if an
existing migration file changed, or if a new one drops, renames or retypes
anything or adds a required column without a default, unless it is marked;
going back past a marked migration means restoring a backup.

### 8. Secrets, purging, operator commands and logs

- **Secrets live on the server only**, in a file readable by root alone.
  GitHub holds nothing but the deploy key. A `set-secret` script on the
  server generates the signing key itself without showing it, reads the
  database address and the email credential from a hidden prompt, and
  writes the file. No secret is in the start-up script, an image or a
  command line, and no server snapshots are taken. A `diagnose` script
  prints versions, container state and recent API log lines, never the
  settings; that is what the founder pastes to an agent when something is
  wrong.
- **The purge runs inside the API**, shortly after start and every six
  hours, and stops with the process. The readiness answer gains one
  optional field, the time of the last successful purge. This replaces a
  timer and a status file, which nothing outside the server could read. The
  contract change is additive: one optional field that no client reads.
  Readiness itself never fails because a purge is late, since the deploy
  waits on it. `data:purge` stays for use by hand and needs only the
  database address.
- **Operator commands** run through one wrapper on the server, as a one-off
  container with logging off, removed afterwards. The commands read an
  email address or an invitation code from standard input, so that neither
  is on a command line, in the process list or in the container's record.
  An `account:delete` command is added, so that a request from a member who
  cannot sign in does not mean hand-written SQL. An invitation link is
  printed to the terminal only.
- **Logs.** Caddy has no access log, and must not record a caller's
  address, user agent or requested address in any log, including when the
  API is down; a test stops the API, makes a request and checks. The API's
  lines, which hold no address, network address, code or secret, go to the
  system journal, kept 30 days. The database's own server log can print a
  value in an error line ("Key (email)=…"), so its logging settings are
  checked, nothing is forwarded, and its period is recorded. No member data
  reaches GitHub: what a deploy returns to the workflow is success or
  failure only, and tests use made-up addresses.

### 9. Accounts and their protection

Each account is a way in, so each is set up to a rule in the founder's
checklist:

| Account | What someone who took it over gets | Rule |
|---|---|---|
| The founder's own mailbox | A reset of every account below | Two-step sign-in with an authenticator or passkey, not SMS; recovery codes on paper |
| Registrar and DNS | The real address with a valid certificate, so sessions and codes | Two-step sign-in, transfer lock, DNSSEC, CAA limited to one issuer, records "DNS only", no email routing |
| GitHub | Code in production | Two-step sign-in; the environment rules of decision 7 |
| Email service | Sign-in as anyone; the member list | Two-step sign-in, one user, a send-only credential for the one domain, tracking off, no contacts, webhooks or inbound mail, not signed in to through GitHub |
| Host | Everything | Two-step sign-in, no API tokens |
| Contact mailbox | Whatever members wrote | A new account used for nothing else, two-step sign-in, no forwarding, a named provider and region, threads deleted 90 days after the matter closes |

DNS: SPF with `-all`, DKIM, and DMARC starting at `p=none` and moved to
`p=reject` once Gmail shows all three passing. A reject policy would also
reject the founder's own mail from a mailbox at this domain, which is one
more reason for the contact mailbox to be elsewhere.

### 10. Monitoring

A scheduled GitHub Actions workflow, every 15 minutes: asks
`https://app.<domain>/v1/health/ready`; fails if the last purge is missing
or more than 26 hours old; checks the certificate has more than seven days
left; checks that the names resolve to the server's reserved address; and
checks from outside that only ports 80 and 443 answer and the security
headers are present. On failure it opens or updates an issue assigned to
the founder, because GitHub's own failure email goes to whoever last edited
the schedule, which may be an agent. Scheduled runs can be delayed or
dropped under load and are switched off after 60 days without activity in a
public repository, so the promise is "normally within an hour", and the
runbook says to repeat the drill after any change to that workflow.

The security persona also asked for three counts from the last day (failed
email sends, refused-for-rate requests, and requests with no usable caller
address) and disk use to be watched. Those would need something on the
server publishing them, which the architect's review removed. For the
pilot they are in the `diagnose` script and a weekly look by the founder,
and the misconfigured-header case is checked once on the real service (task
5.6). This difference between the two reviews is listed for the founder
below.

### 11. Domain and the name people see

A neutral `.com` holding domain that does not contain the codename, at
Cloudflare Registrar with Cloudflare DNS (about USD 10.50 a year). Not
`.in`, which allows no privacy for the registrant's home address.

Email from a neutral domain that talks about a different name looks like
phishing, and a third name arrives at the rename. The privacy persona
recommends one neutral pilot name, the same word as the holding domain,
used as the sender name, in emails and on screens; it is one catalogue
entry. The sending address is `signin@<domain>`, not "no-reply", with
replies going to the contact address. The founder decides.

Emails get a neutral first line before the line with the code, since a
phone's lock screen and the vendor's dashboard both show the start of the
message. Both the privacy and security personas asked for it.

What changes when the real name is chosen: members are told beforehand from
the old sender; they sign in again; builds are redeployed; outstanding
invitation links need a redirect from the old host; the old domain is kept
for a year with a reject policy. A mobile build must not be distributed
before the final domain exists, because the API address is compiled into
it.

### 12. Where each piece lives

- Server (`apps/api`): the real sender, the start-up guards, the purge
  schedule and the readiness field, standard input for operator commands,
  `account:delete`.
- Shared code: the contract gains one optional field on the readiness
  answer; the wording gains a neutral first line in two emails and one
  sentence on the delete screen. Nothing else changes, and no mobile build
  has been released that could be affected.
- Web clients: build settings only.
- New `deploy/` directory at the repository root: the two image
  definitions, the Caddy configuration, the container arrangement, the
  server scripts (start-up, deploy, set-secret, operator wrapper, diagnose)
  and the runbook. Nothing in it names the host, so moving is new
  provisioning steps and the same files.

### 13. Cost

| Item | USD a month |
|---|---|
| Server, 1 GB | 6.00 |
| Managed Postgres | 15.00 |
| GST, 18 percent | 3.78 |
| Domain | 0.90 |
| Email, monitoring, registry | 0 |
| **Total** | **about 26 to 27** |

A staging copy would add about USD 25 and reach the limit, which is why
there is none.

## Risks / Trade-offs

- [A hand-built server with security-relevant parts that nobody watches
  full time; the founder cannot diagnose it and the agent cannot see it] →
  Few parts; automatic security updates; the `diagnose` script; the outside
  posture check; a runbook rule never to paste settings or hand over a key.
- [The host declines the card or holds a new account] → The same files on
  AWS Lightsail in Mumbai, which bills in rupees.
- [Gmail puts codes from a new domain in spam] → Buy the domain first, so
  it ages; plain text only; ask the invitees, whom the founder knows, to
  mark the first email "not spam"; if it persists, the second vendor.
- [The email vendor keeps codes and addresses beyond our own periods] →
  Stated in the specs, on the delete screen and in the privacy notice; the
  dashboard locked down; the founder's choice of vendor.
- [Restoring a backup brings back deleted accounts] → A runbook procedure:
  restore to the latest moment, keep the service closed until the purge has
  run, re-apply later deletions and suspensions.
- [A 1 GB server runs out of memory or disk] → A swap file; old images
  removed; disk use in `diagnose`.
- [Checks that need containers can only run in CI] → The developer confirms
  on the first day; if so each iteration costs a push, which threatens the
  estimate of two to three days.
- [The founder must do provisioning steps by hand] → A written checklist
  with exact values, done in two sittings.
- [The terms and privacy notice are late] → Sign-up stays unavailable by
  design. The founder alone signs up on draft versions to check the
  deployment; no invitation goes to anyone else until the notice naming
  these vendors is published, and the founder's draft-version account is
  deleted and re-created afterwards.
- [Secrets pasted into a conversation with an agent] → Secrets are entered
  only through `set-secret` on the server and the vendors' dashboards.

## Migration Plan

First deploy: provision from the checklist, set secrets, deploy, founder
signs up with an invitation on draft document versions. Rollback of a
version is deploying the previous pair. Rollback of the whole change is
destroying the server and database; nothing else depends on them.

## Open Questions

For a qualified lawyer, none of which blocks building:

- May an individual without a company enter the vendors' data processing
  terms, are click-through terms a valid contract with a processor under
  the Act, and what is the individual's liability?
- Is processing email addresses in the United States acceptable for Indian
  members as the data protection law comes into force?
- Do CERT-In's 2022 directions apply to an individual: keeping logs for 180
  days, against 30 days and no access log here, and reporting incidents
  within six hours?
- Does the one-year log rule in the 2025 rules apply from May 2027?
- Are a backup tail of about a week and a vendor tail of 30 to 90 days after
  deletion compatible with the duty to erase?
- Must the privacy notice publish the founder's own name and address?
- Does changing email vendor need more than a new notice?
- Licences of the system software inside the base images.

## Review

The cto persona advised on this plan on 2026-11-29, before it was written;
its comparison of hosts, email services and domains is the basis of
decisions 1, 5, 11 and 13. The architect, security-engineer and
privacy-specialist personas then reviewed the first written plan, and this
text is the revision. The revision itself has not been re-read by a
persona. Decision numbers in the tables below refer to this revision.

| Persona | What it raised | Decision |
|---|---|---|
| cto | Bangalore, not Mumbai: the only simple host with an India region for both server and database is there. | Adopted as decision 1. **Founder to confirm.** |
| cto | A server, not a platform, despite the wish for dashboard-only operation, because the proxy header, logs and security headers are then ours to set and test. | Adopted as decision 1. **Founder to confirm.** |
| cto | DigitalOcean Postgres instead of Supabase, reversing the foundation design's intention. | Adopted as decision 1. |
| cto | Resend is the only email service with no reviewer between the founder and the date; it processes in the United States. ZeptoMail keeps data in India but is slow to start. | Resend written in as decision 5. **Founder to decide.** |
| cto | A neutral `.com` holding domain; not `.in`. | Adopted as decision 11. **Founder to choose the name.** |
| cto | Move the public site to the server so it can send a no-index header and host the legal documents. | Adopted in decision 2. |
| cto | Add a CI run of the production arrangement on one origin; the integration test today uses two ports. | Adopted as a task. |
| cto | Defer staging, infrastructure as code, a content delivery network, error tracking, log aggregation and a database standby. | Adopted under the proposal's out-of-scope list. |
| cto | 10 December is feasible with no slack: two to three days of agent work, about four founder hours, six to nine days elapsed. The terms and privacy notice gate the date from outside this change. | Noted. |

The privacy-specialist persona reviewed the written plan on 2026-11-29,
checking the vendors' own pages that day. Nothing in it is a reason to drop
or redesign the change.

| Persona | What it raised | Decision |
|---|---|---|
| privacy-specialist | The email decision was framed as United States against India and left out what is kept. Resend keeps every email, with its text and the address, for 30 days on every plan; on the free plan this cannot be switched off and one person's records cannot be erased by us; bounced addresses stay on a suppression list until removed; 22 sub-processors, all in the United States. ZeptoMail registered in India keeps a 60-day log and stores message text only if switched on. | Decision 5 rewritten with these facts side by side; item 3 in the list below. The `email-delivery` spec states the vendor's period and what happens after an account is deleted. |
| privacy-specialist | "Stored in India" is asserted, not verified: the host's terms do not commit to the chosen region, and its sub-processor list names other clouds for backups. | Founder task added: ask the host in writing where a Bangalore database's data, backups and recovery logs are kept. The requirement says "confirmed in writing by the host". |
| privacy-specialist | Restoring a backup brings back accounts deleted since the restore point, with live sessions, and undoes suspensions. | Scenario and runbook section added: restore to the latest moment, stay closed until the purge has run, re-apply later deletions and suspensions. The drill happens before anyone but the founder has an account. |
| privacy-specialist | Backups make every promised period about a week longer, and the delete screen says "straight away" and "one record". | Spec says "within 8 days". One sentence about backup copies and the email service's records is added to the delete screen. Backups are used only to restore the whole database. |
| privacy-specialist | No operator command deletes an account; a suspended member's request would mean hand-written SQL. | `account:delete` added to this change's tasks. |
| privacy-specialist | The contact mailbox is a third vendor holding the most free text of anything in the pilot, and nothing constrained it. | Task 1.5 now sets conditions: a new account used for nothing else, two-step sign-in, no forwarding, a named provider and region, and a deletion rule. |
| privacy-specialist | The runbook had no rules for handling members' data, their requests, or a breach. | Three runbook sections added to the task. |
| privacy-specialist | Running sign-up on draft document versions lets anyone with an invitation consent to a draft. | Rule added: no invitation for anyone but the founder until the privacy notice naming these vendors is published. |
| privacy-specialist | Undeclared places data can land: the managed database's own server log (a uniqueness error prints the address), the web server's error log, the system journal, GitHub's workflow logs (kept 90 days), the status file, the host's web console. | Requirement added that no member data reaches GitHub; tasks added to check the database's logging, to prove the web server's error log holds no address or cookie, to limit the journal to 30 days, and to keep the status file to a time and pass or fail. |
| privacy-specialist | Sender name: mail from a neutral domain that talks about a different name looks like phishing, and a third name arrives at the rename. Recommends one neutral pilot name, the same word as the holding domain, everywhere. | **Founder to decide**, as item 4 in the list below. |
| privacy-specialist | Vendor settings: DNS records stay "DNS only" or Cloudflare would see everything; two-step sign-in on every account; the container image private. | Added to the checklist tasks and the uptime check. |
| privacy-specialist | Notes: 30 days of logs is fine now but rules from May 2027 appear to require a year; if the repository is public, workflow logs link the holding domain to the codename. | Recorded. The log period is marked as a pilot decision to revisit before May 2027. |

Briefing on the email decision, from the same review. Indian law does not
stop a United States email service being used for this pilot, today or under
the law as it comes in from May 2027, which allows transfers abroad except
to countries the government names; commentary from late 2026 says none has
been named. The real difference is what each service keeps. Resend keeps
every sign-in email, text and address, for 30 days in the United States, and
on the free plan that cannot be turned off. ZeptoMail keeps a 60-day log in
India and no text unless asked to, but its account review takes days. Either
is defensible for a handful of people the founder knows, if the privacy
notice says plainly which, where and for how long, including after deletion.
"Switch later in an hour" is true of the code only: it also needs an
approved account, new DNS records, a new notice version and a message to
members. The suggestion is to start the ZeptoMail review at once whichever
service the pilot launches on.

Added to the questions for a lawyer: whether a click-through data processing
agreement accepted by an individual is a valid contract with a processor
under the Act; whether the one-year log rule applies from May 2027 and
conflicts with these periods; whether a 7-day backup tail and a 30 to 90 day
vendor tail after deletion are compatible with the duty to erase; whether
the founder as an individual is covered by CERT-In's six-hour reporting;
whether the notice must publish the founder's own name and address; whether
changing email vendor needs more than a new notice.

The architect persona reviewed the written plan on 2026-11-29, reading the
code and the vendors' documentation. Its verdict: the architecture is right
for the pilot, but the plan was not to be approved as first written. Three
parts contradicted themselves or could not work as described, and about ten
details were missing. All are changes to this text; none changes a vendor.

| Persona | What it raised | Decision |
|---|---|---|
| architect | Blocker: closing port 22 and sending the founder to the host's web console conflict, since that console connects over SSH; the recovery console cannot copy an invitation link out. Creating invitations is the pilot's main operator action, not a rare step. Required approvers on a GitHub environment exist only for public repositories on the free plan. | Decision 7 rewritten: SSH open, keys only, no passwords, no root login; the deploy key limited to one command. Founder task added to confirm the repository's visibility and plan; if approvers are not available the spec says what the gate really is. |
| architect | Blocker: "start new, wait for ready, switch" is a blue/green deploy, which the non-goals rule out, and left the switch, the export bundle's storage and registry sign-in undefined. | Replaced by the simplest scheme: two images per commit (the API; the web server with its configuration and both exports), migrate in a one-off container, restart, health check, automatic return to the previous version on failure. No separate bundle. |
| architect | Blocker: nothing outside the server can read a status file, and a systemd timer is the one host-specific piece and cannot be checked where agents work. | The purge runs inside the API process, shortly after start and every six hours. The readiness answer gains an optional time of the last successful purge, which the uptime check reads. One additive contract field. |
| architect | The API image cannot be built with `pnpm deploy` or a bundler: the shared packages export TypeScript sources, which Node refuses to run from inside `node_modules`. | Decision note added: a multi-stage build that keeps the workspace layout, with a root `.dockerignore` so that no `.env` enters the image. |
| architect | The managed database's certificate: the installed driver treats `sslmode=require` as full verification, so the first connection would fail; and CI's Postgres has no TLS, so nothing would catch it before production. | Tasks say: mount the database's CA certificate and use full verification; a dedicated role and database. |
| architect | Container log rotation is by size, not age; the default log driver deletes a container's log on redeploy; and any log driver would store a one-off operator command's output, invitation link included. | Decision 8 rewritten: the API logs to the system journal with a 30-day limit; operator commands run with logging off; the checks search the journal and the container data directory. |
| architect | The one-origin CI job cannot use the development sender (it is refused on a non-loopback address, correctly), and the Resend sender as specified cannot be pointed at a stub. The two-port integration test should not be reused by changing addresses. | One optional setting for the delivery service's address, for the security persona to bound. Journey steps extracted into a shared helper; a new one-origin spec; a list of what it must prove that the two-port test cannot. |
| architect | Static serving details: the export has one inline script, so the script policy needs its hash, with a test that recomputes it; clean addresses need a rewrite to the `.html` files; HTML must not be cached while hashed files are; compression is required; a tab opened before a deploy may need reloading; on one origin the cookie travels on every request. | Added to decisions 2 and 4, the spec and the tasks. Whether the client should withhold the cookie elsewhere is the security persona's. |
| architect | Going back relies on migrations being additive, which nothing checks; editing an applied migration is silently skipped or fails. | Rule added: the production database may be recreated until the first invitation goes to someone other than the founder; after that migrations are append-only, with a CI check. |
| architect | There is no container daemon or systemd on the machine agents work on, so "local run" checks may only be possible in CI, which slows each iteration and threatens the estimate. | Stated in the tasks: the developer checks on day one; otherwise CI is the proof. The start-up script is proved by building the real server. |
| architect | "Notified within 30 minutes" cannot be promised: scheduled runs can be delayed or dropped, and the failure email goes to whoever last changed the schedule. | The check opens an issue assigned to the founder; the spec says within an hour. |
| architect | Spec corrections: email content belongs to `member-sign-in`; "reaches the inbox within a minute" is not observable; a duplicated scenario; missing requirements for caching, compression, direct addresses and behaviour during a restart. | Adopted in the specs. |
| architect | Task order: the review of the deploy path came before the task that creates it; several tasks mixed "prove in CI" with "prove on the server"; missing tasks for image pinning by digest, a swap file, the certificate volume, licences of base images. | Tasks reordered, split and added. |
| architect | Calendar: the eight-day iPhone check started on 10 December ends on 18 December. Either the founder signs in on a phone by about 5 December, or it is recorded that the check does not gate inviting people. | **Founder to decide**, added below. |

The security-engineer persona reviewed the written plan on 2026-11-29,
reading the plan, the code and the existing web exports, and checking
vendor facts on the web. It ran nothing. Its verdict on the first version:
the design is sound (one origin, Caddy in front, the API not published,
guards keyed on the sender, no access log), but not to be approved as
written.

| Persona | What it raised | Decision |
|---|---|---|
| security-engineer | Blocker: the release gate may not exist and may not bind an agent. Required approvers need a public repository on the free plan; an agent credential with push rights exists; nothing tied a deploy to a commit on `main` whose checks passed. | The repository is public, so approvers are available. Decision 7 restricts the environment to `main`, turns off bypass, deploys only a checked head of `main`, and a task proves the agent's credential is refused. |
| security-engineer | Blocker: "port 22 is closed either way" was false for the SSH option, and the founder's own way in was unverified. | Decision 7 rewritten; a task has the founder open a shell and copy a line out of it. |
| security-engineer | Blocker: the email vendor's account is sign-in for every member. Whoever opens the dashboard can ask for a code and read it, and can read 30 days of recipients. Nothing required two-step sign-in on it, on GitHub or on the founder's own mailbox. | Decisions 5 and 9; a first task for two-step sign-in on the founder's mailbox and GitHub. |
| security-engineer | The CI job could not read the emailed code without weakening the new guard. No setting should change the vendor's address; resolve the vendor's name to a stub inside the CI network. | Adopted as decision 6. The architect had proposed an optional address setting and left the bounds to the security persona, so this settles it. |
| security-engineer | The caller's-address header: a dedicated name, the address without the port, no IPv6 or Cloudflare proxying for the pilot, and a five-part test in both directions. | Adopted as decision 3 and task 4.2. |
| security-engineer | Runtime secrets should not be in GitHub at all; a `set-secret` script and a `diagnose` script on the server. | Adopted as decision 8. |
| security-engineer | The database connection: full verification with the host's certificate, a least-privilege role, and start-up refusal of the dangerous shortcuts. A restored copy does not inherit the firewall rule. | Adopted in decisions 1 and 6 and the restore task. |
| security-engineer | "Access log off" does not keep addresses out of Caddy's error log; container log rotation is by size. | Adopted in decision 8, with a test. |
| security-engineer | The script policy can be enforced now with the hash of the export's one inline script; drop the report-only fallback; more headers; cache rules. | Adopted as decision 4. |
| security-engineer | Deploy integrity: images by digest, a minimal job holding the key, a 30-second stop period, a migration check, a second image in place of a bundle. | Adopted as decision 7. |
| security-engineer | The operator wrapper still left traces: container logs, the process list. Commands should read from standard input. | Adopted as decision 8. |
| security-engineer | Monitoring misses silent failures: a purge that never ran, failing email, the shared-bucket lockout, a full disk; and GitHub's failure email may go to an agent. | Adopted in part as decision 10. The three daily counts and disk use are in `diagnose`, not published. **Listed for the founder below.** |
| security-engineer | During build: details of the sender, DNS records, the email quota as a way to stop sign-in for a day, a neutral first line in emails, proving the secret scan catches the vendors' key formats, spec wording that was untestable. | Adopted in decisions 5, 9 and 11, the specs and the tasks. |
| security-engineer | The biggest risk: a hand-built server with bespoke security parts that nobody watches; the first night it breaks the founder will paste the settings file or hand an agent a key. Cut polling, the home-made switch, secrets in GitHub, the report-only fallback, IPv6 and HTTP/3. | All cut. First entry under Risks. |

Raised by the developer who built task group 2, with what was decided:

- **The neutral first line is too short to do its job.** A phone shows
  about 50 to 140 characters of an email, and the line is 31, so the code
  and the name still follow on a lock screen. Decision: the emails open
  with the neutral line, then how long the code works and that it must
  never be shared, and only then the code. Built in the next round.
- **The new sentence on the delete screen sat between "what we keep" and
  "we keep it for two reasons"**, which made the reasons read as if they
  were about backups. Decision: it moves to after the reasons.
- **A database address with no `sslmode` is accepted with a real sender**
  and would connect without encryption to a database that allowed it. The
  host's managed database refuses unencrypted connections, and the
  production address is written with full verification (decision 1). Kept
  as built; the security persona looks at it again in task 4.6.
- **Two further refusals were added** because the installed driver offers
  the same shortcut through them: `PGSSLMODE` and `ssl=no-verify`. Kept.
- **The time of the last purge is absent for about five seconds after a
  start, and for six hours if the first run fails.** Decision: a failed
  run is tried again after five minutes, and the monitoring check asks a
  second time after a pause before it counts a missing time as a failure.
- **No display name on the sender.** Decision 11 makes the pilot name the
  sender's name, so the "from" line is the catalogue's product name
  followed by the sending address.
- **Deleting by command asks for no confirmation.** Kept: the operator
  wrapper asks before it runs the command.
- **A 429 from the email service is always treated as the allowance being
  used up**, since telling its kinds apart would mean reading an answer
  that can repeat the address.

CI run 31, on 2026-11-29, passed all seven jobs, including the new
"Container images" job: the first build of both image definitions on a clean
machine with no proxy workaround, followed by the 41 image tests. That
closes what the development machine could not prove about tasks 3.1 to 3.4.

Decided by the founder on 2026-11-29. Asked for a decision on each of nine
points, the founder answered "go with your recommendation", which approves
the plan and settles each point as recommended. Where the recommendation
had been "your call", what was then recommended is written out here so that
the founder can overrule it.

1. **Region:** Bangalore.
2. **A server the founder owns**, not a platform without one.
3. **Email service:** Resend for the launch, because it is the only one that
   can start in time, with the facts of decision 5 stated in the privacy
   notice. The founder also applies for a ZeptoMail account in India now
   (task 1.6), and whether to move to it is looked at again once that
   account is approved. This was a "your call" point.
4. **Name:** one neutral word, the same as the holding domain, replaces the
   codename in emails and on screens for the pilot. The founder picks the
   word when buying the domain (task 1.3); it then goes into the one
   catalogue entry.
5. **Contact mailbox:** a new mailbox used for nothing else, not at the
   holding domain. The provider is the founder's to pick when creating it
   (task 1.8) and is recorded then.
6. **API logs:** 30 days, to be looked at again before May 2027.
7. **Repository:** stays public. Private would lose the approval gate on
   the free plan, the free minutes the monitoring check needs, and the free
   Pages preview. To keep the holding domain from being linked to the
   codename, the domain and addresses are held as secrets of the
   `production` environment, which GitHub masks in workflow logs, and are
   written nowhere in the repository. This was a "your call" point.
8. **The eight-day iPhone check does not gate inviting people.** The founder
   signs in on an iPhone as early as the deployment allows, so that it runs
   its course; if a member were signed out after a week they would sign in
   again with a code. This was a "your call" point.
9. **Monitoring:** the uptime check plus a weekly look with `diagnose`.

Unresolved, visible until settled:

- Nothing is waiting on a decision. The founder's own tasks in group 1 are
  open, and the questions for a lawyer under Open Questions remain open.
