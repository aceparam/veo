# Design

## Context

See `proposal.md` for why. What shapes the approach:

- Sign-up already links to two addresses the API serves and records the
  versions the API serves (`add-invite-only-sign-in`, decision 14). When the
  settings are absent, sign-up is unavailable. So this change is mostly
  text, two pages and the settings; no route and no screen changes.
- The privacy reviews of the sign-in code and of the deployment plan left a
  checklist of what the notice must say and a table of where data lives
  (`add-invite-only-sign-in` design, "Review of the finished code";
  `deploy-invite-only-pilot` task 6.5). The notice is written from those,
  not from memory.
- The public site takes all its wording from the shared catalogue and marks
  nothing indexable unless a page says so. The repository is public, so
  anything written into it is published.
- The founder has no company. The person responsible for the service, in
  law and in fact, is the founder as an individual.
- The pilot runs under a neutral holding name. The documents use the
  catalogue's one product name entry, so they follow the name wherever it
  goes.
- These documents are drafted by an AI agent and reviewed by AI personas.
  That is not a lawyer's review, and the documents say nothing that claims
  otherwise.

## Goals / Non-Goals

**Goals:**

- Text that is true to the code and the deployment, and stays true: a
  change that stores something new must touch the notice.
- One source for each document's version, so the page, the API and the
  record of agreement cannot disagree.
- Documents an invited person will actually read: plain words, short, on a
  phone.

**Non-Goals:**

- Legal certainty. The open questions listed by the earlier reviews stay
  open until a lawyer answers them; where the law is unsettled the notice
  says what the service does, not what the law is.
- Covering features that do not exist: posting, profiles, verification of
  employment, payments.

## Decisions

### 1. The text lives in the shared catalogue, in sections

Each document is a list of sections in `packages/i18n`, each with a heading
and paragraphs, under `site.terms.*` and `site.privacy.*`. The site's rule
that pages hold no wording of their own is kept, the tests read the same
entries, and a later translation is a second catalogue.

The alternative, Markdown files rendered by the site, would read more
naturally for long text but breaks the single rule for where wording lives
and would need a renderer. A catalogue of sections is enough for two
documents of a few screens each.

The short notice and the consent sentence are not written a second time.
The privacy notice page renders the existing `member.signUp.notice.*`
entries and `member.signUp.emailUse.label` inside a section headed "What you
are shown when you join", so "word for word" is true by construction.

Numbers come from the constants the code uses (180 days for the closed
record, 30 for the email service, 10 minutes for a code, the session
periods), passed into the text as values, so a change to a period changes
the notice and trips the version check.

### 2. One version per document, held with the text

`packages/i18n` exports, for each document, a version and an effective
date. A version is a date-based label such as `2026-12-05`. The page shows
them. A test holds a fingerprint of each document's full text (with the
short notice, the consent sentences and the numbers included) beside its
version, and fails with "raise the version" when the text changes and the
version does not. This replaces nothing: the existing test that pins the
sign-up wording stays, and now points at the same versions.

The API keeps reading versions from settings, as built. The deployment's
settings file takes them from the catalogue's constants at build time, and
the one-origin journey in CI opens the linked document and asserts that the
version on the page equals the version the API serves. The age
declaration's version is the privacy notice's, since its wording is shown
on the same screen and reproduced in the notice.

Past versions: the text of every version is in the repository's history.
Until a later change adds an archive page, the founder sends a past version
on request; the runbook says how to produce it.

### 3. Two pages on the public site

`/terms` and `/privacy`, statically rendered like the rest of the site,
sharing one layout for long reading: a single column, a readable line
length, headings in order, a list of sections at the top with links, the
version and date under the title, and a link back to the home page. No
script beyond what the site already ships. They are not marked as public
content, so they inherit "do not index"; the deployment also sends the
header.

The addresses are stable and carry no version, because the sign-up screen
and emails link to "the terms", and there is one current version.

### 4. Who is responsible, and what is published about them

The notice must say who is responsible and how to reach them. The contact
address is already a setting shared by the API and the member app. The
responsible person's name, and a postal address if one is published, are
further build settings, not text in the public repository, so that the
founder's personal details are on the page they chose to publish and
nowhere else. What is published is the founder's decision (below).

### 5. What the notice says where the law is unsettled

- **Why the closed-account record is kept:** the two reasons already on the
  delete screen, in the same words, including that it is not yet certain
  the rule applies.
- **Processing outside India:** stated plainly, naming the email service
  and the country, with what it receives and for how long.
- **Complaints:** write to the contact address first; the notice names the
  Data Protection Board of India as where a complaint can go once it is
  taking complaints, without claiming that it is today.
- **Logs:** what is kept and for how long, as built. Nothing about what the
  law requires.

### 6. What the terms say, and do not say

Kept to what exists: invited people aged 18 or over; one person per
account; keep access to your email, since it is how you sign in; do not try
to get into another person's account or disrupt the service; the founder
may suspend an account that does, and says how to ask about it; you can
delete your account at any time; this is a pilot run by one person, offered
as it is, which may change or stop, with notice by email where possible;
changes to the terms are told by email before they take effect; Indian law
applies. No arbitration clause, no limitation written to look like a
contract between companies, and nothing about content, since nothing can be
posted.

### 7. Where each piece lives

- Shared code (`packages/i18n`): the text, the versions, the fingerprint
  test.
- Web (`apps/site`): the two pages and their tests. Web only; the member
  app on Android and iOS opens them in the device's browser through the
  same links.
- Server: no code change. The API serves whatever versions and addresses it
  is configured with; nothing released on mobile is affected.
- `deploy/`: the settings and the check in the one-origin journey.

## Risks / Trade-offs

- [Text drafted without a lawyer] → Reviewed by three personas; says only
  what the service does; the founder reads and approves it; a lawyer's
  review is owed before the product goes beyond the pilot, and sooner if
  the founder chooses.
- [The notice goes out of date as the product changes] → The fingerprint
  test, the spec's rule that a change storing something new changes the
  notice, and the privacy persona's review of such changes.
- [Long documents nobody reads] → A length target: each document readable
  in about five minutes, with the short notice at sign-up carrying the
  essentials.
- [The founder's name and address in public] → Their decision; held as
  settings; the pages are not indexed during the pilot.
- [A vendor changes what it keeps] → The deployment's table records the
  date each fact was checked; the runbook has the founder re-check when a
  vendor announces a change to its terms.

## Migration Plan

Publish the pages, configure the versions and addresses in the deployed
service, have the founder delete and re-create their trial account, then
invite. Rollback is removing the document settings, which switches sign-up
off again.

## Open Questions

For a qualified lawyer, none of which blocks building:

- The questions already listed in the designs of `add-invite-only-sign-in`
  and `deploy-invite-only-pilot`.
- Whether terms agreed by ticking a box are enforceable as written, and
  whether an individual offering a free pilot needs any registration.
- Whether the notice must give a postal address.

## Review

Not yet reviewed. The legal-counsel, privacy-specialist and
compliance-officer personas review this plan before the founder approves
it, and review the drafted text itself as a task.

Unresolved, visible until settled. These are the founder's decisions:

1. What is published as the person responsible: the founder's own name, and
   whether a postal address is given. Recommended: the name and the contact
   mailbox, with a postal address only if a reviewer says the law requires
   it.
2. Whether a qualified lawyer reads the drafts before anyone but the founder
   is invited. Recommended for a handful of known people: no, with the
   review owed before going further; the founder may prefer otherwise.
3. The place whose courts are named in the terms, if any. Recommended: say
   only that Indian law applies.
