# Spec Delta

## Purpose

How the service delivers email to people: which sender it uses, the
conditions under which it will start with a real one, what the email vendor
holds about people and for how long, and what happens when delivery fails.
What an email says belongs to the capability that sends it.

## ADDED Requirements

### Requirement: A real sender for the deployed service

Surface: web. The deployed service SHALL hand each email to an email
delivery service, addressed to exactly one recipient: the address the code
was requested for. It SHALL NOT retry, and SHALL NOT be configurable to send
anywhere but the chosen delivery service.

#### Scenario: Code handed over

- **WHEN** a member requests a sign-in code on the deployed service
- **THEN** the delivery service accepts one email for that address, from the product's own sending address, with replies directed to the contact address

#### Scenario: One recipient only

- **WHEN** an email is sent to any accepted address
- **THEN** the delivery service is given that address as a single recipient, never as text it could read as two

#### Scenario: Delivery checked before opening

- **WHEN** the service is first deployed
- **THEN** a sign-in email has been received, not as spam, at a mailbox of each mail provider the invited people use, before anyone is invited

### Requirement: A real sender only starts safely

Surface: web. With any sender other than the development sender, the service
SHALL refuse to start with the example signing key, without the setting that
names the trusted caller's-address header, without the sender's credential
and sending address, or with certificate checking switched off for the
database or for the process. The deployed image SHALL NOT be able to start
with the development sender.

#### Scenario: Real sender, example key

- **WHEN** the service is started with the real sender and the example signing key
- **THEN** it refuses to start with a message naming the key setting

#### Scenario: Real sender, no trusted header

- **WHEN** the service is started with the real sender and no trusted caller's-address header
- **THEN** it refuses to start with a message naming that setting

#### Scenario: Missing sender credentials

- **WHEN** the service is started with the real sender and no credential or sending address for it
- **THEN** it refuses to start with a message naming the missing setting

#### Scenario: Certificate checking switched off

- **WHEN** the service is started with the real sender and a database address that skips certificate verification
- **THEN** it refuses to start with a message naming the setting

#### Scenario: Development sender in the image

- **WHEN** the deployed image is started with the development sender
- **THEN** it refuses to start

### Requirement: Delivery failures do not leak and do not strand a person

Surface: web. When the delivery service refuses an email, has no allowance
left, or does not answer within 20 seconds, the code SHALL become unusable,
the failure SHALL be logged without the address and without the delivery
service's answer, and the response the person already received SHALL be
unchanged. The person can ask for a new code.

#### Scenario: Delivery service down

- **WHEN** a member requests a code while the delivery service is unreachable
- **THEN** they see the same screen as always, no usable code exists, and the operator's log shows a delivery failure with no address

#### Scenario: Allowance used up

- **WHEN** the delivery service refuses an email because the day's allowance is spent
- **THEN** the same happens as when it is unreachable, and members who are already signed in are unaffected

#### Scenario: Trying again

- **WHEN** the member asks for a new code after the delivery service is back
- **THEN** the new code is handed over and works

### Requirement: What the email vendor holds

Surface: web. Personal data: the delivery service receives the recipient's
address and each email's text, to deliver it, and keeps them for no more
than 30 days after sending. It SHALL be used with tracking and link
rewriting off, with no feature that stores more, with a credential that can
only send, and under terms that forbid its own use of the data. Where it
processes the data SHALL be recorded for the privacy notice.

#### Scenario: Tracking

- **WHEN** an email from the service is opened
- **THEN** nothing in it reports the opening to anyone

#### Scenario: After an account is deleted

- **WHEN** a member deletes their account
- **THEN** the vendor's records of emails sent to their address expire within the stated period, and the delete-account screen and the privacy notice say so

#### Scenario: An address the vendor will no longer send to

- **WHEN** the vendor has put an address on its own do-not-send list, because an email to it bounced or was reported as unwanted
- **THEN** the operator finds the entry in the weekly look and removes it, removes it in any case when that account is deleted, and the privacy notice says that such a list exists and is not subject to the stated period

#### Scenario: Leaked credential

- **WHEN** the sending credential is exposed
- **THEN** it cannot be used to read past emails or the list of recipients, and the runbook says how to replace it

#### Scenario: The vendor's dashboard

- **WHEN** anyone other than the founder tries to sign in to the delivery service's account
- **THEN** they are stopped by a second sign-in step, and no other user or full-access credential exists on the account

### Requirement: The sending domain is authenticated

Surface: web. Email SHALL be sent from an address at the product's own
domain, with SPF, DKIM and DMARC published so that receiving mail services
can verify it, and with a policy that tells them to reject mail that fails.

#### Scenario: Genuine email

- **WHEN** a sign-in email reaches a Gmail mailbox
- **THEN** Gmail's message details show SPF, DKIM and DMARC as passing

#### Scenario: Forged email

- **WHEN** someone else sends an email claiming to be from the product's sending address
- **THEN** receiving mail services are told to reject it
