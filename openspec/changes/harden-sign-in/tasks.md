# Tasks

## 1. Contract and data

- [ ] 1.1 Contract: `SIGN_IN_CODE_LENGTH` 8; `signInCodeSchema` accepting six or eight digits with spaces and hyphens inside dropped; `signInCodeLength` in the config answer; regenerate the OpenAPI baseline; verify by schema tests and `contract:check` reporting additions only
- [ ] 1.2 Migration adding `code_failure` (key, started_at, failures, next_try_at); map every column in `apps/api/test/support/stored-data.ts`; the purge deletes rows 24 hours after `started_at`; verify `check:migrations`, the stored-data test and a retention test
- [ ] 1.3 Verify the privacy notice in force is unchanged (same fingerprint and word count) and that the inventory's limit-count item describes the new record; if it does not, stop and raise it

## 2. API

- [ ] 2.1 Issue eight-digit codes for sign-in, sign-up and deletion; verify a six-digit code of the right shape is refused as `code_not_accepted`
- [ ] 2.2 Growing waits (decision 2) on the verification and deletion-confirmation routes, counted first in one atomic statement, cleared in the success transaction, counted the same for unknown addresses, sign-in and deletion counted apart; verify by tests: the third wrong code starts a one-minute wait, doubling to an hour, a refused attempt is not compared, concurrent attempts cannot exceed the count, a correct code clears it, the same answers for an address with no account, the 24-hour window, and no address in the stored rows or any log line
- [ ] 2.3 `answerNoSoonerThan` on the three routes (decision 3), configurable for tests, with a log line naming only the route when the work took longer; verify by the timing test with the real floor and by the no-leaks test
- [ ] 2.4 Security-engineer review of the finished API diff; record it in `design.md`

## 3. Member app

- [ ] 3.1 Web: the code entry and delete-account screens take and validate eight digits, with the wording from `packages/i18n`; a wait is shown with when to try again; verify by component tests and browser tests at desktop and phone size, including accessibility and large text
- [ ] 3.2 The demo shows and accepts an eight-digit code; verify by `test:demo`
- [ ] 3.3 Web: the integration test and the one-origin journey with eight-digit codes; verify both pass
- [ ] 3.4 Mobile: the screens compile in the Android debug build in CI; record that no device has run them

## 4. Operations

- [ ] 4.1 Runbook: what a member who reports waiting is told, and how to raise the floor if late answers are logged; `apps/api/README.md` describes the waits and the floor
- [ ] 4.2 Update `CLAUDE.md`: the item "Sign-in hardened (longer codes, growing delays, the timing fix)" marked as built, with the human specialist's review still owed

## Workflow follow-up

- Archive `add-invite-only-sign-in` before archiving this change, so the `member-sign-in` delta merges onto an existing main spec.
