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

**How success is measured:** during the first month the switch is on, at
least 7 of the first 10 members create a profile, and the founder hears from
members that they recognised someone. Measured by the founder from a count
(`members:count` extended with the number of profiles), not by tracking.

## What Changes

- A member can create, edit and delete their own profile: a display name
  (required), and optionally a former employer, a role, the year they left,
  a city and a short note. Plain text only; no photo.
- A signed-in member can see a list of the members who have a profile, and
  open one profile. Nobody who is not signed in can see any profile, and
  profiles are never indexed.
- A suspended member's profile is hidden from others while the suspension
  lasts. Deleting the account deletes the profile; the closed-account record
  kept for 180 days does not include it.
- The operator can remove a profile that breaks the terms, and the member is
  told why, as the terms already promise for a suspension.
- The whole feature sits behind a server setting that is off by default, so
  it can be deployed without being available, and is switched on only after
  the updated documents are approved and published.
- New API routes under `/v1`, added without changing existing ones.
- The privacy notice gains the profile (what it holds, who sees it, how long
  it is kept) as a new version, and the terms gain rules for what a member
  may write on a profile and use from others'.

## Capabilities

### New Capabilities

- `member-profiles`: a member's own profile, the list of members with a
  profile, viewing one profile, removal by the member or the operator, and
  the switch that turns the feature on.

### Modified Capabilities

- `member-account`: the requirement "An account holds only what sign-in
  needs" is narrowed to sign-up, since a member may now add profile details
  after joining; the account screen links to the profile. (This capability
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
  `packages/i18n` (wording, facts, inventory, documents), `apps/member`
  (screens), `deploy` (one setting, one operator command, runbook).
- **Out of scope:** the former-employment check and badges, groups, search
  or filters beyond the members list, posts and messages, photos, contact
  details on a profile, profiles visible to anyone not signed in.
