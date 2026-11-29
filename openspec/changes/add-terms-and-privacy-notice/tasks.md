# Tasks

## 1. Decisions and facts

- [ ] 1.1 Founder: answer the three decisions listed at the end of `design.md`, and record each answer there; verify none is left marked as waiting
- [ ] 1.2 Confirm the facts the notice depends on from `deploy-invite-only-pilot`'s record of where data lives (its task 6.5): each vendor, place, period and the date checked; verify every row needed by the notice is filled or marked "to confirm" with who will confirm it

## 2. The text

- [ ] 2.1 Draft the privacy notice as catalogue sections from the checklist in `add-invite-only-sign-in`'s design and the vendor record, taking every number from the constants the code uses and rendering the short notice and the consent sentence from their existing entries; verify by test that each stored item named in the sign-in and account specs and each vendor appears, and that no number is written as a literal
- [ ] 2.2 Draft the terms as catalogue sections covering what decision 6 lists and nothing else; verify by test that they contain none of the words of consent to data use that the notice and the consent sentence carry
- [ ] 2.3 Add each document's version and effective date beside its text, and the fingerprint test that fails with "raise the version" when a document, the short notice, a consent sentence or a number changes without it; verify by changing one word of each and seeing the message
- [ ] 2.4 Have the legal-counsel, privacy-specialist and compliance-officer personas review the drafted text against the specs and the code; record what each raises in `design.md` and resolve or record every point
- [ ] 2.5 Founder: read both documents in full on a phone and approve the text, or say what to change; verify the approval and its date are recorded in `design.md`

## 3. The pages

- [ ] 3.1 Web: add `/terms` and `/privacy` to the public site with the shared reading layout, the version and date under the title, a list of sections with links, and the responsible person's details from build settings; verify with browser tests at desktop and phone size: each section's heading and text are shown, headings are in order, there is no sideways scrolling at 360 wide, text at 200 percent stays readable, the automated accessibility check reports no violations, and keyboard-only use reaches every link
- [ ] 3.2 Web: verify by browser test that neither page sets a cookie or contacts another host, that both tell search engines not to index them, and that the existing indexing test still lists only the landing page as public
- [ ] 3.3 Web: verify the site's performance budget still passes and report the two pages' weights
- [ ] 3.4 Update `apps/site/README.md` and `packages/i18n/README.md` for the documents, their versions and how to change one; verify the documented commands run as written

## 4. Wiring to sign-up

- [ ] 4.1 Take the document versions and addresses in the deployment's settings from the catalogue's constants, so the API serves the published versions; verify in the one-origin CI journey that the page opened from each sign-up link shows the version the API serves, and that a deliberately different configured version fails the check
- [ ] 4.2 Web: verify in the real-API integration test at phone size that opening each document from the sign-up screen and returning keeps what was typed and ticked
- [ ] 4.3 Mobile: verify by component test on Android and iOS that each link on the sign-up screen opens the address the API served; on-device behaviour is part of the hands-on checks already owed
- [ ] 4.4 Add to the runbook how to change a document (edit, raise the version, deploy, tell members by email before it takes effect) and how to send a member a past version from the repository's history; verify by producing the first version's text from history with the documented steps

## 5. Going live

- [ ] 5.1 Deploy with the approved versions and addresses; verify sign-up is available on the deployed service and both links open the published documents on a phone
- [ ] 5.2 Founder: delete the trial account made on draft versions and create it again on the approved ones; verify the account screen shows the approved versions and today's date
- [ ] 5.3 Update `CLAUDE.md` for the documents and the rule that a change storing something new changes the notice; verify the text matches what is built

## Workflow follow-up

- Depends on `deploy-invite-only-pilot` for the vendor record (its task 6.5), the one-origin CI journey (its task 4.1) and the deployed service. Groups 2 and 3 here need none of that and can start as soon as the plan is approved.
- Review by a qualified lawyer is owed before the product goes beyond the pilot, with the open questions from all three changes' designs.
- Asking members again when a version changes, an archive of past versions, and Indian-language versions are later changes.
