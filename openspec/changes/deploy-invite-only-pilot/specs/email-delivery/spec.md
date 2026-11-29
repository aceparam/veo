# Spec Delta

## Purpose

How the service delivers email to people: which sender it uses, the
conditions under which it will start with a real one, what the email vendor
may do with addresses and messages, and what happens when delivery fails.

## ADDED Requirements

### Requirement: A real sender for the deployed service

Surface: web. The deployed service SHALL send its emails through an email
delivery service. Each email SHALL go to exactly one recipient, the address
the code was requested for, and SHALL be plain text with no links, images or
tracking.

#### Scenario: Code arrives

- **WHEN** a member requests a sign-in code on the deployed service
- **THEN** the email reaches their inbox within one minute, from the product's own sending address

#### Scenario: Address that could name two recipients

- **WHEN** an email is sent to any accepted address
- **THEN** the delivery service is given that address as a single recipient and cannot be made to deliver to a second one

### Requirement: A real sender only starts safely

Surface: web. When the service is configured with any sender other than the
development sender, it SHALL refuse to start unless its signing key is not
the example key and the setting that names the trusted network-address
header is present, whatever address it listens on.

#### Scenario: Real sender, example key

- **WHEN** the service is started with the real sender and the example signing key
- **THEN** it refuses to start with a message naming the key setting

#### Scenario: Real sender, no trusted header

- **WHEN** the service is started with the real sender and no trusted network-address header
- **THEN** it refuses to start with a message naming that setting

#### Scenario: Missing sender credentials

- **WHEN** the service is started with the real sender and no credential or sending address for it
- **THEN** it refuses to start with a message naming the missing setting

### Requirement: Delivery failures do not leak and do not strand a person

Surface: web. When the delivery service refuses an email or does not answer
within 20 seconds, the code SHALL become unusable, the failure SHALL be
logged without the address, and the response the person already received
SHALL be unchanged. The person can ask for a new code.

#### Scenario: Delivery service down

- **WHEN** a member requests a code while the delivery service is unreachable
- **THEN** they see the same screen as always, no usable code exists, and the operator's log shows a delivery failure with no address

#### Scenario: Trying again

- **WHEN** the member asks for a new code after the delivery service is back
- **THEN** the new code arrives and works

### Requirement: What the email vendor holds

Surface: web. Personal data: the email delivery service receives the
recipient's address and the text of each email, to deliver it. It SHALL be
used with open tracking, click tracking and link rewriting off, with a
credential that can only send, and under terms that forbid its own use of
the data. Where it processes the data and how long it keeps it SHALL be
recorded for the privacy notice.

#### Scenario: Tracking

- **WHEN** an email from the service is opened
- **THEN** nothing in it reports the opening to anyone

#### Scenario: Leaked credential

- **WHEN** the sending credential is exposed
- **THEN** it cannot be used to read past emails or the list of recipients, and the runbook says how to replace it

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
