# Spec Delta

## Purpose

The terms and the privacy notice that people are shown and agree to when
they join: where they are published, how each version is identified and
kept in step with what sign-up records, what each must tell a person, and
how they are kept true to what the service actually does.

## ADDED Requirements

### Requirement: Both documents are published and readable on a phone

Surface: web. The terms and the privacy notice SHALL each be a page of the
public site, reachable without signing in, readable at a width of 360 CSS
pixels without sideways scrolling, with headings that let a person find a
section, and usable with a keyboard and a screen reader. The pages SHALL NOT
set a cookie, load anything from another host or collect personal data.

#### Scenario: Opened from sign-up on a phone

- **WHEN** an invited person taps the link to either document on the sign-up screen on a phone
- **THEN** the document opens in a new tab, fits the screen's width, and what they had typed and ticked on the sign-up screen is still there when they return, without anything having been stored in the browser

#### Scenario: Large text

- **WHEN** a person reads either document with the browser's text size at 200 percent
- **THEN** all of the text is still readable and nothing overlaps

#### Scenario: A document cannot be opened

- **WHEN** a person follows a link to a document and the page cannot be loaded
- **THEN** they can return to the sign-up screen, which tells them to wait until they can read it and shows the contact address to ask for it

#### Scenario: No trace

- **WHEN** a person loads either document
- **THEN** no cookie is set and no request is made to another host

### Requirement: The documents can be reached at any time

Surface: both. Links to both documents SHALL be on the sign-up screen, the
sign-in screen, the account screen and the public site's landing page.
Surface difference: on web a document opens in a new tab; on Android and
iOS it opens in the device's browser.

#### Scenario: A member after joining

- **WHEN** a signed-in member opens the account screen
- **THEN** they can open the terms and the privacy notice from it

#### Scenario: A person who is not signed in

- **WHEN** a person who is not a member, or whose account is suspended, is on the sign-in screen
- **THEN** they can open both documents from it

#### Scenario: Documents not configured

- **WHEN** the service has no document addresses configured
- **THEN** the links are not shown and sign-up is unavailable

### Requirement: The documents stay out of search engines during the pilot

Surface: web. While the product runs under a holding name, neither document
SHALL be indexable, and no build other than the production build SHALL
present a document as being in force.

#### Scenario: Crawler visit

- **WHEN** a search engine's crawler requests either document
- **THEN** the page tells it not to index the page

#### Scenario: Preview build

- **WHEN** either document is built for tests, checks or the public preview, or deployed while its version is a draft
- **THEN** it shows placeholder details for the responsible person, or the made-up details a test build is given, or the real ones on a deployment, with no version in force and a statement that it is a draft and not the published document

### Requirement: Each document has one version, shown and recorded alike

Surface: both. Each document SHALL show its version, the date it took
effect and a list of what changed in each version. The version shown on the
page, the version the service tells the app, and the version recorded when a
person agrees SHALL be the same.

#### Scenario: Agreeing

- **WHEN** a person reads the terms, returns to sign-up and creates their account
- **THEN** the version recorded with their acceptance is the version shown on the page they read

#### Scenario: Text changed without the version

- **WHEN** the text of a document, the short notice, a consent sentence, or a period or fact it states is changed and its version is not
- **THEN** the checks fail and say that the version must be raised

#### Scenario: Deployed version out of step

- **WHEN** the service is configured with a document version that differs from the version of the published text
- **THEN** the deployment's check fails before anyone can agree to it

#### Scenario: The responsible person's details change

- **WHEN** the published name, city, contact address or reply times change
- **THEN** both documents are given a new version

### Requirement: What was published is kept

Surface: web. For each version of each document the founder SHALL keep,
outside the public repository, a dated copy of the page as served and of the
sign-up screen. The founder's approval of each version SHALL be recorded
from the founder's own account against that exact text.

#### Scenario: A past version

- **WHEN** anyone asks at the contact address for an earlier version of a document
- **THEN** they are sent the kept copy within the stated reply time

#### Scenario: Approval

- **WHEN** a version is published
- **THEN** there is a dated record, written by the founder and not by an agent, that names the version and identifies its text

### Requirement: The privacy notice says what the service does with personal data

Surface: web. Personal data: the notice SHALL list every kind of personal
data the service holds, what each is for, how long each is kept, where it is
stored, who can see it, and each company involved with its country, what it
receives and for how long. It SHALL describe nothing the service does not
do.

#### Scenario: Everything stored is described

- **WHEN** the database's tables and columns and the configured email sender are compared with the notice
- **THEN** each is covered by an item in the notice or is recorded as not personal data, and a missing one fails the checks

#### Scenario: People who are not members

- **WHEN** a person who is not a member reads the notice
- **THEN** it tells them that typing an email address into sign-in creates a coded count kept for up to a day, that starting to join sends an email the email service keeps for its own period even if they never finish, and what is kept when they write to the contact address

#### Scenario: After deletion

- **WHEN** a person reads what happens when they delete their account
- **THEN** it says what is removed at once, what record is kept for 180 days and why, what else remains with no link to them, that backup copies are overwritten within about a week, and how long the email service keeps its record and its do-not-send list

#### Scenario: A fact is not yet confirmed

- **WHEN** a period, place or company the notice states is still marked as to be confirmed
- **THEN** the notice cannot be approved or published

#### Scenario: The service changes

- **WHEN** a change makes the service store something new, keep something longer or use another company
- **THEN** the notice is changed and its version raised in the same change, and existing members are told by email before the change reaches their data

### Requirement: The privacy notice says what a person can do

Surface: web. The notice SHALL say, in plain words: that there is no
tracking, analytics or advertising and that the only cookie is the sign-in
cookie; how to get a copy of one's data, what to do if an address is wrong
or changes, and how to delete the account and withdraw agreement; that the
service is for people aged 18 or over; and what members are told if their
details are exposed. Naming someone to act for a member who dies or cannot
act is not offered during the pilot.

#### Scenario: Every choice has a procedure

- **WHEN** the notice tells a person they can do something
- **THEN** the operator's runbook has a step for it, and anything that must be stored to do it is listed in the notice

#### Scenario: Asking for a copy

- **WHEN** a member writes from their account's address asking for a copy of what is held about them
- **THEN** they are answered within the stated days and are not asked for an identity document

#### Scenario: A wrong or changed address

- **WHEN** a member's email address is wrong or changes
- **THEN** the notice tells them that during the pilot the account is deleted and a new invitation sent

#### Scenario: Withdrawing agreement

- **WHEN** a member no longer agrees to their email address being used
- **THEN** the notice tells them that deleting the account withdraws it, how to do so, and what is kept afterwards

### Requirement: The documents say who is responsible and how to complain

Surface: web. Both documents SHALL name the person responsible: the
founder's full legal name, as an individual, the city in India where they
are based, that there is no company yet, and the contact address. The notice
SHALL name that person as handling complaints, give a time of no more than
30 days for a full answer, and say truthfully which outside body a person
can go to. A home address SHALL NOT be published.

#### Scenario: Complaining

- **WHEN** a person is unhappy with how their data was handled
- **THEN** the notice tells them to write to the named person, when they will be answered, and which outside body exists at the time that version was written

#### Scenario: A postal address is needed

- **WHEN** a person needs a postal address to send a formal notice
- **THEN** the documents tell them to write to the contact address to be given one

#### Scenario: Details missing from a production build

- **WHEN** the production build of the site has no name or contact address for the responsible person
- **THEN** the build fails

### Requirement: The wording people agree to is the notice's own words

Surface: both. The sentence a person agrees to about their email address,
the age declaration, and the delete screen's explanation of what is kept
and why SHALL appear word for word in the privacy notice. The short notice
shown on the sign-up screen SHALL say nothing the privacy notice does not
say, and a copy of that screen is kept with each version.

#### Scenario: Same words

- **WHEN** the sign-up screen, the delete-account screen and the privacy notice are compared
- **THEN** the consent sentence, the age declaration and the delete screen's explanation are identical, because they are rendered from the same entries

#### Scenario: The short notice and the full one

- **WHEN** a period, a company or a use of data is stated in the short notice on the sign-up screen
- **THEN** it comes from the same data as the privacy notice, which says the same and more

### Requirement: The terms say what joining means

Surface: web. The terms SHALL say who the agreement is with, who may join
(invited people aged 18 or over living in India), that an account is for one
person, what is not allowed, when an account may be suspended, how to leave,
what is and is not promised in a free pilot, what happens if the pilot ends
or a company takes over, and that Indian law applies. They SHALL NOT contain
consent to any use of personal data.

#### Scenario: Suspension

- **WHEN** a member wants to know what happens if their account is suspended
- **THEN** the terms say why that can happen, that they cannot sign in while it lasts, and where to write to ask about it or to have the account deleted

#### Scenario: Leaving

- **WHEN** a member wants to stop using the service
- **THEN** the terms say they can delete their account at any time from the account screen and point to the privacy notice for what is kept

#### Scenario: The pilot ends

- **WHEN** the founder decides to stop the pilot
- **THEN** members are told by email, 30 days before where possible, and every account is then treated as deleted, as the privacy notice describes

#### Scenario: A company takes over

- **WHEN** the founder sets up a company to run the service
- **THEN** members are told by email at least 30 days before the service, the agreement and their data pass to it, and a member who does not want this can delete their account first

#### Scenario: No hidden consent

- **WHEN** the terms are read for anything a person agrees to about their data
- **THEN** there is only a pointer to the privacy notice

#### Scenario: Someone under 18

- **WHEN** the founder learns that an account belongs to someone under 18
- **THEN** the account is closed, as the terms say

### Requirement: Members are told before a document changes

Surface: both. When a document's version changes, members SHALL be told by
email at least 14 days before it takes effect, with what changed, and that a
member who does not agree can delete their account before then. A change
that adds a charge, a new use or kind of personal data, or rights over what
members post SHALL NOT be made by notice alone.

#### Scenario: An ordinary change

- **WHEN** the terms or the notice change because a company, a place, a period or a rule of conduct changes
- **THEN** every member receives one email, sent to them alone, at least 14 days before the new version takes effect

#### Scenario: An urgent change

- **WHEN** a change is needed at once for safety, because a law demands it, or because a company the service depends on failed
- **THEN** it may take effect sooner, and the email says why

#### Scenario: Sent again after a failure

- **WHEN** a notice to every member is sent again after some were not reached
- **THEN** only those not reached receive it, and nobody receives it twice

#### Scenario: A new use of data

- **WHEN** a change would use a person's data for something new
- **THEN** nothing new is done with their data until they have agreed in the app

#### Scenario: A typing correction

- **WHEN** a version changes only to correct spelling or layout
- **THEN** the change log says so and no email is sent

### Requirement: Plain language and no claims about the law

Surface: web. Both documents SHALL be written in plain English. The privacy
notice SHALL be one page in two parts: a short summary and a main part of
no more than 1,500 words, then the full item-by-item list; the terms SHALL
be no longer than 1,000 words. Neither SHALL say that the service complies with a law, that
something is required by law, or that a lawyer has reviewed it, unless a
qualified lawyer has confirmed that sentence. Neither SHALL describe the
founder as a company or a team.

#### Scenario: Length

- **WHEN** the terms, the notice's summary, its main part or the whole notice grows beyond its word limit
- **THEN** the checks fail

#### Scenario: The summary alone

- **WHEN** a person reads only the summary at the top of the privacy notice
- **THEN** they have been told who runs the service, what is asked for and kept, that it is not sold or used for tracking, which companies are involved and where, what is kept after deletion, the age limit, and where to write

#### Scenario: A claim slips in

- **WHEN** a document contains a phrase from the list of claims that must not be made
- **THEN** the checks fail and name the phrase

#### Scenario: Read by the founder

- **WHEN** the founder reads both documents on a phone before approving them
- **THEN** they can say what a member agrees to, what is kept about them and how to leave

### Requirement: Nobody is invited on a draft

Surface: web. Sign-up on the deployed service SHALL be available to people
other than the founder only when both documents are published at the
configured versions and the founder has approved their text. A version whose
label begins with "draft" is a draft.

#### Scenario: Draft versions configured

- **WHEN** the operator creates an invitation while a draft version is configured, while the text itself is a draft, or while a fact the published text uses is unconfirmed
- **THEN** the command says that only the founder may use it and creates nothing unless the operator confirms that it is for the founder; it makes one invitation at a time, asks for a typed confirmation on a terminal and otherwise needs an explicit flag

#### Scenario: Published versions deployed

- **WHEN** a deployment is built with versions that are not drafts
- **THEN** the build stops unless every detail is supplied and every fact the documents use is confirmed

#### Scenario: The founder's trial account

- **WHEN** the founder created an account on draft versions while checking the deployment
- **THEN** that account is deleted and created again on the approved versions before anyone else is invited
