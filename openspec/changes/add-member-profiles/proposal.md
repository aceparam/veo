# Proposal

## Why

The product exists so that people who took early retirement or a voluntary
exit can find and recognise one another. After sign-in, a member today sees
nothing about anyone else: there is no way to tell who else is here or what
they did. A short profile is the smallest thing that makes the service worth
opening, and every later feature (the former-employment check, groups by
former employer, messages) needs it first.

This is the first member feature beyond the invite-only pilot's boundary
("no profiles, posts or messages", decision 1 of
`add-terms-and-privacy-notice`). It is planned now so that it can be built
behind a switch while the sign-in-only pilot runs, and turned on only after
a lawyer has read the updated terms and privacy notice.

**Who it is for:** the invited members (adults in India whom the founder
knows), on a phone browser first.

**How success is measured**, without tracking:

- Within 30 days of the switch going on, at least 7 of the first 10 members
  have created a profile (`members:count` reports the number).
- At days 14 and 30 the founder asks each member the same two questions:
  "Did you see anyone on the list you knew or wanted to get back in touch
  with?" and "Did you do anything about it?", and keeps the yes and no counts
  in private notes.
- Stop threshold, set in advance: fewer than 5 profiles, or nobody reporting
  a reconnection, means rethinking before the employment check or groups.

## What Changes

- A member can create, edit and delete their own profile: a display name
  (required), and optionally a former employer, a role and the year they
  left. Plain text only; no note, city or photo. Before the first save the
  member agrees in the app that the profile may be shown to every signed-in
  member.
- A signed-in member can see a list of the members who have a profile, and
  open one profile. Nobody who is not signed in can see any profile, and
  profiles are never indexed.
- A suspended member's profile is hidden from others while the suspension
  lasts. Deleting the account deletes the profile; the closed-account record
  kept for 180 days does not include it.
- Each profile can be reported to the founder. The operator can hide a
  profile at once and remove one that breaks the terms (a removed profile is
  kept 180 days for the operator alone), and the member is told why.
- Profiles are off until a reviewed commit switches them on, and the build
  refuses to switch them on unless the documents in force cover profiles and
  are not drafts.
- Limits on how often one member can save and read profiles.
- New API routes under `/v1`, added without changing existing ones.
- The privacy notice gains the profile (what it holds, who sees it, how long
  it is kept) as a new version, and the terms gain a "Profiles" section:
  what a member may write, the licence to show it, no copying outside, how to
  report a profile and who handles complaints.

## Capabilities

### New Capabilities

- `member-profiles`: a member's own profile and the agreement to show it,
  the list of members with a profile, viewing one profile, limits, reporting,
  hiding and removal, and the switch that turns the feature on.

### Modified Capabilities

- `member-account`: "An account holds only what sign-in needs" is narrowed to
  sign-up, since a member may now add profile details after joining, and
  "Seeing your account" lists the profile agreement and links to the
  profile. (This capability
  is still in the open change `add-invite-only-sign-in`; see design.md on
  the order of archiving.)

## Impact

- **Surfaces:** both. The member app is one Expo codebase for web, Android
  and iOS; web is checked at phone width in browser tests. Nobody has run
  the app on an Android phone or an iPhone, so the native screens need a
  person to check them.
- **Personal data:** yes. New personal data (the profile fields), shared
  with other members. Privacy-specialist and compliance-officer review; a new
  privacy-notice version; inventory entries; each new column mapped in the
  stored-data test.
- **Legal text:** yes. Terms and privacy notice change. Legal-counsel
  review; a qualified lawyer reads both before the switch is turned on.
- **Authentication:** no change to sign-in; new routes need a session.
  Security-engineer review (new endpoints, user-written text shown to
  others).
- **Code:** `apps/api` (a new module, migration, routes), `packages/contract`
  (schemas, routes, OpenAPI baseline), `packages/api-client`,
  `packages/i18n` (wording, inventory, documents, the switch), `apps/member`
  (screens), `deploy` (operator commands, a Caddy rewrite, runbook).
- **Out of scope:** the former-employment check and badges, groups, search,
  filters or paging, posts and messages, photos, a free-text note, a city,
  contact details on a profile, profiles visible to anyone not signed in, and
  a general way to re-accept new documents in the app.
