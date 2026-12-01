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
6). The service signs in as its own user, which is not the database's
owner: it is given the right to create in the database and in the `public`
schema, and owns only what it creates. A user made in the host's control
panel starts with neither right, so a helper on the server
(`pilot-prepare-database`) gives them once. It asks for the administrator's
password at a hidden prompt, keeps it in memory only, runs two fixed
statements over a fully verified connection and stores nothing; the founder
resets that password in the control panel straight afterwards, so the
password the server saw no longer exists. The service never signs in as the
administrator, and migrations never run as the administrator.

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
address that does not ask for full verification of the database's
certificate (`sslmode=verify-full`, required positively and not merely "not
switched off"); or certificate checking switched off for the process. The
stored database address must be exactly the one line `set-secret` writes,
with that protection as its whole query; the deploy, every operator command
and the database helper refuse anything else, which covers the containers
that apply no guard of their own (migrations and operator commands). The image sets `HOST` to listen on all of the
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

1. Pull the two images, unless both are already on the server's disk, so
   that going back or starting again needs neither the registry nor a
   sign-in to it that still works.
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
  the GitHub `production` environment, beside the server's host key and
  address and nothing else. The one job that names that environment has no
  other permission, checks out nothing and runs no third-party action.
- The `production` environment is restricted to `main`, has the founder as
  its only required approver, and has administrator bypass off. The
  workflow deploys only the head of `main`, and only when CI succeeded for
  that commit; the job that holds the key asks the repository once more,
  before it touches the key, whether its commit is still the head of
  `main`, so that an old run started again or one left waiting cannot put
  an earlier version on the server. A check confirms the agent's credential
  is refused when it tries to approve a deployment, change the environment,
  or run the deploy from another branch.
- A second environment, `pilot-settings`, restricted to `main` and with no
  approver, holds the domain, the contact address and the server's address
  for the job that builds the images and for monitoring. So a deploy is
  approved once, after the images exist and before the server is touched,
  and the job that builds, which runs the repository's code, is never
  inside the environment that holds the key.
- The images are private packages in the founder's GitHub account. The
  server pulls them with a read-only token that the founder creates and
  types on the server; it expires after 90 days and can read every package
  the account can read, which today is these two.
- The server's own copies of the scripts and the container arrangement
  change only when the founder runs `pilot-update-files` with a commit that
  is on `main`, reads the list of files it would change and confirms.

Migrations: until the first invitation goes to someone other than the
founder, the production database may be dropped and recreated. From then on
migration files are append-only. A CI check against `main` fails if an
existing migration file changed, or if a new one drops, renames or retypes
anything or adds a required column without a default, unless it is marked;
going back past a marked migration means restoring a backup.

### 8. Secrets, purging, operator commands and logs

- **Secrets live on the server only**, in two files readable by root
  alone: the database address, which is all the migrations are given, and
  the signing key with the email credential. GitHub holds no secret of the
  running service. The API's settings that are not secret travel inside
  the web image, so one build decides both. At each deploy they are read
  out of it, each line checked against the server's list of setting names
  and the rule for a value (the last line too; a file with a NUL byte or a
  carriage return is refused whole), and written out again: the API is
  given the checked lines, never the file the image printed. A `set-secret` script on the
  server generates the signing key itself without showing it, reads the
  database address and the email credential from a hidden prompt, and
  writes the file. No secret is in the start-up script, an image or a
  command line, and no server snapshots are taken. The server's shell
  keeps no history, so a value pasted when no question was waiting is not
  written down. A `diagnose` script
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
  printed to the terminal only. An invitation's label is asked for at a
  prompt, never given on the command line.
- **Logs.** Caddy has no access log, and must not record a caller's
  address, user agent or requested address in any log, including when the
  API is down; a test stops the API, makes a request and checks. Caddy's
  certificate machinery can name a caller in its own lines, so every line
  Caddy writes passes a filter that removes those fields. The API's lines,
  which hold no address, network address, code or secret, go to the system
  journal. The journal is set to 179 days with a new file each day, because
  it deletes whole files: no line is then older than 180 days, and none
  goes before about 178. It may keep 1,000 files, since its default of 100
  would have meant about 100 days, and 8 GB, where ordinary use is
  estimated at about 2 GB; a flood of lines could still fill that and push
  the oldest out early. The easiest flood is ordinary HTTPS requests: one
  API line for each request under `/v1`, and no rate limit at the web
  server. The size limit means the disk cannot fill; what is lost is the
  oldest lines of every kind. `pilot-diagnose` prints the journal's size
  and the day of its oldest line, and the weekly look reads them. (The period was 30 days until the founder's
  decision of 2026-11-30.) An error that
  nothing caught is logged as a name and a code, never a message, and the
  process stops. No container and no process on the server may write a
  crash dump, which would hold addresses and secrets. The database's own
  server log can print a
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
headers are present. It reads the domain and the server's address from the
`pilot-settings` environment and does nothing until the repository variable
`MONITORING` is `on`. On failure it opens or updates an issue assigned to
the founder, because GitHub's own failure email goes to whoever last edited
the schedule, which may be an agent. Scheduled runs can be delayed or
dropped under load and are switched off after 60 days without activity in a
public repository, so the promise is "normally within an hour", and the
runbook says to repeat the drill after any change to that workflow.

The security persona also asked for three counts from the last day (failed
email sends, refused-for-rate requests, and requests with no usable caller
address) and disk use to be watched. Those would need something on the
server publishing them, which the architect's review removed. For the
pilot they are in the `diagnose` script, with a count of the times the API
stopped itself on an error in the last week, and a weekly look by the founder,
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
used as the sender name, in emails and on screens. Since the founder's
decision of 2026-11-30 it is the build setting `PRODUCT_NAME`, a secret of
the `pilot-settings` environment that is never written in the repository:
one build compiles it into the public site and the member web app and
hands it to the API, so the three cannot differ. The catalogue's entry
stays the codename and is the default everywhere else. A production build
without a name, or under the codename, stops, and the API in the image
refuses to start. A native Android or iOS build would still show the
codename; the setting must reach it, with a check, before one is
distributed. The sending address is `signin@<domain>`, not "no-reply", with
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
  days, against 180 days and no access log here, and reporting incidents
  within six hours?
- Does the one-year log rule in the 2025 rules apply from May 2027?
- Are a backup tail of about a week and a vendor tail of 30 to 90 days after
  deletion compatible with the duty to erase?
- Is an address left on the email company's do-not-send list after an
  account is deleted compatible with that duty?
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
  as built at the time; the security review of task 4.6 reversed it, and
  full verification is now required (decision 6).
- **Two further refusals were added** because the installed driver offers
  the same shortcut through them: `PGSSLMODE` and `ssl=no-verify`. Kept.
- **The time of the last purge is absent for about five seconds after a
  start, and for six hours if the first run fails.** Decision: a failed
  run is tried again after five minutes, and the monitoring check asks a
  second time after a pause before it counts a missing time as a failure.
- **No display name on the sender.** Decision 11 makes the pilot name the
  sender's name, so the "from" line is the product's name followed by the
  sending address. Since 2026-11-30 that name is the build setting of
  decision 11, and may hold single hyphens between words.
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
6. **API logs:** 30 days, to be looked at again before May 2027. Replaced
   on 2026-11-30 by 180 days; see the end of this section.
7. **Repository:** stays public. Private would lose the approval gate on
   the free plan, the free minutes the monitoring check needs, and the free
   Pages preview. To keep the holding domain from being linked to the
   codename, the domain and addresses are held as environment secrets,
   which GitHub masks in workflow logs, and are written nowhere in the
   repository. This was a "your call" point. As built they sit in the
   `pilot-settings` environment (decision 7). They are "not published"
   and not secret: any code that reaches `main` can read them, and the
   contact address is shown to every visitor.
8. **The eight-day iPhone check does not gate inviting people.** The founder
   signs in on an iPhone as early as the deployment allows, so that it runs
   its course; if a member were signed out after a week they would sign in
   again with a code. This was a "your call" point.
9. **Monitoring:** the uptime check plus a weekly look with `diagnose`.

### The deployment as built: reviews of task 4.6

The security-engineer and privacy-specialist personas each reviewed what
was built on 2026-11-29: the images, the Caddy configuration, the container
arrangement, the server scripts, both workflows, the provisioning checklist
and the start-up guards. Both read the files and ran nothing. Vendor facts
were checked on the vendors' pages that day. Neither workflow, the start-up
script, a real certificate, the real email service nor the managed database
has ever run, so everything about the real server is unproven.

The security persona's verdict: the design holds up as built (one origin,
the API unpublished, images by digest, secrets typed on the server, a deploy
key confined to one command, a monitor that prints only fixed text), with
three things to settle before a first deploy.

| Persona | What it raised | Decision |
|---|---|---|
| security-engineer | Blocker: the service's database user cannot create its tables on a managed database, so the first deploy would stop at the migration, and CI could not see it because its service user owned everything. | Fixed. `pilot-prepare-database` gives two fixed rights once (decision 1). In CI the service's user is now a plain user on a database owned by another, and the arrangement's first deploy must fail at the migration until the helper has run. The helper uses `psql` on the server with the password in a root-only file in memory, where the review had suggested a one-off container; the second look below judges that. What the host's administrator may actually grant is unproven until step F of the checklist. |
| security-engineer | Blocker: the checklist left out the check that the agent's credential is refused when it tries to approve a deployment, edit the environment, or deploy from a branch. | Fixed: checklist steps G.6 (two attempts, before the deploy key is entered) and I.4 (the third, while a deployment waits), with what a refusal looks like and "delete the deploy key" if any attempt succeeds. Needs the founder (task 5.4). |
| security-engineer | Blocker: the job that builds the images, which checks out and runs the repository's code, sat inside the environment that holds the deploy key; and two approvals protected nothing the first did not. | Fixed: two environments and one approval (decision 7). A tool test reads every job of every workflow for the environment it names and the secrets it reads. |
| security-engineer | The approval gates a click, not what is on `main`. The agent can write the workflow that holds the gate and the files that run as root on the server; the approval screen shows no diff; nothing protects `main`. Asked for a ruleset on `main`, CODEOWNERS for the deploy paths, and a runbook rule that a diff touching those paths gets a security review before a deploy is approved or `pilot-update-files` is run. | Partly. `pilot-update-files` now takes only commits on `main`, shows the files it would change and waits for a typed confirmation. The runbook rule is written (task 6.4). The ruleset and CODEOWNERS are **for the founder**, below: the agent's pushes appear under the founder's own GitHub login, so a required approval cannot tell the two apart today. |
| security-engineer | An old run started again, or one left waiting while `main` moved, would deploy an earlier version under an ordinary-looking approval. | Fixed: the job that holds the key asks the repository for the head of `main` before it touches the key (decision 7; scenario added to the spec). Checked as text only; the workflow has never run. |
| security-engineer | Going back and restarting pulled from the registry first, so both would fail on the day the 90-day token expires or the registry is down. | Fixed: no pull when both images are on the disk. Tested with the registry stopped. |
| security-engineer | A value pasted when no question is waiting lands at the shell prompt and in its history; `set-secret` stopped at the first refusal, which invites exactly that. Three more things print every secret and must never be pasted: `docker inspect`, `docker compose config`, `/proc/*/environ`. | Fixed: the server's shell keeps no history; `set-secret` trims, checks what it can before asking and asks again; the checklist's first rule names all four. |
| security-engineer | `pilot-update-files` and the start-up script accepted any commit GitHub would serve, including one from a fork. | Fixed: both fetch only `main` and require the commit to be part of it. |
| security-engineer | "Private" does not keep the domain from code in the repository: any workflow run can pull the web image and read it. | Recorded as accepted: the domain is "not published", not secret (founder decision 7 above). The "both packages are private" check moved to before the approval. Setting Actions to require approval for outside contributors is in the checklist. |
| security-engineer | The start-up script locked SSH at step 7 of 10; a failure before that left the host's default login in place. | Fixed: users, sudo rules and SSH settings come first and are asserted with `sshd -T`; an unfinished server is destroyed, never repaired. **Never run.** |
| security-engineer | The API accepted a database address with no `sslmode`. | Fixed, reversing the earlier "kept as built": full verification is required positively, and the deploy script checks the stored address (decision 6). |
| security-engineer | Hardening: match the whole of the server's answer before echoing it; no forwarding of any kind for the deploy user; a web image must not be able to set arbitrary settings of the API; `admin` should not share a user number with the containers' users; a dropped connection should not stop a deploy half way; the package manager's version should carry a hash; a stale file name in a comment. | All done. |
| security-engineer | The image token can read every package the founder's account can read. | Accepted for the pilot, when the account holds no other private package. Later: the deploy job hands the server a short-lived token for each pull. |
| security-engineer | `admin` has passwordless sudo and no key; the only way in is the host's console, which is unproven; the root password is the fallback through the Recovery Console. | Accepted. The checklist now says to keep the root password; the runbook says never to add a personal key to `admin`. |
| security-engineer | The swap file can hold fragments of the API's memory. | Accepted; root only. |
| security-engineer | Any code that reaches `main` can read the domain and the server's address, and can silence the monitor. | Accepted and recorded. It is the same exposure as the row on the approval above. |
| security-engineer | CI: one authority signed both the database and the email stand-in, so the API alone would have passed without the database's certificate being named. | Fixed: two authorities; a test shows the database's certificate is refused without it. |

The privacy persona's verdict: nothing blocks a first deploy on which only
the founder has an account; six points to settle before anyone else is
invited.

| Persona | What it raised | Decision |
|---|---|---|
| privacy-specialist | Caddy's certificate machinery logs a caller's address and user agent under loggers the configuration did not exclude, for anyone who probes the certificate-challenge paths. The spec says "in any log". | Fixed: every line Caddy writes passes a filter that deletes those fields (decision 8). The image test probes with a TLS connection offering the challenge protocol and fails without the filter. The plain-HTTP challenge path writes nothing under CI's internal certificates, so that half is checked once on the real service (runbook). |
| privacy-specialist | The database's own log: what it prints was never looked at, and the host's pages state no period for it. | The helper prints three logging settings for the founder to record (checklist A.8); slow-statement logging must be off before anyone is invited. The period is added to the question of task 1.7. |
| privacy-specialist | The email company's do-not-send list is outside the 30-day promise: a bounced or reported address stays until removed, also after the account is deleted. | Scenario added to the `email-delivery` spec; the weekly look in the runbook removes entries. The privacy notice must say so (passed to `add-terms-and-privacy-notice`). Whether this is compatible with the duty to erase is added to the questions for a lawyer. |
| privacy-specialist | Every operator action passes through the host's browser console: typed addresses, printed invitation links, once the deploy key. The host's page does not say whether sessions are recorded. | Recorded in the table below; the question is added to task 1.7. No code. |
| privacy-specialist | The journal kept lines up to about 31 days against the spec's 30. | Fixed: 29 days (decision 8). To be seen on the real server after a month (runbook). |
| privacy-specialist | The API had no last-resort error handler; an escaped error would print a failed statement with its values. | Fixed, with two tests against a real process. |
| privacy-specialist | Crash dumps and swap were not addressed. | No crash dumps (decision 8); swap accepted. The server half has never run. |
| privacy-specialist | `diagnose` did not blank a value shorter than six characters, such as a short domain. | Fixed. |
| privacy-specialist | A command run by hand with `docker run` on the server would store an invitation link in the journal for 30 days. | Runbook rule: never. |
| privacy-specialist | An invitation's label was typed on the command line, so it reached sudo's log line. | Fixed: asked at a prompt. The label is still stored; the runbook says never a person's name. |
| privacy-specialist | Not set by anyone: a clean-up of old images in the registry, and a retention period for workflow logs. Neither holds member data. | Left as is for the pilot; recorded. |

Raised by the developers who built task groups 3 to 6, with what was
decided. Each is a place where what was built differs from the first
written plan:

- **The API's settings that are not secret travel inside the web image.**
  The plan had one settings file on the server. One build now decides the
  member app's addresses and the API's, so they cannot differ, and the
  deploy script copies them out of the web image, refusing a name it does
  not know. Kept.
- **Two secret files, not one**, so that the container that runs the
  migrations is given the database address and nothing else. Kept.
- **The GitHub account's name is written in the container arrangement**,
  because the server pulls images under it. The build fails if the two
  disagree. It is the public repository's own owner, so nothing new is
  revealed. Kept.
- **The server needs a token to pull the private images.** Not in the plan.
  Read-only, 90 days, typed by the founder on the server. Kept; see the
  security row above.
- **A second environment on GitHub.** See decision 7.
- **The database helper prints three of the database's logging settings**,
  each only if it is a plain word or number. An exception to "fixed lines
  only", made so that the founder can record them without hunting through
  the host's panel. Kept, pending the second security look.
- **The plain-HTTP half of the Caddy log probe cannot fail locally.** See
  the privacy row above.

CI runs on 2026-11-29. Run 34 failed in the two new production-arrangement
jobs, one test each. "Must be run as root" ran a script from the runner's
checkout as a user who cannot enter that directory; the test now copies the
scripts to where they live on the server. The framing test compared frame
addresses in a way WebKit reports differently; it now looks inside the
frame in every engine. In run 38, on the fixes, both jobs passed: the
arrangement tests and the Chromium journey in one, and the journey in WebKit
at iPhone size in the other, with nothing differing between the engines,
which closes task 4.3. The step's exit was read, not its count of skipped
tests; from the round after it, the job fails if the runner skips one.

The security-engineer persona read the fixes a second time on 2026-11-29,
again without running anything. Its verdict: every earlier finding is
closed as written; nothing in the code blocks a first deploy with only the
founder's account; all new findings are low. It judged `psql` with a
root-only password file as good for the password as the one-off container
it had suggested, and better in practice, since it runs before any image
is on the server. Three checklist steps are conditions of the first deploy:
the three refusals (G.6 and I.4), the reset of the administrator's password (F.8),
and both packages private before the approval.

| Persona | What it raised | Decision |
|---|---|---|
| security-engineer | On the host's "Advanced" database edition a new user may create databases, and the helper would then refuse and stop the sitting. | Done: one line in the checklist, step A.2: choose the standard edition. |
| security-engineer | CI proves the two rights are enough for a plain user, not that the host's administrator, who is not a superuser, may give them. | Done: CI's administrator is no superuser but an owner of the database who may create users and databases, as the host documents its own; the helper's two rights are given by it. What the host really allows is seen at step F. |
| security-engineer | The check of the stored database address runs only at a deploy, so operator commands are not covered, and three hand-edits pass it. Decision 6 claimed more. | Done: one check, used by the deploy, by every operator command and by the helper. The file must be exactly the one line `set-secret` writes, with the protection ending as its whole query. |
| security-engineer | `admin` can pass the scripts' test-only settings through sudo; the comments say it cannot. | Done: sudo refuses settings from `admin` (seen with the distribution's own sudo). It is not a wall: `admin` may run anything, so `sudo env …` still passes one. The comments now say so. |
| security-engineer | The helper's decoding acts on a backslash already in a hand-edited address; `set-secret` keeps query parameters, through which the driver lets a pasted string change who signs in. No exploit found for either. | Done: a backslash is refused; `set-secret` stores the address and the protection ending only, and says when it left parameters out. |
| security-engineer | The checklist enters the deploy key before it checks that the agent's credential is refused. | Done: the two attempts that need no waiting deployment come before the key is entered. |
| security-engineer | "In memory and not on the disk" overclaims, since memory can reach the swap file; the start-up assertions could be stricter. | Done: the wording; the SSH server is also asked what it would do for root and for the founder's user; no account at all may have the number the containers run as. **That last check may stop the start-up on the host's image**, if the image comes with a first user of its own: nobody could establish whether it does. It stops with a line that says so and removes nothing; the script is then changed for that image. |
| security-engineer | Because the API's settings are now an allowed list on the server, a new setting needs `pilot-update-files` before its deploy, which installs root-run files with less gating than a deploy. | Accepted; in the runbook, with the rule never to remove a name while the previous version still uses it. |
| privacy-specialist | `psql`, now on the server, would keep a history file if run by hand; the web server's file matcher has one more logger that could name a path. | Done: `psql` keeps no history (tried with a real `psql`); the logger is excluded, which Caddy accepts, though no line from it could be provoked to show the effect. |
| privacy-specialist | The root-only deploy log keeps the database's own message when a migration fails, with no period. | Recorded in the table below; it is not printed by `pilot-diagnose`. |

The round that made these changes was run again independently before it
was committed: the tool tests (209), the image tests (42), the arrangement
tests with a system journal (73, none skipped) and the one-origin journey
all pass on the development machine. CI run 43, on 2026-11-30, then passed
all nine jobs on that commit, with the arrangement job set to fail if a
test were skipped for want of a journal. The start-up script still has never
run; its sudo rules, its history lines and its SSH assertions were each
tried in isolation with the distribution's own programs.

Raised by the developer who wrote the runbook (task 6.4), from writing each
procedure against the scripts and running those that need no real server:

- **The request identifier is shown on no screen.** The API returns it in a
  header and in the error's body, and the member app keeps it without
  showing it. So the `service-hosting` scenario "gives the request
  identifier shown with the error" cannot happen as built; the runbook
  finds a request by its time. **For the founder**, below.
- **No command exists for five things a procedure needs**, and the runbook
  says so in each place instead of improvising: a copy of one person's
  data; signing everybody out at once, or listing the accounts; revoking an
  invitation without its code; sending all members a message; redirecting
  old invitation links after a change of domain (decision 11 mentions it,
  nothing is built). For a handful of invited people each has a manual
  path. A command for a copy of one person's data is owed before the
  service opens beyond the pilot.
- **Stopping the service had no command**, so the runbook had the founder
  type a container's name that nobody has confirmed. Decision: a
  `pilot-stop` command, since built: it stops the API alone or everything,
  never while a deploy is running, and what it stopped stays stopped until
  the founder starts it again.
- **The database's authority certificate takes effect at once**, unlike the
  two secret files, because the driver reads it for every new connection.
  Replacing it with another cluster's cuts the running service off. The
  restore drill is written around this.
- **A feature flag cannot be set on the deployed service**, since it is not
  in the server's list of the API's settings. No flag exists yet. Recorded.
- **Re-applying deletions after a restore needs the deleted address kept
  somewhere outside the database for at least 8 days**: the runbook's
  request list. How much longer it may be kept is for the lawyer.
- **Which channel an invitation link is sent by** was decided nowhere. The
  runbook says: to the one person alone, in a private channel already used
  with them, the same kind every time.
- **A checklist step read a root-only file without `sudo`.** Corrected.

### Where data lives (task 6.5, for the privacy notice change)

Drawn up by the privacy-specialist persona on 2026-11-29, brought up to
date with the fixes above, and then checked by the same persona against the
files as they are, which corrected seven cells; with those corrections it
confirms that nothing is missing. Each fact carries its source: **[code]** or
**[config]** read in the repository; **[vendor ✓]** the vendor's page,
opened that day; **[vendor –]** not opened that day, to confirm;
**[founder n]** to be confirmed by the founder in task n. Nothing here has
been observed on the real service.

| Place | Who runs it, and where | What it holds | Why | How long | Can one person's data be erased? |
|---|---|---|---|---|---|
| **Database** (managed Postgres 16) | DigitalOcean, Bangalore [config: `deploy/PROVISIONING.md` A]; physical location and who at the host can reach it [founder 1.7] | Email address, status, joining date; three agreements; sessions (hashes, no device); pending codes (address, keyed hash); invitations (hash, optional label); limit counts (keyed hashes); account events; closed-account record [code: `apps/api/README.md`] | To run sign-in and the account; evidence of agreements | Account: its life. Closed-account record: 180 days. Events: 90 days. Ended sessions and used invitations: 30 days. Codes and counts: 24 hours. Purge every six hours [code: `apps/api/src/modules/retention/`] | Yes: in the app or `pilot-operator account:delete`. The closed-account record stays 180 days by design; a lawyer is to confirm that period |
| **Database backups and recovery logs** | DigitalOcean; region not stated on its pages [vendor ✓] [founder 1.7] | A full copy of the database daily, plus write-ahead logs | To restore the whole database | Seven days; destroyed with the cluster; encrypted at rest [vendor ✓: restore and features pages] | No. Deleted data leaves within about 8 days. A restore brings deleted accounts back until re-applied (runbook) |
| **Database's own log and query statistics** | DigitalOcean | Error lines, whose detail can print a value such as an address; slow-statement lines with their values if `log_min_duration_statement` is not `-1`; normalised statements. `pilot-prepare-database` prints the three settings that decide this and the founder records them [config: `deploy/server/prepare-database`; `deploy/PROVISIONING.md` A.8, F.7] | The host's operation | Not stated on the pages opened [founder 1.7, 5.2] | Not by us [founder 1.7] |
| **Server journal: API lines** | Founder's server, DigitalOcean Bangalore | Request identifier, method, route pattern, status, duration; failure names and codes; purge counts. No address, code or secret [code: `apps/api/src/modules/request-context/`, `errors/`, `last-resort/`] | To find a fault by the time of the request | No line older than 180 days while the server is running (179-day setting, daily files, up to 1,000 files and 8 GB; whole files go, so a line may go from about 178 days, or earlier if a flood of lines fills the 8 GB); the limits were watched at a scale of seconds on a developer's machine, never on a server [config: `deploy/server/start-up.sh`] | Nothing personal to erase. No per-line deletion; expiry only |
| **Server journal: web server lines** | Same | Start, stop and certificate events naming the host names. Every line passes a filter that deletes the fields a caller's network address, user agent and requested path travel in, and the loggers that put them in message text are left out [config: `deploy/Caddyfile`]. What stays from a caller is the host name it asked for, on a line about a certificate challenge. Proved in CI for a TLS connection offering the challenge protocol; the plain-HTTP challenge path is to be searched once after the first real deploy | Operation | Same | Same |
| **Server journal: system lines** | Same | Logins and attempts with their source addresses (the founder through the host's console, the deploy workflow, scanners); each sudo command as it was typed. Used as written, no command carries an address, code or invitation label, because each is asked for at a prompt; one typed after a command by mistake is refused but stays in sudo's line, for 180 days; a secret that lands there is replaced at once [config: `deploy/server/start-up.sh`, `deploy/server/operator`] | Security of the server | Same, so the source addresses of everyone who tries the SSH port and each sudo command line now stay 180 days. The journal has no second copy. The system's own login records also keep the time and source address of each console login, under the distribution's rotation and not the journal's [inferred, not checked on the image] | Same |
| **Server disk otherwise** | Same; disk not encrypted at rest [vendor –]; no snapshots or backups [config: `deploy/PROVISIONING.md` B] | Certificate keys; the deploy log and its predecessor, which hold the database's own message when a migration fails; the start-up log; the server's copy of the repository; the settings that are not secret (the domain, the contact address and the pilot's name); the secrets in `/etc/pilot` and again in the container runtime's records; the image token; a swap file, which can hold fragments of the API's memory. No shell history, including that of `psql`, and no crash dumps, both never run [config: `deploy/server/start-up.sh`, `deploy/compose.yaml`, `deploy/server/deploy.sh`] | Operation | Until replaced or the server is destroyed; swap has no limit | No member records are stored here on purpose; swap fragments cannot be erased selectively |
| **Email company** (Resend) | Resend, United States; 22 sub-processors, all listed in the United States, list dated 2026-11-05 [vendor ✓]; which of them see message text is not stated | Each email: recipient address, sender name, subject, full text with the code, contact address; our server's address and the time [code: `apps/api/src/modules/sign-in/resend.ts`]. A do-not-send list of bounced or reported addresses [vendor –] | To deliver sign-in and deletion codes | 30 days on the Free, Pro and Scale plans [vendor ✓: pricing page]; the do-not-send list until removed [vendor –] [founder 1.5]. Switching off the storing of message text needs a paid plan held a month, 3,000 emails sent and a USD 50 a month add-on [vendor ✓] | Sent emails: not by us; a support request [vendor –] [founder 1.9]. Do-not-send entries: yes, in the dashboard [vendor –]. Terms forbidding the vendor's own use [founder 1.9]. Tracking off, one user, send-only credential [founder 1.5] |
| **Image registry** (GitHub) | GitHub, United States (region not checked) | Two private images per deploy. The web image holds the domain, the contact address and the pilot name. No member data [config: `deploy/web.Dockerfile`, `.github/workflows/deploy.yml`] | To deploy | Until deleted; no clean-up is set | Not applicable. Private by default; a public package cannot be made private again [vendor ✓] |
| **GitHub: workflow logs, monitoring issues, environment secrets** | GitHub; public repository | Logs: image digests, one deploy result line, check results. Issues: check lines and times. Environment secrets: domain, contact address, the pilot's name, server address, host key, deploy key. No member data, no secret of the running service [config: `.github/workflows/`; code: `deploy/monitor/check.mjs`] | Deploying and monitoring | Logs 90 days by default; 1 to 90 can be set [vendor ✓]. Issues until deleted | Not applicable |
| **DNS provider and registrar** (Cloudflare) | Cloudflare, global | DNS records; the founder's registrant details; query analytics (name asked, source address, normally a resolver's). No web traffic: records are "DNS only" [config: `deploy/PROVISIONING.md` E] | To resolve the names | Analytics 31 days on the free plan [vendor ✓]; registrant data as the registrar keeps it [founder 1.3] | Not by us |
| **Certificate authority and public transparency logs** | Let's Encrypt, the only issuer the CAA record allows [config: `deploy/PROVISIONING.md` E] | The three host names, the server's address; certificates published in public logs. No contact email is given [config: `deploy/Caddyfile`] | Trusted HTTPS | Public logs: permanent [vendor –] | Not applicable |
| **Host's control panel, console and own logs** | DigitalOcean | The founder's account and billing; the start-up script, which holds no secret; console sessions carrying everything typed, pasted or printed there: email addresses of accounts, invitation links, `pilot-diagnose` output, and once each the deploy key, the database's connection string, the email company's credential, the image token and the database administrator's password (reset straight afterwards; the host issued it); network metadata, including members' network addresses connecting to the server | Hosting | Not stated; the console page is silent on recording [vendor ✓] [founder 1.7, 1.9] | Not by us [founder 1.7] |
| **Contact mailbox** | Provider and region not chosen [founder 1.8] | Whatever members write: address, name, free text; deletion and copy requests | To answer members | Threads deleted 90 days after the matter closes (decision 9). A manual rule; nothing built enforces it | Yes, by the founder deleting the thread |
| **Founder's devices and password manager** | The founder | Invitation links in the clipboard and in whatever channel sends them; the provisioning values; `pilot-diagnose` output pasted to an assistant, which holds no member data; recovery codes on paper; the lists of requests and incidents the runbook asks for | Operating the pilot | No rule set beyond the runbook's | Yes, by hand |
| **Founder's kept documents** | The founder, outside the repository | The host's written answer; dated copies of both vendors' data processing terms [founder 1.7, 1.9] | Evidence for the notice and for a regulator | For as long as the vendors are used, plus a period a lawyer should name | Holds no member data |
| **Member's own browser** | The member | The session cookie: `HttpOnly`, `Secure`, `SameSite=Strict` [code: `apps/api/README.md`] | To stay signed in | Up to 180 days; ends on sign-out or 90 days without use | Yes: sign out, or clear the browser |

The emails themselves also sit in each member's mailbox, under that
provider's control and the member's.

What the table cannot state until the founder's tasks are done: where
backups physically sit, and how long the host keeps the database's log,
console sessions and network logs (1.7); the email company's terms on its
own use of data and on breach notice (1.9); the contact mailbox's provider
and region (1.8); tracking off and a send-only credential at the email
company (1.5).

Raised by the developer who built the two decisions of 2026-11-30 (logs
for 180 days; the name as a build setting), with what was decided:

- **The journal's default of 100 files would have capped the period at
  about 100 days** whatever the age limit said. Raised to 1,000, and the
  size limit from 2 to 8 GB after measuring what a day of lines takes.
- **A flood of lines can still push the oldest lines out before 180 days**,
  API lines included: the journal lets one program write 10,000 lines in
  30 seconds. Put to the security persona with the commit.
- **The served member scripts still contain the codename**, as the
  catalogue's default that no screen shows. The repository never holds the
  pilot's name, so nobody reading the repository learns it; somebody
  reading a script served by the pilot learns the codename. Recorded as
  accepted for the pilot unless the founder says otherwise.
- **The consent sentence and the short notice name the product**, so a
  later rename changes the words people agreed to. The runbook says to ask
  before renaming once anyone else has an account; the terms and privacy
  notice change decides how a rename is versioned.
- **A name with a hyphen** was refused by the sign-in code's rule for the
  sender's name and is now allowed between words. Put to the security
  persona with the commit.
- **A build could show the wrong name from a warm cache**, because the
  bundler does not notice a changed app configuration. Each export for the
  image now starts from an empty cache and checks its own pages.

The security-engineer persona reviewed that commit on 2026-11-30, as the
project's rule for the deploy files requires, reading it and running two
small local checks. Nothing in it blocks a first deploy with only the
founder's account. The hyphen is safe in the sender's line; the name
reaches no log; no other job or workflow can read it; no guard or test
was weakened.

| Persona | What it raised | Decision |
|---|---|---|
| security-engineer | Medium, and older than the commit: a last line with no line end in the settings a web image carries skipped the server's check altogether, so a tampered image could have set, for example, the option that opens a debugger in the API and gives up its secrets. A NUL byte was seen differently by the check and by the container runtime. | Fixed (decision 8): every line is checked and the checked lines are what is written. The same mistake was found and fixed in four other places that read a file line by line. Tested with eight refused images and one accepted. |
| security-engineer | The note on a flood of log lines named the SSH port; the easier flood is ordinary requests to the API. Advised against tighter rate limits, a quieter SSH log or fewer SSH connections, each of which loses more than it saves. | The texts are corrected and the journal's size and oldest day are in `pilot-diagnose`. Accepted for the pilot. Owed before opening further: a separate store for the containers' lines, or a copy off the server, so that a flood cannot push out the login and sudo lines. |
| security-engineer | `pilot-diagnose` hid the pilot's name only in the letter case it was typed in; an ordinary word as a name could not be hidden without leaving gaps. | Hidden as written, in lower case and in upper case. The founder is advised to choose a made-up word of five or more letters. |
| security-engineer | The pilot can be traced to the repository whatever is done about the codename: any sentence of the catalogue on a public page finds the public repository by search. Only the direction from the repository to the pilot is protected. | Recorded. It is what "not published, not secret" already meant. |
| security-engineer | For other reviewers: source addresses of whoever tries the SSH port are now kept 180 days; a period relied on as an obligation can be cut short by a flood, with no second copy; the codename is distributed, though not shown, in the served scripts. | Passed to the privacy, compliance and legal personas with the review of the notice's text. |

Unresolved, visible until settled:

- **For the founder: protecting `main`.** The security review asks for a
  ruleset on `main` (changes arrive by pull request, no force push, the
  checks must pass) and for the founder to be the required reviewer of
  changes to the deploy paths. The second half cannot work today: the agent
  pushes under the founder's own GitHub login, and GitHub does not let an
  author approve their own pull request. The options are (a) the ruleset
  without a required approval now, with the runbook's rule that a change to
  the deploy paths gets a security review before a deploy is approved; or
  (b) a separate GitHub identity for the agent with write access only
  through pull requests, and then a required approval. Recommended: (a) for
  the pilot and (b) before the service opens beyond invited people. Until
  the founder answers, the founder's approval of each deploy is the only
  gate, and it shows no diff.
- **Decided by the founder on 2026-11-30**, asked with the decisions of
  `add-terms-and-privacy-notice`:
  - *Logs are kept 180 days, not 30.* This replaces decision 6 of
    2026-11-29 above. The compliance persona's position is adopted: the
    lines hold no personal data, so the shorter period bought no privacy.
    The journal's setting, the spec and the documents change before the
    server is made.
  - *The pilot's name is a build setting*, never written in the public
    repository beside the codename.
  - *The request identifier:* the spec is reworded to finding a request by
    the time it happened, which is what the runbook does. Showing a
    reference on the error screens is owed before the service opens beyond
    invited people.
- **Recorded, from the same reviews.** The legal persona called a 15-minute
  uptime check on GitHub's runners a grey area under GitHub's terms; it
  checks only this repository's own deployment, and it goes to the lawyer's
  list. The server's clock is set to be kept by the network (start-up
  script, step 3); the runbook has the founder confirm it. The lists of
  requests and incidents and the step of reporting to CERT-In are in the
  runbook (task 6.4).
- **Readiness is checked by the deploy script itself (2026-12-01).** On CI,
  `docker compose up --wait` once returned success at its timeout while the
  API was still starting, and the deploy recorded a broken version.
  `deploy.sh` now requires exactly one running container per service on the
  new image, and a healthy API; otherwise it puts the previous version back,
  as after a timeout. A test fakes Compose's early success. Security review
  (commit d09e7f3): nothing blocks a deploy; no injection route, nothing new
  in the workflow's output, the digest check cannot be met by another image
  in practice, and every malformed case fails closed. Fixed: the runbook's
  "not ready" row, and an unchecked move of the settings file. Accepted for
  now: the check looks once rather than polling, so a repeat of Compose's
  early return rolls a good version back, or reports the service down if
  the check itself broke; and it compares the digest, not the repository.

- Nothing else is waiting on a decision. The founder's own tasks in group 1
  are open, and the questions for a lawyer under Open Questions remain
  open, with one added by the privacy check: whether an address left on the
  email company's do-not-send list after an account is deleted is
  compatible with the duty to erase.
