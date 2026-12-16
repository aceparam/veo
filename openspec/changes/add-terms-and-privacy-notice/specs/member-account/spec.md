## ADDED Requirements

### Requirement: Which notices were emailed is kept with the account

Surface: both. For each member, the service SHALL keep which of the notices
the documents promise were emailed to them, to show which notices were sent,
and SHALL delete it with the account.

#### Scenario: A member deletes their account

- **WHEN** a member who was emailed notices deletes their account
- **THEN** the record of which notices they were emailed is deleted with the account, and the closed-account record holds no notice

### Requirement: The closed-account record is also used for a breach notice

Surface: both. The closed-account record's address SHALL be read for one
purpose besides the two the delete screen gives: to email a former member a
breach notice about their details. Which breach notices were sent SHALL be
kept with the record and deleted with it after 180 days. The delete screen
and the privacy notice SHALL say so.

#### Scenario: A breach after a deletion

- **WHEN** a breach touches the details of someone whose closed-account record is still kept
- **THEN** they are emailed once, in words written for a former member, and which notice was sent is kept with the record and deleted with it

#### Scenario: The delete screen

- **WHEN** a member reads the delete screen
- **THEN** it says the record that is kept may also be used to email them if something goes wrong with their details

#### Scenario: Nothing else reads the record

- **WHEN** the record's address is read
- **THEN** it is read only by the breach notice, and never to recognise someone who joins again
