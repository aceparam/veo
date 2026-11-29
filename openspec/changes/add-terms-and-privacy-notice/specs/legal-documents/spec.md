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

- **WHEN** an invited person taps "Read the terms" or "Read the full privacy notice" on the sign-up screen on a phone
- **THEN** the document opens, fits the screen's width, and what they had typed on the sign-up screen is still there when they return

#### Scenario: Large text

- **WHEN** a person reads either document with the browser's text size at 200 percent
- **THEN** all of the text is still readable and nothing overlaps

#### Scenario: Document address is wrong or the site is down

- **WHEN** a person follows a link to a document and the page cannot be loaded
- **THEN** they can still return to the sign-up screen, and the contact address shown there lets them ask for the document

#### Scenario: No trace

- **WHEN** a person loads either document
- **THEN** no cookie is set and no request is made to another host

### Requirement: The documents stay out of search engines during the pilot

Surface: web. While the product runs under a holding name, neither document
SHALL be indexable.

#### Scenario: Crawler visit

- **WHEN** a search engine's crawler requests either document
- **THEN** the page tells it not to index the page

### Requirement: Each document has one version, shown and recorded alike

Surface: both. Each document SHALL show its version and the date it took
effect. The version shown on the page, the version the service tells the
app, and the version recorded when a person agrees SHALL be the same.

#### Scenario: Agreeing

- **WHEN** a person reads the terms, returns to sign-up and creates their account
- **THEN** the version recorded with their acceptance is the version shown on the page they read

#### Scenario: Text changed without the version

- **WHEN** the text of a document, the short notice or a consent sentence is changed and its version is not
- **THEN** the checks fail and say that the version must be raised

#### Scenario: Deployed version out of step

- **WHEN** the service is configured with a document version that differs from the version of the published text
- **THEN** the deployment's check fails before anyone can agree to it

#### Scenario: A past version

- **WHEN** a member asks at the contact address for the version of a document they agreed to, after it has been replaced
- **THEN** they are sent that version

### Requirement: The privacy notice says what the service does with personal data

Surface: web. Personal data: the notice SHALL list every kind of personal
data the service holds, what each is for, how long each is kept, where it is
stored, and each company that processes it with what that company receives,
where, and for how long. It SHALL say what remains after an account is
deleted, including in backups and with the email service.

#### Scenario: Everything stored is described

- **WHEN** the notice is compared with the stored items listed in the sign-in and account specifications and with the deployment's record of where data lives
- **THEN** every item and every company appears in the notice with its purpose, place and period, and the notice describes nothing the service does not do

#### Scenario: People who are not members

- **WHEN** a person who is not a member reads the notice
- **THEN** it tells them that typing an email address into sign-in creates a coded count kept for up to a day, and that an unfinished sign-up holds the address for up to 24 hours

#### Scenario: After deletion

- **WHEN** a person reads what happens when they delete their account
- **THEN** it says what is removed at once, what one record is kept for 180 days and why, that backup copies are overwritten within about a week, and how long the email service keeps its record of emails sent to them

#### Scenario: The service changes

- **WHEN** a change makes the service store something new, keep something longer or use another company
- **THEN** the notice is changed and its version raised in the same change

### Requirement: The privacy notice says what a person can do

Surface: web. The notice SHALL say, in plain words, that there is no
tracking, analytics or advertising and that the only cookie is the sign-in
cookie; how to get a copy of one's data, correct an address, delete the
account, withdraw consent and name someone to act for them; who is
responsible and how to reach them; how to complain; and that the service is
for people aged 18 or over.

#### Scenario: Asking for a copy

- **WHEN** a member wants a copy of what is held about them
- **THEN** the notice tells them where to write and within how many days they will be answered

#### Scenario: Withdrawing consent

- **WHEN** a member no longer agrees to their email address being used
- **THEN** the notice tells them that deleting the account withdraws it, how to do so, and what is kept afterwards

#### Scenario: Complaining

- **WHEN** a person is unhappy with how their data was handled
- **THEN** the notice tells them to write to the contact address first and where they can complain if that does not settle it

### Requirement: The short notice and the consent wording are the notice's own words

Surface: both. The short notice shown on the sign-up screen and the sentence
a person agrees to about their email address SHALL appear word for word in
the privacy notice, so that its version covers them.

#### Scenario: Same words

- **WHEN** the sign-up screen and the privacy notice are compared
- **THEN** the short notice and the consent sentence are identical in both

### Requirement: The terms say what joining means

Surface: web. The terms SHALL say who may join (people who were invited and
are 18 or older), that an account is for one person, what is not allowed,
when an account may be suspended and what a suspended person can do, how to
leave, how the terms change and how members are told, what is and is not
promised during a pilot, and which law applies. They SHALL NOT contain
consent to any use of personal data.

#### Scenario: Suspension

- **WHEN** a member wants to know what happens if their account is suspended
- **THEN** the terms say why that can happen, that they cannot sign in while it lasts, and where to write to ask about it or to have the account deleted

#### Scenario: Leaving

- **WHEN** a member wants to stop using the service
- **THEN** the terms say they can delete their account at any time from the account screen and point to the privacy notice for what is kept

#### Scenario: Terms change

- **WHEN** the terms are changed
- **THEN** the new version has a new version and date, and members are told by email before it takes effect

#### Scenario: No hidden consent

- **WHEN** the terms are read for anything a person agrees to about their data
- **THEN** there is nothing; data use is in the privacy notice and the separate consent

### Requirement: Plain language

Surface: web. Both documents SHALL be written in plain English: short
sentences, everyday words, "we" and "you", no legal terms without an
explanation, and no sentence that only a lawyer could act on.

#### Scenario: Read by an invited person

- **WHEN** a person who is not a lawyer reads either document
- **THEN** they can say what they are agreeing to, what is kept about them and how to leave

### Requirement: Nobody is invited on a draft

Surface: web. Sign-up on the deployed service SHALL be available to people
other than the founder only when both documents are published at the
configured versions and the founder has approved their text.

#### Scenario: Before approval

- **WHEN** the documents are not yet published or not yet approved
- **THEN** no invitation is created for anyone but the founder

#### Scenario: The founder's trial account

- **WHEN** the founder created an account on draft versions while checking the deployment
- **THEN** that account is deleted and created again on the approved versions before anyone else is invited
