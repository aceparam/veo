# Design

## Context

**Where the code is.** Sign-in is built in `apps/api/src/modules/sign-in`
(`codes.ts`, `request-code.ts`, `verify-code.ts`). The confirmation of
account deletion is in `modules/account-deletion`. Limits are in
`modules/rate-limits`.

**How limits work today.** Hourly counts are kept in `rate_limit`, under a
keyed hash whose key changes every day (`dailyLimitKey`). The purge deletes
them once they are 12 hours old (`PURGE_HEADROOM_MS`), so none reaches the
24 hours the privacy notice states. That purge also runs on every request
for a code. The limits are:
- 5 codes an hour per address;
- 20 requests an hour per network origin on each route, except `DELETE
  /v1/account`, which needs a session and has no origin limit;
- 5 wrong attempts per code.

**How a code is tried.** A code's attempt is counted first, by one
conditional update, before it is compared (`tryCode`). Requesting a code
answers 202 before anything is decided, and the decision runs in the
background.

**Constraints.**
- The pilot runs on the web only, and no Android or iOS build is installed
  anywhere.
- The `/v1` contract changes additively, checked by `contract:check` with
  `--fail-on=WARN`.
- The privacy notice in force is `draft-7`, and nothing is published. A
  pending text, which nothing serves, holds the profile versions (privacy
  notice `draft-8`, terms `draft-4`).

## Goals / Non-Goals

**Goals:**

- Make guessing into one member's account unrealistic, without making
  signing in harder for the member.
- Make the answer and its timing the same whatever the address is.
- Keep the privacy notice exactly true about what is stored.

**Non-Goals:**

- The human specialist's review, which stays owed.
- Purge throttling, a read-only origin for the public site, and fairer
  limits for people behind a carrier's shared address.
- Passkeys, emails on sign-in from a new device, and a CAPTCHA.

## Decisions

### 1. Eight digits, with the six-digit shape still accepted

**Codes.** `SIGN_IN_CODE_LENGTH` becomes 8, and every code is drawn from
10^8.

**The wire schema.**
- It has an explicit input pattern, so the published document still
  carries one: ASCII digits, spaces and hyphens, at most 20 characters
  (`^[0-9 -]{6,20}$`).
- A pipe then drops the spaces and hyphens and requires six or eight
  digits. Only `[0-9]` counts as a digit, so other scripts' digits are
  refused rather than mapped.
- If `contract:check` rates the change of the request pattern as a
  warning, the one widening gets a reviewed entry in its
  `severityOverrides`, with the reason. Task 1.1 records which it was.

**Six-digit codes.** A six-digit code issued in the 10 minutes before the
deploy still works until it expires. After that, none is stored, so a
six-digit code never matches.

**The app.** It validates exactly `SIGN_IN_CODE_LENGTH` digits, not the
wire schema, so it never sends six. It has one field with the one-time-code
autocomplete. The email shows the code as eight unbroken digits.

**Config.** `GET /v1/config` gains `signInCodeLength: 8`. The config schema
is not strict, so older clients ignore the field.

**Compatibility on paper only.** Accepting the six-digit shape keeps the
contract additive. An old native build would still never sign in, because
it would send six digits that never match. No native build is installed,
so this harms nobody today. Any later change of length depends on clients
that read `signInCodeLength`.

**Deploying.** The web image and the API image are deployed together and
rolled back together, as the deploy workflow already does. A rollback
brings back six-digit codes, so codes sent in the 10 minutes before it
stop working.

*Alternatives:*
- **Letters as well as digits:** harder to type on a phone keypad, and the
  numeric keyboard would be lost.
- **Ten digits:** longer than people copy comfortably.

### 2. Growing waits, counted first, in a window of 11 hours less a minute

**Where the waits are stored.** A new table, `code_failure`, owned by
`modules/rate-limits`, with these columns:
- `key`;
- `started_at`;
- `failures`;
- `next_try_at`, rounded up to the whole minute.

There is one row per purpose group (`sign_in`, which covers signing in and
signing up, and `delete_account`) and address.

**The key.** `key` is the keyed hash of the group and the address under
the daily key of the day the count began. A request looks the row up under
today's key and yesterday's, so a count does not start again at UTC
midnight. The inventory's statement that limit records are keyed with a
key that changes every day stays true.

**The limiter's two calls.**
- `countWrongCode(group, email)`: one atomic upsert, `INSERT ... ON CONFLICT
  DO UPDATE ... WHERE NOT (failures >= 3 AND next_try_at > now) RETURNING`.
  - **When it returns a row**, the attempt was counted as if it will fail.
    When the count has reached three or more, `next_try_at` becomes `now +
    min(60, 2^(failures − 3))` minutes.
  - **When it returns no row**, a plain select reads `next_try_at`, and the
    attempt is refused with `too_many_requests` and the seconds left. The
    code is not compared.
  - **When the window is over**, a row whose `started_at` is 11 hours less a minute old
    or more starts again from this attempt.
- `clearWrongCodes(tx, group, email)`: deletes the row inside the
  transaction of the session or the deletion. Only a correct code that also
  passes every check after it clears it. A code that matched but is then
  refused still counts and does not clear: a suspended member, a used
  invitation, an address that got an account in the meantime.

**Where they are used.**
- `POST /v1/sign-in/sessions` uses them after its network-origin limit.
- `DELETE /v1/account`, which needs a session, uses them for the signed-in
  member's address. It gets no origin limit. It gains `too_many_requests`
  in its contract errors (additive), and the app handles that answer on
  the confirmation screen.

**Unknown addresses.** An address with no account and no code gets a row in
exactly the same way.

**The window and the purge.** The window is 11 hours less a minute, so that
the existing purge (12 hours) never removes a count that is still counting.
`earlyPurgeProblem` requires that the window, the longest wait and the
minute `next_try_at` is rounded up by fit within the retention period less
the headroom. Every row
is gone within 24 hours, as the notice says.

**The guess budget.** In one window an attacker gets 3 free attempts, then
waits of 1, 2, 4, 8, 16 and 32 minutes, then one attempt an hour: about 19
attempts. With the window starting again, that is about 40 a day against
one address, compared with 600 today. Across 10^8 codes, a year at that
rate has a chance of about 1 in 6,500.

**Seeing an attack.** Each wrong code that sets a wait writes a log line,
`wrong_code_wait_set`, that names the route and
the group, and nothing about the address.

**Clearing by hand.** The operator command `waits:clear-all` deletes every
`code_failure` row, after a confirmation, and prints how many. It takes no
address: the rows are keyed hashes of addresses, and the operator container
never holds the signing key that would compute one (amended on 2026-12-05,
see the build notes under Review).

*Alternatives:*
- **Locking the address for a day:** anyone who knows the address could
  stop the member signing in for a day.
- **Waits keyed on the network address:** avoided by using many addresses.
- **Not clearing on success:** removes a faint signal, but a member who
  mistyped twice would wait later. Rejected.

*Accepted trade-off:*
- **What an attacker can do.** Anyone who knows a member's address can keep
  them waiting by sending one wrong code each time the wait ends. At 24
  requests a day this stays under every origin limit, so it can go on
  indefinitely, not just for an hour. It is not a new kind of attack: today
  anyone can use up the five codes an hour for an address indefinitely.
- **What limits the harm.**
  - Existing sessions are not affected.
  - Deletion is counted separately.
  - The app says when to try again.
  - The log line makes the attack visible.
  - The operator can clear the waits.
- **What could come later.** A key that includes the network origin is a
  possible later step, which needs a decision because of shared carrier
  addresses.

### 3. Answers not before a fixed time

**Where it applies.** A handler wrapper, `answerNoSoonerThan(floorMs)`,
works over plain and signed-in handlers, in the way `limitPerMember` wraps
routes in `app.ts`. It is used on:
- `POST /v1/sign-in/codes`;
- `POST /v1/sign-in/sessions`;
- `DELETE /v1/account`.

**What it does.**
- It rethrows a shape refusal (`InvalidRequestError`) at once.
- It sends 429 answers at once, whichever limit gave them: origin, address
  codes or wait. Each is decided the same way for any address.
- It holds every other answer, including the success answer and a thrown
  error (`try/finally`, then rethrow), until `floorMs` has passed since the
  request arrived.

**How it measures time.** It uses `performance.now()` and an injectable
`sleep`, never the injected `Clock`, which tests freeze. The test app runs
with `floorMs: 0`.

**The floor's value.** It is 500 ms, a default in the code. It is not a
setting on the server during the pilot: raising it is a reviewed change and
a deploy (amended on 2026-12-05, see the build notes under Review). Tests
and development may pass another value. An answer whose work took
longer is sent at once, and a log line names the route only, so late
answers can be counted. `pilot-diagnose` reports the count, so the founder
can paste it. The timing fix counts as proven on the real server only once
that count is near zero. The floor was chosen on a development machine
with Postgres beside the API, while the real database is reached over TLS.

**The request route.** The request route answers before deciding anything.
It still looks up the member and the invitation and runs the purge before
answering. These steps take a little more or less time depending on what
exists, and the purge is the step most likely to run late, so the floor
stays on that route too.

**Tests.**
- With the real floor, no answer arrives before the floor, on any outcome.
- A path stubbed to run slower than the floor makes the late-answer line
  appear.
- Over many wrong codes, for an address with a code waiting and one
  without, the minimums and the 90th percentiles differ by less than a set
  margin. Medians would hide a difference that shows only in the tail.

**Holding connections.** Holding an answer keeps a connection open for half
a second. The origin limits bound how many one caller can hold. A caller
spread across many addresses is not bounded, which is acceptable at this
scale.

*Alternatives:*
- **A random delay:** it averages out over many requests.
- **Identical database work on every path:** fragile as the code changes.

### 4. The privacy notice: a new draft version

**The text that becomes false.** The notice's description of the limit
records says "the hour the count began and the count". A count of wrong
codes also holds the exact time it began and when the next try is allowed.
The notice is therefore changed rather than argued around.

**The changes.**
- The inventory item `limitCounts` gains holds names for the time a count
  began and when the next try is allowed.
- The four `code_failure` columns are mapped to them in `stored-data.ts`.
- The sentence is reworded, and the notice in force becomes `draft-8`.
  - It is a draft, so nobody is told and there is no waiting period.
  - The planned "same fingerprint" check is dropped.

**The pending text.** The pending profile text gets the same rewording, and
its notice version becomes `draft-9`. Its tests,
`packages/i18n/README.md` and the profile change's notes follow. Both
texts stay within their word limits; the pending notice is at 4,165 of
4,175 words. If they do not fit, the work stops and the question is raised.

### 5. The app and the tests

**The screens.** The code entry and delete-account screens say "eight-digit
code" and validate eight digits. A wait, on either screen, is shown with
when to try again, and the code that was typed is kept.

**The demo.** It shows and accepts an eight-digit code.

**Test helpers.** The helpers that assume six digits are changed first.
`apps/api/test/no-leaks.test.ts` would otherwise quietly stop checking that
codes never reach logs. The rest are:
- `test/support/flows.ts`;
- `resend-stub.ts`;
- `email.test.ts`;
- `secrets.test.ts`;
- `deploy/test/lib/arrangement.mjs`;
- `packages/contract/test/sign-in.test.ts`;
- the member app's `test-support/stubApi.ts` and `e2e/support/api.ts`.

## Risks / Trade-offs

- [A member is kept waiting by someone who knows their address] → Their
  sessions survive, the app says when to try again, the wait start is
  logged, and the operator can clear every wait.
- [The floor delays every honest answer by up to half a second] → It falls
  on sign-in steps taken a few times a year.
- [The real server is slower than the floor] → Late answers are counted and
  shown by `pilot-diagnose`, and the floor's default is changed in code and
  deployed.
- [Longer codes are harder to copy] → One-time-code autocomplete, pasting,
  and dropping spaces and hyphens.
- [A faint signal remains: a member's own sign-in clears a wait an attacker
  started] → Accepted. The alternative makes members wait for their own
  typos.

## Migration Plan

- **Deploy:** one deploy, with a migration that only adds `code_failure`.
  Six-digit codes issued just before it work until they expire.
- **Rollback:** a redeploy of both previous images, which ignore the table.

## Open Questions

- None for the founder.

## Review

The plan was reviewed on 2026-12-05 by `cto`, `architect`,
`security-engineer` and `privacy-specialist`, against its first draft. This
is not legal advice.

**Decided by Claude** under the founder's instruction of 2026-12-02 to go
ahead without asking where possible. The founder can overturn any of these.

**CTO:** go, with changes. It should land before the founder's first
deploy, so that the phone check covers eight-digit codes once. If it is
not reviewed by then, it should wait until after that check.
- *Wanted:*
  - drop the floor on the request route;
  - say that the web and API images move together, and that six-digit
    compatibility is on paper only;
  - an operator command to clear waits;
  - runbook lines;
  - a measurement of late answers on the real server.
- *Decided:* all accepted except dropping the floor on the request route
  (see the disagreement below).

**Architect:**
- *Must-fix:*
  - the 24-hour window cannot survive the 12-hour purge;
  - the change of the code's pattern would fail `contract:check`;
  - `DELETE /v1/account` has no 429 in its contract and no limiter;
  - the floor must use a monotonic timer.
- *Should-fix:*
  - a table owned by the limiter, with `countWrongCode` and
    `clearWrongCodes`;
  - the floor as a handler wrapper;
  - the app validating the length rather than the wire schema;
  - the test helpers that assume six digits, `no-leaks` first.
- *Decided:* all accepted (decisions 1, 2, 3 and 5).

**Security engineer:**
- *Must-fix:*
  - the purge cuts the window, and anyone can trigger the purge;
  - the daily key resets counts at midnight.
- *Should-fix:*
  - waits can keep a member waiting indefinitely, not just an hour, so
    correct the text and add a clear command and a log line;
  - a matched but refused code counts and does not clear;
  - the deletion route has no origin limit, so add one or correct the text;
  - the floor must cover thrown errors;
  - the timing test should compare minimums and percentiles and test the
    late-answer line.
- *Notes:*
  - the atomic upsert shape;
  - the spec's "always refused" was wrong for codes issued before the
    deploy;
  - limit the raw length before dropping spaces and hyphens;
  - ASCII digits only.
- *Decided:* all accepted.
  - The window is 11 hours.
  - The key follows the privacy specialist's day-of-start scheme rather
    than a fixed key, so the inventory stays true.
  - The deletion route gets no origin limit and the text is corrected.

**Privacy specialist:**
- *Must-fix:*
  - the notice's text would no longer match what is stored ("the hour the
    count began"; nothing on the next try), so a new draft version is
    needed, which costs nothing while it is a draft;
  - "within 24 hours" conflicts with the purge.
- *Should-fix:*
  - keep the daily key, storing under the key of the day the count began
    and looking under today's and yesterday's;
  - the spec's stored-data scenario should name `next_try_at`.
- *Notes:*
  - one timestamp is needed whatever the design, and it may be rounded to
    the minute;
  - add a stored-data test.
- *Decided:* all accepted (decisions 2 and 4).

**Disagreement:** the floor on `POST /v1/sign-in/codes`.
- **The CTO's position:** the route already answers before deciding, so
  the floor only holds connections longer.
- **The architect's and security engineer's position:** keep it, because
  the lookups and the purge before the answer vary with what exists, and
  the purge is the likeliest to run late.
- **Decided by Claude:** keep it. The cost is half a second on a step taken
  rarely, and the late-answer count will show whether it matters.

**Build notes, 2026-12-05.** The developer stopped at two places where the
design did not match the deployment. Both were decided by Claude.

- *`account:clear-waits` needs the signing key.* The operator container gets
  only the settings and the database, and `operator.ts` promises never to
  read the signing key. Giving it the key would change a reviewed security
  boundary in `deploy/compose.yaml` and `deploy/server/operator`.
  - *Decided:* `waits:clear-all` clears every wait with no address. With at
    most ten members and rows kept less than 12 hours, clearing everyone's
    waits costs nothing worth a new boundary.
- *The floor cannot be set on the server.* Only listed names reach the API's
  settings, and adding one changes four files that need a review.
  - *Decided:* the floor is a default in code for the pilot. Raising it
    is a reviewed deploy.
- *Accepted with a compensating test:* `contract:check` lowers
  `request-property-pattern-changed` to info for every request pattern,
  because oasdiff rates the widening of the code's pattern as a warning.
  `contract-check.test.ts` pins all four request patterns, so a later
  narrowing still fails.
- *The slowest normal answer measured here without the floor:* 13.2 ms (40
  runs of each of 8 outcomes, local Postgres). It is not yet measured
  against the real database over TLS.

**Security review of the finished diff, 2026-12-05 (task 2.5).**

The `security-engineer` read the diff and ran seven API test files: 193
passed. It found no must-fix.

What it confirmed:

- **Counting:** the atomic count cannot be raced past three. Clearing
  happens only on full success, on both routes. Unknown addresses are
  counted alike.
- **The floor:** it sends only shape refusals and 429s at once, holds
  thrown errors, and handles timers that fire early.
- **The code schema:** it opens no bypass.
- **The two server scripts:** `waits:clear-all` and its branch in
  `deploy/server/operator` take no new input into a root shell and give the
  operator no signing key. The `diagnose` line is a read-only count.
- **Personal data:** no address, code or secret is in a log line or a
  stored row.

What it raised:

- *Should-fix:* the test that pins request patterns looks only at schemas
  named `...Request`, while the contract check lowers every request-pattern
  change to info.
  - *Decided:* the test walks every request body.
- *Should-fix:* the purge check allows no slack for `next_try_at` being
  rounded up to the minute.
  - *Decided:* the check includes the rounding.
- *Note:* the log line about a wait is written for every counted wrong code
  from the third on, not only when a wait first starts.
  - *Decided:* the name and the runbook say what it is.
- *Note:* the floor still needs measuring against the real database. This
  stays open until `pilot-diagnose` shows the count of late answers on the
  server.

The three fixes are made in a follow-up commit after the merge.
