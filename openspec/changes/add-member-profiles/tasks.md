# Tasks

## 1. Contract, data and inventory

- [x] 1.1 Contract: add `PUT` and optional path `params` to the route definitions, carried through OpenAPI, the API's route registration and the api-client (each parameter encoded); add the `not_available` error (404); verify `contract:check` reports additions only and the contract route tests cover a parameterised route
- [x] 1.2 Contract: `packages/contract/src/profile.ts` with `profileInputSchema({ currentYear, countGraphemes })` (NFC, trimming, refused categories, ZWJ and ZWNJ kept, combining-mark cap, reserved names, two limits per field), the five routes with explicit response schemas, and `FEATURE_PROFILES`; verify by schema tests including a 60-character Devanagari name with more code points, invisible-only and bidi-override names, and a year after the current year in India
- [x] 1.3 Check whether Hermes in the pinned React Native provides `Intl.Segmenter`; if not, add a pinned, licence-checked polyfill loaded only in the native build; verify the Android debug build starts the schema without throwing and the web export does not contain the polyfill. Hermes 260318099.0.5 has no `Intl.Segmenter` (checked in its library on 2026-12-02); `@formatjs/intl-segmenter` 12.3.2 is loaded in the native build only; not yet run on a device
- [x] 1.4 Inventory: add `fromNotice` (the first privacy-notice version an item appears in) and `shownTo` to inventory items, rendering only the items a version covers; add `profile`, `removedProfile` and the profile agreement with the next notice version; verify the notice in force renders unchanged (same fingerprint and word count)
- [x] 1.5 Migration: `profile` and `removed_profile` tables, the list index, the widened agreement-kind check (with its `-- cannot-be-undone:` line); map every column in `apps/api/test/support/stored-data.ts`; verify `check:migrations` and the stored-data test pass

## 2. API

- [x] 2.1 The switch: `PROFILES_ON` beside the document versions, reported as `featureFlags.profiles`, enforced by a `requireFeature` wrapper after the session check; the build and the API's start refuse it while the documents in force are drafts, not yet in effect or do not cover profiles; verify by tests both ways, including a signed-out request answered `sign_in_required` whether on or off
- [x] 2.2 `GET/PUT/DELETE /v1/profile`: strict PUT (absent unchanged, null clears), member row locked first, upsert, the profile agreement required and recorded, delete removes the agreement, own GET and DELETE work while off; verify by tests including concurrent first saves, a deleted member, and no profile text in any log or refusal (extend the no-leaks test with a forced database refusal)
- [x] 2.3 `GET /v1/members` and `GET /v1/members/{profileId}` with `activeMemberIds` from `accounts`; verify by tests: order, suspended and hidden profiles absent, unknown, deleted, hidden and malformed ids answered identical `not_found` without a query for a malformed one, exactly the listed fields, `Cache-Control: no-store` on every session-required route
- [x] 2.4 Per-member limits (20 saves, 300 reads an hour) under a keyed hash, added to the limit-count inventory item; verify by tests the refusal with `Retry-After` and that the counts hold no member id
- [x] 2.5 Verify that deleting an account deletes its profile and agreement and that the closed-account record holds no profile field
- [x] 2.6 Operator: `profile:hide`, `profile:show`, `profile:remove` (address or profile address at a prompt, confirmation, reason from the catalogue list, copy to `removed_profile`, printed email, one journal line each), the purge of `removed_profile` after 180 days, the profile count in `members:count`, and a `rules-reminder` kind for `members:notify`; verify by API tests, the no-leaks test and through `pilot-operator` in the arrangement test. Reasons are the terms' rules, the prohibited-content rule included, and an order; `profile:hide` also takes `under-review`, whose email names no rule; `profile:delete` for a member's emailed request keeps no copy; `profiles:clear-agreements` for the restore procedure; verified by API tests, the no-leaks test, and through `pilot-operator` in the arrangement with the journal (90 of 90)
- [ ] 2.7 Request a security-engineer review of the finished API and operator diff; record it in `design.md`

## 3. Member app

- [x] 3.1 Web: the "Your profile" screen (notice of who sees it, optional fields empty, the unticked agreement box, edit, delete with confirmation), linked from account and home; verify by component tests and browser tests at desktop and phone size
- [x] 3.2 Web: accessibility of the three screens to WCAG 2.2 AA: reflow at 320 px, text spacing, autocomplete purposes, errors in text with focus moved, status announced, focus not hidden by the keyboard, 24 px targets; verify by the browser accessibility tests at phone size and large text
- [x] 3.3 Web: the members list as a virtualized list held in `members/_layout`, and the single-profile screen with "not checked" and "Report this profile"; verify by browser tests including 500 stubbed profiles at phone size with the CPU slowed four times (longest freeze at most 200 ms), going back without a reload, and a deleted profile. Longest freeze with 500 profiles at four-times-slowed CPU: 106 to 157 ms over six runs
- [x] 3.4 Web: hide every profile control while the flag is off, and return home on `not_available`; verify by browser tests both ways
- [x] 3.5 Web: a lint rule or test forbidding `dangerouslySetInnerHTML` and `dataDetectorType` in the member app, and browser tests showing markup, a `javascript:` address, a web address and a phone number as plain text
- [x] 3.6 Web: the static page for `/members/[id]` and the Caddy rewrite; verify a profile's address fetched without a session holds no profile text; request a security-engineer review of the Caddyfile change. Caddy answers `/members/<id>` with the exported `members/[id].html` and `/members` with the list page through explicit handles; image and arrangement tests show a profile address without a session holds no profile text; the security review is task 2.7
- [ ] 3.7 Web: the full journey (agree, create, see in the list, edit, delete, delete the account) against the real API in the integration and one-origin tests, at phone size. Integration test done at both sizes (agree, create, list, open, edit, delete, recreate, delete the account); the one-origin journey adds profiles once `PROFILES_ON` is true, since the image refuses the local test switch
- [ ] 3.8 Mobile: the same screens compile into the Android debug build in CI; record that no Android phone or iPhone has run them, and add the list's scrolling on a low-cost Android phone to the owed on-device checks. Not compiled here (no Android SDK); CI's Android job compiles it

## 4. Documents and operations

- [x] 4.1 Raise the privacy notice's whole-word cap to 3,900; draft the privacy notice and terms versions that cover profiles (decision 12), including the rewording of the sentences that become false, the essential messages, the breach email and the delete screen; verify the document tests and the claims list pass. Built as a pending text (terms draft-4, privacy notice draft-8) that nothing served reads; the limits rise at publication to 1,700 / 4,175 / 1,325
- [x] 4.2 Have the legal-counsel, privacy-specialist and compliance-officer personas review the drafted text; record what each raises in `design.md`. Reviewed on 2026-12-02 and recorded in design.md; fixes applied
- [ ] 4.3 Runbook: switching profiles on and off; reporting, hiding and removing a profile with the intermediary timelines (acknowledge in 24 hours, decide in 7 days, impersonation within 2 hours by hiding, a court or authority order within 3 hours); the three-monthly rules reminder; the restore procedure re-applying profile deletions and removals before reopening; a copy of a member's data including the profile and agreement; verify the founder can follow "hide a profile" without help. Written as runbook section 24 with edits to 9, 12.3, 17.2, 19, 21, 22 and 23; the founder's run of "hide a profile" is still to do
- [x] 4.4 Measure the member web export: the first page grows by at most 3 kB compressed and each new route script stays under 10 kB; record the numbers. Measured on 2026-12-02 at gzip -9: first page 424,358 bytes against 422,496 before (+1.9 kB); route scripts 3.3, 2.2, 1.4 and 0.2 kB
- [ ] 4.5 Update `CLAUDE.md`: the profile among the stored personal data, the switch, and the owed items (paging and compression of the list past about 100 members, a confusable-name check, report and block in the app before a store release)

## 5. Founder

- [ ] 5.1 Founder: decide whether to hold the main invitations until profiles can be on, and whether the lawyer's hour covers the profile versions
- [ ] 5.2 Founder: have a qualified lawyer answer the questions in `design.md` and read both new versions before the switch goes on; record only the date and the versions read
- [ ] 5.3 Founder: approve and publish the new versions, send the change notice, and on or after the day they take effect approve the commit and deploy that switch profiles on; create your own profile first; verify on a phone that another member can see it
- [ ] 5.4 Person: a manual screen-reader pass of the three web screens with TalkBack on Android and VoiceOver on an iPhone; recorded in `design.md`
- [ ] 5.5 Founder: at days 14 and 30 after switching on, ask each member the fixed questions in the proposal and record the counts privately; compare with the stop threshold

## Workflow follow-up

- Archive `add-invite-only-sign-in` and `add-terms-and-privacy-notice` before archiving this change, so the `member-account` delta merges onto an existing main spec.
