# Design

## Context

Sign-in is built in `apps/api/src/modules/sign-in` (`codes.ts`,
`request-code.ts`, `verify-code.ts`), with account deletion's confirmation in
`modules/account-deletion`. Limits are in `modules/rate-limits`:
- **Stored as** hourly counts under a keyed hash in `rate_limit`, deleted
  within 24 hours.
- **Codes per address:** 5 an hour.
- **Requests per network origin:** 20 an hour on each route.
- **Wrong attempts per code:** 5.

A code's attempt is counted first, by one conditional update, before it is
compared (`tryCode`). Requesting a code already answers 202 before anything
is decided, and the decision runs in the background.

The pilot runs on the web only. No Android or iOS build is installed
anywhere, so no client in use depends on a six-digit code. The `/v1` rule
still applies: the contract changes additively.

## Goals / Non-Goals

**Goals:**

- Make guessing into one member's account unrealistic, without making
  signing in harder for the member.
- Make the answer and its timing the same whatever the address is.
- Leave the documents in force true as they stand.

**Non-Goals:**

- The human specialist's review, which stays owed.
- Purge throttling, a read-only origin for the public site, and fairer
  limits for people behind a carrier's shared address.
- Passkeys or any other sign-in method.

## Decisions

### 1. Eight digits, with the six-digit shape still accepted

- `SIGN_IN_CODE_LENGTH` becomes 8, and every code is drawn from 10^8.
- `signInCodeSchema` accepts six or eight digits, so the change to the
  contract is a widening that `contract:check` allows. A six-digit code never
  matches, because none is stored.
- **Typing aids:** the schema also drops spaces and hyphens inside the code,
  so a code read out as "1234 5678" works. The email shows the code as
  eight unbroken digits.
- **The code field:** the app shows one field of eight digits with the
  one-time-code autocomplete it has today.
- `GET /v1/config` gains `signInCodeLength: 8` (additive) for a future
  client that reads it. The app uses the constant it is compiled with.

*Alternatives:*
- **Letters as well as digits:** more strength per character, but harder to
  type on a phone keypad, and it gives up the numeric keyboard.
- **Ten digits:** past what people comfortably copy, and the waits below
  already shrink the guess budget.

### 2. Growing waits, counted first

- **Storage:** a new table `code_failure`, one row per address and purpose
  group. Its columns:
  - `key`: the keyed hash, as `rate_limit` uses, of the group and the address;
  - `started_at`;
  - `failures`;
  - `next_try_at`.
- **Purpose groups:** `sign_in`, which covers signing in and signing up, and
  `delete_account`.
- **Order of checks:** every attempt on the verification route and the
  deletion-confirmation route first checks the request's shape and the
  network-origin limit. It then takes one atomic statement on the address's
  row:
  - **Insert or update:** when the row's 24 hours are over, start it again.
  - **Refuse:** when `failures >= 3` and `next_try_at` is still to come,
    refuse with `too_many_requests` and the seconds left. The code is not
    compared.
  - **Otherwise, count first:** add one to `failures` and set `next_try_at`
    as if this attempt will fail:
    - no wait while `failures` stays below 3;
    - from the third failure on, `now + min(60 min, 1 min × 2^(failures − 3))`.
- **Success:** a correct code that also passes the checks after it deletes
  the row, in the same transaction as the session or the deletion. Every
  other outcome leaves the count as taken.
- **Why count first:** it is the same approach as `tryCode`. Attempts that
  arrive together each take a turn one after another, so the limit cannot be
  raced.
- **Unknown addresses:** an address with no account and no code gets a row
  in exactly the same way, so the wait is the same.
- **The fixed window:** the row starts from `started_at` and is deleted 24
  hours after it, by the existing purge (`PURGE_HEADROOM_MS`). This keeps
  "for at most 24 hours" in the privacy notice true. A count that has been
  running for a long time starts again from zero when its window ends, which
  allows at most three free attempts a day.
- **The guess budget:** about 31 attempts a day against one address (3 free,
  then waits of 1, 2, 4, 8, 16 and 32 minutes, then one an hour), against
  600 today. Across codes of 10^8, a year of guessing at that rate has a
  chance of about 1 in 9,000.

*Alternatives:*
- **Locking the address for a day:** rejected, because anyone who knows a
  member's address could then stop them signing in for a whole day.
- **Waits keyed on the network address:** easily avoided by an attacker
  with many addresses.

*Accepted trade-off:*
- **What an attacker can do:** anyone who knows a member's address can make
  that member wait up to an hour before trying a code.
- **What still works:** existing sessions are not affected, and deletion is
  counted apart.
- **What the member sees:** the app says when they can try again.
- **Not built:** an operator command to clear a wait. The wait clears
  itself within the hour.

### 3. Answers not before a fixed time

- **The floor wrapper:** a wrapper, `answerNoSoonerThan(floorMs)`, holds the
  answer until the floor has passed since the request arrived, on three
  routes:
  - `POST /v1/sign-in/codes`;
  - `POST /v1/sign-in/sessions`;
  - the deletion confirmation.
- **What it does not hold:** a refusal of the request's shape, and a 429 from
  the network-origin limit, which says nothing about the address.
- **The floor's value:** 500 ms. It is chosen to be above the slowest normal
  answer measured on this machine's API tests against Postgres, with room
  for a small server.
- **When work runs late:** an answer whose work took longer than the floor
  is sent at once. The service counts such answers in a log line that names
  the route and no address, so the operator can raise the floor.
- **How it is tested:**
  - with a floor of zero for speed;
  - with the real floor in one timing test, which sends many wrong codes for
    an address with a code waiting and for one without, and checks that no
    answer is earlier than the floor and that the two medians differ by less
    than a set margin.
- **Holding connections:** a held answer keeps a connection open for half a
  second. The network-origin limits bound how many one caller can hold.

*Alternatives:*
- **Random delay:** averages out over many requests.
- **Making every path do identical database work:** fragile as the code
  changes. The floor bounds timing whatever the work.

### 4. The app

- **Wording:** the code entry and delete-account screens say "eight-digit
  code".
- **The field:** it accepts eight digits and validates eight.
- **Waits:** a `too_many_requests` answer while verifying is shown as it is
  for the network-origin limit today: when to try again, with the code kept.
- **The demo:** it shows and accepts an eight-digit code.

## Risks / Trade-offs

- [A member is made to wait by someone who knows their address] → At most an
  hour at a time, existing sessions unaffected, and the app says when.
- [The floor delays every honest answer by up to half a second] → It falls
  on sign-in steps people take a few times a year. Accepted.
- [The floor is below the real server's slowest answer] → Late answers are
  logged by route, and the floor is a setting the runbook says how to raise.
- [Longer codes are harder to copy from the email] → The one-time-code
  autocomplete, pasting, and a schema that drops spaces and hyphens.

## Migration Plan

- **Rollout:** one deploy, with a migration that only adds the
  `code_failure` table. Codes issued before the deploy are six digits and
  stop working within 10 minutes. A person caught in the middle asks for a
  new one.
- **Rollback:** a redeploy of the previous image, which ignores the new
  table.

## Open Questions

- None for the founder. The values (three free attempts, 1 minute doubling
  to an hour, 500 ms) can be tuned from what the security review says.
