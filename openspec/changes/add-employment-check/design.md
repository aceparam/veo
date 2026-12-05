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

Reviewed on 2026-12-05 by `ceo`, `cto`, `architect`, `security-engineer`,
`privacy-specialist`, `compliance-officer`, `legal-counsel` and
`performance-engineer`, against this first draft. None of this is legal
advice.

**Decided by the founder on 2026-12-05: defer.** Nothing is built. The plan
stays as a draft with these findings, to be reworked before any building,
and revisited once profiles have been live for 30 days and passed their stop
threshold, and people the founder does not know personally are about to
join. Three questions are added to the profile check-ins at days 14 and 30
(`add-member-profiles` task 5.5) to test whether members want a check.

What the reviews found, to take into the next draft:

- **CEO:** the pilot (at most ten people the founder knows) has no trust
  problem for a badge to solve and cannot test its value; profiles must pass
  their own threshold first; the success measure should be value (members
  say a badge affected whom they contacted), not uptake; the founder would
  be reading friends' severance and relieving letters.
- **CTO and architect:** the review path does not work as provisioned (the
  founder reaches the server only through the host's text console; the
  operator container is read-only, removed after each command and has no
  key); the contract and client send JSON only and time out after 10
  seconds; the limiter counts per hour; the badge returns when a member
  reverts an edit or recreates the profile (point the check at the profile,
  not the member); a second pending text would collide with the profiles
  one; cut the native picker. The CTO prefers, for this stage, a video call
  in which the member shows the document and the founder records the
  outcome, with nothing stored.
- **Security:** a malicious PDF or image would attack the founder's viewer
  on a laptop holding the server's keys (view only a flattened copy in a
  sandbox); use public-key encryption so the running API cannot decrypt;
  record the name, employer and year at upload and approve exactly those,
  with the display name in the badge's match; strict order of checks and
  limits on the upload route, raw body only (never multipart), Caddy body
  limits; no route ever returns the document.
- **Privacy and compliance:** a copy on the founder's laptop breaks
  "deleted when decided" and may reach a cloud-sync company (use a
  loopback viewer over an SSH tunnel, or a strict deletion step); strip
  photo metadata (GPS); name the documents to send (relieving letter,
  service certificate) and not to send (payslips, settlement statements,
  tax forms, medical papers, anything with an Aadhaar number), and what to
  cover; a consent step and record; a content-free access trail; delete an
  approved record when the employer, year or profile changes; keep a
  declined outcome only briefly; 7 days rather than 14; restore deletes
  documents; WCAG 2.2 AA; the notice in force says "We do not ask for
  identity documents"; a signed impact assessment with its contents listed;
  the Aadhaar Act on holding Aadhaar numbers.
- **Legal:** five existing sentences say "we do not check"; the badge should
  read "Document seen" on the employer and year lines, open an explanation
  of what was and was not checked, and never say checked, verified or
  confirmed; the member promises in the app that the document is genuine
  and theirs; the operator can withdraw a badge; neutral decline reasons;
  a lawyer confirms whether the founder may do this as an individual.
- **Performance:** the 10-second client timeout fails most 5 MB uploads on
  Indian mobile data, with no progress shown; shrink photos on the device to
  about half a megabyte; count only stored uploads; stream encryption; the
  database copes.
