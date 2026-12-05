# Design

## Context

See proposal.md for why. Member profiles (`add-member-profiles`) are built
and switched off; this change adds a check on top of them and depends on
that change being archived first. The API has no file uploads today: request
bodies are capped at 16 KB, and every stored item is a database row. The
server is one hand-built machine with Postgres at the host and the API and
Caddy in containers; secrets are typed on the server. The pilot's boundary
says "no documents uploaded", so switching this on crosses it, and CLAUDE.md
requires a formal impact assessment before any employment document is
collected.

## Goals / Non-Goals

**Goals:**

- The least document needed, held for the shortest time, seen by one person.
- A badge whose wording says how the check was made.
- Code that can be merged and deployed while switched off, with the notice
  in force unchanged.

**Non-Goals:**

- Reading documents automatically, checking against an employer, or any
  admin web page; confirmation by a cohort's admin and vouching come later.

## Decisions

### 1. Storage: an encrypted row, not a file

The document is stored in a `check_document` table as encrypted bytes
(AES-256-GCM with a key typed on the server as a new secret,
`CHECK_DOCUMENT_KEY`), with its type and size, linked to the open request and
deleted with it. Keeping it in the database means it is deleted in the same
transaction as the decision, covered by the existing backups (about a week)
and needs no new volume or object store. 5 MB at ten members is small.

*Alternative:* files on a server volume or an object store. Rejected: a
second place to delete from, a second backup story, and for an object store a
new company in the notice.

### 2. Upload route

`POST /v1/employment-check` takes the file as the request body with its type
in a header (`image/jpeg`, `image/png`, `application/pdf`), up to 5 MB, on
this route only (the 16 KB limit stays everywhere else). The API checks the
type from the file's first bytes, not only the header. Images are not
re-encoded to strip their metadata (there is no image library); instead the
member is told to cover up everything else, and only the operator sees it.
Per-member limit: three uploads a day.

### 3. Requests, outcomes, badge

- `employment_check(id, member_id → member cascade, status open|approved|
  declined|withdrawn|expired, employer_checked, year_checked, reason,
  opened_at, decided_at, expires_at)`; one open request per member.
- The badge is derived: an approved check whose employer and year still
  equal the profile's, on a profile shown to the viewer. Editing either
  removes it by no longer matching; nothing is rewritten.
- Routes: `GET /v1/employment-check` (own status), `POST` (send),
  `DELETE` (withdraw or remove the badge). Profile answers gain an optional
  `check: { method: 'document', checkedOn }` field, additive.

### 4. Operator commands

`check:count`, `check:open` (asks for the request's id or the member's
address at a prompt; decrypts the document to a file readable only by root
in a temporary directory that is removed when the command ends, and prints
its path for the founder to copy over SSH; nothing is printed of its
content), `check:approve` and `check:decline --reason R` (fixed list: name
not shown; employer not shown; year not shown; not readable; not a document
from the employer). Each decision deletes the document in the same
transaction and prints the email to send. The purge deletes documents past
their 14 days and closes those requests as expired.

### 5. The switch and the documents

`EMPLOYMENT_CHECKS_ON` beside `PROFILES_ON`, refused unless profiles are on
and the documents in force describe the check (the same `fromNotice`
mechanism, as a pending text). The impact assessment is a task before the
switch.

## Risks / Trade-offs

- [The document shows more than needed] → The member is told to cover up the
  rest; one person sees it; deleted at decision or 14 days.
- [A key leak exposes stored documents] → Few documents exist at any time;
  deleted at decision; the key is typed on the server only.
- [A forged document] → The badge says only that a document was seen, not
  that the employment is proven.
- [Large uploads strain the small server] → 5 MB cap on one route, three a
  day per member.

## Migration Plan

Merge and deploy switched off; write the impact assessment; draft the
documents; legal and persona review; the lawyer reads them; publish; switch
on.

## Open Questions

- The exact wording of the badge and of each decline reason, with the
  legal-counsel persona; wording only.

## Review

Not yet reviewed. To be reviewed by `ceo`, `cto`, `architect`,
`security-engineer`, `privacy-specialist`, `compliance-officer`,
`legal-counsel` and `performance-engineer` before building. The founder's
instruction of 2026-12-02 to go ahead without asking where possible applies.
