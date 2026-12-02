# Tasks

## 1. Contract and data

- [ ] 1.1 Add the profile schemas (fields, limits counted in grapheme clusters, trimming, control characters refused), the five routes and the `profiles` config field to `packages/contract`; regenerate the OpenAPI baseline; verify `contract:check` reports only additions and the schema tests cover every limit and the year range
- [ ] 1.2 Add the `profile` table and migration (cascade from `member`, database checks for the limits), map every column in `apps/api/test/support/stored-data.ts`; verify `check:migrations` passes and the stored-data test fails until the inventory item of task 1.3 exists
- [ ] 1.3 Add the `profile` item to the inventory in `packages/i18n/src/facts` (holds, purposes, who sees it, where kept, period); verify the stored-data test passes

## 2. API

- [ ] 2.1 Add the `PROFILES` setting (default off) to the API's configuration and the deployment settings plumbing, checked like the other settings, and expose it in `/v1/config`; verify by tests that every profile route answers "not available" while off, before reading the table
- [ ] 2.2 Implement `GET/PUT/DELETE /v1/profile` behind a session; verify by tests: create, replace, invalid fields refused with nothing saved, delete, a suspended member's own profile, no profile text in any log line (extend the no-leaks test)
- [ ] 2.3 Implement `GET /v1/members` and `GET /v1/members/{profileId}`; verify by tests: alphabetical order, suspended members hidden, deleted or unknown id answered like "not available", no email address in any answer, not signed in refused without revealing existence
- [ ] 2.4 Verify that deleting an account deletes its profile and that the closed-account record holds no profile field (account-deletion tests)
- [ ] 2.5 Add the operator command `profile:remove` (address at a prompt, reason from a fixed list, one email to the member) and a profile count in `members:count`; verify by API tests and the no-leaks test, and through `pilot-operator` in the arrangement test

## 3. Member app

- [ ] 3.1 Web: the "Your profile" screen (create with the notice that members can see it, edit, delete with confirmation), linked from the account screen; verify by component tests and browser tests at desktop and phone size, large text, keyboard and screen-reader names, no network and session ended
- [ ] 3.2 Web: the "Members" list and the profile screen, linked from the home screen; verify by browser tests at desktop and phone size, large text, a deleted profile, markup shown as plain text
- [ ] 3.3 Web: hide every profile control while `/v1/config` says profiles are off; verify by browser tests both ways
- [ ] 3.4 Mobile: the same screens compile into the Android debug build in CI; record that no Android phone or iPhone has run them and add them to the owed on-device checks
- [ ] 3.5 Web: the full journey (create, see in the list, edit, delete, delete the account) against the real API in the integration and one-origin tests, at phone size

## 4. Documents and operations

- [ ] 4.1 Draft the privacy notice's new version with the profile item and the terms' new version with the two profile rules, within the word caps (or with the founder's decision to raise the notice's cap); verify the document tests and the claims list pass
- [ ] 4.2 Have the legal-counsel, privacy-specialist and compliance-officer personas review the drafted text; record what each raises in `design.md`
- [ ] 4.3 Add to the runbook: switching profiles on (preconditions: the new versions published and in force, a lawyer's reading recorded, the change notice sent 14 days before), switching them off, removing a profile, and answering a request for a copy that includes a profile; verify the founder can follow "remove a profile" without help
- [ ] 4.4 Measure the member web export with the new screens against the web budget (`measure:web`) and record the result
- [ ] 4.5 Founder: have a qualified lawyer read both new versions before the switch is turned on; record it in `design.md`
- [ ] 4.6 Founder: approve and publish the new versions, send the change notice, and on or after the day they take effect set `PROFILES=on` and deploy; verify on a phone that a profile can be created and seen by another member
- [ ] 4.7 Update `CLAUDE.md`: the profile among the stored personal data, the pilot's boundary as changed, and the feature switch

## Workflow follow-up

- Archive `add-invite-only-sign-in` and `add-terms-and-privacy-notice` before archiving this change, so the `member-account` delta merges onto an existing main spec.
