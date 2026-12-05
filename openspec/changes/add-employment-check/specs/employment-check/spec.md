# Spec Delta

## Purpose

How a member asks for their former employment to be checked from a
document, how the operator decides, how the document is deleted, and how the
outcome is shown on the member's profile so that others know how the person
was checked.

## ADDED Requirements

### Requirement: Checks are switched on only with documents that cover them

Surface: both. Employment checks SHALL be off until a reviewed change to the
code switches them on, and the build and the API SHALL refuse to switch them
on while profiles are off, or while the terms or the privacy notice in force
is a draft, does not describe the check, or has not yet taken effect. While
checks are off the app SHALL show no check control or badge, and the check
routes SHALL answer that the feature is not available.

#### Scenario: Deployed with checks off

- **WHEN** a signed-in member uses a deployment on which checks are off
- **THEN** the app shows no way to ask for a check and no badge, and a request to a check route is answered "not available"

### Requirement: Asking for a check

Surface: both. Personal data: a member with a profile SHALL be able to send
one document, an image or a PDF of at most 5 MB, to ask for the former
employer and year left on their profile to be checked. A member SHALL have
at most one open request.

#### Scenario: What the member is told first

- **WHEN** a member opens the check screen
- **THEN** they are told what the document must show (their name, that employer, the year they left), to cover up everything else, that only the operator sees it, and that it is deleted when the decision is made or after 14 days, whichever comes first

#### Scenario: Sending a document

- **WHEN** a member with a profile chooses a PDF of 2 MB and confirms
- **THEN** the request is open, the member sees that it is waiting, and nothing about it is visible to other members

#### Scenario: A file too large or of another kind

- **WHEN** a member chooses a 9 MB file or a file that is not an image or a PDF
- **THEN** nothing is sent, the app says which files are accepted, and no copy is kept

#### Scenario: No network while sending

- **WHEN** the connection drops while a document is being sent
- **THEN** no request is open, nothing partial is kept, and the member can try again

#### Scenario: Already waiting

- **WHEN** a member with an open request tries to send another document
- **THEN** it is refused and they are shown the open request

### Requirement: The document is deleted when the decision is made

Surface: both. Personal data: the document SHALL be deleted in the same step
that records the decision, when the member withdraws the request, when the
profile or the account is deleted, and in any case 14 days after it was sent.
Backup copies keep a deleted document for about a week longer.

#### Scenario: Decided

- **WHEN** the operator approves or declines a request
- **THEN** the document no longer exists on the server, and only the outcome, reason, employer, year and dates are kept

#### Scenario: Not decided in time

- **WHEN** 14 days pass after a document was sent without a decision
- **THEN** the document is deleted, the request is closed as not decided, and the member is told they may ask again

### Requirement: What is kept after a decision

Surface: both. Personal data: the service SHALL keep the outcome (approved
or declined), the reason chosen, the employer and year as checked, and the
dates, while the account exists, and SHALL NOT keep the document or anything
read from it beyond those.

#### Scenario: After approval

- **WHEN** a check has been approved
- **THEN** the service holds the outcome, the employer and year checked and the dates, and no copy of the document

#### Scenario: Withdrawn

- **WHEN** a member withdraws an open request
- **THEN** the document is deleted at once and the request is closed

### Requirement: The operator reviews and decides

Surface: web. The operator SHALL be able, on the server, to count open
requests, open one request's document for viewing without it being written
to a log or a command history, and approve or decline it with a reason from
a fixed list. Each decision SHALL print the email to send the member, and
SHALL leave no document, email address or profile text in a log.

#### Scenario: Approving

- **WHEN** the operator approves a request
- **THEN** the document is deleted, the badge appears on the member's profile, and the command prints the email telling the member

#### Scenario: Declining

- **WHEN** the operator declines a request because the document does not show the employer
- **THEN** the document is deleted, no badge appears, and the command prints the email naming the reason and saying they may ask again

### Requirement: The badge says how the person was checked

Surface: both. An approved check SHALL show on the member's profile, to
members who can see that profile, as a badge that says how the person was
checked and when ("Former employer checked from a document, December
2026"), never a bare "Verified". The badge SHALL be removed when the member
changes the employer or the year left, removes it, or deletes the profile,
and while the profile is hidden.

#### Scenario: Badge shown

- **WHEN** another member opens a profile whose check was approved
- **THEN** they see the badge with how and when the check was made

#### Scenario: Employer changed

- **WHEN** a member with a badge changes the employer on their profile
- **THEN** the badge is removed at once, and they are told before saving that it will be

### Requirement: The document never reaches anyone else

Surface: both. Personal data: the document SHALL be readable only by the
operator's review command, stored encrypted on the server, never sent to an
email or any company other than the host, never cached by a browser, and
never written to a log, an error report or the deploy or monitoring system.

#### Scenario: A failed upload

- **WHEN** an upload is refused or fails part way
- **THEN** the log line names the route and the outcome only, and no part of the file is kept
