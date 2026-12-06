# Proposal

## Why

Sign-in is our own code. The review of `add-invite-only-sign-in` accepted
three weaknesses for an invite-only pilot of weeks, and CLAUDE.md lists them
as owed before the service goes beyond the pilot: "Sign-in hardened (longer
codes, growing delays, the timing fix)".

- **Codes are short.** A six-digit code allows 25 guesses an hour against
  one address (five codes, five tries each). The security review estimated
  about a 20 percent chance over a year of guessing into one targeted
  member's account.
- **Failures cost nothing more.** The tenth wrong code costs an attacker no
  more than the first.
- **Response times may reveal something.** Verifying a code does a little
  more work when a code is waiting for the address than when none is. A
  waiting code means someone asked for one, and so that the address is a
  member or was invited. The answers are identical, but how long they take
  was never measured or bounded ("Claims without a real test: ... any
  timing"; "timing of verification" in `deploy-invite-only-pilot`).

All three can be fixed now, before more than a handful of people depend on
sign-in, at no running cost and with no founder decision. Nothing here needs
the deployment, so it can be built and tested while the founder's accounts
are set up.

**Who it is for:** every member, whose account is only as safe as the code
sent to their email.

**How success is measured:**

- Tests show the guess budget against one address falls from 600 a day to
  about 40, with 100 times as many possible codes.
- A test shows that the verification route's response times do not
  separate an address with a waiting code from one without.

## What Changes

- **Eight digits.** Codes for signing in, signing up and confirming account
  deletion have eight digits instead of six. The app's code field and its
  wording say eight. For compatibility, the API still accepts a six-digit
  shape (`/v1` changes additively only) but never issues one, so a six-digit
  code is always refused. `GET /v1/config` gains the code length, additively.
- **Growing waits.** After three wrong codes for one address within 11 hours less a minute,
  each further attempt for that address must wait: 1 minute, then twice as
  long after each further wrong code, at most an hour. A correct code clears
  the count.
  - Codes to sign in or sign up are counted separately from codes to delete
    an account.
  - The count is kept whether or not the address has an account or a code
    waiting, so the wait reveals nothing.
  - A request made during the wait is refused with `too_many_requests` and
    the time to wait. The code is neither compared nor counted.
- **Answers not before a fixed time.** The routes that request or verify a
  code, or confirm a deletion, answer no sooner than a fixed time after the
  request arrived, whatever was found. That time is longer than the slowest
  normal answer, so how long an answer takes does not depend on what the
  answer means.
- **Wording.** The app and the emails say "eight-digit code".
- **An operator command** clears an address's waits for a member who asks
  for help.
- **Privacy notice.** Its description of limit records is reworded to say
  what a count of wrong codes holds, as a new draft version (`draft-8`); the
  pending profile text follows (`draft-9`).

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `member-sign-in` (from the open change `add-invite-only-sign-in`):
  - "Sign-in by emailed code": eight digits.
  - "The same answer whether or not an address can sign in": response times
    included.
  - "Verifying a code": waits after repeated wrong codes.
  - "What the limits store": the count of wrong codes and what it holds.

## Impact

- **Surfaces:** both.
  - On the web: the code entry and delete-account screens.
  - On Android and iOS: the same screens, compiled in CI. No device has run
    them.
- **Personal data:** one new kind of limit record. It holds a keyed one-way
  form of an email address and a count of wrong codes, deleted within 24
  hours, like the existing limit counts. The privacy notice already says the
  service keeps a keyed form of each address entered, for at most 24 hours,
  to limit requests, but its list of what such a record holds becomes
  incomplete, so the notice gets a new draft version (decision 4). The new
  table is mapped in `apps/api/test/support/stored-data.ts`.
- **API:**
  - The six-digit code shape stays accepted, though such codes are always
    refused.
  - The config answer gains a field.
  - `contract:check` must report additions only.
- **Code:**
  - `packages/contract`: the code schema and the config answer.
  - `apps/api`: codes, verification, deletion, limits, a migration and a
    response floor.
  - `packages/i18n`: wording.
  - `apps/member`: the code field and the tests.
- **Security:** a `security-engineer` review of the plan and of the finished
  diff. This does not replace the human specialist's review of the sign-in
  code, which is still owed.
- **Out of scope:**
  - The other items deferred from the sign-in review: purge throttling, and
    limiting the public site's origin to reading.
  - Limits keyed on network address for carriers that put many people
    behind one address.
  - Any change to the documents beyond the description of limit records.
