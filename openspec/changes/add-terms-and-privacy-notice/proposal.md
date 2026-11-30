# Proposal

## Why

Sign-up records that a person accepted "the terms" and was shown "the privacy
notice", each at a named version, and links to both. Neither document
exists. Until they do, sign-up on the deployed service is switched off by
design, so nobody but the founder can be invited.

This change is for the people the founder invites, who must be able to read
in plain words what they are agreeing to and what happens to their data
before they tick a box, and for the founder, who is personally answerable
for what the documents say. It succeeds when an invited person can open
both documents from the sign-up screen on a phone, each says truthfully what
the built service does, the version they agreed to is the version they
read, and the founder has read and approved the text.

## What Changes

- Add two pages to the public site: the terms and the privacy notice. Each
  shows its version and the date it took effect, reads properly on a phone,
  and stays out of search engines during the pilot.
- Write the privacy notice from what the code and the deployment actually
  do: every item stored, why, for how long, where, which companies process
  it, what remains after deletion and in backups, the person's rights and
  how to use them, and how to complain. It contains the consent sentence and
  the age declaration from the sign-up screen word for word, from the same
  source, so the two cannot drift apart.
- Write the terms: who may join (invited people aged 18 or over), what an
  account is, what is not allowed, suspension, leaving and deletion, how the
  terms change, what the founder does and does not promise, and the law that
  applies. They contain no consent to data use.
- Give each document one version, held with its text. The API serves that
  version and the page shows it; a check fails if the text changes without
  the version, or if the served version and the shown version differ.
- Say who is responsible for the service and how to reach them: the founder
  by name and city, with no home address published.
- Link both documents from the sign-in screen, the account screen and the
  landing page as well as from sign-up.
- Hold the notice's facts as data (every stored item, period, company and
  place), with checks that fail when the database or the email sender
  changes and the notice does not.
- Add a way to tell every member by email before a document changes, and
  keep a dated copy of each published version.
- Switch sign-up on in the deployed service by configuring the real
  versions and addresses.

Surfaces: both. The documents are pages of the public site. The member app,
on web and on mobile, already links to them from the sign-up screen; links
are added to its sign-in and account screens.

The plan was reviewed by the legal-counsel, privacy-specialist and
compliance-officer personas and revised; `design.md` records what each
raised, sets a boundary for "the pilot", and lists seven decisions that are
the founder's.

Sensitive areas, so the right personas review:

- **User-facing legal text:** yes. This is the whole change. The
  legal-counsel, privacy-specialist and compliance-officer personas review
  the drafts. They are not a lawyer, and the founder decides whether a
  qualified lawyer reads the drafts before anyone else is invited.
- **Personal data:** the notice describes all of it. The pages themselves
  collect none: no cookies, no scripts from elsewhere. If the founder's own
  name and postal address are published as the person responsible, that is
  the founder's personal data, shown by their choice.
- **Authentication:** no change. Configuring document versions makes
  sign-up available, which is how the sign-in change was designed.
- **Payments:** no.

Out of scope, each a later change:

- Community rules for what members post. Nothing can be posted yet.
- A cookie banner. The only cookie is the sign-in cookie, set after a person
  signs in, which the notice describes.
- Versions of the documents in Indian languages.
- Asking existing members again when a document changes, and an archive of
  past versions on the site. Until then a past version is sent on request.
- A formal data protection impact assessment, which the privacy review asked
  for before employment documents are handled, not now.
- Review by a qualified lawyer. It is owed before the product goes beyond
  the pilot in any case; whether it happens sooner is the founder's
  decision.

## Capabilities

### New Capabilities

- `legal-documents`: the terms and the privacy notice: where they are
  published, how they are versioned and kept in step with what sign-up
  records, what each must tell a person, and how they are kept true to what
  the service does.

### Modified Capabilities

None. The pages are added to the public site without changing its existing
requirements: they collect nothing and are not marked as public content, so
they are not indexable.

## Impact

- `packages/i18n`: the text of both documents, in sections, and their
  versions and dates.
- `apps/site`: two pages built from that text, a shared layout for long
  reading, and browser tests at phone size.
- `packages/contract`: eight retention periods moved out of the API so the
  notice can state them, with no change in behaviour.
- `apps/api`: imports those periods; a test over the database's tables and
  columns; an operator command that tells members about a change.
- `deploy/`: the document versions and addresses in the production
  settings; a check in the one-origin journey that the linked page shows the
  version the API serves.
- `apps/member`: links to the documents on the sign-in and account
  screens.
- The founder's time: reading and approving the text, and deciding what
  name and address are published.
