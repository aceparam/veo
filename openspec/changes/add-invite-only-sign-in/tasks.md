# Tasks

## 1. Contract, wording and client

- [ ] 1.1 Add the new routes, request and response schemas and the four new error codes to `packages/contract`, regenerate the OpenAPI baseline, and verify the contract check reports the change as compatible
- [ ] 1.2 Add the wording for every new screen, every error message and the sign-in email to `packages/i18n`, and verify by test that each new key has English wording and that the product name still appears in one entry only
- [ ] 1.3 Add sign-in, session and account calls to `packages/api-client`, sending credentials on web and the bearer header on mobile; verify with unit tests against a stubbed server for each call, including `sign_in_required` and `too_many_requests`
- [ ] 1.4 Update the READMEs of the three packages for the additions and verify their examples compile

## 2. API: storage and secrets

- [ ] 2.1 Add the migration creating the member, invitation, sign-in code, session, consent and rate-limit tables; verify it applies to an empty database, is safe to run twice, and that deleting a member removes its sessions, codes and consents
- [ ] 2.2 Add secret generation, hashing and constant-time comparison, and the required `SIGN_IN_CODE_KEY` setting; verify by test that stored values never equal the secrets, that a short key stops start-up with a message naming it, and that `.env.example` holds only a placeholder
- [ ] 2.3 Add the rate-limit module counting in Postgres with daily-keyed hashes and removal after 24 hours; verify by test the limits, the reset after the window, and that no network address is stored

## 3. API: invitations, sign-in and sessions

- [ ] 3.1 Add the `invite:create` command and the invitation check route; verify by test that links and codes are printed, that used, expired and unknown codes are refused alike, and that no client route can create one
- [ ] 3.2 Add the email sender interface with the development sender and the test double, and the sign-in email built from the catalogue; verify its content by test and that start-up refuses the development sender in production
- [ ] 3.3 Add the request-a-code route covering member, invited newcomer with consents, and everyone else; verify by test that all cases return the same response, that nothing is sent to an address with no account and no invitation or to a suspended member, and that a delivery failure leaves no usable code
- [ ] 3.4 Add the verify-a-code route that starts a session and, for sign-up, creates the account, uses the invitation and stores the consents in one transaction; verify by test each scenario: correct, wrong, fifth wrong, expired, reused, superseded by a newer code, missing consents, and two sign-ups racing for one invitation
- [ ] 3.5 Add session checking for member routes, with the cookie on web and the bearer header on mobile, the 90-day limit and the hourly last-used update; verify by test `sign_in_required` for missing, ended and expired sessions and that the web response body never contains the secret
- [ ] 3.6 Add sign-out; verify by test that the session is refused afterwards
- [ ] 3.7 Change the cross-origin settings to allow credentials, the new methods and `Content-Type` for configured origins only; verify by test that a configured origin succeeds with credentials and an unknown origin does not
- [ ] 3.8 Add `account:suspend` and `account:restore`; verify by test that suspension ends sessions at once and that a suspended address is sent no code
- [ ] 3.9 Verify by test that codes, invitation codes, session secrets and email addresses appear in no log line and no error response across the flows above
- [ ] 3.10 Update `apps/api/README.md` and `.env.example` for the new settings and commands, and verify each documented command runs as written

## 4. API: account

- [ ] 4.1 Add the account route returning email and join date; verify by test with and without a session
- [ ] 4.2 Add the deletion-code and delete-account routes; verify by test that a correct fresh code removes the member, sessions, codes and consents and frees the invitation link, that a wrong code deletes nothing, and that the address can join again with a new invitation

## 5. Member app: screens

- [ ] 5.1 Change start-up to show sign-in to a signed-out person and the home screen with their email address to a signed-in one, and return to sign-in with a message when any call answers `sign_in_required`; verify with component tests on Android and iOS
- [ ] 5.2 Build the invitation, sign-up (email and three unticked consents with links) and sign-in screens; verify with component tests that a missing consent is named, that an invalid address is refused beside the field, and that nothing typed is lost on an error
- [ ] 5.3 Build the code entry screen with a numeric keypad, paste support, resend, and messages for wrong, expired and too-many-attempts; verify with component tests for each message
- [ ] 5.4 Build the account screen with sign-out, and the delete-account screens that explain what is removed before a code is requested; verify with component tests including a wrong confirmation code
- [ ] 5.5 Mobile: keep the session in protected device storage and send it as a bearer header; verify with component tests that it is read at start-up, removed on sign-out and never written to ordinary storage
- [ ] 5.6 Verify by component test that every new control has a role and a spoken name, that errors are announced, that touch targets are at least 48 by 48, and that every screen shows its full text at the largest font scale

## 6. Member app: web and phone width

- [ ] 6.1 Web: add a phone-sized project (360 by 740, touch) to the member web browser tests and run every existing and new screen in it; verify there is no sideways scrolling and every control is usable
- [ ] 6.2 Web: add browser tests for the full sign-up, sign-in, sign-out and delete-account journeys with the API stubbed, in both sizes, with axe; verify no violations and that keyboard-only use works
- [ ] 6.3 Web: verify by browser test that the code field asks for a numeric keypad and stays visible with the continue control when focused at phone size
- [ ] 6.4 Web: verify by browser test that page scripts cannot read the session secret
- [ ] 6.5 Update `apps/member/README.md` for the new screens, settings and test commands, and verify the documented commands run as written

## 7. Integration checks

- [ ] 7.1 Extend the real-API integration test: create an invitation with the command, sign up through the member web app at phone size reading the code from the development inbox, reload and remain signed in, sign out, sign in again, and delete the account; verify it passes against a real Postgres
- [ ] 7.2 Verify against the running API that an address with no account and no invitation, and a suspended member, both receive the same response as a member and no email
- [ ] 7.3 Run the full check set (`pnpm lint`, `pnpm typecheck`, `pnpm test`, member browser and integration tests, contract check, licence check, secret scan, `openspec validate --all --strict`) and verify everything passes, then confirm a green CI run on the branch
- [ ] 7.4 Have the security-engineer persona review the finished code, record what it raises in the Review section of `design.md`, and resolve or record every blocker

## 8. Checks that need a person

- [ ] 8.1 Web: on a real phone, go through sign-up, sign-in and delete account in the phone's browser and confirm every screen is readable and usable. Needs the deployment change, since a phone cannot reach a development machine

## Workflow follow-up

- Archive `establish-product-foundation` before this change, so that the `member-app-shell` spec this change modifies exists.
- The terms and privacy notice, the email delivery service and deployment are separate changes that must land before the pilot opens.
