# Spec Delta

## MODIFIED Requirements

### Requirement: An account holds only what sign-in needs
Surface: both. At sign-up the service SHALL collect only the person's email
address and the three agreements. It SHALL NOT ask for a name, phone number,
date of birth or any other detail at sign-up. Profile details are added, if
at all, only after joining and only by the member's choice, as the
`member-profiles` capability describes.

#### Scenario: Sign-up form
- **WHEN** a person goes through sign-up
- **THEN** the only detail they are asked to type is their email address and the code sent to it

#### Scenario: Joining does not create a profile
- **WHEN** a person finishes sign-up
- **THEN** no profile exists for them until they create one, and nobody else can see that their account exists

### Requirement: Seeing your account
Surface: both. A signed-in person SHALL be able to open an account screen
showing the email address they signed up with, the date they joined and what
they agreed to and when, including the agreement to show a profile if they
gave it, with a link to their profile while profiles are on, and the controls
to sign out and to delete the account.

#### Scenario: Account screen
- **WHEN** a signed-in person opens their account
- **THEN** they see their email address, the date they joined, the three agreements with their dates, a sign-out control and a delete-account control

#### Scenario: Account screen with a profile
- **WHEN** a signed-in member who has a profile opens their account while profiles are on
- **THEN** they also see the agreement to show their profile with its date, and a link to "Your profile"
