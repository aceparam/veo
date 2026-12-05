# Tasks

## 1. Tests, contract and data

- [x] 1.1 Change the test helpers that assume six-digit codes so that they read the length from `SIGN_IN_CODE_LENGTH` and fail loudly rather than fall back, `apps/api/test/no-leaks.test.ts` first, then those listed in decision 5; verify the suites pass unchanged at six digits (verified at six digits: API 1501 tests, member component 1100 tests, member and API type check)
- [x] 1.2 Contract: `SIGN_IN_CODE_LENGTH` 8; `signInCodeSchema` with the explicit input pattern and the pipe of decision 1 (ASCII digits only, at most 20 characters, six or eight digits after dropping spaces and hyphens); `signInCodeLength` in the config answer; `too_many_requests` in the errors of `DELETE /v1/account`; regenerate the OpenAPI baseline; verify by schema tests and `contract:check` passing, and record whether a reviewed `severityOverrides` entry was needed (verified: contract tests 267 pass; `contract:check` passes against the old baseline and `origin/main`; an entry was needed: oasdiff warns on `request-property-pattern-changed`, so it is set to info with its reason, and `test/contract-check.test.ts` pins every request pattern so a later narrowing still fails)
- [x] 1.3 Migration adding `code_failure` (key, started_at, failures, next_try_at), owned by `modules/rate-limits`; map every column in `apps/api/test/support/stored-data.ts`; the purge deletes rows by `started_at`; extend `earlyPurgeProblem` so the 11-hour window plus the longest wait fits within retention less headroom; verify `check:migrations`, the stored-data test, a retention test and a test that a stored row holds no email address (verified: `check:migrations` passes, only adds; stored-data 9 tests; retention tests for the 12-hour purge by `started_at` and the extended `earlyPurgeProblem`; the no-address check of stored rows is in `test/wrong-codes.test.ts` with task 2.2)
- [x] 1.4 Privacy notice: the `limitCounts` inventory item gains the time a count began and when the next try is allowed; reword its sentence; the notice in force becomes `draft-8`; the pending profile text gets the same wording and becomes privacy notice `draft-9`, with its tests, `packages/i18n/README.md` and the profile change's notes following; verify the document tests, the word limits and the claims list pass, and stop and raise it if a limit is exceeded (verified: i18n 828 tests pass; notice in force draft-8 at 3,674 words with placeholders and 3,698 of 3,700 with a build's details; pending draft-9 at 4,142 and 4,167 of 4,175; the sentence was worded "an email or internet address" to fit; the profile change's notes under `openspec/changes/add-member-profiles` were not edited, by instruction)

## 2. API

- [x] 2.1 Issue eight-digit codes for sign-in, sign-up and deletion; verify a six-digit code of the right shape is refused as `code_not_accepted` and a code typed with a space is accepted (verified: `test/verify-code.test.ts` "the length of a code", 4 tests: every email holds eight digits, two six-digit codes refused as `code_not_accepted`, space and hyphen accepted, seven, nine and dotted refused as `invalid_request`)
- [ ] 2.2 `countWrongCode` and `clearWrongCodes` (decision 2) on `POST /v1/sign-in/sessions` and `DELETE /v1/account`, with the daily key of the day the count began looked up under today's and yesterday's key, the log line when a wait starts, and the deletion handler given the limiter; verify by tests: the third wrong code starts a one-minute wait, doubling to an hour; a refused attempt is not compared; concurrent attempts cannot exceed the count; a correct code clears it; a matched code refused for a suspended member counts and does not clear; the same answers for an address with no account; the 11-hour window; a count across UTC midnight; sign-in and deletion counted apart; and no address in the stored rows or any log line
- [ ] 2.3 `answerNoSoonerThan` (decision 3) on the three routes, with a monotonic timer, an injectable sleep, `SIGN_IN_ANSWER_FLOOR_MS` read and checked at start, shape refusals and 429s sent at once, thrown errors held, and a log line naming only the route when the work took longer; verify by tests: no answer before the floor on each outcome, the late-answer line for a stubbed slow path, minimums and 90th percentiles within a margin for an address with and without a code waiting, and the no-leaks test
- [ ] 2.4 Operator command `account:clear-waits` (address at a prompt, confirmation, one journal line naming no address); verify by API tests and through `pilot-operator` in the arrangement test; `pilot-diagnose` reports the count of late answers
- [ ] 2.5 Security-engineer review of the finished API diff; record it in `design.md`

## 3. Member app

- [ ] 3.1 Web: the code entry and delete-account screens take and validate exactly eight digits (not the wire schema), with the wording from `packages/i18n`; a wait on either screen, including the deletion confirmation, is shown with when to try again and the typed code kept; verify by component tests and browser tests at desktop and phone size, including accessibility and large text
- [ ] 3.2 The demo shows and accepts an eight-digit code; verify by `test:demo` and the demo wording test
- [ ] 3.3 Web: the integration test and the one-origin journey with eight-digit codes; verify the integration test here and the one-origin journey in CI
- [ ] 3.4 Mobile: the screens compile in the Android debug build in CI; record that no device has run them

## 4. Operations

- [ ] 4.1 Runbook: answers of about 500 ms on the three routes are normal; what the late-answer line means and how to raise `SIGN_IN_ANSWER_FLOOR_MS`; what a member who is made to wait is told, and `account:clear-waits`; repeated wait lines mean an address is being targeted; a rollback brings back six-digit codes and both images move together; `apps/api/README.md` describes the waits and the floor
- [ ] 4.2 Update `CLAUDE.md`: the item "Sign-in hardened (longer codes, growing delays, the timing fix)" marked as built, the timing fix proven only once the late-answer count on the real server is near zero, and the human specialist's review still owed

## Workflow follow-up

- Archive `add-invite-only-sign-in` before archiving this change, so the `member-sign-in` delta merges onto an existing main spec.
