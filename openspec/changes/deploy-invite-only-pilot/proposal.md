# Proposal

## Why

Sign-in is built and checked on a development machine, but nobody can use it:
nothing is deployed, the API can only "send" email by printing it, and a phone
cannot reach a development machine. The pilot planned for mid-December 2026
needs the product on the internet, with real email, for a handful of people
the founder invites.

This change is for the founder, who has to run the service alone with an
agent's help, and for the first invited members. It succeeds when the founder
can create an invitation, an invited person can sign up and sign in on a phone
browser at a real address with the code arriving in their inbox, the hands-on
phone checks owed by `add-invite-only-sign-in` (its task 9.1) can be done, and
the whole thing costs under USD 50 a month and can be put back after a bad
deploy or a lost database.

## What Changes

- Run the API, the member web app and the public site on one small server in
  India, with a managed Postgres database beside it that only that server can
  reach. Recommended: DigitalOcean, Bangalore.
- Serve the member web app and the API from one address, so the browser's
  sign-in cookie works on phones without extra round trips. The public site
  is served at the bare domain.
- Add a real email sender to the API, behind the existing interface.
  Recommended: Resend. The development sender stays for local work.
- Tighten the start-up guards: with a real sender, the API refuses the
  placeholder key and requires the setting that says which header carries the
  caller's network address, whatever address it listens on.
- Send browser security headers from the member app's address and the API,
  with a script policy that is enforced.
- Run the data purge inside the API every six hours and report its last run
  on the readiness answer. Give the founder a way to run the operator
  commands (create an invitation, suspend or delete an account) that keeps
  no record of the addresses or codes involved.
- Keep production secrets on the server only, set through a script that
  never shows them.
- Deploy from GitHub Actions to a production environment that only the
  founder can approve, with a way back to the previous version.
- Keep the pilot out of search engines.
- Watch that the service is up and tell the founder when it is not; prove
  once that the database can be restored from a backup.
- Use a neutral holding domain that does not contain the codename.
- Write a runbook the founder can follow: deploy, roll back, create an
  invitation, read logs for one request, restore the database, change a
  secret.

Surfaces: web. Nothing here releases an Android or iOS app. The mobile
codebase is unaffected except that the API address a future mobile build
would use now exists.

The plan was reviewed by the cto, architect, security-engineer and
privacy-specialist personas and revised; `design.md` records what each
raised and lists nine decisions that are the founder's.

Sensitive areas, so the right personas review:

- **Authentication:** yes. The session cookie's protection depends on the
  serving arrangement, the proxy header and the security headers.
- **Personal data:** yes. Two vendors start to process it: the host (all of
  it, in India) and the email service (email addresses and the text of
  sign-in emails, which it keeps for a period of its own; where and for how
  long depends on the service the founder chooses). Request logs
  and database backups are new places personal data lives, each with a
  stated period.
- **User-facing legal text:** indirectly. The privacy notice, a separate
  change, must name these vendors, regions and periods.
- **Payments:** no.

Out of scope, each a later change or already owed elsewhere:

- The text of the terms and the privacy notice. Sign-up stays unavailable
  until they exist, by design of the sign-in change.
- Android and iOS releases.
- A staging environment, a second server, a database standby, a content
  delivery network, an error-tracking service, log aggregation.
- Infrastructure as code beyond a start-up script and a checklist.
- The final product name and domain.
- Hardening the sign-in review deferred until beyond the pilot (timing of
  verification, purge throttling, limiting the public site's origin to
  reading).

## Capabilities

### New Capabilities

- `service-hosting`: where and how the product is served: one address for the
  member app and the API, encryption in transit, security headers, how the
  caller's network address is established, what request logs and backups
  hold and for how long, scheduled purging, operator commands, deploying and
  rolling back, monitoring, and staying out of search engines.
- `email-delivery`: how the service sends email to people: the real sender,
  the conditions under which the service will start with it, what the email
  vendor may do with addresses and messages, authentication of the sending
  domain, and what happens when delivery fails.

### Modified Capabilities

None. The sign-in capabilities this builds on (`member-sign-in`,
`member-account`) are still in the open change `add-invite-only-sign-in` and
are not changed here; the start-up guard this change tightens is stated as a
new requirement of `email-delivery`.

## Impact

- `apps/api`: a second email sender and its settings; stricter configuration
  checks; the purge on a schedule; operator commands that read from standard
  input and a new `account:delete`; a container image.
- `packages/contract`: one optional field on the readiness answer, added
  compatibly. `packages/i18n`: a neutral first line in the two emails and
  one sentence on the delete-account screen.
- `apps/member` and `apps/site`: production builds with the real addresses;
  no change to screens.
- New `deploy/` directory at the repository root: two image definitions,
  the web server's configuration, the server scripts and a runbook; plus a
  deploy workflow and a monitoring workflow.
- `.github/workflows/ci.yml`: a job that starts the production arrangement
  and runs the sign-in journey through it on one origin.
- New vendors and accounts, all in the founder's name: a host, an email
  service, a domain registrar and DNS. Running cost about USD 27 a month.
- New secrets, held on the server only. GitHub holds one deploy key, in a
  production environment only the founder can release.
- The privacy notice change must describe the vendors, regions, log and
  backup periods recorded in this change's design.
