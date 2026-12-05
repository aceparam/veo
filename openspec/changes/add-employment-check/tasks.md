# Tasks

## 1. Assessment and data

- [ ] 1.1 Draft the impact assessment for collecting employment documents (purpose, necessity, data, risks, safeguards, retention) with the privacy-specialist and compliance-officer personas; verify it is recorded in `design.md` and marked for the founder and a qualified professional
- [ ] 1.2 Contract: check routes, the upload limits and accepted types, the optional `check` field on profile answers, and `EMPLOYMENT_CHECKS_ON` as a feature flag; verify `contract:check` reports additions only
- [ ] 1.3 Migration: `employment_check` and `check_document`, mapped in `apps/api/test/support/stored-data.ts`, and inventory items with the next notice version; verify the notice in force is unchanged

## 2. API

- [ ] 2.1 The switch, refused unless profiles are on and the documents in force describe the check; verify by tests both ways
- [ ] 2.2 Upload, status and withdraw routes with the 5 MB limit on that route only, type checked from the first bytes, encryption with `CHECK_DOCUMENT_KEY`, one open request, three uploads a day; verify by tests including a partial upload, a wrong type, an oversized file and no part of a file in any log
- [ ] 2.3 The badge on profile answers, removed when the employer or year changes or the profile is hidden or deleted; verify by tests
- [ ] 2.4 Operator commands `check:count`, `check:open`, `check:approve`, `check:decline` and the purge of documents after 14 days; verify by API tests, the no-leaks test and the arrangement
- [ ] 2.5 Security-engineer review of the finished diff; record it in `design.md`

## 3. Member app

- [ ] 3.1 Web: the request screen (what to send, what to cover, who sees it, when it is deleted), file choice, waiting state, withdraw; verify by browser tests at phone and desktop size, accessibility and large text
- [ ] 3.2 Web: the badge on profiles with how and when, and the warning before an edit removes it; verify by browser tests
- [ ] 3.3 Mobile: the system document and photo picker (a pinned dependency) compiles in the Android debug build; record that no device has run it

## 4. Documents and operations

- [ ] 4.1 Draft the terms and privacy notice versions that describe the check, as a pending text; verify the document tests
- [ ] 4.2 Legal-counsel, privacy-specialist and compliance-officer review of the drafted text; record in `design.md`
- [ ] 4.3 Runbook: setting `CHECK_DOCUMENT_KEY`, reviewing a request, deciding within 7 days, the purge, a restore, switching on and off
- [ ] 4.4 Update `CLAUDE.md`

## 5. Founder

- [ ] 5.1 Founder: approve the impact assessment, and have a qualified professional read it
- [ ] 5.2 Founder: have a qualified lawyer read the new versions before the switch goes on
- [ ] 5.3 Founder: set `CHECK_DOCUMENT_KEY` on the server, publish the versions, and approve the commit that switches checks on

## Workflow follow-up

- Archive `add-member-profiles` before archiving this change.
