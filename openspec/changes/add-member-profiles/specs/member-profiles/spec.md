# Spec Delta

## Purpose

How a member describes themselves to the other members, how members find
one another inside the invite-only service, and how a profile is reported,
hidden or removed: what a profile holds, who can see it, and how long it is
kept.

## ADDED Requirements

### Requirement: Profiles are switched on only with documents that cover them

Surface: both. Profiles SHALL be off until a reviewed change to the code
switches them on, and the build and the API SHALL refuse to switch them on
while the terms or the privacy notice in force is a draft, does not describe
profiles, or has not yet taken effect. While profiles are off, the member app
SHALL show no profile control, and every profile route except a member's own
`GET` and `DELETE` SHALL answer that the feature is not available.

#### Scenario: Deployed with profiles off

- **WHEN** a signed-in member uses a deployment on which profiles are off
- **THEN** the app shows no profile or members-list control, and a request for the members list or another member's profile is answered "not available"

#### Scenario: Switched on too early

- **WHEN** a build switches profiles on while the privacy notice in force is a draft or does not describe profiles
- **THEN** the build stops, naming the reason, and no image is made

#### Scenario: Switched off after use

- **WHEN** profiles are switched off after members created them
- **THEN** no member can see another member's profile, each member can still see and delete their own, and every profile is shown again unchanged when profiles are switched back on

#### Scenario: Switched off while the app is open

- **WHEN** a member's app loaded before profiles were switched off and the member opens the members list
- **THEN** the service answers "not available", and the app drops its profile controls and returns home

### Requirement: Agreement before the first profile is saved

Surface: both. Personal data: before a member's first profile is saved, the
app SHALL ask the member to agree, with a box that starts unticked, to the
terms' rules for profiles and to the profile being stored and shown to every
signed-in member. The service SHALL refuse to save a profile without that
agreement.

#### Scenario: What is shown before the box

- **WHEN** a member reaches the agreement box
- **THEN** they have been shown who can see a profile, that every field but the name is optional, that a profile removed for breaking the terms is kept for 180 days for the operator alone, and links to the terms' rules for profiles and the privacy notice's section on profiles

#### Scenario: Saving without agreeing

- **WHEN** a member fills in a profile and saves without ticking the box
- **THEN** nothing is saved, the box is marked as needed, and what was typed is kept

### Requirement: The profile agreement is recorded and withdrawn

Surface: both. Personal data: the service SHALL store the profile agreement
with the versions of the terms and the privacy notice in force and the time,
SHALL delete it when the profile is deleted, and SHALL list it on the account
screen with the other agreements.

#### Scenario: Deleting withdraws the agreement

- **WHEN** a member deletes their profile and later creates a new one
- **THEN** the earlier agreement is gone, and they are asked to agree again before the new profile is saved

#### Scenario: Shown only with a current agreement

- **WHEN** a member's profile agreement is missing or was given for a version that needs fresh agreement, for example after the database is restored from a backup and the agreements are cleared
- **THEN** their profile is shown to no other member until they check it and agree again

#### Scenario: A version that needs fresh agreement

- **WHEN** a new version of the documents changes what is shown on profiles, and a member with a profile saves it again
- **THEN** they are asked to agree to the new version first

### Requirement: What a profile holds

Surface: both. Personal data: a profile SHALL hold a display name (required)
and, only if the member chooses to give them, a former employer, a role and
the year they left. The service SHALL ask for nothing else on a profile, and
every optional field starts empty.

#### Scenario: Creating a profile

- **WHEN** a signed-in member opens "Your profile" for the first time
- **THEN** they see that every signed-in member can see what they save, that only a name is needed, and that what they write is not checked by anyone; every optional field is empty and marked "Optional"

### Requirement: Profile text rules

Surface: both. Lengths SHALL be counted in characters as people see them: the
name up to 60, the employer and the role up to 80 each. The year SHALL be from
1960 to the current year in India. Each field is plain text, shown exactly as
saved and never turned into a link; characters that hide or reorder text are
refused.

#### Scenario: A field too long

- **WHEN** a member saves a role of 81 characters
- **THEN** nothing is saved, the role is marked with how many characters are allowed, and the other fields keep what was typed

#### Scenario: A name in an Indian script

- **WHEN** a member saves a 60-character name written in Devanagari that uses joining characters
- **THEN** it is saved exactly as typed and shown the same way to other members

#### Scenario: A year in the future

- **WHEN** a member enters a year of leaving later than the current year in India
- **THEN** nothing is saved and the year is marked as not valid

#### Scenario: Characters that hide or reorder text

- **WHEN** a member saves a name made only of invisible characters, or containing characters that reverse the direction of the text after them
- **THEN** nothing is saved and the name is marked as not valid

#### Scenario: Markup in a field

- **WHEN** a member enters a web address, a phone number or markup in the role
- **THEN** it is refused if it breaks the text rules, and otherwise shown as plain text; no member's screen turns it into a link or runs it

#### Scenario: Editing

- **WHEN** a member changes their role and saves
- **THEN** other members see the new role on their next load, and the service keeps no earlier role apart from backup copies

#### Scenario: No network while saving

- **WHEN** a member saves their profile with no connection
- **THEN** the app says it could not reach the service, keeps what was typed, and saves nothing until the member tries again

#### Scenario: Session ended while editing

- **WHEN** a member's session has ended before they save
- **THEN** nothing is saved, they are taken to sign in, and the app does not claim the profile was saved

### Requirement: Profile details are used only for recognition

Surface: both. Personal data: profile details are collected only so that
other members can recognise the person. They SHALL NOT be used for anything
else, shown to anyone but signed-in members and the operator, shared with any
company other than those that host the service, or used for advertising.

#### Scenario: Not used for anything else

- **WHEN** a member creates a profile
- **THEN** its details appear in no email, log, export or report, apart from a copy of their own data that the member asks for

### Requirement: How long a profile is kept

Surface: both. Personal data: the service SHALL keep no history of earlier
values and no record of who viewed a profile. A profile is kept while the
account exists and SHALL be deleted when the member deletes it or the
account; backup copies keep it for about a week longer.

#### Scenario: Nothing kept about viewing

- **WHEN** a member opens another member's profile
- **THEN** the service records nothing that says whose profile was viewed or by whom

### Requirement: Seeing other members

Surface: both. A signed-in member SHALL be able to see a list of the members
who have a profile, by display name in alphabetical order, each with their
former employer and year left when given, and open any one to see the whole
profile. Each list entry and profile SHALL say that its details are written
by the member and not checked. A member's email address, account dates and
the times a profile was created or changed SHALL NOT appear on any profile or
list.

#### Scenario: The members list

- **WHEN** a signed-in member opens "Members"
- **THEN** they see every member with a profile, except members whose account is suspended or whose profile is hidden, in alphabetical order by display name, their own included

#### Scenario: Back from a profile

- **WHEN** a member opens a profile from the list and goes back
- **THEN** the list is shown where they left it, without loading it again

#### Scenario: A profile that no longer exists

- **WHEN** a member opens a profile that was deleted, hidden or removed after the list was loaded, or an address that is not a profile
- **THEN** they are told the profile is not available, are offered the members list, and cannot tell which of these was the case

#### Scenario: A member without a profile

- **WHEN** a member has not created a profile
- **THEN** they do not appear in the list, and other members cannot learn that their account exists

### Requirement: Profiles are visible only to signed-in members

Surface: both. The list and the profiles SHALL be visible only to signed-in
members whose account is not suspended: never to someone who is not signed
in, never in a search engine, never in a shared link's preview, and never kept
by a browser or other cache. A profile page fetched without a session SHALL
hold no profile detail.

#### Scenario: Not signed in

- **WHEN** someone who is not signed in opens the address of a profile or of the members list
- **THEN** they are asked to sign in and see no profile detail, and the answer does not reveal whether that profile exists

#### Scenario: A shared link

- **WHEN** a profile's address is pasted into a messaging app that shows link previews
- **THEN** the preview shows only the product's name

### Requirement: Limits on how often profiles are read and saved

Surface: both. The service SHALL limit how many times one member can save
their profile and read profiles in an hour, without storing anything that
identifies the member in the counts. A member over a limit SHALL be told to
try again later and when.

#### Scenario: Too many saves

- **WHEN** a member saves their profile more than the hourly allowance
- **THEN** the save is refused as too many, nothing is saved, and the app says when they can try again

### Requirement: Profile screens are accessible

Surface: both. The profile, members and single-profile screens SHALL meet
WCAG 2.2 level AA on the web, and use the same components and checks as the
sign-in screens on Android and iOS.

#### Scenario: Phone width and large text

- **WHEN** a member opens any profile screen in a phone browser 320 CSS pixels wide, or at the largest text size
- **THEN** every field is readable without sideways scrolling, every control can be reached by keyboard and named by a screen reader, errors are stated in text, and "Saved" and "Deleted" are announced

### Requirement: Deleting a profile

Surface: both. A member SHALL be able to delete their profile without deleting
their account; it then disappears from the list and every profile address at
once. Deleting the account SHALL delete the profile with it, and the record
kept for 180 days after an account is deleted SHALL NOT include any profile
detail.

#### Scenario: Deleting only the profile

- **WHEN** a member confirms "Delete my profile"
- **THEN** the profile and its agreement are gone, the account stays, and the member can create a new profile later

#### Scenario: Deleting the account

- **WHEN** a member with a profile deletes their account
- **THEN** the profile is deleted in the same step, the delete screen says so, and the closed-account record holds no profile field

### Requirement: Reporting a profile

Surface: both. Every profile SHALL offer a way to report it, which opens a
message to the contact address carrying only the profile's address, and
SHALL also show the contact address as text for a phone with no mail app.

#### Scenario: Reporting a profile

- **WHEN** a member chooses "Report this profile"
- **THEN** their mail app opens a message to the contact address holding the profile's address and nothing else about it

### Requirement: Hiding and removing a profile

Surface: both. The operator SHALL be able to hide a profile at once and show
it again, and to remove it, by its address or the member's email address
typed at a prompt, leaving the account in place. While an account is
suspended its profile SHALL be hidden. Hiding and removing SHALL each print
the email to send the member saying why, unless the law forbids telling
them, and SHALL leave no email address or profile text in a log or command
history.

#### Scenario: Hidden while a complaint is looked into

- **WHEN** the operator hides a profile
- **THEN** no other member can see it from the next request, and showing it again restores it unchanged

### Requirement: Why a profile may be removed

Surface: both. A profile SHALL be removed only for breaking a rule in the
terms, or on a court's or an authority's order, with the reason chosen from a
fixed list that names the rule. A member's own request to delete their
profile SHALL delete it as the app does, keeping no copy.

#### Scenario: A member asks us to delete their profile

- **WHEN** a member writes asking for their profile to be deleted and the operator deletes it
- **THEN** the profile and its agreement are deleted and no copy is kept

#### Scenario: Suspended member

- **WHEN** the operator suspends an account that has a profile
- **THEN** no other member can see that profile, and it reappears unchanged when the account is restored

### Requirement: A removed profile is kept for 180 days

Surface: both. Personal data: a profile the operator removes SHALL be kept,
readable only by the operator, for 180 days from its removal and then
deleted, unless a court or an authority lawfully asks for it to be kept
longer, as the privacy notice says; a profile the member deletes themselves,
or asks us to delete, is deleted at once.

#### Scenario: Removed for breaking the terms

- **WHEN** the operator removes a profile
- **THEN** it disappears for everyone, the account stays, a copy is kept for 180 days for the operator alone, and the command prints the email for the founder to send with the chosen reason and nothing the profile held

### Requirement: A reminder of the rules every three months

Surface: both. While profiles are on, every member SHALL be emailed, at least
every 92 days and to them alone, a reminder of the rules for profiles saying
that breaking them can lead to removal or suspension, that some breaches are
offences that must be reported to the authorities, and where the terms and
the privacy notice are. Each sending is recorded like the other notices.

#### Scenario: The reminder is due

- **WHEN** 92 days have passed since the last reminder while profiles are on
- **THEN** the runbook's check shows it is due, and the operator sends it with `members:notify` to every member

### Requirement: Profile text never reaches a log

Surface: both. Personal data: no profile field SHALL be written to a log line,
an error report, a refusal message or the deploy or monitoring system. Logs
SHALL record only that a profile route was used and its outcome.

#### Scenario: A refused save

- **WHEN** a save is refused because a field is invalid or the database refuses it
- **THEN** the log line names the route and the outcome, and neither the log nor the answer repeats the text that was sent
