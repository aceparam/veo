# Proposal

## Why

Members join a service for people who took early retirement or a voluntary
exit, and a profile only says what its member typed. Members need to know
whether "former employer" on a profile has been looked at by someone. The
founder decided (CLAUDE.md) how the first check works: the team checks a
document first and deletes it once the decision is made; a badge says how the
person was checked, never a bare "Verified". Confirmation by a cohort's admin
and vouching by verified members come later.

This builds that first check on top of member profiles, switched off, so that
it can be turned on after profiles, after a formal impact assessment, and
after a lawyer has read the documents that describe it.

**Who it is for:** members who want others to trust what their profile says,
and members deciding whom to get in touch with.

**How success is measured**, without tracking: within 30 days of the switch
going on, at least half of the members with a profile ask for a check
(counted by the operator command), every request is decided within 7 days,
and no document is held longer than the stated period (checked by a test and
by the operator's count of documents held, which should be zero outside
open requests).

## What Changes

- A member with a profile can ask for their former employment to be checked
  by sending one document (an image or a PDF, up to a fixed size) that shows
  their name, the employer on their profile and the year they left. They are
  told what to send, what to cover up, who will see it and that it is
  deleted when the decision is made.
- The operator reviews pending requests with commands on the server: count,
  open one request's document for viewing, approve or decline with a reason
  from a fixed list. The document is deleted the moment a decision is made,
  and in any case a fixed number of days after it was sent.
- An approved check shows on the profile as a badge that says how the person
  was checked ("Former employer checked from a document"), with the date. A
  later edit of the employer or the year removes the badge.
- The member can withdraw a request (the document is deleted) and remove a
  badge.
- The whole feature is behind a switch in the code, refused until profiles
  are on and the documents that describe the check are published and in
  force.
- New API routes under `/v1`, added without changing existing ones; a new
  stored document with the shortest period the service holds anything.
- The terms and privacy notice gain the check, as new versions.

## Capabilities

### New Capabilities

- `employment-check`: asking for a check with one document, the operator's
  review and decision, deletion of the document, the badge and its removal,
  and the switch.

### Modified Capabilities

- None in `openspec/specs/`. The badge is shown on profiles, which the open
  change `add-member-profiles` defines; this change states the badge's rules
  in its own capability and depends on that change being archived first.

## Impact

- **Surfaces:** both. On the web the member picks a file; on Android and
  iOS the same screen uses the system's document or photo picker (a new,
  pinned dependency). Nobody has run the app on a phone.
- **Personal data:** yes, and the most sensitive the service would hold: a
  document from a former employer, which may show more than is needed.
  Privacy-specialist and compliance-officer review; a formal impact
  assessment before any document is collected (CLAUDE.md); new inventory
  items; each column mapped.
- **File uploads and new endpoints:** security-engineer review.
- **Legal text:** terms and notice change; the pilot's boundary says "no
  documents uploaded", so a qualified lawyer reads both before the switch.
- **Code:** `apps/api` (module, storage, routes, operator commands),
  `packages/contract`, `packages/api-client`, `packages/i18n`,
  `apps/member` (request screen, badge), `deploy` (storage on the server,
  runbook).
- **Out of scope:** confirmation by a cohort's admin, vouching by members,
  automatic document reading, checking anything other than the former
  employer and year, any public badge, a web page for the operator.
