# Tasks

Groups 2 to 5 need no decision from the founder beyond approval of this plan
and can be built at once with placeholder details. Publishing waits for the
founder's details, the confirmed facts and the founder's approval of the
text.

## 1. Decisions and facts

- [x] 1.1 Founder: answer the seven decisions listed at the end of `design.md`, and record each answer there; verify none is left marked as waiting
- [ ] 1.2 Founder: supply the name and city to be published, as build settings of the `production` environment and nowhere else; verify a production build of the site succeeds and a build without them fails
- [ ] 1.3 Founder: check the pilot's name before it is used: the Indian trade mark registry's public search in classes 45, 9, 42 and 38 for the word, similar spellings and sound-alikes; the two app stores; who holds the `.com`, `.in` and `.co.in`; the company-name check; what the word means in Hindi and the main regional languages; verify dated screenshots are kept outside the repository
- [ ] 1.4 Confirm each deployment fact the notice depends on from `deploy-invite-only-pilot`'s record of where data lives (its task 6.5) and the founder's tasks there (the host's written reply on backups, the contact mailbox's provider and region, the database server log's period, the email service's terms on its own use of data); and the four facts no founder's task covers (the country of the DNS company, of the code host and of the certificate authority, and that certificate logs are permanent), changing each confirmed fact's value, source and date; verify no entry the notice uses is still marked "to confirm"

## 2. Facts as data

- [x] 2.1 Move the eight retention and lifetime periods that live inside the API (sessions, account events, invitations, pending codes, limit counts) to `packages/contract`, the API importing them; verify the API's tests pass unchanged and the contract check reports no incompatible change
- [x] 2.2 Add the deployment facts as one data file (value, source, date checked, and a "to confirm" marker) and the typed inventory of every stored item (what, why, period, where, which companies); verify by test that every entry has a source and date, and that a start-up or serving setting that restates a fact (the journal's limit, the email service's days) equals its entry
- [x] 2.3 API: add the test that walks every database table and column and fails unless each is mapped to an inventory item or marked as not personal data, and the test that every email sender other than the development one has a company entry; verify by adding a column in a scratch schema that the first fails, and a sender without an entry that the second fails

## 3. The text

- [ ] 3.1 Reword the passages the reviews changed: the delete screen's reasons with evidence first and the rule that may apply second; the landing page's "a verified community"; and, if the founder decided so, one sentence in the short notice about the email company; verify by component and browser tests, and that the pinned-wording test asks for a new version
- [ ] 3.2 Draft the privacy notice as catalogue sections following decision 13's outline and wording, with the "what we keep" section rendered from the inventory, every period and fact taken from data, and the short notice, the consent sentence, the age declaration and the delete screen's paragraphs rendered from their existing entries; verify by test that no digit is written in a notice entry, that the rendered notice is at most 1,300 words, and that it opens with "In short"
- [ ] 3.3 Draft the terms as catalogue sections with exactly the sections decision 10 lists; verify by test that the section keys are that list, that only the "your data" section mentions data, and that the rendered terms are at most 900 words
- [ ] 3.4 Add each document's version, effective date and change log beside its text, the age declaration's own version, and the fingerprint test over templates, periods and facts that fails with "raise the version"; verify by changing one word, one period and one fact and seeing the message each time, and that changing only the product's name does not trip it
- [ ] 3.5 Add the test that fails on any phrase in decision 9's list in either document; verify by planting each phrase once
- [ ] 3.6 Have the legal-counsel, privacy-specialist and compliance-officer personas review the drafted text against the specs, the code and the deployment facts; record what each raises in `design.md` and resolve or record every point

## 4. The pages and the links

- [ ] 4.1 Web: add `/terms` and `/privacy` to the public site with the shared reading layout, the version, date and change log, a list of sections with links, the responsible person's details from build settings, a production build that fails without them, while a fact the text uses is still marked "to confirm", or when the reply time is set longer than the time for a full answer, and placeholders with a draft statement and no version in every other build; verify with browser tests at desktop and phone size: each section is shown, headings are in order, there is no sideways scrolling at 360 wide, text at 200 percent stays readable, the automated accessibility check reports no violations, keyboard-only use reaches every link, and a non-production build shows the draft statement
- [ ] 4.2 Web: verify by browser test that neither page sets a cookie or contacts another host, that both tell search engines not to index them, that the indexing test still lists only the landing page as public, and that the landing page links to both; extend the accessibility scenario's tests to the two pages
- [ ] 4.3 Web: verify the site's performance budget still passes and report the two pages' weights
- [ ] 4.4 Web: add links to both documents to the member app's sign-in and account screens, opening in a new tab, hidden when no addresses are configured, and tell a person on the sign-up screen what to do if a document will not open; verify with component tests and browser tests at phone size, including that nothing is written to browser storage and that what was typed and ticked is still there on return
- [ ] 4.5 Mobile: verify by component test on Android and iOS that each link on the sign-up, sign-in and account screens opens the address the API served; on-device behaviour is part of the hands-on checks already owed
- [ ] 4.6 Update `apps/site/README.md`, `apps/member/README.md` and `packages/i18n/README.md` for the documents, their versions, the inventory and how to change one; verify the documented commands run as written

## 5. Telling members, and the operator's side

- [ ] 5.1 API: add the operator command that sends every member one message, to them alone, worded from the catalogue, saying which document changes, when, and where to read what changed, through the existing sender, with a count of messages sent and no address printed; verify by test that each member receives exactly one, that suspended members are included, that a delivery failure is reported by count only, and that no address reaches a log line
- [ ] 5.2 Make the invitation command warn and ask for confirmation while a version beginning "draft" is configured; verify by test
- [ ] 5.3 Add to the runbook: changing a document (edit, raise the version, save the copies, deploy, send the notice, wait 14 days); sending a past version from the kept copies; clearing the email service's do-not-send entry when an account is deleted; the steps for each choice the notice offers (a copy, a wrong address, naming someone to act); keeping the private list of requests and of incidents; reporting a breach to CERT-In within six hours of noticing it; re-checking the vendors' facts and the Board's status at each new version; and that no member's details or message are pasted into an AI tool; verify the founder completes "send a past version" from it without help

## 6. Wiring and going live

- [ ] 6.1 Take the document versions and addresses in the deployment's settings from the catalogue, so the API serves the published versions; verify in the one-origin CI journey that the page opened from each sign-up link shows the version the API serves, that a deliberately different configured version fails, and that the configured email sender is the one the notice names
- [ ] 6.2 Founder: read both documents in full on a phone, with the real details in place, and approve the text or say what to change; verify the approval is recorded from the founder's own GitHub account on an issue naming both versions and their fingerprints
- [ ] 6.3 Deploy with the approved versions and addresses, tag the commit, and have the founder save dated copies of both pages as served and of the sign-up screen outside the repository; verify sign-up is available, both links open the published documents on a phone, and the copies exist
- [ ] 6.4 Founder: delete the trial account made on draft versions and create it again on the approved ones; verify the account screen shows the approved versions and today's date
- [ ] 6.5 Update `CLAUDE.md`: the documents and the rule that a change storing something new changes the notice; a dated item, due before 13 May 2027 if the service is still running (send the notice again to existing members, offer an Indian-language option, settle the log and retention rules, check the vendor contracts, confirm the dates in the Gazette); the pilot's boundary and the lawyer's hour before 30 April 2027; and the compliance review's two lists for "beyond the pilot" and "before any app-store release"; verify the text matches what is built

## Workflow follow-up

- Depends on `deploy-invite-only-pilot` for the vendor record (its task 6.5), the one-origin CI journey (its task 4.1) and the deployed service. Groups 2 to 5 here need none of that.
- Passed to `deploy-invite-only-pilot` from these reviews: the founder's decision on keeping logs 30 or 180 days; a request list, an incident list and the CERT-In step in its runbook; whether the 15-minute uptime check fits GitHub's terms for its runners; recording that the server's clock is synchronised; and, if the founder decides so, the pilot's name as a build setting.
- Review by a qualified lawyer is owed before any part of the pilot's boundary (decision 1) stops being true, with the open questions from all three changes' designs. Advice received is kept out of the repository; only that a review happened and what changed is recorded.
- Asking members again in the app when a change needs fresh agreement, an archive of past versions on the site, and Indian-language versions are later changes.
