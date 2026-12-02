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
