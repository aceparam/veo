# Spec Delta

## Purpose

How a person proves who they are: invitations that gate who may join, sign-in
by a code sent to their email address, the session that keeps them signed in,
and the limits that protect all of this from abuse.

## ADDED Requirements

### Requirement: An invitation is required to create an account
Surface: both. An account SHALL only be created by a person who presents a
valid invitation. A person without one SHALL be told the product is
invite-only and SHALL NOT be able to create an account by any route.

#### Scenario: Sign-up with a valid invitation
- **WHEN** a person opens a valid invitation and completes sign-up with their email address
- **THEN** an account is created for that address and the invitation is marked as used

#### Scenario: Sign-up without an invitation
- **WHEN** a person with no invitation enters an email address that has no account
- **THEN** no account is created and no email is sent to that address

### Requirement: Invitations are single-use and expire
Surface: both. An invitation SHALL create at most one account and SHALL stop
working 14 days after it was created. An invitation that is used, expired or
unknown SHALL be refused with one message that does not say which of the three
it is.

#### Scenario: Invitation already used
- **WHEN** a person opens an invitation that has already created an account
- **THEN** the app says the invitation is no longer valid and offers sign-in

#### Scenario: Invitation expired
- **WHEN** a person opens an invitation more than 14 days after it was created
- **THEN** the app says the invitation is no longer valid

#### Scenario: Two people race for one invitation
- **WHEN** two sign-ups with the same invitation are completed at the same moment
- **THEN** exactly one account is created and the other person is told the invitation is no longer valid

### Requirement: Creating invitations
Surface: both. Invitations SHALL be created only by the operator, through a
command run on the server side, not through any route a client can call. The
command SHALL print each invitation as a link to the member web app and as a
code that can be pasted into the mobile app. The stored record SHALL NOT allow
the link to be reconstructed.

#### Scenario: Operator creates invitations
- **WHEN** the operator runs the command asking for three invitations
- **THEN** three distinct links and codes are printed, each valid for 14 days

#### Scenario: No client route
- **WHEN** any client calls the API attempting to create an invitation
- **THEN** the API responds with a not-found error

### Requirement: Sign-in by emailed code
Surface: both. To sign in or sign up, a person SHALL enter their email address
and receive a six-digit code by email, valid for 10 minutes. There SHALL be no
passwords. Personal data: the email address is collected because it is the
only way to reach the person and to sign them in; it is kept for the life of
the account.

#### Scenario: Member requests a code
- **WHEN** a person with an account enters their email address
- **THEN** a six-digit code is sent to that address and the app asks for the code

#### Scenario: Address typed in a different case
- **WHEN** a member enters their address with different capitalisation or surrounding spaces
- **THEN** it is treated as the same address

#### Scenario: Not an email address
- **WHEN** a person enters text that is not an email address
- **THEN** the app says so beside the field and no request for a code is made

### Requirement: The same answer whether or not an address can sign in
Surface: both. After an email address is entered, the app and the API SHALL
respond in the same way whether or not the address has an account, so that
nobody can discover who is a member. An address with no account and no valid
invitation SHALL be sent nothing.

#### Scenario: Unknown address
- **WHEN** a person enters an address that has no account, without an invitation
- **THEN** the response and the screen are the same as for a member, and no email is sent

### Requirement: Verifying a code
Surface: both. A correct, unexpired code SHALL sign the person in and SHALL
then stop working. After five wrong attempts the code SHALL stop working and a
new one must be requested. Requesting a new code SHALL make the previous one
stop working.

#### Scenario: Correct code
- **WHEN** a person enters the code they were sent within 10 minutes
- **THEN** they are signed in and shown the home screen

#### Scenario: Wrong code
- **WHEN** a person enters a wrong code
- **THEN** the app says the code is not right and lets them try again, without revealing how many attempts remain to anyone but them

#### Scenario: Too many wrong attempts
- **WHEN** a fifth wrong code is entered
- **THEN** the code stops working and the app asks the person to request a new one

#### Scenario: Expired code
- **WHEN** a person enters a code more than 10 minutes after it was sent
- **THEN** the app says the code has expired and offers to send a new one

#### Scenario: Code reused
- **WHEN** a code that has already signed someone in is entered again
- **THEN** it is refused

### Requirement: The sign-in email
Surface: both. The email carrying a code SHALL state the code, how long it is
valid, that nobody from the service will ever ask for it, and what to do if
the person did not request it. It SHALL contain no tracking image and no link
other than to the product. Its wording SHALL come from the message catalogue.

#### Scenario: Content of the email
- **WHEN** a code is sent
- **THEN** the email contains the code, the 10-minute limit, the warning never to share it, and no tracking image

#### Scenario: Email cannot be delivered
- **WHEN** the email service fails to accept the message
- **THEN** the person is told the code could not be sent and can try again, and no code remains usable

### Requirement: Staying signed in
Surface: both. Signing in SHALL start a session that keeps the person signed
in across visits until they sign out or 90 days pass without use. Personal
data: for each session the service keeps when it started, when it was last
used and which kind of client it is, so that sessions can be ended; it keeps
no location and no device identifier.

#### Scenario: Returning the next day
- **WHEN** a signed-in person closes the app and opens it the next day
- **THEN** they are still signed in

#### Scenario: Long absence
- **WHEN** a person returns after more than 90 days without use
- **THEN** they are asked to sign in again

### Requirement: Session secrets are protected on each surface
Surface: both. On web the session secret SHALL be held where page scripts
cannot read it. On mobile it SHALL be held in the device's protected
credential storage. The service SHALL store only a one-way form of session
secrets, invitation codes and sign-in codes, never the values themselves.

#### Scenario: Web session not readable by scripts
- **WHEN** a script running in the member web app tries to read the session secret
- **THEN** it cannot

#### Scenario: Database read by an outsider
- **WHEN** someone obtains a copy of the stored records
- **THEN** they cannot recover any session secret, invitation code or sign-in code from it

### Requirement: Signing out
Surface: both. A signed-in person SHALL be able to sign out. Signing out SHALL
end that session at once, on the server as well as on the device.

#### Scenario: Sign out
- **WHEN** a person chooses to sign out
- **THEN** they see the sign-in screen and the ended session is refused by the API from then on

### Requirement: Member routes need a session
Surface: both. Every route that reads or changes a member's data SHALL refuse
a request without a valid session with status 401 and code
`sign_in_required`. When the app receives that answer it SHALL return the
person to the sign-in screen and say they need to sign in again.

#### Scenario: No session
- **WHEN** a client calls a member route without a session
- **THEN** the API responds with status 401 and code `sign_in_required`

#### Scenario: Session ends during use
- **WHEN** a call from a signed-in app is answered with `sign_in_required`
- **THEN** the app shows the sign-in screen with a message that the person needs to sign in again

### Requirement: Limits on requesting and trying codes
Surface: both. The API SHALL limit how many codes can be requested for one
address and from one network origin in an hour, answering further requests
with status 429 and code `too_many_requests` and the time to wait. Personal
data: to count requests from one origin the service keeps a keyed one-way
form of the network address for at most 24 hours, and never the address
itself.

#### Scenario: Too many codes for one address
- **WHEN** more than five codes are requested for one address within an hour
- **THEN** further requests are answered with `too_many_requests` and the app tells the person when they can try again

#### Scenario: Limits do not reveal membership
- **WHEN** the limit is reached for an address that has no account
- **THEN** the answer is the same as for an address that has one

### Requirement: Suspended accounts cannot sign in
Surface: both. The operator SHALL be able to suspend an account by a command.
A suspended account's sessions SHALL end at once and it SHALL NOT be able to
sign in until the suspension is lifted.

#### Scenario: Suspension ends sessions
- **WHEN** the operator suspends an account that is signed in
- **THEN** its next request is refused with `sign_in_required`

#### Scenario: Suspended person requests a code
- **WHEN** a suspended person enters their address
- **THEN** the screen is the same as for anyone else and no code is sent

### Requirement: Sign-in secrets stay out of logs
Surface: both. Codes, invitation codes, session secrets and email addresses
SHALL NOT appear in logs or in error responses.

#### Scenario: Failed verification is logged
- **WHEN** a wrong code is submitted
- **THEN** the log entry records that a verification failed, with the request identifier, and contains neither the code nor the email address
