# Proposal

## Why

The pilot planned for mid-December 2026 is invite-only: a handful of people the
founder knows, on the web. Nothing else in the pilot can be built until a
person can prove who they are, so sign-in comes first. Phone OTP is not
available yet, because SMS sender registration in India needs a registered
company, so the pilot signs people in by email.

This change is for the first invited members and for the founder who invites
them. It succeeds when an invited person can open their invitation on a phone
browser, create an account in under two minutes, come back the next day and
sign in again, and delete the account if they wish, and when nobody without an
invitation can create an account at all.

## What Changes

- Add invitations: single-use links the founder creates from the command
  line. An account can only be created through a valid invitation.
- Add sign-in by a six-digit code sent to the person's email address. There
  are no passwords.
- Add sessions that keep a person signed in across visits, and sign-out.
- Show a short notice at sign-up and record three separate agreements: a
  declaration of being 18 or older, consent to the email address being used
  to sign in, and acceptance of the terms, each with its version.
- Add account deletion from inside the app. A closed-account record is kept
  for 180 days and then removed.
- Extend the shared contract, route table and API client, which only handle
  read-only routes today, to routes that change things.
- Change what the member app shows on start-up: a signed-out person sees the
  sign-in screen instead of the home screen.
- Make "works at phone width" a tested requirement for every member web
  screen, and run the member web browser tests at phone size.
- Add limits on how often codes can be requested and tried.

Surfaces: web and mobile. The pilot uses the web. The same screens are built
for Android and iOS from the shared codebase and checked by component tests,
but nothing is released to an app store and nothing has run on a device.

Sensitive areas, so the right personas review:

- **Authentication:** yes. This is the whole change.
- **Personal data:** yes, for the first time. Email address, the agreements
  a person gave, session records, a record of account events, a
  closed-account record after deletion, and short-lived data for limiting
  abuse. Each has a stated retention period in the specs.
- **User-facing legal text:** partly. The sign-up screen links to the terms
  and the privacy notice and records acceptance of a named version. The
  documents themselves are a separate change.
- **Payments:** no.

Out of scope, each a later change:

- Profiles, former employers, groups, questions and answers.
- Members inviting other people. Only the founder creates invitations here.
- The text of the terms, the privacy notice and the community rules, and
  their review by a lawyer. These must exist before the pilot opens.
- Choosing and configuring the service that delivers email, and deployment.
  Here, codes go to a local development inbox and to a test double.
- Phone OTP, passkeys, sign-in with Google or Apple.
- Opening an invitation link directly in the installed mobile app. On mobile
  the invitation code is pasted in.
- A moderation console. Suspending an account is a command for now.

## Capabilities

### New Capabilities

- `member-sign-in`: invitations, sign-in by emailed code, sessions, sign-out,
  and the limits that protect them from abuse.
- `member-account`: what an account is, the consents recorded when it is
  created, and deleting it.

### Modified Capabilities

- `member-app-shell`: start-up now leads a signed-out person to sign-in, and
  every web screen must work at phone width. This capability is defined by the
  change `establish-product-foundation`, which has to be archived before this
  one so that its spec exists to modify.

## Impact

- `apps/api`: new modules for invitations, sign-in codes, sessions, accounts
  and rate limits; the first database tables and migrations; a command to
  create invitations and one to suspend an account; cross-origin settings
  change to allow sign-in from the member web app.
- `packages/contract`: new routes and schemas, added without changing
  existing ones; the OpenAPI baseline grows.
- `packages/api-client`: sign-in, session and account calls.
- `packages/i18n`: wording for the new screens and for the sign-in email.
- `apps/member`: sign-in, invitation, code entry, home (signed in), account
  and delete-account screens; secure storage of the session on mobile.
- New dependency for mobile secure storage (Expo's own module).
- Personal data is stored for the first time, so the privacy notice must
  describe it before the pilot opens.
