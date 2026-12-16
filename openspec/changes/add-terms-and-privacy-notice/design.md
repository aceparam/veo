# Design

## Context

See `proposal.md` for why. What shapes the approach:

- Sign-up already links to two addresses the API serves and records the
  versions the API serves (`add-invite-only-sign-in`, decision 14). When the
  settings are absent, sign-up is unavailable.
- The privacy reviews of the sign-in code and of the deployment plan left a
  checklist of what the notice must say and a table of where data lives
  (`add-invite-only-sign-in` design, "Review of the finished code";
  `deploy-invite-only-pilot` task 6.5). The notice is written from those,
  not from memory.
- The public site takes all its wording from the shared catalogue and marks
  nothing indexable unless a page says so. The repository is public, so
  anything written into it is published, and the GitHub Pages preview
  rebuilds whenever the catalogue changes.
- The founder has no company. The person responsible for the service, in
  law and in fact, is the founder as an individual, and their own assets
  stand behind what the documents say.
- The data protection Act's duties on the founder are scheduled to start on
  13 or 14 May 2027 (sources differ by a day). A proposal in early 2026 to
  bring that forward was, as far as the reviewers could find, not made law;
  nobody here read the Gazette. If it was, more applies today than this
  design assumes, which is one reason the documents claim nothing about the
  law.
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
- Evidence: what was published, when, and that the founder approved those
  exact words.

**Non-Goals:**

- Legal certainty. The open questions listed by the reviews stay open until
  a lawyer answers them; where the law is unsettled the documents say what
  the service does, not what the law is.
- Covering features that do not exist: posting, profiles, verification of
  employment, payments.

## Decisions

### 1. The pilot has a boundary

Everything here is written for "the pilot", which means: at most ten
members besides the founder, each an adult living in India whom the founder knows personally;
run by the founder as an individual; free; no profiles, posts or messages; no documents uploaded; and looked at
again by 30 April 2027. A qualified lawyer reads both documents before any
one of these stops being true. The date is before the Act's duties start.

### 2. The text lives in the shared catalogue, in sections

Each document is a list of sections in `packages/i18n`, each with a heading
and paragraphs, under `site.terms.*` and `site.privacy.*`. The site's rule
that pages hold no wording of their own is kept, and a later translation is
a second catalogue. Markdown files rendered by the site were considered and
rejected: they break the single rule for where wording lives and need a
renderer.

Words that already exist are rendered, not written a second time, so "the
same words" is true by construction:

- the short notice, the consent sentence and the age declaration from the
  sign-up screen, in a section "What you are shown when you join";
- the delete screen's three paragraphs on what is kept, why, and copies, in
  the section on deleting an account.

### 3. The notice's facts come from data, not prose

- **Periods the code enforces.** Three are already constants the site can
  import. Eight live inside the API (session periods, account events,
  invitations, pending codes, limit counts). They move to
  `packages/contract`, with the API importing them and no change in
  behaviour.
- **Deployment facts.** Backups, API logs, contact threads, the reply and
  complaint times, and each company with what it receives, where and for how
  long are one data file, each entry with its source and the date it was
  checked. An entry may be marked "to confirm"; the text cannot be approved
  or published while one that it depends on is.
- **A data inventory.** A typed list of every stored item: what it is, why,
  which period, where, which companies. The notice's "what we keep" section
  is rendered from it. An API test walks every database table and column and
  fails unless each is mapped to an inventory item or marked as not personal
  data. A second test requires every email sender other than the development
  one to have a company entry, and the deployed check asserts the configured
  sender is the one the published notice names.
- No number is written as a literal in the notice; a test searches for
  digits.

### 4. One version per document, held with the text

`packages/i18n` exports, for each document, a version (a date-based label
such as `2026-12-05`), an effective date and a change log: for each version,
what changed, and whether the consent wording changed or fresh agreement
was needed. The page shows all three. A test holds a fingerprint of each
document's templates and numbers beside its version and fails with "raise
the version" when they change and the version does not. The product's name
is not in the fingerprint, so a rename is a notice-only change.

The privacy notice, the short notice and the consent sentence share one
version, because the record should say which words the person was shown.
The age declaration has its own, raised only when its words change, as the
API's separate setting already allows.

The responsible person's name, city, contact address and times are build
settings and cannot be fingerprinted in a public repository (a fingerprint
of a name can be confirmed by guessing). So the rule is procedural: changing
any of them raises both versions, and the runbook says so.

A version label beginning `draft` marks a draft. The API serves whatever it
is configured with; the deployment's settings take the versions from the
catalogue, and the one-origin journey in CI opens each linked document and
asserts that the version on the page equals the version the API serves.

### 5. What is kept as evidence

At each publication the founder saves, outside the public repository, a
dated copy of both pages as served and of the sign-up screen, named by
version, with each document's fingerprint, and the commit is tagged. A past
version sent to someone who asks is that copy. The founder's approval of the
text is given from their own GitHub account, on an issue that states the two
versions and fingerprints, so that it has a timestamp no agent wrote.

### 6. Two pages on the public site, and links to them

`/terms` and `/privacy`, statically rendered like the rest of the site,
sharing one layout for long reading: a single column, headings in order, a
list of sections with links, the version and date under the title, and a
link home. The privacy notice is one page in two parts. It opens with "In
short", a summary that is honest on its own; then a main part of at most
1,500 words; then "The full list", the item-by-item detail rendered from
the inventory. The summary is at most 160 words and the terms at most
1,000; the whole notice is held to its measured size, rounded up to the
next hundred (3,700). No sentence is over 60 words, and none in the terms
over 35. Each limit is tested. (The
first plan capped the whole notice at 1,300 words; listing every item with
its purpose and period does not fit in that, and the founder chose this
shape on 2026-11-30.)

They are not marked as public content, so they are not indexable. A
production build fails if the responsible person's name or the contact
address is missing. Every other build (tests, CI, the Pages preview) uses
obvious placeholders and shows a "Draft, not the published document" banner
with no version, so the preview never presents a draft as in force.

Links: the sign-up screen already has them. A member never sees that screen
again, and a person who is not a member, or is suspended, sees only sign-in.
So both documents are also linked from the sign-in screen, the account
screen and the public site's landing page, using the addresses the API
already serves, hidden when none are configured. A document opens in a new
tab, so the sign-up form keeps what was typed without storing anything in
the browser.

### 7. Who is responsible, and what is published about them

The documents name the founder: full legal name, the city, India, and that
there is no company yet. A contract needs an identifiable other side, and
the invited people know the founder anyway. The contact mailbox is given;
a home address is not. A person who needs a postal address to send a formal
notice is told to write and ask. All three reviewers recommend this; a
published home address, unlike everything else here, cannot be taken back.

The same person is named as the one who handles complaints, with a full
answer within 30 days.

### 8. Telling members about a change

Members are told by email before a new version takes effect: at least 14
days before, with what changed and where to read it, and that a member who
does not agree can delete their account before that date. A change needed at
once for safety, because a law demands it, or because a company the service
depends on failed, may take effect sooner, and the email says why. A typing
correction gets a new version and no email.

A change that adds a charge, a new use of personal data, a new kind of data,
or rights over what members post is never made by notice alone: nothing new
is done until the member has agreed in the app, which is a later change.

The mechanism is an operator command that sends each member one message
worded from the catalogue through the existing sender. Addresses never pass
through the contact mailbox, and a shared recipient list is impossible.

### 9. No claims about the law

Neither document says that the service complies with a law, that anything
is "required by law", or that a lawyer has reviewed it, unless a qualified
lawyer has confirmed that sentence and this file records it. A sentence
about what a law may require says that it is unconfirmed. Neither describes
the founder as a company or a team. A test fails on a list of phrases:
"comply", "compliant", "in accordance with", "as required by law", "Data
Protection Officer", "legitimate interest", "anonymous", "secure",
"guarantee", "never", "stored only in India", "deleted immediately", "our
legal team", "the Company".

Where the law is unsettled:

- **Why the closed-account record is kept:** the evidence reason first, the
  rule that may apply second, and that it is not yet certain it applies. The
  delete screen's paragraph is reordered to match, and the notice renders
  it.
- **Periods:** the notice says that Indian rules on how long records must be
  kept are changing in 2027, and that if one requires something to be kept
  longer than stated, members are told by email first and the notice
  changes.
- **Complaints:** write to the named person first; the notice says truthfully
  which outside body exists, re-checked at every version. Today that is: the
  Data Protection Board of India exists in law, and it could not be
  confirmed that it has started taking complaints.
- **Disclosure:** details are given to a court or an authority only on a
  lawful order, and to nobody else.
- **Companies:** the notice names each company's country as well as where
  the data sits. It does not say data is stored only in India unless the
  host has confirmed that in writing, and does not say a company acts only
  on instructions.

### 10. What the terms say, and do not say

Sections, in order: who we are; what this is (a free, invite-only pilot
under a temporary name, in which we do not check who members are); who can
join (people we invited, living in India, aged 18 or over; an invitation is
personal and can be withdrawn; an account found to belong to someone
younger is closed); your account (one person; keep access to your email);
what you must not do (use another person's account, try to break in or
disrupt the service, try to find out whether someone is a member or tell
others without their permission); suspending an account; leaving; what we
promise and what we do not; if the pilot ends (notice by email, 30 days
where possible, then every account is treated as deleted); if a company
takes over (the founder may hand the service, the agreement and members'
data to a company they set up to run it, with at least 30 days' notice by
email, and a member who does not want this can delete their account first);
changes to these terms; your feedback (we may use it to improve the
product); your data (these terms ask for no consent; see the privacy
notice); law (Indian law applies; write to us first).

The promise section is plain: "This pilot is free and run by one person. We
provide it as it is and do not promise it will always work or continue. We
are not responsible for loss caused by the service being unavailable,
changing or ending. Nothing here takes away rights the law gives you that
cannot be given up by agreement."

Left out: arbitration, indemnities from members, a named court, "we may
change these terms at any time", boilerplate clauses, anything about
content, and any consent to data use.

### 11. Promises need a procedure

The notice tells a person they can do something only if the runbook has a
step for it, and anything the founder must store to do it is in the notice.
For the pilot that means: a copy (what the account screen shows, the
periods, and on request the dates of emails the email service holds); a
wrong or changed address (the account is deleted and a new invitation
sent); deletion; withdrawing agreement (the same as deleting). Naming
someone to act if you die or cannot act is not offered during the pilot,
by the founder's decision of 2026-11-30; it is added, with a procedure,
before the Act's duties start. Requests are made from the address they are
about and never need an identity document. The founder keeps a private
list of requests and of incidents, with dates and no content, with one
exception that the notice states: when an account is deleted or suspended
on request, the line holds the email address for 14 days, so that it can
be done again if a backup is restored, and the address is then struck out;
the dated line is kept 180 days.

### 12. Where each piece lives

- Shared code: the text, versions, change log, inventory and deployment
  facts in `packages/i18n`; the eight periods in `packages/contract`. The
  facts and the inventory sit behind their own entry point,
  `@app/i18n/facts`, which imports `@app/contract`, so the member app's
  bundle does not carry them. The map from database columns to the
  inventory is in `apps/api/test/support/stored-data.ts`.
- Server (`apps/api`): imports the moved periods; the table-and-column
  test; the operator command that tells members about a change. No route
  changes, so nothing released on mobile could be affected; none is.
- Web (`apps/site`): the two pages, the landing page's links, their tests.
- Both surfaces (`apps/member`): links on the sign-in and account screens.
  On Android and iOS they open in the device's browser.
- `deploy/`: the settings, the build check, the journey's version check.

### 13. Outline and wording of the privacy notice

From the privacy review, as the starting point for drafting. Words in
braces come from the inventory, the periods, the deployment facts or the
build settings; "[confirm]" marks a fact that must be confirmed first.

Sections, in order: title, version and date; **In short** (who runs it; only
an email address is asked for; a United States company delivers the emails;
deletion is in the app; where to write); 1 who is responsible; 2 what we
keep, why and for how long, from the inventory, then what is not kept (name,
phone number, date of birth, location, device identifiers, the internet
address itself, passwords); 3 if you are not a member; 4 where it is kept
and which companies are involved (the host, a United States company with
the database and server in Bangalore; the email service; the domain and DNS
company, which does not carry the connection and holds no member data; the
code host, to which no member data goes; the contact mailbox's provider;
and that your own email provider can read what we send you); 5 who can see
it; 6 no tracking, one cookie; 7 when you delete your account; 8 your
choices; 9 complaints; 10 age (18 or over, declared by ticking a box,
no documents checked, an account found to be a younger person's is deleted);
11 if something goes wrong (we tell you by email without delay, with what
happened and what we are doing); 12 changes to this notice, with the change
log; 13 what you are shown when you join.

Wording for the hard paragraphs:

- **Who is responsible.** "{productName} is a small pilot run by one person,
  {responsibleName}, in {responsibleCity}, India. There is no company behind
  it yet. Where this notice says 'we', it means {responsibleName}, who
  decides what is kept and why and is answerable to you for it. To ask a
  question, use any of your choices below or complain, write to
  {contactAddress}. We reply within {replyDays} working days. If a company
  is set up to run {productName}, we will tell you by email before it takes
  over."
- **The email service.** "Our emails are delivered by {emailCompany}, a
  company in {emailCountry}. Each time we email you, it receives your email
  address and the text of the email, which includes your code. It keeps both
  for up to {emailDays} days in {emailCountry}, and uses other companies
  there to run its service. We cannot shorten that period or delete one
  person's emails ourselves; we can ask it to. Under its terms it may use
  your details only to deliver our emails [confirm]. We have switched
  tracking off: nothing tells it or us whether you opened an email. If an
  email to you cannot be delivered or is marked as spam, it keeps your
  address on a do-not-send list until we remove it. If we move to another
  email service, we will change this notice and tell you first."
- **The closed-account record.** The delete screen's paragraphs on what is
  kept and why, rendered unchanged, then: "Only {responsibleName} can read
  this record, and only by looking in the database directly. We do not use
  it to contact you or to recognise you if you join again. When a lawyer has
  told us whether the rule applies, we will look at this period again and
  change this notice if it changes." Then one sentence on what else remains
  with no link to you: a note that an account was deleted, the used
  invitation and the day's counts.
- **Backups.** "Our hosting company copies the whole database every day so
  that we can recover from a failure. Each copy is overwritten within about
  a week. So anything we delete, including your account, stays in those
  copies for about a week longer. We use a copy only to restore the whole
  database, never to look someone up. If we restore one, we delete again
  whatever had been deleted since, before the service reopens. If we cannot
  be sure we have, we will tell every member."
- **People who are not members.** "We may hold something about you for a
  short time even if you are not a member. Whenever anyone types an email
  address into the sign-in page, we count it, so that nobody can flood an
  address with codes or guess a code by trying again and again. We do not
  store the address for this. We store a coded form of it, and of the
  internet address the request came from, made with a key that changes every
  day. The coded form cannot be turned back into the address, but someone
  with our key could check a guess against it, so we treat it as personal
  data and delete it within {limitHours} hours. We send nothing to an
  address that has no account and no invitation. If you start to join with
  an invitation and do not finish, we hold your email address and the boxes
  you ticked for up to {codeHours} hours, and our email service keeps the
  email we sent you for up to {emailDays} days. If you write to
  {contactAddress}, we keep your message for up to {threadDays} days after
  the matter is closed."
- **Who can see it.** "One person can see your details: {responsibleName}.
  Nobody else works on {productName}. {responsibleName} does not look at
  members' details as a matter of course, but can when it is needed to run
  the service or answer you. That means your email address and account
  records in our database, and, in our email service's own records, a list
  of the emails we sent in the last {emailDays} days, with the address each
  went to and its text. That list shows who was sent a code and when, so it
  works as a list of members and of when each asked to sign in. We open it
  only to fix a delivery problem. It is protected by a second sign-in step
  and nobody else has access. We do not sell or share your details. We give
  them to a court or an authority only when a lawful order makes us."
- **Complaints.** "If you are unhappy with how we handled your details,
  write to {contactAddress} and say it is a complaint. {responsibleName}
  handles complaints, replies within {replyDays} working days and gives you
  a full answer within {complaintDays} days. India's data protection law
  expects you to complain to us first. If that does not settle it, the law
  gives you the right to complain to the Data Protection Board of India, a
  government body. When this version was written the Board had been created
  in law, but we could not confirm that it had started taking complaints.
  When it does, we will add how to reach it here. Nothing in this notice or
  in our terms limits your right to go to a court or another authority."
- **Your choices.** A copy: write to us. A wrong or changed address: we
  delete the account and send a new invitation. Delete: the Your account
  page, or write to us. Withdraw agreement: the same as deleting, since the
  account cannot work without the address. Name someone to act for you if
  you die or cannot act: write to us with their name and email address,
  which we then keep with your message. Write from your account's address;
  we never ask for identity documents.

## Risks / Trade-offs

- [Text drafted without a lawyer] → Reviewed by three personas; says only
  what the service does; the no-claims rule and its test; the founder reads
  and approves it; the pilot's boundary sets when a lawyer must read it.
- [The founder is personally answerable, without limit] → The plain promise
  section, no home address, the boundary, and an hour with a lawyer booked
  before 30 April 2027 whatever happens.
- [The notice goes out of date] → The inventory and its tests, the
  fingerprint, and the rule that a change storing something new changes the
  notice.
- [Rules arriving in May 2027 lengthen or shorten periods the notice
  states] → The notice says so in advance; a dated item in `CLAUDE.md`.
- [Long documents nobody reads] → Word caps, "In short", and the short
  notice at sign-up carrying the essentials.
- [A vendor changes what it keeps] → Each fact carries the date it was
  checked; facts and the Board's status are re-checked at every version.
- [The Pages preview publishes drafts] → Placeholders and a draft banner in
  every build but production.

## Migration Plan

Publish the pages, save the copies, deploy (the versions come from the
build since task 6.1), have the founder delete and re-create their trial
account, then invite. Rollback is to stop inviting and revoke open
invitations; removing the document settings no longer switches sign-up off.

## Open Questions

For a qualified lawyer, none of which blocks building. In the order a
one-hour review should take them:

1. The founder's personal position: operating as an individual, the vendor
   contracts, and which change makes a company necessary.
2. Whether any rule in force requires a published postal address, and
   whether the 2011 data rules or CERT-In's directions reach an individual
   running a free pilot.
3. Whether the service is an intermediary before anything can be posted;
   the 180-day record; the one-year log rule.
4. The terms: the promise section, change by notice, the handover clause,
   and whether notice alone moves members' data to a company.
5. The lawful footing for data the consent box does not cover, and how long
   evidence of agreement may be kept after withdrawal.
6. Whether the short notice on screen or the linked page is "the notice",
   and whether members must be notified again in May 2027.
7. Email processed in the United States, and the email service's
   do-not-send list against the duty to erase.
8. How naming someone to act must work.
9. The commencement dates, read in the Gazette.
10. The questions already listed in the other two changes' designs.

## Review

The legal-counsel, privacy-specialist and compliance-officer personas
reviewed the first written plan on 2026-11-29, and this text is the
revision. It was the first compliance review of anything in the project.
None found a reason to drop the change or anything in force on the pilot
date that is unmet in a way that should stop it. The revision itself has not
been re-read by a persona. None of this is legal advice.

| Persona | What it raised | Decision |
|---|---|---|
| legal-counsel | "The pilot" had no boundary, so "a lawyer before going beyond the pilot" had no trigger. | Decision 1. |
| legal-counsel | The terms did not say who the agreement is with; a holding name is not a person. | Decision 7 and the spec. |
| legal-counsel | Nothing let the founder hand the service to a future company without asking each member again. | Decision 10; a lawyer confirms notice is enough for the data. |
| legal-counsel | "Told by email before it takes effect" had no period, no choice for the member and no limit on what can be changed that way. | Decision 8. |
| legal-counsel | Nothing stopped the drafter writing claims about the law, the likeliest thing to slip into text drafted this way. | Decision 9, with a test. |
| legal-counsel | The retention promises may be overtaken in 2027; the rule that "may apply" should not lead the reasons for the closed record, since on its reading it does not bind today. | Decision 9. The delete screen's paragraph is reordered. |
| legal-counsel | The terms needed a plain statement of what is not promised, and several small things: free, invitations personal, under-18 accounts closed, the end of the pilot, feedback, the temporary name. Consumer law's unfair-terms rules do not, on its reading, reach a free service. | Decision 10. |
| legal-counsel | The notice missed disclosure under a lawful order, a truthful complaints sentence, and a named person for complaints with a time. | Decisions 7 and 9. |
| legal-counsel | The landing page says "a verified community" and nobody is verified. | A task rewords it; the terms say nobody is checked in the pilot. |
| legal-counsel | A past version cannot be reproduced from the repository, since the name and addresses are settings. | Decision 5. |
| legal-counsel | The public repository: `CLAUDE.md` states that the codename has "a known trademark conflict", which is a written admission; the Pages preview shows the codename; the pilot name in the catalogue links the two names; a lawyer's advice should be kept out of the repository. | **Founder to decide**, items 4 and 7 below. |
| legal-counsel | A lawyer before the first invitees is not needed inside the boundary, with the no-claims rule and no home address; book the hour before 30 April 2027 regardless. Checks for the holding name: the Indian trade mark registry in classes 45, 9, 42 and 38, app stores, domains, the company-name register, and what the word means in Indian languages. | Decision 1; **founder to confirm**, item 2. The name checks go into the founder's checklist. |
| legal-counsel | Vendor terms, read that day: none restricts use to businesses. The host may store data in other regions unless agreed in writing; the email service treats usage data as its own; GitHub Pages may not host an online service, and a 15-minute uptime check on GitHub's runners is a grey area. | Decision 9's wording rules. The uptime point is passed to `deploy-invite-only-pilot`. |
| privacy-specialist | "Numbers come from constants" could not be done: eight periods live inside the API and five are deployment facts with no constant. | Decision 3. |
| privacy-specialist | Nothing said how the notice changes, and there was no way to email members. | Decision 8. |
| privacy-specialist | The test that "each stored item appears" would be a word search. | Decision 3: the inventory and the table-and-column test. |
| privacy-specialist | The spec promised things the service does not do (correcting an address) and left out things it does: an email sent to someone who starts sign-up and never joins; people who write to the contact mailbox; the unlinked leftovers after deletion; the email service's do-not-send list; who can see data; what a breach means for members. | The spec and decision 11. A runbook step clears the do-not-send entry on deletion. |
| privacy-specialist | Nothing enforced "the same words" as the delete screen. | Decision 2. |
| privacy-specialist | Five minutes and the required content conflict. | Decision 6: word caps and "In short". |
| privacy-specialist | The founder's details as build settings: fail the production build when missing, placeholders elsewhere, no fingerprint of a name in the repository, and the Pages preview would publish the drafts. | Decisions 4 and 6. |
| privacy-specialist | No gate on facts still marked "to confirm". | Decision 3. |
| privacy-specialist | One sentence could be added to the short notice at sign-up saying that a United States company delivers the emails and keeps each for 30 days, the fact an invitee would least expect. | **Founder to decide**, item 5 below. |
| privacy-specialist | Links to the documents are needed on the account screen, the sign-in screen and the landing page. | Decision 6. This adds member app work the proposal had not expected. |
| privacy-specialist | Keep one version for the notice, short notice and consent sentence, with a change log; give the age declaration its own. A vendor or period change needs a new notice, not fresh consent. | Decisions 4 and 8; a lawyer confirms the second. |
| privacy-specialist | Owed by May 2027: Indian-language versions, the complaint route in the notice, a fresh notice to earlier members, the one-year log rule. | A dated item in `CLAUDE.md`, as a task. |
| compliance-officer | An obligations map: the data protection Act's duties are not yet in force; consumer rules do not reach a free service; the intermediary rules probably do not apply until members can post; whether the 2011 data rules and CERT-In's directions reach an individual is unclear; accessibility law probably does not bind an individual, and the specs already commit to the working standard. | Recorded. The unclear ones are in Open Questions. |
| compliance-officer | The notice would promise rights with no procedure behind them. | Decision 11. |
| compliance-officer | The plan did not preserve what was published or tie the founder's approval to the exact text. | Decision 5. |
| compliance-officer | Nobody was named for complaints and no time was fixed; if the 2011 rules apply, both are required now. | Decision 7. |
| compliance-officer | No request log, no breach log, and the breach steps named nobody to notify. Reporting to CERT-In within six hours costs nothing and avoids resting on the unclear question. | Decision 11; passed to `deploy-invite-only-pilot`'s runbook task. |
| compliance-officer | "Plain language", "before it takes effect" and "nobody is invited on a draft" could not be checked as written. | Word caps, 14 days, and the `draft` label. |
| compliance-officer | Log retention was decided without a compliance view. | **Founder to decide**, item 6 below, with both positions. |
| compliance-officer | Three checklists: before the first invitee, before going beyond the pilot, before any app-store release. | The first is met by the tasks of the three changes once the items above are added. The other two are carried to `CLAUDE.md`'s "owed" list as a task. |

Log retention, where two reviews disagree. This belongs to
`deploy-invite-only-pilot` and is set out here because it surfaced here.

- **As decided (privacy and security personas):** API logs for 30 days, no
  access log, no network address in any log. For a membership that is itself
  sensitive, data that does not exist cannot leak or be demanded.
- **The compliance persona:** agrees on what is logged and disagrees on the
  period. The API's lines hold no personal data, so 30 days buys no privacy.
  Keeping them and the server's own journal for 180 days costs nothing and
  matches the period in CERT-In's directions, if those apply. It does not
  ask for network addresses during the pilot, and warns that logging none is
  unlikely to survive May 2027 or a wider opening.
- **The trade-off:** 180 days removes the retention-period question at no
  privacy cost, and leaves open whether logs without addresses satisfy
  anyone. Adding addresses would create the most sensitive record the
  service holds, and is a decision for before going beyond the pilot.

Raised by the developer who built task group 2 (the facts as data), with
what was decided:

- **"Within 24 hours" can be about 30.** Pending codes and limit counts are
  removed by a purge that runs every six hours and whenever a code is
  asked for, so on a quiet day a row can live up to six hours past its 24.
  The sign-up screen already says "for up to a day". Decision: the notice
  says "about a day" for these two and does not state the hours; whether
  the purge should run hourly instead is put to the privacy persona with
  the text.
- **The email company's 30 days is written twice on purpose**: as a fact
  with its source and date, and as the constant the delete screen uses. A
  test holds them equal.
- **The host is "a United States company"** on the strength of this
  design's decision 13, not of a page anyone recorded. Kept as confirmed,
  with that as its source; the founder's saved copy of the host's terms
  (deployment task 1.9) will show it.
- **Four facts belong to no founder's task**: the country of the DNS
  company, of the code host and of the certificate authority, and that
  certificate logs are permanent. They stay marked "to confirm" under task
  1.4 here, and matter only if the text states them.
- **The host's own record of network addresses** connecting to the server
  was added to the inventory, period unknown until the host answers.
- **Not made into entries, because it would have been guessing:** the
  founder's private lists of requests and incidents, the session secret in
  device storage on Android and iOS, the server's swap and deploy log, the
  code host's retention of images and logs, and the emails in a member's
  own mailbox. The text's drafter and the privacy persona decide which the
  notice must mention.
- **The reply time can be set longer than the 30-day full answer**, since
  nothing ties the two. A build check is added with the pages (task 4.1).
- **Nothing yet stops publishing while a fact is unconfirmed.** The helper
  that lists them exists; the production build is wired to it in task 4.1.

Decided by the founder on 2026-11-30. Asked whether to build this plan with
the recommended answer to each of the seven decisions, the founder chose
"yes, as recommended", which approves the plan and settles each as follows.

1. **What is published about the founder:** the full legal name and city,
   the contact mailbox, and no home address. The name and city are supplied
   as build settings and are never written in the repository.
2. **A lawyer before the first invitees:** not needed inside the boundary of
   decision 1; an hour is booked before 30 April 2027.
3. **Courts:** the terms say only that Indian law applies.
4. **The pilot's name is a build setting**, so that the public repository
   never holds it beside the codename. Built in `deploy-invite-only-pilot`.
5. **One more sentence in the short notice at sign-up**, saying that a
   United States company delivers the emails and keeps each for 30 days.
6. **API and server logs are kept 180 days**, not 30. Changed in
   `deploy-invite-only-pilot` before the server exists.
7. **`CLAUDE.md` is reworded:** it says only that the name is a codename and
   not the product's name.

### The drafted text: reviews of task 3.6

The legal-counsel, privacy-specialist and compliance-officer personas each
read the first draft of both documents on 2026-11-30, as rendered and in
the catalogue, against the specs, the code, the facts and the runbook. All
three said the text can go to the founder for approval once their fixes
are made; none found anything in force on the pilot date that is unmet in
a way that should stop it. They ran nothing. Vendor and legal facts were
read through search summaries that day, not in the Gazette or on the
vendors' own pages. None of this is legal advice.

Where they disagreed, and what the founder decided on 2026-11-30:

- **Length.** The draft was about 2,700 words against a limit of 1,300. All
  three said not to cut to 1,300 and to keep one page. Legal: a core of 900
  words, a divider, then the detail, about 2,500 in all, and drop only the
  repeated sign-up notice. Compliance: one piece of about 2,300, dropping
  the paragraph on the domain company and the code host and trimming
  technical detail. Privacy: a main part of about 1,500 and "the full
  list" below it, nothing deleted, only moved. **Decided: two parts on one
  page, a main part of at most 1,500 words, nothing cut except the sign-up
  notice repeated in full; the consent sentence and the age declaration
  stay word for word.** The spec is changed to say so.
- **The summary.** Compliance asked for at most 60 words; privacy listed
  eight lines without which the summary misleads on its own. Decided here,
  not by the founder: privacy's eight lines, tested to hold what
  compliance listed, with a limit of 130 words. With every fix in, the
  summary measured 158 words and the terms 971 against 900; on 2026-11-30
  the founder chose to raise the limits to 160 and 1,000 rather than cut.
- **How long the founder's request list keeps a deleted member's address.**
  Privacy: 14 days, then struck out. Compliance: 90 days. **Decided: 14
  days; the dated line without the address is kept 180 days.**
- **Naming someone to act.** Both gave wording that keeps the message
  indefinitely; compliance offered leaving it out until the Act asks for
  it. **Decided: not offered during the pilot.**

| Persona | What it raised | Decision |
|---|---|---|
| legal, compliance, privacy | The complaints paragraph says what a law "gives you" before that part of the law has started. | Legal's wording: the Act exists, parts do not apply yet, no lawyer has confirmed which apply, "as we read it" it asks for a complaint to us first and then to the Board. The 30 days run "from receiving it". |
| legal, privacy | "Under its terms it may use your details only to deliver our emails" is not what the email company's terms say: they let it keep and use its own usage records. | Replaced: we give it the details for one purpose; its terms also let it keep and use its own records to keep its service safe and working and to run its business. The fact behind it stops being yes or no, and still waits for the founder to read the terms. |
| legal, privacy | Absolutes the notice itself contradicts: "we do not sell or share", "nobody else works on it", "nobody else has access", "only … can read this record". | Each reworded: sold to nobody, given to nobody but the named companies, a court or authority when the law makes us, and a lawyer or court in a dispute with the member; no other person works on it, and an AI coding tool that is given nothing about members helps build it; the founder is the only user of the email account; staff of the named companies can reach what their company holds. |
| compliance, privacy | "We open it only to fix a delivery problem" is contradicted by the runbook's weekly look at the email service. | Reworded to say the weekly check of settings and the do-not-send list, and that the list of sent emails is opened only for a delivery problem or a member's request. |
| legal, privacy | The domain company "holds nothing about members", but it keeps a record of each name lookup for 31 days. | Legal's wording, which says so, with no country, so that no new fact gates publication. |
| legal, privacy | "This is everything that holds something about you" is not true. | "These are the records that hold something about you"; the founder knows each invited person and messages outside the service are not covered; a sentence on the server's working memory. |
| privacy, compliance | The founder's request list holds addresses, has no period, and is in neither the inventory nor the notice. | Added to both, with the founder's 14 days. |
| privacy | Counts of sign-in attempts are listed as kept "with no link to you" while the notice calls them personal data. | Moved to "kept for its usual time"; the other outcome reads "no longer tied to an account". |
| privacy | "We send nothing to an address that has no account and no invitation" is wrong: whoever holds an invitation can type any address. | Reworded, and the paragraph on unfinished sign-ups covers an address typed by mistake. |
| privacy | "About a day" for codes and counts disagrees with the sign-in spec, the sign-up notice and the runbook, which all say 24 hours; rows can live about 30. | The code is changed so that no such row is older than 24 hours, and every text says "within a day". |
| privacy | The internet address: "our own records do not hold it" is too broad; the server log sentence reads like signing in; an email carries technical details. | Reworded as the privacy persona wrote it. The server log's reasons gain "to keep the server safe" and "because a rule may apply". |
| privacy | The host's console, in which the founder types a member's address to act on an account, is in neither the inventory nor the notice. | Added to both, its recording "to be confirmed" by the host's written answer. |
| privacy | "Essential messages", which the consent sentence names, is never defined. | Defined in the notice: codes, notice of a change, of the pilot ending or a company taking over, and of something having gone wrong; nothing else. |
| compliance, privacy | The notice promises 14 days before any change, which a spelling correction breaks; no time is given for acting on a request; "write from your account's address" fails when the address is lost. | The terms' sentence on corrections is added to the notice; "we do what you ask, or tell you why we cannot, within 30 days"; write from the address the request is about, or from another and be checked another way; a person who is not a member can ask the same way. |
| compliance | The breach sentence should say what a member is told. No rule in force sets a time, and a number would be a self-made duty. | Reworded: what happened, what it may mean, what we are doing, what the member can do. No number. |
| privacy | The sign-up notice does not say who runs the service or what the email company receives. | It opens with who runs it and says the company receives the address. The pinned wording's version is raised. |
| privacy | Unconfirmed sentences read as plain fact in a draft; four facts gate publication without being needed; two host periods could block it for good if the host gives no number; three facts were marked confirmed from the checklist, not from real accounts. | A draft marks each unconfirmed sentence; the unneeded gates go with their sentences; "the hosting company does not say how long" is an allowed answer; the three become "to confirm" at the founder's provisioning. |
| legal | The terms never say how the agreement is made, when it ends, or that keeping an account after a change means accepting it; the founder cannot end one membership; living in India is a condition nobody declares. | All added in legal's wording, including ending a membership at once for a serious breach and otherwise with 14 days' notice. The runbook gets the step. |
| legal, privacy | The handover clause puts "members' data" in terms that say they hold no consent, and "delete your account first" implies nothing passes, when the 180-day record does. | The terms say the company takes the founder's place on the same terms and point to the notice; the notice says what the company then holds, that it may use it only as the notice says, and that the record of a deleted account passes for the rest of its 180 days. Legal and privacy both add: with ten members, ask each to agree again. Decision 1's boundary gains "run by the founder as an individual", so a handover brings in the lawyer. |
| legal | The terms and the notice disagree on an under-18 account ("close and treat as deleted" against "delete") and the notice says nothing of the pilot ending, to which the terms point. | Made the same in both. |
| legal | The promise section, fixed word for word in decision 10, should also say "We are also not responsible for what another member does." | Added, and listed for the founder to see when approving. |
| legal, privacy | Smaller wording in the terms: feedback, "we do not check who members are", "asks for your agreement separately", a sentence that nothing stops a member going to a court. | Reworded as written; feedback is not published or attributed without asking. |
| legal, privacy | The name is temporary and the consent sentence names the product, not the person. | Both documents say the name is temporary, that a change is told by email and changes nothing else. A rename gets a new version and new saved copies. |
| legal | "Indian rules on how long records must be kept are changing" is a flat statement of law. | "New Indian rules … are expected, and no lawyer has yet told us what they will ask of us." |
| legal | The landing page says the product "is a community" when nothing can be posted, and "voluntary exit" with no object can be misread. | "Is being built as a community for people who took early retirement or a voluntary exit from an employer". |
| legal, compliance | "We will tell you by email" is promised in about eight cases; the planned command covers only a change of document, and nothing shows a notice was sent. | Task 5.1 is widened to a message of each kind, a line recording each run with counts and no address, and a retry that does not write twice to anyone. |
| compliance | Procedures missing behind promises: a postal address on request, a lost address, a complaint with its deadline, an under-18 account, a lawful order, ending the pilot, ending one membership, counting members against the limit of ten. | Added to task 5.3. The working deadline for a complaint is 28 days, since "one month" can be that short. |
| compliance | Evidence: the fingerprint changes when a draft is relabelled, so an approval could name the wrong one; the saved copies carry no independent date; nothing proves 14 days' notice was given. | The order is fixed in the tasks (relabel, store the fingerprint, the founder reads that build, approves, deploys); a hash of each saved copy is recorded with the approval; a version that changes something must take effect at least 14 days after it is published, by test; the page says when an approved version takes effect. |
| compliance | Two runbook sentences state 180 days as a floor, which a flood of log lines can break. | Corrected with task 5.3. "Kept for up to 180 days" in the notice is right. |
| compliance | Three tested limits in place of one, and no sentence over 35 words. | Limits as decided above; the sentence length is tested where the decided wording allows, and reported where it does not. |
| legal | The founder should check, on the ministry's site or the Gazette, whether the Act's dates were brought forward: a February 2026 article reported a proposal. | A founder's task, before the first invitee. |
| legal | The public preview on GitHub Pages still shows the codename as a product's name. | Recorded for the founder; not changed. The preview is not indexable and says it is a preview. |
| legal | Additions to the founder's check of the pilot's name: two more classes, unregistered use by career or alumni services, nothing suggesting government or an employer, and that the name shows on a lock screen. | Added to task 1.3. |

Added to the questions for a lawyer, from these reviews: a money cap in the
terms; whether the founder stays liable after a handover; whether the
180-day record may be kept for someone found to be under 18; where the
founder can be sued with no court named; what counts as a lawful order;
consent given to a product's name; whether the notice may describe the
Act's complaint route before it starts; how long the request list and the
proof of a notice may be kept; whether logs in one copy that a flood can
push out meet the 180-day direction, if it applies.

Raised by the developer who applied these fixes, with what was decided:

- **The complaint to an outside body** (the Act and the Board) sits in the
  full list; the main part keeps the complaint to us, its 30 days, the
  sentence that nothing limits going to a court, and a pointer.
- **The terms' handover sentence ends "what happens to what we keep about
  you"** rather than legal's "your details", so that only "Your data"
  speaks of data and the test needs no exception.
- **A draft marks each unconfirmed sentence "[to be confirmed]"**, and each
  block lists the facts it waits for.
- **Unused codes and limit counts are deleted once 12 hours old**, two
  turns of the six-hourly purge, so none is kept a day unless purges fail
  for six hours on end. A count is only read for one hour and a code works
  for ten minutes, so nothing that works is deleted; the API refuses to
  start with numbers under which it would be.
- **Nine decided sentences of the notice are over 35 words**, the longest
  56, mostly lists rendered from the inventory. They are pinned by a test.
- **The member app no longer carries the documents' text**: its first-load
  script went from 429,231 to 425,437 bytes compressed, and a build check
  refuses an export holding any sentence of either document.
- **The notice relies on 34 facts, 13 still to confirm**, all by the founder
  in the deployment's account tasks.

The security-engineer persona reviewed the deploy and workflow changes of
that round on 2026-11-30 (the founder's name and city as build settings),
reading them and running the secret scan. Nothing blocks a first deploy or
inviting people: the two values travel exactly as the pilot's name does,
reach no log, command line, other job, the API or the server's diagnose
output, and the rule for a name admits nothing that could be injected.

| Persona | What it raised | Decision |
|---|---|---|
| security-engineer | A failed build prints its whole log, and a name with an apostrophe or a non-ASCII letter may appear there in an escaped spelling GitHub does not mask. | The checklist tells the founder to read a failed build's log before sharing it. |
| security-engineer | CI only ever builds with a plain ASCII name, so a real name such as one with an apostrophe or a diacritic is checked only by a guess at how the bundler writes it; a wrong guess would stop the founder's first deploy. | A test with such a name against a real export, in the next round. |
| security-engineer | The check that the export holds the name proves little for a very short name. | The stronger form the container test already uses, in the next round. |
| security-engineer | The image build may attach provenance records that carry build arguments to the registry. The packages are private. | Switched off in the next round. |
| security-engineer | The pages that will show the documents must render the name as text, never as HTML. | A condition of task 4.1, reviewed with it. |

Raised by the developer who built task group 4 (the pages and links), with
what was decided:

- **A deployment's build refused drafts, so the first deploy could not
  happen with draft documents**, as the deployment's task 5.5 plans, until
  every fact was confirmed and the founder had approved the texts; some
  facts wait on the host's written answer. **Decided by the founder on
  2026-12-01: a deployment may show the documents as drafts, with the
  draft statement and no version in force, so that the founder can deploy
  and try the service at once. The gate moves to invitations:** while any
  document is a draft or a fact it uses is unconfirmed, the invitation
  command creates an invitation only after the operator confirms it is for
  the founder alone. A deployment whose versions are not drafts must pass
  every check of the published documents, as built.
- **The reply time is compared with the 30 days for a full answer** by
  turning working days into days (seven for every five), so at most 21
  working days. Kept.
- **CI's images are built for "checks"**, a purpose allowed only for a
  `.localhost` domain and never passed by the deploy workflow, and show the
  made-up details CI is given rather than placeholders, so that the name
  can be checked on the pages. The spec's preview scenario is reworded.
- **A real export with an accented name** showed that the bundler writes it
  in an escaped form the check did not expect; the founder's first deploy
  would have stopped. Fixed and tested in CI.
- **The privacy page's blocking time** is under the budget's 200 ms by
  median, with single runs above it. Watched.

Raised by the developer who built task group 5 (2026-12-01), each kept:

- **A mix of draft and approved versions is shown as all drafts**, since
  the two documents point to each other and sign-up records all three
  versions together. Unit-tested only.
- **The site's setting `SITE_DOCUMENTS=published` is renamed `deployment`.**
- **The invitation gate also counts the catalogue's own draft**, not only
  the configured versions. It makes one invitation at a time, asks for
  `FOUNDER` on a terminal and otherwise needs `--founder-only`.
- **Two notices need typed text:** a breach (what happened, what is being
  done) and a takeover (the company's postal address, which the terms
  promise). Both are read from standard input, never the command line,
  held to 20–400 characters (an address 10–200) of letters, digits and
  plain punctuation, with no `@` or web address, and never repeated in a
  refusal. The operator types `SEND` after a dry run in the container whose
  output is kept nowhere.
- **Each run leaves one record line** in the journal, under the tag
  `pilot-notices`, kept as long as the API's lines; it holds no address,
  name, company or breach text.
- **Retry state is a new table, `member_notice`**, kept while the account
  exists and deleted with it, mapped to the inventory item `account`. A
  separate 90-day period would have taken the notice over its 3,700-word
  limit. The privacy notice draft is now `draft-4`.
- **The new `notifier` container receives `api.env`**, and so holds the
  session signing key it never reads. Sent to the security review.
- **A send that timed out is re-sent only on request**, with the email
  service's `Idempotency-Key`; that the service honours it is from the
  developer's knowledge, not tested against it.
- **The daily allowance `EMAIL_DAILY_ALLOWANCE` defaults to 100**, the email
  company's free plan, and is not a deployment setting.
- **A breach notice goes to every member**; telling only some is not built.

Security review of task group 5 (commit ce397ad, 2026-12-01): nothing
blocks a deploy. No option or typed line reaches a shell, a compose
argument, SQL, an email header or the journal; the TTY path keeps the code
off the journal; the founder-only gate is not bypassed by the wrapper; no
member can see another's address; giving `notifier` `api.env` is accepted
for the pilot, since the loader needs the signing key and root can read both
anyway (a notice-only loader could split the file later). Resend's
documentation, read by the reviewer, confirms the `Idempotency-Key` header,
its 24-hour window and its 409 answers. Raised and being fixed before the
first real notice:

- **Low: a 409 or 5xx answer counted as refused**, so a later run could send
  an email that had in fact gone. To be treated as "not known whether it
  arrived".
- **Low: any change of wording or settings between runs makes a new
  notice** that goes to everyone again. The dry run and the wrapper are to
  say so and ask for a separate confirmation.
- **Comment:** the dry-run container holds the database address; the
  comments saying it holds no secret are to be corrected.

Accepted as they are: a pasted multi-line answer at the breach prompts (it
fails safe and the dry run shows the text), a new name or company in root's
shell history on the server (meant to become public), and a run that stops
at the email service's rate limit (the next run reaches the rest). Passed to
the privacy and compliance reviews of group 6: the `member_notice` table and
the email service keeping each notice's text, and what a breach notice must
say and when.

Raised by the developer who wrote task 5.3 (2026-12-01). The periods in
the contract and the documents agree everywhere; the runbook was corrected
where it disagreed with them (mailbox threads now deleted at the weekly look
once closed 83 days; the request-list rule of 14 and 180 days; a suspended
member told as soon as possible and why; requests from another address or
from non-members; the counts are personal data). Open:

- **The incident list is kept 180 days**, as the notice says, not "as a
  lawyer says"; keeping it longer means changing the notice first.
- **The notice keeps a deleted member's address in the request list only
  for deletions made "for you"**; a restore also needs it for accounts the
  founder closes (end of membership, under 18, end of the pilot, a
  suspension). The runbook keeps it and marks the gap.
- **The runbook tells members of a breach "unless the lawyer says
  otherwise"**; the notice promises "without delay" with no exception.
- **Which kind of version a rename is**, and with how much notice, is not
  decided.
- **Whether the founder's own account counts towards the ten** is not
  decided; the runbook counts it.
- **Ending the pilot needs a command that deletes every account**; none
  exists. Members are counted meanwhile with a dry run of `members:notify`.
  Nor is there a command to export one person's data.
- **A changed document's page says "takes effect on…" until it is built
  again**, so the runbook deploys again on the day it takes effect.
- **The founder decides, before the first invitee,** which postal address is
  given for a formal notice and where the saved copies of each version live.

Decided by the founder on 2026-12-01, on the points the runbook raised:

- **The incident list is kept 180 days**, as the notice says; keeping it
  longer means changing the notice first.
- **The notice is widened**: the address stays 14 days in the request list
  (the line 180) also for accounts the founder closes or suspends (end of a
  membership, under 18, the pilot ending, a suspension), so that a restore
  can apply them again. Built as `draft-5`: one sentence of the full list
  changed; the whole notice, with a build's details, is now exactly at its
  3,700-word limit, so the next addition needs a cut elsewhere.
- **Members are told of a breach without delay, with no lawyer exception**;
  the runbook's exception is removed. The lawyer may advise on wording.
- **The founder's own account does not count towards the ten**: ten members
  besides the founder. Decision 1 and the runbook say so.

Decided by the founder on 2026-12-01, asked afterwards:

- **A rename is an ordinary change**: members are emailed at least 14 days
  before the new name takes effect, sooner only for safety, the law or a
  failed company.
- **A command to count members and open invitations is built**, for the
  limit of ten. Not built for now, by the founder's choice: a command that
  prints one member's data for a copy (the runbook keeps its procedure by
  hand) and one that closes every account when the pilot ends.

Security re-review of the fixes (commit e3a8f53, 2026-12-01): nothing
blocks a deploy. The dry run's exit status cannot be read as success when it
failed, the operator cannot reach `--confirmed`, `--new-wording` reaches the
sender only after AGAIN or when typed, nothing printed names a member or
repeats typed text, and sign-in sees the same error kinds. The notifier
re-checks a rewording itself, so the wrapper's reading is only advisory.
Two lows: a failed dry run exited without a word (a message added), and
going back to finish an older wording after a newer one was sent does not
warn (the runbook says never to). The containers were not run by the
reviewer; the developer ran the arrangement test, 85 of 85.

Raised by the developer who built task 6.1 (2026-12-01):

- **The versions are no longer settings.** The web image build takes them
  from the catalogue it renders the pages from, so the founder types none;
  a value given under the old names must equal the text's, or the build
  stops before any image exists. The page addresses still come from the
  domain.
- **A draft page names its version only in a `<meta>` element** nobody is
  shown, so the check works while drafts are deployed; a published page's
  visible version line is checked as well.
- **The export refuses a notice that does not name the configured email
  sender's company.**
- **No server-side check was added**: the pages and the API's settings come
  from one build stage, so nothing under `deploy/server/` changed.
- **A deployment now always serves its documents.** The Migration Plan's
  "rollback is removing the document settings" no longer holds; sign-up is
  held back by invitations, founder-only while anything is a draft, and
  `invite:revoke`. An explicit off switch could be added if wanted.
- **`.github/workflows/ci.yml`, `deploy.yml` and `deploy/web.Dockerfile`
  changed**: sent to the security review.

Security review of task 6.1 (commit 0e1aab0, 2026-12-01): nothing blocks a
deploy. No build input can reach the API's settings file or the pages'
HTML (the written versions come only from the catalogue; a newline-injected
value is refused with nothing printed); a refused value is never repeated;
nothing identifying is newly logged or committed; the server's
`check_settings` is not weakened; and a deployment that always serves its
documents is accepted for the pilot, since sign-up needs an invitation only
root can create. Low: the docs said a GitHub variable left under an old
name is compared, but the workflow no longer reads it; reworded to say it
does nothing and should be deleted. Noted for the privacy and compliance
reviews: while drafts are live, the only control on "nobody is invited on a
draft" is the founder typing `FOUNDER`.

### The final drafts and the member notices: second review of task 3.6

The legal-counsel, privacy-specialist and compliance-officer personas read
terms draft-2, privacy notice draft-5 and, for the first time, the wording
of every `members:notify` email, on 2026-12-01, with the runbook. None of
this is legal advice. None found anything in the two documents that blocks
the founder's approval or a draft deployment; all three found the notice
emails must change before any real notice is sent. Summary of what they
raised, to be built as one new draft (draft-6 of the notice):

- **Notice emails:** a change email must say what is changing (the version's
  change-log line), and every change email must say a member can leave; the
  email-service and retention kinds are folded into `document-change`.
  "Keeping your account means the new version applies" only for the terms.
  A retry on a later day is checked against the first run's day, so
  `--sooner` is never used to get past the check. The date comes from the
  catalogue. Suspended members are told they can write to have the account
  deleted. "Nobody else can see your address" becomes "no other member".
  The breach email's fixed paragraph names everything held, covers loss and
  change as well as sight, says someone may now know the person is a member,
  and promises to write again if more is learned; the takeover email says
  the 180-day record passes too; the restore email drops an absolute.
- **The notice:** the list of essential messages covers messages about a
  member's own account (a suspension, a membership ending) and a rename;
  the account item states it records which notices were sent to show a
  member was told; small corrections (an email "can include a code").
  Room is made by cutting a 32-word paragraph repeated word for word.
- **The runbook:** rules for typed breach and takeover text (what was
  affected, not who is to blame; no person named; "may" where unconfirmed;
  no promises); a fallback when the notice command cannot run; `law` as a
  reason only after a lawyer says so in writing; the CERT-In clock starts
  when a vendor's email arrives; each run's record kept with the version's
  saved copies, outside the 180-day lists; a count of exactly one account
  before the first invitation on approved versions; the delete-all command
  built before the pilot-ending email is sent; members who joined after a
  restored copy written to individually.
- **Facts:** the four facts no founder task covered are confirmed from the
  vendors' own pages (Cloudflare, GitHub and Let's Encrypt are US
  companies; certificate logs are public and append-only), with the
  certificate authority certain only once the founder's CAA records exist.
- **Compliance:** one secondary source reports the Act's duties starting
  on 13 March 2027, not 13 May; unconfirmed, and task 1.5 is now more
  pressing. Telling the Board within 72 hours is added to the dated list.
- **Founder:** keep a lawyer's contact reachable at short notice before the
  first invitee.

Decided by the founder on 2026-12-01, where the reviews disagreed or the
choice was the founder's:

- **A breach notice also goes to former members** whose closed-account
  record is kept, one email each, built into the command (privacy's
  position; legal and compliance thought a runbook step enough).
- **The private request and incident lists live on paper or in a file on
  the founder's own computer that no service copies**, not in a password
  manager, so the notice needs no further company.

Added to the questions for a lawyer: whether an email linking to the change
list gives enough notice and whether a member reached late is bound; what a
breach email may say about a vendor or a person (defamation, admissions);
whether former members and unfinished sign-ups must be told of a breach;
who sends a takeover email and with which company details; whether
individual emails about a member's own account fall within "essential
messages"; when a change may be said to be demanded by law; whether
CERT-In's directions bind an individual; the real start dates; how long
breach records and proof of notices may be kept.

Raised by the developer who built the document text of the second review
(2026-12-01): built as privacy notice draft-6 and terms draft-3 ("the last
two are true"). The essential-messages list keeps "such as a suspension" as
its example rather than also naming a membership ending, which would take
the sentence over 60 words. The request-list sentence is kept as decided:
a line is written when the founder deletes or suspends an account, not when
a member deletes their own in the app, so privacy's shorter wording, which
would promise more, was not used. The four vendor facts are confirmed and
dated; the notice never said certificate logs "stay there for good". The
whole notice is 3,695 words with a build's details.

Raised by the developer who built the notice emails and runbook of the
second review (2026-12-01 and 02), each kept:

- **The email-service and retention kinds are gone**: those changes are a
  `document-change` of the privacy notice, whose email states the change-log
  line and that a member may leave. A document change takes its date from
  the configured version in the catalogue, and refuses a draft, a version
  needing fresh agreement, and a correction (the documents say a correction
  gets no email). A later run counts the notice period from the first run.
- **A breach notice reaches former members** whose closed-account record is
  still kept, one email each in its own words, fixed at the first run; their
  retry state is a new table, `former_member_notice`, deleted with the
  record (180 days), in the inventory as "which notices we emailed you" with
  the purpose "to show you were told of a change". The record is now read
  for this one purpose, ending its "never read back" rule. The notice says
  the record is used only to tell a former member if something goes wrong
  with their details: privacy notice draft-7, at 3,698 words.
- **An invitation made under the founder-only gate leaves one journal line**
  (a count and whether the word or the option was used); the wrapper asks
  the command whether the gate is on before it runs.
- **The runbook** carries the reviews' rules; a deliberate attack seen by
  monitoring goes to the CERT-In step even with no member data touched.
- **For the next review:** "to show you were told of a change" also covers a
  breach notice, which is not a change; the app's delete screen does not
  list "which notices we emailed you" (the notice says it).

Security review of the second review's code (3ce51fb to 867893c,
2026-12-02): nothing blocks a deploy. No injection through the gate answer,
the count or the journal line, which can carry no code, link, label or
address; `closed_account` is read only by the breach notice, and no address
reaches output, a log or an error; nobody gets both the members' and the
former members' email for one notice; the new table holds no address and
goes with the record; `members:count` leaks nothing; `compose.yaml` is
unchanged. Fixed: two comments that still said nothing reads the
closed-account record, and the runbook now reads the invitation line only
as written by root. Built afterwards: `invite:create` refuses, creating nothing, an
invitation that would take the pilot past its limit (counted and created
under one lock, so overlapping runs cannot both pass; no override). Accepted:
root can bypass the wrapper's journal line, and overlapping
`--include-uncertain` runs rely on the email service's idempotency key.
For compliance: a member who deletes their account between a breach
notice's first run and its delivery is not told.

Unresolved, visible until settled:

- Nothing is waiting on a decision. The founder's own tasks (1.2, 1.3, 6.2
  to 6.4) are open, and the questions for a lawyer under Open Questions
  remain open.

### The texts after harden-sign-in: third review of task 3.6

Legal-counsel, privacy-specialist and compliance-officer, 2026-12-16, on
terms draft-3, privacy notice draft-8 and the runbook, against the specs,
the code and the facts. None found a blocker in the texts. The privacy
review confirmed the notice describes `code_failure` truly (a keyed hash of
the address under the daily key of the day the count began, each count 11
hours less a minute, purged at 12 hours, `earlyPurgeProblem` guarding it;
cleared by a correct code or `waits:clear-all`), and that every column is
mapped and inventoried. Decided by Claude under the founder's instruction of
2026-12-02 and 2026-12-16, each point and its outcome:

- **The notice contradicted itself on the closed-account record** (legal,
  privacy): the delete screen gives two reasons, the next paragraph said
  "We use it only to tell you if something goes wrong". Fixed: the delete
  screen adds "We will also use it to email you if something goes wrong with
  your details", and the notice's paragraph now says only that we note which
  of those emails we sent and never use the record to recognise someone who
  joins again. The two reviewers proposed different wordings; the privacy
  one was taken because it puts the use on the screen a member reads before
  deleting.
- **"To show you were told of a change" did not fit a breach notice** (left
  from the second review): now "to show which notices we sent you". The
  delete screen does not list "which notices we emailed you", because at
  the moment of deletion the record holds none (both reviewers).
- **No spec recorded the notice tables** (legal, privacy): added as the
  `member-account` delta of this change.
- These make privacy notice draft-9; the pending profiles text becomes
  draft-10 with the same rewording.
- **Runbook** (compliance, legal): the CERT-In reporting route is found
  before the first deploy, not the first invitee, since section 11.1
  reports an attack on the server even with only the founder's account;
  many waits after wrong codes are a deliberate attack, reported within six
  hours; a member kept waiting is told existing sign-ins work, and one who
  cannot delete because of waits is a deletion request at once; the copy
  and deletion answers list the wait counts and the used invitation; the
  journal list names `waits:clear-all`.
- **Stale code comments** (privacy) corrected; no behaviour changed.
- **Accepted as notes:** "counts of sign-in attempts" also covers codes for
  confirming a deletion (reword at the next substantive version); terms
  draft-3 needs nothing; every draft's new use is absorbed by the first
  approved version, so no member other than the founder may ever agree to a
  draft (already enforced by `invite:create`); CERT-In's rules on clock
  sources and logs kept in India, and whether the 2022 directions and the
  Act reach an individual, are for the lawyer.

Unresolved, visible until settled:

- **The Act's start dates (task 1.5, founder).** In January 2026 the
  ministry proposed shortening the 18-month window; one report reads it as
  making 13 November 2026 the date for everyone. No notification was found,
  but none was ruled out. If it was notified, "Parts of it do not apply
  yet" is false and the Board's 72-hour report and the one-year log rule
  apply now: the notice and runbook section 20.4 change before anyone is
  invited. A hard gate before the first invitee; the founder also re-checks
  the vendors' facts (runbook 23.4) for this first approval.
- Using the closed-account record for a breach email after a member
  withdrew is on the lawyer's list.
