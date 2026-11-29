# Spec Delta

## Purpose

How a person proves who they are: invitations that gate who may join, sign-in
by a code sent to their email address, the session that keeps them signed in,
and the limits that protect all of this from abuse.

## ADDED Requirements

### Requirement: An invitation is required to create an account
Surface: both. An account SHALL only be created by a person who presents a
valid invitation. A person without one SHALL NOT be able to create an account
by any route.

#### Scenario: Sign-up with a valid invitation
- **WHEN** a person opens a valid invitation and completes sign-up with their email address
- **THEN** an account is created for that address and the invitation is marked as used

#### Scenario: Sign-up without an invitation
- **WHEN** a person with no invitation enters an email address that has no account
- **THEN** no account is created and no email is sent to that address

### Requirement: Invitations are single-use and expire
Surface: both. An invitation SHALL create at most one account and SHALL stop
working 14 days after it was created, or at once when the operator revokes
it. An invitation that is used, expired, revoked or unknown SHALL be refused
with one message that does not say which it is. An invitation that has been
used SHALL stay used even if the account it created is later deleted.

#### Scenario: Invitation no longer valid
- **WHEN** a person opens an invitation that is used, expired or revoked
- **THEN** the app says the invitation is no longer valid and offers sign-in

#### Scenario: Two people race for one invitation
- **WHEN** two sign-ups with the same invitation are completed at the same moment
- **THEN** exactly one account is created and the other person is told the invitation is no longer valid

#### Scenario: Account deleted after using an invitation
- **WHEN** the account created by an invitation is deleted and the invitation is opened again
- **THEN** it is refused as no longer valid

### Requirement: Creating and revoking invitations
Surface: both. Invitations SHALL be created and revoked only by the operator,
through commands, never through a route a client can call. Creating one SHALL
print a link to the member web app, with the code in the part of the address
that browsers do not send to servers, and the code itself for pasting into
the mobile app.

#### Scenario: Operator creates invitations
- **WHEN** the operator runs the command asking for three invitations
- **THEN** three distinct links and codes are printed, each valid for 14 days

#### Scenario: Operator revokes an invitation
- **WHEN** the operator revokes an unused invitation
- **THEN** it is refused from then on

#### Scenario: No client route
- **WHEN** any client calls the API attempting to create an invitation
- **THEN** the API responds with a not-found error

### Requirement: What an invitation record holds
Surface: both. An invitation record SHALL hold nothing about the invited
person. The operator MAY attach a label of 1 to 24 lower-case letters, digits
or hyphens, and the command SHALL refuse anything else. Personal data: none
until the invitation is used, when it is linked to the account it created.
The record is deleted 30 days after the invitation is used or expires.

#### Scenario: Label that could describe a person
- **WHEN** the operator gives a label containing a space, a capital letter or more than 24 characters
- **THEN** the command refuses and creates nothing

### Requirement: Sign-in by emailed code
Surface: both. To sign in or sign up, a person SHALL enter their email address
and receive a six-digit code by email, valid for 10 minutes. There SHALL be no
passwords. Personal data: the email address is collected to send sign-in codes
and essential notices about the account, and is kept for the life of the
account.

#### Scenario: Member requests a code
- **WHEN** a person with an account enters their email address
- **THEN** a six-digit code is sent to that address and the app asks for the code

#### Scenario: Address typed in a different case
- **WHEN** a member enters their address with different capitalisation or surrounding spaces
- **THEN** it is treated as the same address

#### Scenario: Not an email address
- **WHEN** a person enters text that is not an email address
- **THEN** the app says so beside the field and no request for a code is made

#### Scenario: Address with characters the service does not accept
- **WHEN** a person enters an address containing anything other than unaccented letters, digits and the characters `.`, `_`, `%`, `+` and `-` before the `@`, or anything other than unaccented letters, digits, `.` and `-` after it
- **THEN** it is treated as not an email address, by the app and by the API

### Requirement: Advice to use a personal address
Surface: both. The screens that ask for an email address SHALL advise the
person to use a personal address and not one provided by an employer, because
an employer can read a work mailbox and may close it.

#### Scenario: Advice shown
- **WHEN** a person reaches a screen that asks for their email address
- **THEN** the advice to use a personal address is shown beside the field

### Requirement: The same answer whether or not an address can sign in
Surface: both. After an email address is entered, the app and the API SHALL
respond identically whether or not the address has an account, a valid
invitation, a suspension or a failed delivery, so that nobody can discover
who is a member. The API SHALL answer before it sends or stores anything, and
SHALL do the same work in every case up to that point.

#### Scenario: Unknown address
- **WHEN** a person enters an address that has no account, without an invitation
- **THEN** the response and the screen are the same as for a member, and no email is sent

#### Scenario: Invalid invitation with a member's address
- **WHEN** a code is requested with a member's address and an invitation that is not valid
- **THEN** the response is the same as for any other request

#### Scenario: Email cannot be delivered
- **WHEN** the email service fails to accept the message
- **THEN** the code is made unusable, the failure is recorded for the operator, and the person sees the same screen, which always offers to send a code again

### Requirement: Verifying a code
Surface: both. A correct, unexpired code SHALL sign the person in and SHALL
then stop working. A code SHALL stop working after five wrong attempts, even
when attempts arrive at the same moment, and when a newer code is requested.
A code that is wrong, expired, used, superseded or exhausted SHALL be refused
with one answer, `code_not_accepted`, that does not say which.

#### Scenario: Correct code
- **WHEN** a person enters the code they were sent within 10 minutes
- **THEN** they are signed in and shown the home screen

#### Scenario: Code not accepted
- **WHEN** a person enters a code that is wrong, expired, already used or superseded
- **THEN** the app says the code did not work and offers to send a new one, and what they typed elsewhere is kept

#### Scenario: Five wrong attempts
- **WHEN** five wrong codes have been entered for one code, including several at the same moment
- **THEN** the code no longer works even if the right one is entered next

#### Scenario: Code past its time
- **WHEN** ten minutes have passed on the code entry screen
- **THEN** the app itself says the code has expired and offers to send a new one

#### Scenario: Code used for the wrong purpose
- **WHEN** a code sent for signing in is presented to confirm deleting an account
- **THEN** it is refused

### Requirement: The sign-in email
Surface: both. The email carrying a code SHALL state the code, how long it is
valid, that nobody from the service will ever ask for it, and what to do if
the person did not request it. Its subject SHALL NOT contain the code or say
what the product is for. It SHALL contain no tracking image and no link other
than to the product. Its wording SHALL come from the message catalogue.

#### Scenario: Content of the email
- **WHEN** a code is sent
- **THEN** the email contains the code, the 10-minute limit, the warning never to share it, and no tracking image, and its subject does not contain the code

### Requirement: Staying signed in
Surface: both. Signing in SHALL start a session that lasts until the person
signs out, 90 days pass without use, or 180 days pass since it began.
Personal data: for each session the service keeps when it started, when it
was last used and which kind of client it is, which decides how the session
is carried; it keeps no location and no device identifier. Ended and expired
session records are deleted within 30 days.

#### Scenario: Returning the next day
- **WHEN** a signed-in person closes the app and opens it the next day
- **THEN** they are still signed in

#### Scenario: Long absence
- **WHEN** a person returns after more than 90 days without use
- **THEN** they are asked to sign in again

#### Scenario: Very old session
- **WHEN** a session reaches 180 days since it began, however recently it was used
- **THEN** the person is asked to sign in again

### Requirement: Session secrets are protected on each surface
Surface: both. On web the session secret SHALL be held where page scripts
cannot read it and SHALL never appear in a response body sent to a browser,
whatever platform the request claims to be. On mobile it SHALL be held in the
device's protected credential storage. A session SHALL be accepted only
through the channel it was issued for. The service SHALL store only a one-way
form of session secrets, invitation codes and sign-in codes.

#### Scenario: Web session not readable by scripts
- **WHEN** a script running in the member web app tries to read the session secret
- **THEN** it cannot

#### Scenario: Browser claiming to be a mobile app
- **WHEN** a request from a browser page identifies itself as a mobile platform and signs in
- **THEN** the response body does not contain the session secret

#### Scenario: Database read by an outsider
- **WHEN** someone obtains a copy of the stored records
- **THEN** they cannot recover any session secret, invitation code or sign-in code from it

### Requirement: Only the member web app may use a web session
Surface: web. The API SHALL accept a request that carries a web session only
when it comes from the configured address of the member web app. The public
site and every other origin SHALL NOT be able to make a signed-in request.
Responses to sign-in and account requests SHALL be marked as not to be
stored by browsers or intermediaries.

#### Scenario: Request from another origin
- **WHEN** a page on any origin other than the member web app makes a request that carries a member's web session
- **THEN** the API refuses it

#### Scenario: Responses not stored
- **WHEN** the API answers a sign-in or account request
- **THEN** the response instructs that it must not be stored

### Requirement: Signing out
Surface: both. A signed-in person SHALL be able to sign out. Signing out SHALL
end that session at once, on the server as well as on the device.

#### Scenario: Sign out
- **WHEN** a person chooses to sign out
- **THEN** they see the sign-in screen and the ended session is refused by the API from then on

### Requirement: Member routes need a session
Surface: both. Every route that reads or changes a member's data SHALL refuse
a request without a valid session with status 401 and code
`sign_in_required`. When the app receives that answer during use it SHALL
return the person to the sign-in screen and say they need to sign in again.

#### Scenario: No session
- **WHEN** a client calls a member route without a session
- **THEN** the API responds with status 401 and code `sign_in_required`

#### Scenario: Session ends during use
- **WHEN** a call from a signed-in app is answered with `sign_in_required`
- **THEN** the app shows the sign-in screen with a message that the person needs to sign in again

### Requirement: Limits on requesting and trying codes
Surface: both. The API SHALL limit, per hour, how many codes can be requested
for one address and how many requests one network origin can make to each of
the code, verification, invitation-check and deletion routes, answering
beyond a limit with status 429, code `too_many_requests` and the time to
wait. Limits for signing in and for deleting an account SHALL be counted
separately.

#### Scenario: Too many codes for one address
- **WHEN** more than five codes are requested for one address within an hour
- **THEN** further requests are answered with `too_many_requests` and the app tells the person when they can try again

#### Scenario: Limits do not reveal membership
- **WHEN** the limit is reached for an address that has no account
- **THEN** the answer is the same as for an address that has one

#### Scenario: Sign-in limit does not block deletion
- **WHEN** the sign-in limit for an address has been reached
- **THEN** a signed-in member with that address can still request a code to delete their account

### Requirement: What the limits store
Surface: both. Personal data: to count requests the application keeps, for at
most 24 hours, a keyed one-way form of each email address entered, including
addresses of people who are not members, and of each network address. The
application SHALL never store or log the network address itself. This
describes the application only; what the hosting and email services record
is governed by the deployment.

#### Scenario: Stored limit records
- **WHEN** the stored limit records are examined
- **THEN** they contain no email address and no network address, and none is older than 24 hours

### Requirement: Short-lived sign-in records
Surface: both. Personal data: a pending code record holds the email address
it was sent to and, for sign-up, the consents the person gave. It SHALL be
deleted when the code is used and otherwise within 24 hours. No record SHALL
be created when no email is sent.

#### Scenario: Person never completes sign-up
- **WHEN** a person requests a sign-up code and never enters it
- **THEN** their email address is gone from the service within 24 hours

#### Scenario: Nothing sent, nothing stored
- **WHEN** a code is requested for an address that is sent nothing
- **THEN** no record of that address is created beyond the keyed limit count

### Requirement: Suspended accounts cannot sign in
Surface: both. The operator SHALL be able to suspend an account and to end
all of an account's sessions, each by a command. A suspended account's
sessions SHALL end at once and it SHALL NOT be able to sign in until the
suspension is lifted. A code sent before a suspension SHALL NOT work after
it. Personal data: the suspended status is kept with the account.

#### Scenario: Suspension ends sessions
- **WHEN** the operator suspends an account that is signed in
- **THEN** its next request is refused with `sign_in_required`

#### Scenario: Suspended person requests a code
- **WHEN** a suspended person enters their address
- **THEN** the screen is the same as for anyone else and no code is sent

#### Scenario: Code issued before suspension
- **WHEN** a member is suspended after a code was sent and then enters that code
- **THEN** it is refused

### Requirement: A way to reach the operator
Surface: both. The sign-in screen and every email SHALL show a contact
address and how soon a reply can be expected, so that a person who cannot
sign in, including a suspended person, can ask about their account or ask
for it to be deleted.

#### Scenario: Contact shown when signed out
- **WHEN** a person who is not signed in looks at the sign-in screen
- **THEN** they can see the contact address and the expected time for a reply

### Requirement: Sign-in secrets stay out of logs
Surface: both. Codes, invitation codes, session secrets and email addresses
SHALL NOT appear in logs or in error responses. The one exception is the
development email sender, which prints messages for a developer to read and
SHALL only be usable when the service is explicitly configured for it and
listens on the local machine alone.

#### Scenario: Failed verification is logged
- **WHEN** a wrong code is submitted
- **THEN** the log entry records that a verification failed, with the request identifier, and contains neither the code nor the email address

#### Scenario: Development sender on a reachable server
- **WHEN** the service is configured with the development email sender and an address other than the local machine
- **THEN** it refuses to start, whatever other settings say

#### Scenario: No sender configured
- **WHEN** the service starts without an email sender chosen
- **THEN** it refuses to start with a message naming the setting

### Requirement: A record of account events
Surface: both. The service SHALL record when an account is created, signed
in to, suspended, restored or deleted, and when an operator command acts on
it. Personal data: each record holds the account's identifier, the kind of
event and the time, and nothing else. Records are deleted after 90 days, or
when the account is deleted, except the record of the deletion itself.

#### Scenario: Sign-in recorded
- **WHEN** a member signs in
- **THEN** a record is stored with their account identifier, the event kind and the time, and no network address
