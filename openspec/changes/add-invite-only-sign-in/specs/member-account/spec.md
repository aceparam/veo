# Spec Delta

## Purpose

What a member's account holds, what the person is told and agrees to when it
is created, and their ability to see and delete it.

## ADDED Requirements

### Requirement: Notice shown at sign-up
Surface: both. The sign-up screen SHALL itself show a short notice, before
anything is agreed to, stating what is collected, what it is used for, how to
withdraw, the contact address and how to complain, with a link to the full
privacy notice. The notice is given to the person; they are not asked to
accept it.

#### Scenario: Notice on the screen
- **WHEN** a person reaches the sign-up screen
- **THEN** the short notice is visible on that screen without following a link

### Requirement: Agreements recorded at sign-up
Surface: both. Before an account is created the person SHALL tick three
separate boxes, none ticked in advance: a declaration of being 18 or older;
consent to their email address being used to create the account, to sign them
in and to send essential messages about the account; and acceptance of the
terms. The service SHALL record each with the version shown and the time.
Personal data: kept as evidence of what the person agreed to.

#### Scenario: The terms carry no consent to data use
- **WHEN** a person accepts the terms
- **THEN** that acceptance is recorded separately from the consent to email use, and is not treated as consent to any use of their data

#### Scenario: All three given
- **WHEN** a person ticks all three and completes sign-up
- **THEN** the account is created and three records are stored with versions and the time

#### Scenario: One is missing
- **WHEN** a person tries to continue without one of the three
- **THEN** the app names what is missing and no account is created

#### Scenario: Request sent without them
- **WHEN** a client asks the API for a sign-up code without all three, or with a version the service is not currently showing
- **THEN** the API refuses with `invalid_request`

### Requirement: An account holds only what sign-in needs
Surface: both. At sign-up the service SHALL collect only the person's email
address and the three agreements. It SHALL NOT ask for a name, phone number,
date of birth or any other detail.

#### Scenario: Sign-up form
- **WHEN** a person goes through sign-up
- **THEN** the only detail they are asked to type is their email address and the code sent to it

### Requirement: Seeing your account
Surface: both. A signed-in person SHALL be able to open an account screen
showing the email address they signed up with, the date they joined and what
they agreed to and when, with the controls to sign out and to delete the
account.

#### Scenario: Account screen
- **WHEN** a signed-in person opens their account
- **THEN** they see their email address, the date they joined, the three agreements with their dates, a sign-out control and a delete-account control

### Requirement: Deleting your account
Surface: both. A signed-in person SHALL be able to delete their account from
inside the app, after confirming with a fresh code sent to their email
address in an email worded for deletion. Deletion SHALL at once end every
session, remove pending codes, and remove the account so that the address is
no longer a member and can join again with a new invitation, unlinked to the
old account.

#### Scenario: Deletion confirmed
- **WHEN** a person asks to delete their account and enters the fresh code
- **THEN** the account is removed, they are signed out everywhere, and the app confirms the deletion

#### Scenario: Wrong confirmation code
- **WHEN** a person enters a wrong code while confirming deletion
- **THEN** nothing is deleted and they can try again

#### Scenario: Rejoining after deletion
- **WHEN** a person whose account was deleted opens a new valid invitation with the same address
- **THEN** a new account is created with no link to the old one

### Requirement: What is kept after deletion, and for how long
Surface: both. Personal data: when an account is deleted the service SHALL
keep one closed-account record holding the email address, the dates of
joining and deletion, and the agreements, where no route can read it, and
SHALL delete it 180 days later. The account's earlier account events SHALL be
deleted with the account. The delete screen SHALL say what is kept, for how
long and why before any code is requested.

#### Scenario: Why the record is kept
- **WHEN** a person reads the delete-account screen
- **THEN** it gives both reasons: Indian rules for online services may require registration details to be kept after an account closes, which is not yet confirmed for this service, and the record is evidence of what the person agreed to

#### Scenario: The record does not identify the old account
- **WHEN** an account is deleted
- **THEN** the closed-account record does not hold the deleted account's identifier

#### Scenario: Deletion explained first
- **WHEN** a person opens the delete-account screen
- **THEN** it says what is removed at once, what is kept, for how long and why, and that deletion cannot be undone

#### Scenario: Closed-account record expires
- **WHEN** 180 days have passed since an account was deleted
- **THEN** its closed-account record no longer exists

#### Scenario: Sign-in history goes with the account
- **WHEN** an account is deleted
- **THEN** the account events recorded for it before the deletion no longer exist, and nothing stored links the closed-account record to the event that records the deletion except the time

#### Scenario: Closed record is not reachable
- **WHEN** any client calls any route
- **THEN** no response contains anything from a closed-account record
