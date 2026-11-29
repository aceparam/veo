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
- Facts about vendors below were checked on 2026-11-29 by the cto persona
  from the vendors' own pages. Prices exclude 18 percent GST.

## Goals / Non-Goals

**Goals:**

- A person signs up and signs in on a phone at a real address, with the code
  in their inbox.
- Everything that protects sign-in is ours to configure and is tested in CI:
  the proxy header, the security headers, the single origin.
- The whole arrangement lives in the repository, so an agent can maintain it
  and it can be moved to another host in a day.
- The founder's own steps fit in about four hours over two sittings.

**Non-Goals:**

- Surviving the loss of the server without downtime. One server, restored by
  hand, is accepted for the pilot.
- Zero-downtime deploys. A few seconds of "cannot connect", which the app
  already handles with a retry, is accepted.
- Anything for Android or iOS.

## Decisions

### 1. One small server and a managed database, at DigitalOcean in Bangalore

A 1 GB virtual server (USD 6 a month) runs the web server and the API in
containers. A managed Postgres 16 database (USD 15 a month, daily backups
with seven days of point-in-time recovery) sits beside it in the same region
and accepts connections only from the server over the private network.

Why a server and not a platform that hides it: the security review requires
a network-address header "the host sets and clients cannot", security
headers on the member app's address, and knowledge of what request logs
hold. On our own web server each is one line we write and test. On the
platforms compared, the header's trustworthiness is undocumented and static
hosting cannot set response headers. Encrypted connections also end on our
machine in India, so no third party sees request content.

Why Bangalore and not Mumbai: of the simple hosts, only this one has an
India region for both the server and managed Postgres, and it is Bangalore.

Alternatives considered:

- **The same design on AWS Lightsail in Mumbai** (USD 22): the fallback if
  DigitalOcean refuses the founder's card. Its small database plan is listed
  without encryption at rest.
- **DigitalOcean App Platform** (USD 25): no server to look after, but the
  header question above is unproven and a web server is needed anyway for
  the headers.
- **Fly.io, Railway, Render, Neon**: no India region today; data would sit
  in Singapore.
- **Supabase in Mumbai for Postgres**, which the foundation design named as
  the intended provider: its free plan has no backups and pauses after a
  week of inactivity; the paid plan is USD 25 against USD 15 here, and
  sign-in was built in-house, so its other features are unused. This
  reverses the foundation's intention and is recorded as such.

The debt: a hand-provisioned single server. Pay it back before opening
beyond invited people.

### 2. One origin, served by Caddy

Caddy on the server answers three names:

- `app.<domain>`: requests under `/v1/` go to the API container, which
  listens only inside the server. Everything else is the member web app's
  static export, with the app's own page for unknown addresses.
- `<domain>` and `www.<domain>`: the public site's static export.

Caddy obtains and renews certificates itself and redirects plain HTTP. The
API container publishes no port to the outside; the server's firewall admits
only 80 and 443 (and 22 from nowhere, see decision 7).

The member web build sets its API address to `https://app.<domain>`. The
API's allowed origins and `MEMBER_APP_ORIGIN` are that same origin. Cross-
origin rules stay in the code, unused by the deployed app, and still protect
against other sites.

The public site moves from being only a GitHub Pages preview to also being
served here, because sign-up will link to the terms and privacy notice on
it, and Pages cannot send a no-index header. The Pages preview stays as it
is.

### 3. The caller's network address

Caddy sets one header on every request it passes to the API, from the
connection's own address, replacing anything the caller sent under that
name. `TRUSTED_PROXY_HEADER` names it. There is exactly one proxy, so "the
last entry" is the caller. A CI test sends a forged header through the real
Caddy configuration and asserts the limits count the real address.

### 4. Security headers, set in Caddy

- Member app address: a content security policy with `frame-ancestors
  'none'`, `default-src 'self'` and a script policy the export can meet;
  `Strict-Transport-Security` without preload; `X-Content-Type-Options:
  nosniff`; `Referrer-Policy: no-referrer`; `X-Robots-Tag: noindex,
  nofollow`.
- `/v1` responses: `nosniff` and `Strict-Transport-Security`.
- Public site: `nosniff`, `Strict-Transport-Security`, `X-Robots-Tag`.

Which script policy the Expo export can meet is not known until the browser
tests run with the header on. If the strict policy blocks the app, the
fallback is to enforce `frame-ancestors` and run the script policy as
report-only for the pilot; the Review section records which was shipped.
Preload is left off because the domain is a holding name.

### 5. The real email sender: Resend, called over HTTPS with no SDK

A second sender behind the existing interface, chosen with
`EMAIL_SENDER=resend`. It makes one HTTPS request per email with the
recipient as a single structured value, plain text only, and a 20-second
limit already enforced by the caller. Settings: the sending credential, the
"from" address and nothing else. No vendor library is added.

Why Resend: it is the only service compared with no reviewer between the
founder and the date. Its free plan covers 100 emails a day; tracking is off
by default and set per domain; a credential can be limited to sending from
one domain; its terms bar its own use of content.

The trade-off, which is the founder's decision: addresses and message text
are processed in the United States. The alternative, ZeptoMail registered in
India, keeps them in India but needs a manual account review that users
report taking three to six days or more. Because the sender is a plain HTTPS
call behind an interface, changing vendor later is about an hour of work
plus a new privacy notice version.

Amazon SES in Mumbai was rejected for this founder: new accounts are held in
a sandbox until a review that can refuse without reasons.

### 6. Guards keyed on the sender

`listensOnlyLocally` stops deciding safety on its own. With any sender other
than `development`, the service refuses the example signing key and requires
`TRUSTED_PROXY_HEADER`, whatever `HOST` is, because behind Caddy the API
listens on a loopback or container address while the internet reaches it.
The development sender keeps its existing rule: local addresses only.

### 7. Deploying

- CI builds one container image for the API and the two static exports, and
  publishes the image to GitHub's container registry and the exports as a
  versioned bundle.
- A deploy workflow, run by hand and held by a GitHub `production`
  environment whose only approver is the founder, tells the server which
  version to run. The server pulls the image and the bundle, runs database
  migrations, starts the new API container, waits for it to report ready,
  and switches. If it does not report ready, the old container keeps
  running and the workflow fails.
- Going back is running the same workflow with the previous version.
  Migrations stay additive, so the previous version runs against the newer
  schema.
- The API already drains in-flight requests and emails on `SIGTERM`.
  Sessions live in the database, so a deploy signs nobody out.

How the workflow reaches the server is a question for the security persona:
an SSH key held as a GitHub environment secret, restricted on the server to
one deploy command, or the server polling for the version to run, with no
inbound SSH at all. The second is stricter and slower to act. Either way
port 22 is closed to the internet, and the founder uses the host's web
console for the rare manual step.

### 8. Purge, operator commands and logs

- A systemd timer on the server runs `data:purge` in a one-off API container
  every day. A failure is logged and shows in the timer's state, which the
  uptime check reads through a small status file the timer writes.
- Operator commands run through one wrapper script on the server that starts
  a one-off API container with shell history off, reads an email address
  from a prompt and not from the command line, and prints an invitation link
  to the terminal only.
- Caddy's access log is off. The API's JSON log lines, which already hold no
  address, network address, code or secret, go to the container log with
  rotation that keeps 30 days.

### 9. Monitoring

A scheduled GitHub Actions workflow asks `https://app.<domain>/v1/health/ready`
every 15 minutes, checks the certificate's expiry and the purge status, and
fails when anything is wrong. GitHub emails the founder on a failed scheduled
run. No new vendor. Email delivery is checked by looking at the delivery
service's dashboard when someone reports no code; the API logs send failures.

### 10. Domain

A neutral `.com` holding domain that does not contain the codename, at
Cloudflare Registrar with Cloudflare DNS in DNS-only mode (about USD 10.50 a
year). Not `.in`: it allows no privacy for the registrant's home address.

What changes when the real name is chosen: members sign in again (the cookie
is bound to the host), builds are redeployed with the new address,
outstanding invitation links need a redirect from the old host, and the old
domain is kept for a year with a reject policy so that nobody can imitate
sign-in from it. A mobile build must not be distributed before the final
domain exists, because the API address is compiled into it.

### 11. Where each piece lives

- Server (`apps/api`): the Resend sender, the stricter configuration checks,
  the container image definition.
- Shared code: none changes. The contract and the client are untouched, so
  nothing here can affect a mobile build already released; none is.
- Web clients: build settings only.
- New `deploy/` directory at the repository root: Caddy configuration,
  container definitions, the purge timer, the operator wrapper, the server
  start-up script and the runbook.

### 12. Cost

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

- [The host declines the card or holds a new account] → The same files on
  AWS Lightsail in Mumbai, which bills in rupees.
- [Gmail puts codes from a new domain in spam] → Buy the domain first, so it
  ages; plain text only; ask the invitees, whom the founder knows, to mark
  the first email "not spam"; if it persists, a second delivery service.
- [The content security policy breaks the app in Safari] → Script policy as
  report-only; framing protection stays enforced.
- [A single server fails] → The app shows cannot-connect; the runbook
  rebuilds the server from the start-up script and the database is
  unaffected. Accepted for the pilot.
- [Email addresses processed in the United States] → Founder's decision,
  declared in the privacy notice; switchable in about an hour.
- [The founder must do provisioning steps by hand] → A written checklist
  with exact values, done in two sittings.
- [The terms and privacy notice are late] → Sign-up stays unavailable by
  design. This change can still be deployed and checked by the founder
  signing in with a draft-version configuration that is replaced before
  anyone is invited.
- [Secrets pasted into a conversation with an agent] → The checklist has the
  founder generate and enter each secret directly in GitHub and the
  vendors' dashboards.

## Migration Plan

First deploy: provision from the checklist, deploy, run migrations on the
empty database, founder signs up with an invitation. Rollback of a version
is redeploying the previous one. Rollback of the whole change is destroying
the server and database; nothing else depends on them.

## Open Questions

For a qualified lawyer, none of which blocks building:

- May an individual without a company enter the vendors' data processing
  terms, and what is their personal liability?
- Is processing email addresses in the United States acceptable for Indian
  members under the data protection law as it comes into force?
- Do CERT-In's 2022 directions on keeping logs for 180 days apply, and do
  they conflict with keeping API logs for 30 days and no access log?

## Review

The cto persona advised on this plan on 2026-11-29, before it was written;
its comparison of hosts, email services and domains is the basis of
decisions 1, 5, 10 and 12. The plan as written has not yet been reviewed by
the architect, security-engineer or privacy-specialist personas.

| Persona | What it raised | Decision |
|---|---|---|
| cto | Bangalore, not Mumbai: the only simple host with an India region for both server and database is there. | Adopted as decision 1. **Founder to confirm.** |
| cto | A server, not a platform, despite the wish for dashboard-only operation, because the proxy header, logs and security headers are then ours to set and test. | Adopted as decision 1. **Founder to confirm.** |
| cto | DigitalOcean Postgres instead of Supabase, reversing the foundation design's intention. | Adopted as decision 1. |
| cto | Resend is the only email service with no reviewer between the founder and the date; it processes in the United States. ZeptoMail keeps data in India but is slow to start. | Resend written in as decision 5. **Founder to decide.** |
| cto | A neutral `.com` holding domain; not `.in`. | Adopted as decision 10. **Founder to choose the name.** |
| cto | Move the public site to the server so it can send a no-index header and host the legal documents. | Adopted in decision 2. |
| cto | Add a CI run of the production arrangement on one origin; the integration test today uses two ports. | Adopted as a task. |
| cto | Defer staging, infrastructure as code, a content delivery network, error tracking, log aggregation and a database standby. | Adopted under the proposal's out-of-scope list. |
| cto | 10 December is feasible with no slack: two to three days of agent work, about four founder hours, six to nine days elapsed. The terms and privacy notice gate the date from outside this change. | Noted. |

The privacy-specialist persona reviewed the written plan on 2026-11-29,
checking the vendors' own pages that day. Nothing in it is a reason to drop
or redesign the change.

| Persona | What it raised | Decision |
|---|---|---|
| privacy-specialist | The email decision was framed as United States against India and left out what is kept. Resend keeps every email, with its text and the address, for 30 days on every plan; on the free plan this cannot be switched off and one person's records cannot be erased by us; bounced addresses stay on a suppression list until removed; 22 sub-processors, all in the United States. ZeptoMail registered in India keeps a 60-day log and stores message text only if switched on. | Decision 5 and the founder's decision rewritten with these facts side by side. The `email-delivery` spec states the vendor's period and what happens after an account is deleted. |
| privacy-specialist | "Stored in India" is asserted, not verified: the host's terms do not commit to the chosen region, and its sub-processor list names other clouds for backups. | Founder task added: ask the host in writing where a Bangalore database's data, backups and recovery logs are kept. The requirement says "confirmed in writing by the host". |
| privacy-specialist | Restoring a backup brings back accounts deleted since the restore point, with live sessions, and undoes suspensions. | Scenario and runbook section added: restore to the latest moment, stay closed until the purge has run, re-apply later deletions and suspensions. The drill happens before anyone but the founder has an account. |
| privacy-specialist | Backups make every promised period about a week longer, and the delete screen says "straight away" and "one record". | Spec says "within 8 days". One sentence about backup copies and the email service's records is added to the delete screen. Backups are used only to restore the whole database. |
| privacy-specialist | No operator command deletes an account; a suspended member's request would mean hand-written SQL. | `account:delete` added to this change's tasks. |
| privacy-specialist | The contact mailbox is a third vendor holding the most free text of anything in the pilot, and nothing constrained it. | Task 1.5 now sets conditions: a new account used for nothing else, two-step sign-in, no forwarding, a named provider and region, and a deletion rule. |
| privacy-specialist | The runbook had no rules for handling members' data, their requests, or a breach. | Three runbook sections added to the task. |
| privacy-specialist | Running sign-up on draft document versions lets anyone with an invitation consent to a draft. | Rule added: no invitation for anyone but the founder until the privacy notice naming these vendors is published. |
| privacy-specialist | Undeclared places data can land: the managed database's own server log (a uniqueness error prints the address), the web server's error log, the system journal, GitHub's workflow logs (kept 90 days), the status file, the host's web console. | Requirement added that no member data reaches GitHub; tasks added to check the database's logging, to prove the web server's error log holds no address or cookie, to limit the journal to 30 days, and to keep the status file to a time and pass or fail. |
| privacy-specialist | Sender name: mail from a neutral domain that talks about a different name looks like phishing, and a third name arrives at the rename. Recommends one neutral pilot name, the same word as the holding domain, everywhere. | **Founder to decide**, as decision 7 below, now widened. |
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

Unresolved, visible until settled. These are the founder's decisions:

1. Bangalore instead of Mumbai.
2. A server the founder owns (recommended) or a platform without one.
3. Email processed in the United States with Resend (recommended, fastest),
   or in India with ZeptoMail (start its account review at once).
4. The holding domain's name.
5. The contact address shown to members: a dedicated mailbox not tied to the
   domain (recommended, survives the rename) or a mailbox at the domain.
6. Thirty days for API logs.
7. Whether the codename appears in emails and on screens seen by invitees.
   Today it does, through the catalogue's `product.name` entry.
8. How the deploy reaches the server (decision 7), after the security
   persona has given its view.
