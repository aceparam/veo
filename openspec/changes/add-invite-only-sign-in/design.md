# Design

## Context

See `proposal.md` for motivation. The foundation exists: an API under `/v1`
that is the only path to data, a member app built once for Android, iOS and
web, shared contract, client and wording packages, and a Postgres database
with migration tooling and no tables yet.

Constraints:

- A solo founder with no registered company, so no SMS sender registration and
  no phone OTP. Sign-in is by email.
- The pilot is on the web, used mostly from phone browsers. The same screens
  ship in the Android and iOS builds, where they are covered by component
  tests only; nothing has run on a device.
- No email delivery service or hosting is chosen yet. This change must run and
  be tested with no external account.
- The member web app and the API are different origins. In production they
  will be two subdomains of one domain, which the web session design relies
  on.
- Contract changes must be additive, and the contract check enforces it.

## Goals / Non-Goals

**Goals:**

- Nobody without an invitation can create an account.
- A stolen database copy does not yield a usable session, invitation or code.
- Nobody can learn from the service whether an email address is a member.
- The whole flow works at phone width and with a screen reader.
- Everything is testable locally and in CI against a real Postgres, with no
  external service.

**Non-Goals:**

- Choosing the email delivery service, domain or host.
- Resistance to a determined attacker with many network addresses. The limits
  here stop casual abuse; stronger measures come before the product opens
  beyond invited people.
- Recovering an account whose email address is lost. For a pilot of people the
  founder knows, the founder handles this by hand.
- Listing or ending a person's other sessions individually.

## Decisions

### 1. Build sign-in in the API instead of buying it

Sign-in is implemented in `apps/api` on our own tables.

The CTO persona recommended buying sign-in from Supabase Auth, and the
security persona listed hand-rolled code and session handling as a pitfall of
a custom API. Both points were made for phone OTP with clients able to reach
the vendor. Three things are different now:

- Clients never talk to a vendor directly, so a bought sign-in service would
  sit behind our API anyway, and our API would still own sessions.
- Email codes need no telecom integration, which was the hard part worth
  buying.
- Tests must run in CI against a real database with no external account, and
  a hosted sign-in service cannot be exercised that way.

The cost is that the security-sensitive code is ours to get right. It is kept
small, written to the rules in decisions 3 to 6, covered by tests for every
scenario in the spec, and reviewed by the security persona before and after
it is built. Passkeys and phone OTP can be added later as further ways to
start a session without changing the session design.

Alternative kept open: move to a bought service when phone OTP arrives, if
operating it ourselves has proved a burden. Members and sessions are our own
tables either way.

### 2. Data model

All identifiers are random UUIDs, exposed to clients as opaque strings.

- `member`: id, email (stored lower-cased and trimmed, unique), status
  (`active` or `suspended`), created_at.
- `invitation`: id, code_hash (unique), note (operator's free text, never a
  person's details), created_at, expires_at, used_at, used_by_member_id.
- `sign_in_code`: id, email, code_hash, purpose (`sign_in`, `sign_up`,
  `delete_account`), invitation_id (for sign-up), expires_at, attempts,
  consumed_at, created_at. One live code per email and purpose.
- `session`: id, member_id, secret_hash (unique), client_platform,
  created_at, last_used_at, expires_at, ended_at.
- `consent`: id, member_id, kind (`age_18_or_over`, `terms`,
  `privacy_notice`), document_version, accepted_at.
- `rate_limit`: key (a keyed hash), window_start, count. Rows older than 24
  hours are deleted.

Deleting a member deletes its sessions, codes and consents in the same
transaction and clears `used_by_member_id` on its invitation. Nothing that
identifies the person remains.

Each table belongs to one module under `apps/api/src/modules/`
(`invitations`, `sign-in`, `sessions`, `accounts`, `rate-limits`); a module
reaches another only through its exported functions.

### 3. Secrets: generation and storage

- Invitation codes and session secrets are 32 random bytes from the system's
  secure generator, shown as URL-safe text. They are stored only as SHA-256
  hashes, which is sound because the values are long and random.
- Sign-in codes are six digits from the secure generator. Six digits is too
  small to protect by hashing alone, so they are stored as an HMAC-SHA-256
  keyed with a server secret from the environment (`SIGN_IN_CODE_KEY`), and
  protected by expiry, the five-attempt limit and the request limits.
- Comparisons of secrets use a constant-time comparison.
- The server secret is required at start-up, has a minimum length, and its
  example value in `.env.example` is an obvious placeholder.

### 4. Sessions on web and on mobile

One session record, delivered two ways according to the client's platform:

- **Web:** the session secret is set as a cookie that scripts cannot read
  (`HttpOnly`), sent only over HTTPS (`Secure`, except on localhost), scoped
  to the API host, with `SameSite=Strict`. The response body never contains
  it.
- **Mobile:** the secret is returned once in the response body and kept in
  the device's protected storage through `expo-secure-store`. It is sent as
  an `Authorization: Bearer` header.

Forged cross-site requests are prevented three ways together: the strict
same-site cookie, the allow-list of origins, and the fact that every route
already requires the custom client identification headers, which a browser
will not send cross-origin without a preflight the API refuses.

The cross-origin settings change: credentials are allowed for the configured
origins only, and `POST`, `DELETE` and the `Content-Type` header are allowed.

A session lasts 90 days from last use. `last_used_at` is updated at most once
an hour to avoid a write on every request. Signing out, deletion and
suspension set `ended_at`; an ended or expired session is refused with
`sign_in_required`.

The web design needs the member web app and the API to share a registrable
domain in production. That is recorded as a requirement on the deployment
change.

### 5. One flow for sign-in, sign-up and deletion

New routes, all additive:

| Route | Purpose |
|---|---|
| `POST /v1/invitations/check` | Says whether an invitation code is currently valid. |
| `POST /v1/sign-in/codes` | Requests a code for an email address, optionally with an invitation code and consents. Always answers 202. |
| `POST /v1/sign-in/sessions` | Exchanges email and code for a session. Creates the account when the code was issued for sign-up. |
| `DELETE /v1/sign-in/sessions/current` | Signs out. |
| `GET /v1/account` | The signed-in member's email and join date. |
| `POST /v1/account/deletion-codes` | Sends a fresh code for confirming deletion. |
| `DELETE /v1/account` | Deletes the account, given that code. |

What happens when a code is requested depends on facts the caller cannot see:

- The address has an active account: send a sign-in code.
- No account, with a valid invitation and all three consents: send a sign-up
  code tied to that invitation. The account is created, the invitation used
  and the consents stored in one transaction when the code is verified, so an
  unverified address never becomes an account or uses up an invitation.
- Anything else (no account and no invitation, suspended, invitation
  invalid): send nothing.

In all three cases the response is the same 202 and takes about the same
time. The email is sent after the response has been prepared, through a
background step, so timing does not reveal which case applied.

New error codes, added to the closed list: `sign_in_required` (401),
`too_many_requests` (429), `code_not_accepted` (400, for wrong, expired or
used codes alike), `invitation_not_valid` (400).

### 6. Limits

Counted in Postgres, since there is no cache service:

- Five codes per email address per hour.
- Twenty code requests per network origin per hour.
- Five wrong attempts per code, then the code is dead.
- Twenty verification attempts per network origin per hour.

The network origin is the client address as reported by the hosting platform.
It is never stored: the limit key is an HMAC of the address with a key that
changes daily, and rows are removed within 24 hours. Which header carries the
client address depends on the host, so it is configuration
(`TRUSTED_PROXY_HEADER`), unset in development.

These limits are deliberately modest. They do not stop a determined attacker
spread over many addresses; that is accepted for an invite-only pilot and
listed under Risks.

### 7. Email delivery behind an interface

The `sign-in` module sends through a small `EmailSender` interface with two
implementations in this change:

- A development sender that writes the message to the server log's standard
  output and to an in-memory inbox exposed only when `NODE_ENV` is not
  `production`, at a route the integration tests read.
- A test double used by the API tests.

The production sender is added by the deployment change, when a delivery
service is chosen. Start-up refuses to run in production with the development
sender. Email wording comes from `packages/i18n`.

### 8. Operator commands

No console exists, so two commands in `apps/api`:

- `invite:create --count N --note "..."` prints links and codes.
- `account:suspend <email>` and `account:restore <email>`.

They connect to the database directly with the service's own configuration.
The link's host comes from configuration (`MEMBER_APP_URL`).

### 9. Screens, and phone width

New screens in `apps/member`, built from the existing shared components:
invitation (reached from the link on web, or by pasting a code), sign-in
(email), sign-up (email plus the three consents), code entry, home (signed
in), account, and delete account.

- The code field asks for a numeric keypad, accepts a pasted code, and allows
  the platform to offer the code from the email where it can.
- Errors appear beside the field and are announced; nothing typed is lost.
- The member web browser tests gain a phone-sized project (360 by 740 CSS
  pixels, touch enabled) and run every screen in it, in addition to the
  existing desktop-sized run. The check for sideways scrolling and for the
  focused field staying visible is automated.

Where logic lives: every rule above is enforced by the API. The app validates
the shape of an email address and the presence of the consents only to give
faster feedback; the API checks again.

### 10. Compatibility with installed apps

No app has been released, so there is no old version to protect yet. The
contract changes are additive and pass the existing compatibility check. The
start-up behaviour of the shell changes, which is why its spec is modified.

## Risks / Trade-offs

- [Security-sensitive code written by us] → Small surface, the rules in
  decisions 3 to 6, a test for every scenario, and a security review of the
  design now and of the finished code.
- [Email addresses can be mistyped, locking a person out of an account they
  just created] → A code must be received at the address before the account
  exists, so a mistyped address never becomes an account.
- [Limits keyed on network address are weak, and can block several people
  behind one mobile carrier address] → Limits are generous enough for a small
  pilot; revisit before opening beyond invited people.
- [A person who loses access to their email cannot sign in] → Handled by the
  founder by hand during the pilot.
- [Deleting everything on account deletion may conflict with a duty to retain
  registration records] → The compliance persona flagged a possible 180-day
  retention duty under India's intermediary rules, unverified. Deletion here
  removes everything. This needs a lawyer's answer before the product opens
  beyond the pilot.
- [The consent records point at documents that do not exist yet] → Document
  versions are configuration. The terms and privacy notice are a separate
  change that must land before the pilot opens.
- [Web sessions need a shared domain in production] → Recorded for the
  deployment change. On GitHub Pages the member app could not sign in, which
  is one reason it is not published there.

## Migration Plan

The first tables are created by a migration. There is no existing data.
Rollback is reverting the commits and dropping the new tables. Nothing is
deployed.

## Open Questions

- Which email delivery service, and whether it processes data in India.
  Decided in the deployment change.
- Whether registration records must be retained after deletion. For a lawyer.

## Review

To be filled in from the persona reviews of this plan.
