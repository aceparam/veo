# Design

## Context

See proposal.md for why. The API (Hono, Postgres through Drizzle) is the only
path to data; routes live under `/v1` and change additively, because
installed app versions stay in use for months. Signed-in routes are wrapped
by `apps/api/src/modules/signed-in`. The `member` table holds only the email
address, status and creation time; agreements, sessions and events hang off
it with cascade deletion. The member app is one Expo codebase with
file-based routes in `apps/member/src/app` (`account.tsx`,
`delete-account.tsx`, …) and screens in `apps/member/src/screens`. All
wording comes from `packages/i18n`; the privacy notice is rendered from the
inventory in `packages/i18n/src/facts`, and a test fails on a database column
that is neither mapped to an inventory item nor marked as not personal data.
Operator commands run through `deploy/server/operator` on the server and
leave no address in any history or log.

This change depends on two open changes: `add-invite-only-sign-in` owns the
`member-account` capability this change modifies, and
`add-terms-and-privacy-notice` owns the documents this change revises. Both
must be archived before this one, so that the `member-account` delta here
merges onto a main spec that exists.

## Goals / Non-Goals

**Goals:**

- A profile a member can fill in within a minute on a phone, and a members
  list that works for ten people and stays usable at a few hundred.
- Code that can be merged and deployed during the pilot without changing
  what members see until the founder switches it on.
- No new kind of personal data beyond the six fields, no history, no
  analytics.

**Non-Goals:**

- Search, filters, sorting other than by name, or paging beyond a simple
  limit; photos; links; contact details; showing anything to the public.
- Any check that what a member writes is true; the later
  former-employment change does that, and its badge will say how a person
  was checked.

## Decisions

### 1. A separate `profile` table, one row per member

`profile(id uuid, member_id uuid unique references member on delete cascade,
display_name, former_employer, role, year_left, city, note, created_at,
updated_at)`. A separate table keeps `member` as "what sign-in needs" (the
modified requirement), lets "no profile" be the absence of a row, and makes
deletion with the account automatic. The closed-account record is written by
`account-deletion` from `member` and `agreement` only, so it cannot pick up a
profile field. Checks in the database enforce the length and year limits as
well as the API.

*Alternative:* columns on `member`. Rejected: every member would then have
nullable profile columns, and sign-in code would carry fields it never needs.

### 2. Profiles are addressed by their own id, never the member's

The list and profile routes expose `profile.id`, not `member.id`, so a
profile address reveals nothing that sign-in, sessions or events use, and a
deleted-then-recreated profile gets a new address. The member's own profile
is reached at a route that needs no id.

### 3. Routes, all behind a session and the switch

- `GET /v1/profile` — the member's own profile, or "none yet".
- `PUT /v1/profile` — create or replace it (the whole set of fields).
- `DELETE /v1/profile` — delete it.
- `GET /v1/members` — profiles of members who are not suspended, ordered by
  display name (case-insensitive), up to 500, each with display name,
  former employer and year left.
- `GET /v1/members/{profileId}` — one whole profile.

All are new, so existing app versions are unaffected. When the switch is off
or the session is missing, each answers with the existing error shapes
(`not_available`, `sign_in_required`) before touching the table, so "off" and
"not found" reveal nothing. A profile of a suspended member answers exactly
as one that does not exist. `PUT` reuses the request-size and rate limits the
API already applies per session.

*Alternative:* PATCH per field. Rejected for a six-field form: a full replace
is simpler to validate and to test.

### 4. The switch is a server setting, read by the app from its config

`PROFILES=on|off` (default `off`) in the API's settings, passed through the
existing deployment settings plumbing and checked on the server like the
other settings. The app learns it from `/v1/config` (an added field; older
app versions ignore it) and shows no profile control while it is off. The
server enforces it on every route; the app's hiding is only convenience.

### 5. Validation lives in the shared contract

zod schemas in `packages/contract` define the limits once; the API enforces
them and the app uses them to mark fields before sending. Text is trimmed,
control characters are refused, and the limits count characters as people
see them (grapheme clusters), so a name in an Indian script is not cut short
by byte counts. Nothing is rendered as HTML or a link on either surface.

### 6. Screens

Three new screens in the member app, with routes `profile` (edit or create,
with the notice that members can see it), `members` and `members/[id]`, plus
links from the account screen and the home screen. They use the existing
form components, the cannot-connect and session-ended handling, and are
tested at desktop and phone size, at large text, with keyboard and screen
reader names, like the sign-in screens. Native builds use the same screens;
no device has run them.

### 7. Operator removal and the member's email

A new operator command `profile:remove` asks for the member's address at a
prompt (as `account:suspend` does), deletes the profile and sends the member
one email, to them alone, through the existing sender, with a reason chosen
from a fixed list in the catalogue (for example "it held someone else's
details", "it broke the rules on what a profile may say"). The operator types
no free text, so no profile content or address reaches a log. `members:count`
gains a count of profiles.

### 8. Documents

The inventory gains a `profile` item: what it holds, purposes ("so other
members can recognise you"), who sees it (signed-in members), where it is
kept (the database, backups) and its period (while the account exists;
backups about a week). The privacy notice is a new version, and its word cap
must be met by cutting elsewhere or by the founder raising it. The terms gain
two rules: write only about yourself and only what is true, and do not copy
another member's profile outside the service. Because both documents change,
members are told 14 days ahead with `members:notify --kind document-change`,
and the pilot's boundary (decision 1) is crossed, so a qualified lawyer reads
both before the switch goes on.

## Risks / Trade-offs

- [A note used for contact details or someone else's information] → The
  form says not to; the terms forbid it; the operator can remove a profile
  and the member is told why.
- [A member's former employer and year of leaving reveal that they left
  early, which the design of the documents treats as sensitive] → Every
  field but the name is optional, visible only to signed-in members of an
  invite-only service, never indexed, never in a link preview.
- [The switch is turned on before the documents are approved] → The runbook
  makes publishing the new versions and the lawyer's reading preconditions,
  and the operator's switch step checks that no configured version is a
  draft.
- [Older app versions] → All routes and the config field are added; nothing
  existing changes shape.
- [Notice word cap] → The notice is at 3,698 of 3,700 words; adding the
  profile item needs cuts or a founder decision to raise the cap.

## Migration Plan

1. Merge and deploy with `PROFILES=off`: the migration adds an empty table;
   nothing changes for members.
2. Draft the new document versions, have the personas and then a qualified
   lawyer read them, have the founder approve and publish them, and send the
   change notice 14 days ahead.
3. On or after the day the versions take effect, the founder sets
   `PROFILES=on` and deploys.
4. Rollback: set `PROFILES=off` and deploy; profiles are hidden, not deleted.
   Going back past the migration is not needed, since it only adds.

## Open Questions

- The reasons offered for removal by the operator, worded with the
  legal-counsel persona; they change catalogue wording only.
- Whether the members list needs paging before the service reaches a few
  hundred members; the 500 limit is a guard, not a design for scale.

## Review

Not yet reviewed. To be reviewed before approval by: `ceo` and `cto` (the
proposal), `architect` (this design), `security-engineer` (new routes,
member-written text shown to others), `privacy-specialist` and
`compliance-officer` (new personal data shared with other members),
`legal-counsel` (terms and notice changes), and `performance-engineer` (the
members list and the member app's added screens).
