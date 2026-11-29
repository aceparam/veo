# Tasks

## 1. Accounts and names only the founder can create

- [ ] 1.1 Founder: confirm the eight decisions listed at the end of `design.md` and record each answer there; verify none is left marked as waiting
- [ ] 1.2 Founder: buy the holding domain at the registrar and turn on two-step sign-in for the account; verify the domain resolves to the registrar's name servers
- [ ] 1.3 Founder: create the host account with a card that allows international recurring charges, and turn on two-step sign-in; verify a server can be created (the account is not on hold)
- [ ] 1.4 Founder: create the email delivery account, add the sending domain, paste the DNS records from the checklist, confirm open and click tracking are off, and create a credential limited to sending from that domain; verify the service shows the domain as verified
- [ ] 1.5 Founder: create the contact mailbox; verify a message sent to it arrives
- [ ] 1.6 Founder: save dated copies of the host's and the email service's data processing terms outside the repository; verify both files exist

## 2. API: the real sender and stricter start-up checks

- [ ] 2.1 Add the Resend sender behind the email sender interface, as one HTTPS request with a single structured recipient and plain text, with its credential and "from" address as required settings when `EMAIL_SENDER=resend`; verify by test against a stubbed server: the request shape, that an address is never placed in a header string, a refusal and a timeout each count as a delivery failure, and the credential and address appear in no log line
- [ ] 2.2 Key the start-up guards on the sender: any sender other than `development` refuses the example signing key and requires `TRUSTED_PROXY_HEADER`, whatever `HOST` is; verify by test, including a real process that does not listen, and that the development sender's existing rules are unchanged
- [ ] 2.3 Update `apps/api/README.md` and `.env.example` for the new settings and remove the warning that loopback behind a proxy is unguarded; verify the documented start-up refusals happen as written

## 3. Packaging and the server's configuration

- [ ] 3.1 Add a container image for the API that runs as a non-root user and holds only what the API needs to run; verify the image starts, answers the health routes, runs `migrate` and each operator command, and stops within a second on `SIGTERM`
- [ ] 3.2 Add the Caddy configuration for the three names: `/v1` to the API, the member export with its own unknown-address page, the public site, HTTP redirected, the access log off, the caller's address header set from the connection and any incoming copy removed; verify with a local run of the arrangement that each name serves the right thing and that the API is unreachable except through Caddy
- [ ] 3.3 Add the security and no-index headers of decision 4 to the Caddy configuration; verify by test that each header is present on each name, and record in `design.md` whether the script policy is enforced or report-only and why
- [ ] 3.4 Add production builds of the member web app and the public site with the real addresses taken from settings, and the public site built as non-indexable; verify the exports contain the configured API address and no development address
- [ ] 3.5 Add the purge timer, the status file it writes, and log rotation that keeps 30 days; verify on a local run that the purge runs, a forced failure is recorded, and the next run still happens
- [ ] 3.6 Add the operator wrapper that runs a command in a one-off container with shell history off, reads an address from a prompt, and prints an invitation link only to the terminal; verify that after creating an invitation and suspending an account no address or code is in the shell history or any file on the machine

## 4. Checks that run on every change

- [ ] 4.1 Web: add a CI job that starts the production arrangement (Caddy, the API image, Postgres, the two exports) on one origin with a locally trusted certificate and runs the existing sign-up, sign-in and delete-account journey through it at phone size; verify the job passes and fails when the API is made reachable only on another origin
- [ ] 4.2 In the same job, verify that a forged network-address header does not change which limit bucket a caller is counted in, that a plain HTTP request is redirected, and that the member app cannot be framed
- [ ] 4.3 Have the security-engineer persona review the Caddy configuration, the image, the deploy path and the guards, and the privacy-specialist persona check logs, backups and the email vendor's handling against the specs; record what they raise in `design.md` and resolve or record every blocker

## 5. Provisioning and the first deploy

- [ ] 5.1 Write the provisioning checklist and the server start-up script: the database, the server, a reserved address, the firewall (80 and 443 only), the private network rule on the database, DNS records including SPF, DKIM and DMARC; verify by running the start-up script on a fresh local virtual machine or container that it reaches a state where a deploy succeeds
- [ ] 5.2 Founder: follow the checklist to create the database, the server, the reserved address and the firewall, and enter the DNS records; verify each name resolves to the reserved address and the database refuses a connection from outside
- [ ] 5.3 Add the deploy workflow held by a `production` environment with the founder as the only approver, publishing the image and the exports and switching the server to a named version only after the new version reports ready; verify with a deliberately broken version that the old one keeps running and the workflow fails
- [ ] 5.4 Founder: create the `production` environment, generate the signing key locally, and enter every secret directly in GitHub and on the server, never in a conversation; verify the secret scan passes and the service starts
- [ ] 5.5 Deploy the first version; verify `https://app.<domain>/v1/health/ready` answers ready, the certificate is trusted, and the public site and the member app load on a phone
- [ ] 5.6 Send a sign-in email to three Gmail mailboxes; verify each arrives within a minute, not in spam, and Gmail's message details show SPF, DKIM and DMARC as passing, then move the DMARC policy to reject
- [ ] 5.7 Verify going back: deploy the previous version with one action and confirm a signed-in member is still signed in afterwards

## 6. Keeping it running

- [ ] 6.1 Add the scheduled uptime workflow that checks readiness, the certificate's expiry and the purge status every 15 minutes; verify by stopping the API on the server that the founder receives an email within 30 minutes, and that the check passes again once it is back
- [ ] 6.2 Restore the database from a backup into a scratch database by following the runbook; verify the restored copy holds the founder's test account, then delete the scratch database
- [ ] 6.3 Write the runbook: deploy, go back, create an invitation, suspend an account, find a request's log lines, restore the database, replace each secret, rebuild the server, change the domain; verify the founder completes "create an invitation" and "find a request's log lines" from it without help
- [ ] 6.4 Record for the privacy notice change, in `design.md`: each vendor, what it receives, where it processes it, and how long request logs, message records and backups are kept, with the date each fact was checked; verify the privacy-specialist persona confirms nothing is missing
- [ ] 6.5 Update `CLAUDE.md` and the READMEs for what is deployed, where, and the commands that changed; verify the documented commands run as written

## 7. Checks that need a person

- [ ] 7.1 Web: on a real Android phone and a real iPhone, complete the hands-on check owed as task 9.1 of `add-invite-only-sign-in` against the deployed service, including still being signed in on the iPhone after eight days; verify by ticking that task there

## Workflow follow-up

- The terms and the privacy notice are a separate change. Until they exist and their versions and addresses are configured, sign-up on the deployed service is unavailable by design, or runs with draft versions that only the founder uses.
- `add-invite-only-sign-in` can be archived once its task 9.1 is done here.
- Before any Android or iOS build is distributed, the final domain must be chosen, because the API address is compiled into the build.
