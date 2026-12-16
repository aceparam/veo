# Design

## Context

See proposal.md for why. The API (Hono, Postgres through Drizzle) is the only
path to data; routes live under `/v1` and change additively, because
installed app versions stay in use for months. Routes that need a session are
registered through `memberRoutes` in `apps/api/src/app.ts` and wrapped by
`signedIn()`, which already refuses a suspended member. A module reaches
another only through its exports, never its tables (`apps/api/README.md`).
The contract (`packages/contract/src/routes.ts`) knows only `GET`, `POST` and
`DELETE` and literal paths; `/v1/config` already carries `featureFlags`, read
in the app with `useFeatureFlag`. The privacy notice is rendered from every
item of the inventory in `packages/i18n/src/facts`, and its fingerprint
covers the rendered text, so adding an item changes the notice. The member
app is one Expo codebase; its web export makes one script per route, and code
imported by two routes goes into the script every page loads. Operator
commands run in the `operator` container, which cannot send email; only the
`notifier` container holds the email credential.

This change depends on two open changes: `add-invite-only-sign-in` owns the
`member-account` capability modified here, and `add-terms-and-privacy-notice`
owns the documents revised here. Both are archived before this one.

## Goals / Non-Goals

**Goals:**

- A profile a member fills in within a minute on a phone, and a members list
  that is quick for ten people and still usable at a few hundred.
- Code that can be merged and deployed while profiles are off without
  changing anything a member sees or the documents in force.
- Switching on is impossible until the documents that cover profiles are
  approved, published and in force.

**Non-Goals:**

- Search, filters, paging, photos, a note or any free text beyond the four
  fields, links, contact details, anything public.
- Checking what members write; the later former-employment change does that.
- A general way for members to re-accept new documents in the app; only the
  profile agreement is asked for here.

## Decisions

### 1. Four fields

Display name (required), former employer, role and year left. The note and
the city in the first plan are dropped: the note had no purpose the other
fields do not serve and is where health, money, reasons for leaving and
contact details would end up; the city adds little to recognising a former
colleague and most to targeting retirees for fraud.

### 2. A `profiles` module with its own tables

`apps/api/src/modules/profiles/schema.ts`:

- `profile(id uuid default gen_random_uuid(), member_id uuid unique
  references member on delete cascade, display_name, former_employer, role,
  year_left, hidden_at, created_at, updated_at)`. An empty optional field is
  stored as `NULL`. Database checks are loose ceilings on size
  (`octet_length` at 16 bytes per allowed character) and `year_left >= 1960`,
  so the database never refuses what the API accepted; the API enforces the
  real limits.
- `removed_profile(id, the four fields, reason, removed_at, purge_after)`:
  the copy kept for 180 days after the operator removes a profile, not linked
  to the member, read only by the operator, deleted by the purge.
- An index on `(lower(display_name), id)` for the list's order.

`accounts` exports `activeMemberIds(executor)`, used as a sub-query so the
`profiles` module never joins `member`. `profile.id` is what members see;
`member_id` never leaves the API.

### 3. Routes, checks and answers

| Route | Answer |
|---|---|
| `GET /v1/profile` | `{ profile: Profile \| null }` |
| `PUT /v1/profile` | the stored profile |
| `DELETE /v1/profile` | `{}`, also when there is none |
| `GET /v1/members` | `{ members: [{ id, displayName, formerEmployer?, yearLeft? }] }`, up to 500, ordered by `lower(display_name), id` |
| `GET /v1/members/{profileId}` | `{ id, displayName, formerEmployer?, role?, yearLeft? }` |

Order of checks: session (`sign_in_required`), then the switch (a new code
`not_available`, 404, used only for "off"; own `GET` and `DELETE` are exempt),
then the per-member limit, then the handler. An unknown, deleted, hidden,
suspended-member or malformed id answers the existing `not_found`, identical
in body and status, and a malformed id is refused before any query. Response
schemas are explicit; tests assert that `memberId`, email and timestamps are
absent. Every route whose contract says a session is required answers
`Cache-Control: no-store`, derived from the contract so a later route cannot
miss it.

`PUT` takes a strict object; an absent key leaves the stored value, `null`
clears it, and the name is required on creation. It runs in a transaction
that locks the member row first (`lockMemberById`), refuses without the
profile agreement for the versions in force, and upserts on `member_id`, so
the profile id is stable across edits. All routes are new; older apps are
unaffected.

The contract gains `PUT` and optional path `params`, carried through to
OpenAPI, Hono's route syntax and the api-client (which encodes each
parameter). The app checks a route parameter is a uuid before fetching.

### 4. Text rules, shared

`packages/contract/src/profile.ts` exports `profileInputSchema({ currentYear,
countGraphemes })`. Each value is normalised to NFC and trimmed; must be
well-formed; refuses general categories Cc, Cs, Co, Cn, Zl and Zp and every
Cf except U+200C and U+200D (so bidirectional overrides and isolates,
invisible characters and tag characters are refused, while Indian scripts
keep their joiners); allows at most four combining marks on one character;
and the name needs at least one letter or digit and is not on a short
reserved list (the product's name, "admin", "support", "team", "official",
"verified"). Each field has two limits: characters as people see them, and a
hard ceiling of four times that in code points. The current year is the year
in India by the server's clock; the server's answer wins. Grapheme counting
uses `Intl.Segmenter` on Node and the web; on Android and iOS a polyfill is
loaded only in the native build, after checking whether the pinned Hermes
lacks it. Each field is drawn in its own text element, never as one joined
string.

A confusable-name check (UTS #39) is not built: it needs a data dependency,
and with ten people the founder knows, the reserved list, "not checked" and
the report route are enough. Recorded as owed before going beyond the pilot.

### 5. The profile agreement

A new agreement kind, `profile_shown_to_members`, stored like the sign-up
agreements with the terms and privacy notice versions and the time. The
migration widens the `agreement_kind_known` check, so it carries a
`-- cannot-be-undone:` line. Deleting the profile deletes the agreement. A
version entry in `versions.ts` may mark `freshAgreementNeeded: 'profiles'`,
which asks members with a profile to agree again before their next save,
while `members:notify` still sends the 14-day email to everyone.

### 6. The switch lives in the code

`PROFILES_ON` is a constant beside the document versions in
`packages/i18n/src/documents/versions.ts`, `false` until switched on by a
reviewed commit. The API reports it as `featureFlags.profiles` in
`/v1/config` (no new field) and enforces it on every route. The build
(`deploy/tools/settings.mjs`) and the API's start both refuse `true` unless
the terms and the privacy notice in force are not drafts, have reached their
effective date, and include the profile item. Switching off is a revert and a
deploy.

### 7. The notice in force does not change on merge

Each inventory item may name the privacy-notice version it first appears in
(`fromNotice`); a version renders only the items it covers. The profile and
removed-profile items name the next version, so merging leaves the notice in
force, its fingerprint and its word count untouched, and the stored-data test
passes.

### 8. Limits per member

Two new limits in `rate-limits`, counted per member under a keyed hash of the
member id like the existing counts, deleted on the same schedule: 20 saves
and 300 reads an hour. Answers use the existing `too_many_requests` with
`Retry-After`. These counts are added to the inventory's limit-count item.

### 9. Reporting, hiding, removing

- Each profile shows "Report this profile", a `mailto:` link to the contact
  address whose body is the profile's address.
- `profile:hide` and `profile:show` set and clear `hidden_at` at once.
- `profile:remove` takes the profile's address or the member's email at a
  prompt, asks for confirmation, moves the profile to `removed_profile` with
  a reason from a fixed list in the catalogue (about someone else; presents
  you as someone else; accuses or insults a person or organisation; contact
  details or a link; abusive; under a complaint; ordered by a court or
  authority; at your request), deletes it and its agreement in one
  transaction, and prints the email for the founder to send from the contact
  mailbox, as for a suspension. Each of the three writes one journal line
  (the action and reason, nothing else). The founder adds a line to the
  private request list for a removal, so a restore can apply it again.
- `members:count` adds the number of profiles.
- `members:notify` gains a `rules-reminder` kind for the three-monthly
  reminder of the rules on profiles.

### 10. Screens

`app/profile.tsx`, `app/members/_layout.tsx` (holds the loaded list in memory
so going back does not reload it), `app/members/index.tsx` and
`app/members/[id].tsx`, with screens in `apps/member/src/screens`. The list
is a `FlatList` in its own frame rather than inside `Screen`'s `ScrollView`,
so it stays virtualized. Profile code is imported only by these routes, so
the first page grows by at most a few kB. Home and account link to the
profile and the list while profiles are on, and make no extra request when
they load. Nothing is kept on the device. On `not_available` the app drops
its controls and goes home; on `not_found` it offers the list. Native builds
use the same screens; no device has run them.

### 11. Static export and link previews

The member app is exported as static pages, and `/members/<id>` is a dynamic
route. Caddy rewrites `/members/*` to that route's page, which holds no
profile data; no page carries per-profile head or preview tags. A test
fetches a real profile's address without a session and finds no profile text.
This is a change to `deploy/Caddyfile` and needs a security review.

### 12. Documents

- Privacy notice: a new version with a "Your profile" section, the
  `profile` and `removed_profile` items (a new `shownTo` field in the
  inventory, rendered as a sentence), the purpose "so that other members can
  recognise you", the profile agreement, and rewording of the sentences that
  become false (`inShort.kept`, `inShort.whoCanSee`, `whatWeKeep.notKept`,
  `group.whileYouHaveAnAccount`, `whoCanSee.who`, `whoCanSee.sharing`), the
  essential messages (profile removal, the rules reminder), the breach email's
  list of what is held, and the delete-account screen.
- Terms: a "Profiles" section (legal-counsel's wording: only about yourself;
  a name you are known by; nothing you know is false or misleading; no
  accusing or insulting a person or organisation; no contact details, links
  or others' details; nothing an exit agreement asks you to keep private;
  the licence to show it; no copying outside; not checked and not connected
  with any employer; removal and how to disagree; complaints to the contact
  address, handled by the founder as grievance officer within the stated
  days), and the reworded "find out whether someone is a member" rule, which
  also survives leaving.
- The word limits rise at publication: the notice's main part from 1,500 to
  1,700, the whole notice from 3,700 to 4,100, the terms from 1,000 to 1,250
  (decision below).

## Risks / Trade-offs

- [A member writes about someone else or impersonates them] → Text rules,
  reserved names, "not checked" on every profile, the report link, hiding at
  once, removal with a kept copy, and the terms.
- [Former employer and year left reveal an early exit, which can attract
  fraud] → Optional, empty by default, no prompts to complete, visible only
  to signed-in members, never cached, indexed or previewed, read limits.
- [The intermediary rules apply once members show profiles to each other] →
  The terms, the grievance route, the runbook's timelines and the
  three-monthly reminder are built; a qualified lawyer confirms before the
  switch goes on.
- [A restore brings back deleted or removed profiles] → The restore
  procedure re-applies profile deletions and removals from the request list
  and sends the restore email, which asks members to check their profile,
  before the service reopens.
- [Grapheme counting missing on Hermes] → Checked in the native build;
  polyfill only there; the server decides.
- [The list grows] → 500 cap, virtualized list, index; paging and
  compression owed before the service grows past about 100 members.

## Migration Plan

1. Merge and deploy with `PROFILES_ON = false`: two empty tables, a widened
   agreement check, the notice in force unchanged.
2. Draft the new document versions; persona review; a qualified lawyer reads
   them; the founder approves and publishes them; members are emailed 14 days
   ahead.
3. On or after the day they take effect, a commit sets `PROFILES_ON = true`;
   the build checks the documents; the founder approves the deploy and
   creates their own profile first.
4. Rollback: a commit setting it back to `false` and a deploy; profiles are
   hidden, not deleted, and members can still delete their own.

## Open Questions

- The exact hourly allowances, to be tuned after the pilot's first month.

## Review

Reviewed on 2026-12-02 by `ceo`, `cto`, `architect`, `security-engineer`,
`privacy-specialist`, `compliance-officer`, `legal-counsel` and
`performance-engineer`, against the first draft of this change. None of this
is legal advice.

The founder asked on 2026-12-02 for the work to go ahead "as much as possible
without asking". Points marked **Decided by Claude** were settled under that
instruction, with the reviewers' positions recorded so the founder can
reverse any of them; anything only the founder can do stays a founder task.

| Reviewer | Raised | Decision |
|---|---|---|
| ceo | Right first feature; build after the pilot is deployed; nothing touching deploy settings before the first deploy | Built now, merged with the switch off; no deploy setting added (decision 6) |
| ceo | A success measure that can fail | Proposal's measure rewritten: count, fixed questions at days 14 and 30, a written stop threshold |
| ceo | Cut the city; cut the removal email; founder creates the first profile | Done (decisions 1, 9; Migration Plan) |
| ceo | A prompt on home to create a profile | **Decided by Claude:** a plain link only, no prompt (privacy's position: no nudging to share an early exit) |
| ceo, cto | Hold invitations until profiles can be on, and fold the lawyer's reading into one hour | **Founder to decide** (task 5.1); does not change what is built |
| cto | Merging changes the published notice | Decision 7 |
| cto | No new deployment setting; a switch in the code with a build check | Decision 6. **Decided by Claude**, against the architect's `FEATURES_ON` setting, which would change root-run deploy files before the first deploy and need a security review; cost: switching off needs a commit and a deploy |
| cto, security | No per-session limits exist | Security asked for them, the architect and CTO said none for ten members. **Decided by Claude:** build them (decision 8); they are cheap and follow the existing pattern |
| cto, architect, security, performance | Grapheme counting: database checks, code-point ceilings, Hermes | Decision 4 |
| cto | Split the change | Kept as one change with ordered groups; the documents group is separate in the tasks |
| architect | No `not_available` code; `PUT` and path parameters; uuid ids; order of checks; PUT semantics; response shapes; module boundary; India time; own profile while off | Decisions 3, 4, 6 |
| architect | Removal cannot email from the operator container | Decision 9: the command prints the email |
| security | `no-store`; explicit response fields; bidi and invisible characters; impersonation; removal by profile address; strict switch | Decisions 3, 4, 9, 6; confusable check owed |
| security, performance | Static export of `/members/[id]`, link previews | Decision 11 |
| security | Forbid `dangerouslySetInnerHTML` and `dataDetectorType` in the member app | Task 3.5 |
| privacy | In-app agreement (the documents promise it) | Decision 5 |
| privacy | A restore re-shows withdrawn profiles | Risks; task 4.3 |
| privacy | The inventory cannot say who sees an item; sentences become false | Decision 12 |
| privacy | Drop the note; no timestamps; non-members of the list can look | Decisions 1, 3; the notice says so |
| privacy, ceo | Raise the word cap to 3,900 rather than cut settled text | **Decided by Claude:** raised to 3,900 |
| compliance, legal | Intermediary duties: grievance officer, timelines, three-monthly reminder, report route | Decisions 9, 12; runbook task; lawyer confirms |
| compliance, legal | Keep a removed profile 180 days (IT Rules 3(1)(g)) | **Decided by Claude:** kept, operator-only, then deleted (decision 2), pending the lawyer; a member's own deletion is immediate |
| compliance | WCAG 2.2 AA; reflow at 320 px; manual screen-reader pass | Spec requirement; tasks 3.2, 5.4 |
| compliance | Lawyer's advice stays out of the repository | Task 5.2 records only the date and versions |
| legal | Removal reasons and terms wording | Decisions 9, 12 |
| performance | Virtualized list, cached list, route-only imports, list index, budgets | Decisions 2, 10; task 4.4 |

Built on 2026-12-02 (tasks 1.1 to 2.5, developer), with these departures,
each kept:

- The notice additions are expressed as `adds` on a version entry and
  `fromNotice`, `laterHolds` and `laterContractPeriods` on the inventory; the
  notice in force (draft-7) renders, fingerprints and counts exactly as
  before, which a test proves.
- The profile agreement is stored in the existing `version` column as JSON
  of both versions, and `PUT` sends `agreement: { terms, privacyNotice }`,
  which must match the versions in force.
- While profiles are off, a member's own `GET` is not counted (the notice in
  force does not describe per-member counts); `DELETE` is never limited; a
  save is counted before its body is read.
- `members:notify` refuses only versions needing fresh agreement from
  everyone, so a version needing it from members with a profile is still
  emailed to all.
- The build half of the switch check is a CI test; `deploy/tools/settings.mjs`
  must also call `profilesSwitchProblems` before the first deploy with
  profiles on.
- **Decided by Claude:** the app does not check a profile id's form, keeping
  the contract's rule that ids are opaque; the client encodes the parameter
  so it cannot add a path segment, and the server answers `not_found`.
- Still to do with the screens: `GET /v1/account` lists the profile
  agreement.

- **Decided by Claude (2026-12-02), when drafting showed the catalogue holds
  one text:** adding the profile versions to `versions.ts` and `en.ts` would
  make every deployment, the Pages preview and new sign-ups show and record
  them while profiles are off. The profile wording is therefore kept as a
  pending text (`packages/i18n/src/documents/pending/`) that only tests and
  the publishing step read; publishing moves it into the catalogue, appends
  the versions and raises the word cap in one commit. If the founder decides
  at task 5.1 to hold invitations until profiles can be on, the first
  published documents can include it directly.

- **Decided by Claude (2026-12-02):** the drafted profile text with the
  reviewers' wording came to 1,675 words in the main part, 4,065 in the whole
  notice and 1,211 in the terms. Rather than cut reviewed wording, the limits
  rise at publication to 1,700, 4,100 and 1,250 (the 3,900 first planned was
  not enough; raised again below). The grievance decision time stated in the terms is 7 days.
  Built as privacy notice draft-8 and terms draft-4 in the pending text (the notice renumbered draft-9 on 2026-12-05 and draft-10 on 2026-12-16, after the third review of `add-terms-and-privacy-notice`; when `harden-sign-in` took draft-8 for the notice in force).

Built on 2026-12-02 (screens, developer):

- The members list stays drawn, hidden, in `members/_layout` while a profile
  is open, rather than being drawn again from the held data, because a
  virtualized list drawn again cannot restore an exact position. Each entry
  says "not checked", and so does a note at the top.
- `GET /v1/account` lists `agreements.profileShownToMembers` while the member
  has a profile.
- `PROFILES_ON_FOR_LOCAL_TESTS` switches profiles on for the integration test
  only; the configuration refuses it with a real email sender or an address
  other machines can reach, so no deployment can accept it. For the security
  review (task 2.7), with a suggestion that the build tools refuse it too.
- Former employer and role get no autocomplete purpose, because a phone
  would fill in the current employer.
- Still to do at publication: pin the agreement box and the "who sees it"
  wording in the privacy notice's fingerprint.

### The drafted documents: review of task 4.2 (2026-12-02)

Legal-counsel, privacy-specialist and compliance-officer read terms draft-4
and privacy notice draft-8 in the pending text, against the code. Nothing
blocks merging or deploying with profiles off; all three said not to publish
as drafted. Taken into the spec and to be built before publication:

- **Removal reasons** (all three): a copy is kept only for a profile removed
  for breaking a rule in the terms or on a court's or an authority's order;
  "at the member's request" and "under a complaint" go (a request is a plain
  deletion, a complaint under review is what hiding is for); the reasons add
  "false or misleading" and "an exit agreement asks it kept private"; the
  copy may be kept longer only if a court or an authority lawfully asks.
- **Hiding sends an email too** (legal, compliance), unless the law forbids
  telling the member; the essential messages say so.
- **A profile is shown only while a current agreement exists** (privacy), so
  a stale agreement or a restored backup shows nothing until the member
  checks it and agrees again; the restore procedure clears the profile
  agreements before reopening.
- **The agreement box covers the rules and the storing** (legal, compliance):
  "I agree to the rules for profiles in the terms, and that {productName}
  may store my profile and show it to every signed-in member, as the
  privacy notice says", with links to both sections and the 180-day copy
  stated before it; the notice quotes the box at publication.
- **The report link also shows the contact address as text** (compliance).
- **A three-monthly reminder** with the contents the 2026 amendment names
  (compliance): a new requirement and a `members:notify` kind.
- **Text fixes** listed by the three reviewers: the licence mentions the kept
  copies; complaints about a decision go through the grievance route, which
  acknowledges within 24 hours and decides within 7 days; the leaving rule
  keeps the permission exception; the agreements, request-list, contact
  mailbox and breach-email entries; the prohibited categories; "we do not
  check that it is true".
- **Runbook** (task 4.3): every report treated as a 36-hour item, hide first;
  the 72-hour information request; what happens when the founder is away;
  each member asked which language they want, recorded privately.
- **Accepted, recorded:** per-member read counts are the same kind of
  security count the notice already describes (coded, kept under a day), so
  they need no in-app agreement.

Added to the lawyer's questions: whether the terms should state 7 days given
the 36-hour duty for removal complaints, and the 24-hour acknowledgement;
whether the Grievance Appellate Committee must be named; whether the rule 3(1)(b)
categories must be listed in full; whether members must be offered an
Indian language now; when not to tell a member why on an order; whether the
grievance officer's postal address must be published; whether deleting the
agreement with the profile leaves too little proof of consent; whether the
copy kept may be unlinked from the account.

- **Decided by Claude (2026-12-02), after the 4.2 fixes:** the reviewed
  wording took the pending terms to 1,306 words and the whole notice to 4,119
  with a build's details. The limits at publication rise again, to 1,325 for
  the terms and 4,175 for the whole notice (room for quoting the agreement
  box), rather than cutting reviewed wording; the largest candidate for a
  cut, the list of prohibited content, waits on the lawyer's answer about
  whether the full list is needed. The terms also state a 24-hour
  acknowledgement (a new stated number). `promises.plain` is the founder's
  own wording and is left for the founder.

Built on 2026-12-02 (operator commands and the review's code fixes,
developer):

- Removal reasons: about someone else; presents as someone else; false or
  misleading; accuses or insults; contact details, a link or another person;
  something an agreement with a former employer asks kept private; abusive,
  threatening or unlawful; prohibited content; a court's or an authority's
  order. Each rule's email wording matches the terms, which a test holds.
- `profile:hide` also takes `under-review`, which names no rule, because
  hiding comes before a decision. `profile:delete` serves a member's emailed
  request and keeps no copy. `profiles:clear-agreements` serves the restore
  procedure. `members:notify --kind rules-reminder` sends the three
  statements and is refused for real while profiles are off.
- A profile is shown to others only while its agreement is current, by the
  same rule the save path uses.
- For the security review: when given only the profile's address, the
  command prints the member's email address on the terminal so the founder
  can send the email; it reaches no log. The build refuses the local test
  switch and checks the documents when profiles are on.

Security review of the finished code (task 2.7, 2026-12-02): nothing blocks
deploying with profiles off. Every earlier must-fix item is met (no-store
derived from the contract, per-member limits, text rules, two-level limits,
explicit response fields); no IDOR, enumeration, injection, profile text in
a log, or path by which the local test switch reaches a working deployment;
printing a member's address on the operator's terminal is accepted. Being
fixed before the switch goes on:

- **Medium:** a member could undo a hide by deleting and re-creating their
  profile. The hold moves to the member (`profile_hold`), so a re-created
  profile stays hidden until the operator shows it; the member can still
  delete theirs.
- **Low:** a display name of invisible "letters" (Hangul fillers, braille
  blank) passed; default-ignorable characters are refused.
- **Low:** `fillPath` did not stop `.` and `..` as a parameter; refused.
- **Low:** the operator's output now warns not to paste it anywhere.

The full member browser suite passed on 2026-12-02 (736 passed, 64 skipped
by project).

Fixed on 2026-12-04, with these decisions, each kept:

- **The hold is inherited, not refused:** a profile saved while its member
  is held is created hidden and the save is answered as usual, so the member
  is not told of a report by an error (which matters where the law forbids
  telling them) and can still delete what they wrote. `profile:show` given
  the account's email lifts a hold whose profile was deleted. The hold is a
  new item in the pending notice (`profileHold`).
- **Emoji selectors** are allowed only straight after a visible character;
  the default-ignorable set is written as code-point ranges and tested
  against Node's property, so it does not depend on Hermes.
- **A `.` or `..` id** is refused by the contract and shown as not found by
  the screen without a request.
- **0003 was amended** (still new against `main`); a local database that ran
  the earlier 0003 must be reset. No server exists.
- **The whole pending notice is now 4,165 of 4,175 words**, so quoting the
  agreement box at publication (about 30 words) needs the limit raised again
  or a cut; decided at publication with the founder's approval of the text.

Final review of pull request 6 (2026-12-04), an independent code review and
the performance engineer: nothing in the code to fix before merging. The task 2.7
security review covered `deploy/Caddyfile`, `deploy/server/operator` and
`deploy/tools/settings.mjs` as they stand; the fixes that followed changed
none of them. - **Decided by Claude:** the first page grows by 4.6 kB compressed, not the
  1.9 kB first recorded, over the 3 kB limit: the shared text rules, the
  wording and the routes' OpenAPI descriptions reach the first page because
  the client imports every route. About 1% of the first page and an
  estimated 25 ms on a slow connection; accepted, with a ceiling test and
  the descriptions moved out of the client's import as task 4.6. The list
  query uses its index from about 100,000 members (9.6 ms there) and takes
  1.1 ms at 500.

To fix before profiles are switched on (task 2.8):

- A held or hidden member does not see their own profile in the list and
  gets "not found" for it, which tells them they are hidden; show a member
  their own profile whatever its state.
- A browser without `Intl.Segmenter` (Firefox before 125, Safari before
  14.1) cannot save a profile; fall back to the server's count.
- Opening a shared profile link also loads the whole list; load the list
  only when it is shown.

Tasks 2.8 and 4.6 built on 2026-12-04 (developer): a member's own profile
is in their list and at its address whatever its state; without
`Intl.Segmenter` the web app counts nothing beyond the code-point ceiling
(a code-point count would refuse names the server accepts); the members list
loads only when shown; the routes' OpenAPI sentences live outside the table
the client imports (first page −0.7 kB), and a test caps the first page at
430,000 bytes. Noted: the member's own entry sits inside the 500 limit, and
the added condition should be re-measured with the paging owed past about
100 members.

Security review of tasks 2.8 and 4.6 (2026-12-04): nothing blocks merging.
The own-profile condition matches only the caller's row (the member id comes
from the session and is unique on `profile`), switched-off and `not_found`
answers are unchanged, the web fallback only loosens the app's own check,
and the OpenAPI move changes nothing at run time. Left for later: the
published description of `GET /v1/members` still says "shown, the signed-in
member included" (documentation only), and a test with two hidden members
each seeing only their own.

Questions for a qualified lawyer, before the switch goes on: whether the
founder is an intermediary for profiles and which IT Rules duties apply as
amended in 2026; whether removed profiles must be kept 180 days; whether
agreement at profile creation meets the "not by email alone" promise and
grants the licence; the founder's exposure for what members write, and
whether reading profiles changes it; whether to continue as an individual;
employer names as descriptive use; whether the no-copy rule survives leaving.

The plan, with these decisions, was taken forward to building on 2026-12-02
under the same instruction; building changes nothing members see while the
switch is off.

Unresolved, visible until settled: none blocks building. Switching on waits
for the lawyer, the published documents and the founder.
