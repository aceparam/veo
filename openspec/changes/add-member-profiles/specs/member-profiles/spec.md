# Spec Delta

## Purpose

How a member describes themselves to the other members, how members find
one another inside the invite-only service, and how a profile is removed:
what a profile holds, who can see it, and how long it is kept.

## ADDED Requirements

### Requirement: Profiles are switched on by the operator

Surface: both. Every profile screen and route SHALL be unavailable until the
operator switches profiles on for the deployment. While they are off, the
member app SHALL show no profile control, and the profile routes SHALL answer
that the feature is not available. Switching them off again SHALL hide every
profile without deleting any.

#### Scenario: Deployed with profiles off

- **WHEN** a signed-in member uses a deployment on which profiles are off
- **THEN** the app shows no profile or members-list control, and a request to a profile route is answered "not available" without revealing whether any profile exists

#### Scenario: Switched off after use

- **WHEN** the operator switches profiles off after members have created them
- **THEN** no member can see any profile, and each profile is shown again unchanged when profiles are switched back on

### Requirement: What a profile holds

Surface: both. Personal data: a profile SHALL hold a display name (required,
1 to 60 characters) and, only if the member chooses to give them, a former
employer (up to 80), a role (up to 80), the year they left (from 1960 to the
current year), a city (up to 60) and a short note (up to 280). Each is plain
text, shown exactly as typed; nothing in it is turned into a link. The
service SHALL ask for nothing else on a profile.

#### Scenario: Creating a profile

- **WHEN** a signed-in member opens "Your profile" for the first time
- **THEN** they are told, before saving, that every signed-in member can see what they enter and that every field but the name is optional, and saving creates a profile holding only what they typed

#### Scenario: A field too long

- **WHEN** a member saves a profile whose note is 281 characters
- **THEN** nothing is saved, the note is marked with how many characters are allowed, and the other fields keep what was typed

#### Scenario: A year in the future

- **WHEN** a member enters a year of leaving later than the current year
- **THEN** nothing is saved and the year is marked as not valid

#### Scenario: Markup in a field

- **WHEN** a member enters text containing a web address or markup in the note
- **THEN** it is saved and shown as plain text, and no member's screen turns it into a link or runs it

#### Scenario: Editing

- **WHEN** a member changes their city and saves
- **THEN** other members see the new city on their next load, and the earlier city is not kept anywhere by the service apart from backup copies

#### Scenario: No network while saving

- **WHEN** a member saves their profile with no connection
- **THEN** the app says it could not reach the service, keeps what was typed, and saves nothing until the member tries again

#### Scenario: Session expired while editing

- **WHEN** a member's session has ended before they save
- **THEN** nothing is saved, they are taken to sign in, and the app does not claim the profile was saved

### Requirement: How profile details are used and kept

Surface: both. Personal data: profile details are collected so that other
members can recognise the person, and SHALL NOT be used for anything else,
shared with any company other than those that host the service, or used for
advertising. The service SHALL record no history of earlier values. A
profile is kept while the account exists and SHALL be deleted when the
member deletes it or the account.

#### Scenario: Not used for anything else

- **WHEN** a member creates a profile
- **THEN** its details are shown only to signed-in members and appear in no email, export or report other than the copy of their own data a member may ask for

### Requirement: Seeing other members

Surface: both. A signed-in member whose account is not suspended SHALL be
able to see a list of the members who have a profile, by display name in
alphabetical order, each with their former employer and the year they left
when given, and open any one of them to see the whole profile.

#### Scenario: The members list

- **WHEN** a signed-in member opens "Members"
- **THEN** they see every member with a profile except suspended ones, in alphabetical order by display name, their own included

### Requirement: Profiles are visible only to signed-in members

Surface: both. The list and the profiles SHALL be visible only to signed-in
members: never to someone who is not signed in, never in a search engine,
and never in a shared link's preview. A member's email address SHALL NOT
appear on any profile or list.

#### Scenario: Not signed in

- **WHEN** someone who is not signed in opens the address of a profile or of the members list
- **THEN** they are asked to sign in and see no profile detail, and the answer does not reveal whether that profile exists

#### Scenario: A profile that no longer exists

- **WHEN** a member opens a profile that was deleted or removed after the list was loaded
- **THEN** they are told the profile is not available, and are offered the members list

#### Scenario: A member without a profile

- **WHEN** a member has not created a profile
- **THEN** they do not appear in the members list, and other members cannot learn that their account exists

#### Scenario: Phone width

- **WHEN** a member opens the list or a profile in a phone browser 360 CSS pixels wide, or at the largest text size
- **THEN** every field is readable without sideways scrolling and every control can be reached and named by a screen reader

### Requirement: Deleting a profile

Surface: both. A member SHALL be able to delete their profile without
deleting their account; it then disappears from the list and from every
profile address at once. Deleting the account SHALL delete the profile with
it, and the record kept for 180 days after an account is deleted SHALL NOT
include any profile detail. A deleted profile remains in backup copies until
they are overwritten, within about a week, as the privacy notice says.

#### Scenario: Deleting only the profile

- **WHEN** a member confirms "Delete my profile"
- **THEN** the profile is gone from the list and its address, the account stays, and the member can create a new profile later

#### Scenario: Deleting the account

- **WHEN** a member with a profile deletes their account
- **THEN** the profile is deleted in the same step, and the closed-account record holds no profile field

### Requirement: Suspension and removal by the operator

Surface: both. While an account is suspended its profile SHALL be hidden from
every other member, and shown again unchanged if the account is restored. The
operator SHALL be able to remove a profile that breaks the terms, by the
member's email address typed at a prompt, leaving the account in place; the
member SHALL then be told by email, to them alone, that it was removed and
why. The command SHALL leave no email address or profile text in a log, a
command history or any stored record.

#### Scenario: Suspended member

- **WHEN** the operator suspends an account that has a profile
- **THEN** no other member can see that profile, and it reappears unchanged when the account is restored

#### Scenario: Removed for breaking the terms

- **WHEN** the operator removes a member's profile
- **THEN** the profile is deleted, the account stays, the member receives one email saying it was removed and the reason given, and nothing the profile held is printed or logged

### Requirement: Profile text never reaches a log

Surface: web. Personal data: no profile field SHALL be written to a log line,
an error report or the deploy or monitoring system. Logs SHALL record only
that a profile route was used and its outcome.

#### Scenario: A rejected save

- **WHEN** a save is refused because a field is invalid
- **THEN** the log line names the route and the outcome, and holds none of the text that was sent
