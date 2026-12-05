# Spec Delta

## MODIFIED Requirements

### Requirement: Sign-in by emailed code
Surface: both. To sign in or sign up, a person SHALL enter their email address
and receive an eight-digit code by email, valid for 10 minutes. There SHALL be
no passwords. Every code the service issues, to sign in, to sign up or to
confirm deleting an account, SHALL have eight digits. The API SHALL go on
accepting a six-digit code in the shape of a request, for clients built
before this change; since no six-digit code is issued after it, such a code
is refused as not accepted once the codes issued before it have expired.
Spaces and hyphens inside a code SHALL be ignored.
Personal data: the email address is collected to send sign-in codes and
essential notices about the account, and is kept for the life of the
account.

#### Scenario: Member requests a code
- **WHEN** a person with an account enters their email address
- **THEN** an eight-digit code is sent to that address and the app asks for the code

#### Scenario: A six-digit code
- **WHEN** a client sends a code of six digits more than ten minutes after this change is deployed
- **THEN** the request has a valid shape and the code is refused as not accepted, as any wrong code is

#### Scenario: A code typed with a space
- **WHEN** a person types or pastes the code with a space or hyphen in the middle
- **THEN** it is treated as the same eight digits

#### Scenario: Address typed in a different case
- **WHEN** a member enters their address with different capitalisation or surrounding spaces
- **THEN** it is treated as the same address

#### Scenario: Not an email address
- **WHEN** a person enters text that is not an email address
- **THEN** the app says so beside the field and no request for a code is made

#### Scenario: Address with characters the service does not accept
- **WHEN** a person enters an address containing anything other than unaccented letters, digits and the characters `.`, `_`, `%`, `+` and `-` before the `@`, or anything other than unaccented letters, digits, `.` and `-` after it
- **THEN** it is treated as not an email address, by the app and by the API

### Requirement: The same answer whether or not an address can sign in
Surface: both. After an email address is entered, the app and the API SHALL
respond identically whether or not the address has an account, a valid
invitation, a suspension, a code waiting or a failed delivery, so that nobody
can discover who is a member. The API SHALL answer before it sends or stores
anything, and SHALL do the same work in every case up to that point. The
routes that request a code, verify a code and confirm deleting an account
SHALL give no answer, other than a refusal of the request's shape or a
reached limit, sooner than a fixed time after the request arrived, a time
longer than the slowest normal answer, so that how long an answer takes does
not depend on what it means.

#### Scenario: Unknown address
- **WHEN** a person enters an address that has no account, without an invitation
- **THEN** the response and the screen are the same as for a member, and no email is sent

#### Scenario: Invalid invitation with a member's address
- **WHEN** a code is requested with a member's address and an invitation that is not valid
- **THEN** the response is the same as for any other request

#### Scenario: Email cannot be delivered
- **WHEN** the email service fails to accept the message
- **THEN** the code is made unusable, the failure is recorded for the operator, and the person sees the same screen, which always offers to send a code again

#### Scenario: How long a refusal takes
- **WHEN** wrong codes are presented many times for an address with a code waiting and for an address without one
- **THEN** the two sets of response times cannot be told apart, and none is shorter than the fixed time

### Requirement: Verifying a code
Surface: both. A correct, unexpired code SHALL sign the person in and SHALL
then stop working. A code SHALL stop working after five wrong attempts, even
when attempts arrive at the same moment, and when a newer code is requested.
A code that is wrong, expired, used, superseded or exhausted SHALL be refused
with one answer, `code_not_accepted`, that does not say which. After three
wrong codes for one address within a count of 11 hours less a minute, the API SHALL refuse each
further attempt for that address with `too_many_requests` and the time to
wait until a wait has passed: one minute after the third wrong code, twice
the previous wait after each further one, and never more than an hour. An
attempt refused this way SHALL be neither compared nor counted. A correct
code that passes every check SHALL clear the count; a code that matched but
was refused, for example for a suspended account, SHALL count as wrong and
SHALL NOT clear it. Codes to sign in or sign up and codes to confirm
deleting an account SHALL be counted separately, and the count SHALL be kept
in the same way whether or not the address has an account or a code waiting.

#### Scenario: Correct code
- **WHEN** a person enters the code they were sent within 10 minutes
- **THEN** they are signed in and shown the home screen

#### Scenario: Code not accepted
- **WHEN** a person enters a code that is wrong, expired, already used or superseded
- **THEN** the app says the code did not work and offers to send a new one, and what they typed elsewhere is kept

#### Scenario: Five wrong attempts
- **WHEN** five wrong codes have been entered for one code, including several at the same moment
- **THEN** the code no longer works even if the right one is entered next

#### Scenario: Waiting after repeated wrong codes
- **WHEN** a third wrong code has been entered for an address within 11 hours less a minute
- **THEN** the next attempt within a minute is refused with the time to wait, the app says when the person can try again, and the code is not compared

#### Scenario: The wait grows
- **WHEN** wrong codes go on being entered for one address after each wait has passed
- **THEN** each wait is twice the one before, up to an hour

#### Scenario: A correct code clears the count
- **WHEN** the right code is entered once a wait has passed
- **THEN** the person is signed in and the next wrong code for that address starts the count again

#### Scenario: Waits reveal nothing
- **WHEN** wrong codes are entered for an address that has no account
- **THEN** the waits and answers are the same as for a member's address

#### Scenario: Waits for signing in do not block deletion
- **WHEN** an address is waiting after wrong sign-in codes
- **THEN** a signed-in member with that address can still confirm deleting their account with a deletion code

#### Scenario: Waiting while deleting an account
- **WHEN** three wrong deletion codes have been entered and the member enters another within a minute
- **THEN** the app says when they can try again, and the account is not deleted

#### Scenario: The operator clears a wait
- **WHEN** a member who is made to wait asks the operator for help
- **THEN** the operator can clear every wait with a command that takes no address, and the member can try a code at once

#### Scenario: Code past its time
- **WHEN** ten minutes have passed on the code entry screen
- **THEN** the app itself says the code has expired and offers to send a new one

#### Scenario: Code used for the wrong purpose
- **WHEN** a code sent for signing in is presented to confirm deleting an account
- **THEN** it is refused

### Requirement: What the limits store
Surface: both. Personal data: to count requests and wrong codes the
application keeps, for at most 24 hours, a keyed one-way form of each email
address entered, including addresses of people who are not members, and of
each network address, with the counts. The application SHALL never store or
log the network address itself. This describes the application only; what
the hosting and email services record is governed by the deployment.

#### Scenario: Stored limit records
- **WHEN** the stored limit records are examined
- **THEN** they contain no email address and no network address, and none is older than 24 hours

#### Scenario: The count of wrong codes
- **WHEN** wrong codes have been entered for an address
- **THEN** what is stored is a keyed one-way form of the address under a key that changes every day, the count, when the count began and when the next try is allowed, and it is deleted within 24 hours of when the count began
