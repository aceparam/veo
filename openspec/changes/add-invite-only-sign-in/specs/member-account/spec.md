# Spec Delta

## Purpose

What a member's account holds, the agreements recorded when it is created, and
the member's ability to see and delete it.

## ADDED Requirements

### Requirement: Consents recorded at sign-up
Surface: both. Before an account is created the person SHALL confirm they are
18 or older and accept the terms and the privacy notice, each shown as a link
they can open first. The service SHALL record each of the three with the
version of the document and the time. None of the three SHALL be ticked in
advance. Personal data: the consent record is kept as evidence that the person
agreed, for as long as the account exists.

#### Scenario: All three given
- **WHEN** a person ticks the age confirmation and both acceptances and completes sign-up
- **THEN** the account is created and three consent records are stored with document versions and the time

#### Scenario: One is missing
- **WHEN** a person tries to continue without one of the three
- **THEN** the app names what is missing and no account is created

#### Scenario: Request sent without consents
- **WHEN** a client asks the API to create an account without all three consents
- **THEN** the API refuses with `invalid_request` and no account is created

### Requirement: An account holds only what sign-in needs
Surface: both. At sign-up the service SHALL collect only the person's email
address and the three consents. It SHALL NOT ask for a name, phone number,
date of birth or any other detail.

#### Scenario: Sign-up form
- **WHEN** a person goes through sign-up
- **THEN** the only detail they are asked to type is their email address and the code sent to it

### Requirement: Seeing your account
Surface: both. A signed-in person SHALL be able to open an account screen
showing the email address they signed up with and the date they joined, with
the controls to sign out and to delete the account.

#### Scenario: Account screen
- **WHEN** a signed-in person opens their account
- **THEN** they see their email address, the date they joined, a sign-out control and a delete-account control

### Requirement: Deleting your account
Surface: both. A signed-in person SHALL be able to delete their account from
inside the app, after confirming with a fresh code sent to their email
address. Deletion SHALL remove the email address, every session and the
consent records, and SHALL end every session at once. The same address SHALL
be able to join again later with a new invitation.

#### Scenario: Deletion confirmed
- **WHEN** a person asks to delete their account and enters the fresh code
- **THEN** the account and its data are removed, they are signed out everywhere, and the app confirms the deletion

#### Scenario: Wrong confirmation code
- **WHEN** a person enters a wrong code while confirming deletion
- **THEN** nothing is deleted and they can try again

#### Scenario: Deletion explained first
- **WHEN** a person opens the delete-account screen
- **THEN** it says in plain language what will be removed and that it cannot be undone, before any code is requested

#### Scenario: Rejoining after deletion
- **WHEN** a person whose account was deleted opens a new valid invitation with the same address
- **THEN** a new account is created with no link to the old one
