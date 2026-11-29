# Tasks

Tasks marked "Founder" need the founder's own hands. Groups 2 to 4 and the
writing half of group 5 need no account and can start as soon as the plan is
approved. The machine agents work on has no container daemon; where a task
says "in CI", the developer first checks whether containers can run locally
and, if not, the CI job is the proof.

## 1. Accounts, names and decisions only the founder can make

- [ ] 1.1 Founder: answer the nine decisions listed at the end of `design.md`, and record each answer there; verify none is left marked as waiting
- [ ] 1.2 Founder: turn on two-step sign-in, with an authenticator app or a passkey and not SMS, on the founder's own mailbox and on GitHub, and keep the recovery codes on paper; verify by signing in to each from a private browser window
- [ ] 1.3 Founder: buy the holding domain at the registrar; turn on two-step sign-in, the transfer lock and DNSSEC; verify the domain resolves through the registrar's name servers
- [ ] 1.4 Founder: create the host account with a card that allows international recurring charges, turn on two-step sign-in and create no API token; verify a server can be created (the account is not on hold)
- [ ] 1.5 Founder: create the email delivery account without signing in through GitHub; turn on two-step sign-in; add the sending domain and paste the DNS records from the checklist; confirm tracking is off and no contacts, webhooks or inbound mail are set up; create a credential limited to sending from that domain and delete any full-access credential; verify the service shows the domain as verified and lists one user and one credential
- [ ] 1.6 Founder: start the account set-up of the other email service as well, so that changing is possible later; verify the application is submitted
- [ ] 1.7 Founder: ask the host's support in writing where a Bangalore database's data, daily backups and recovery logs are physically stored and which sub-processors can reach them; verify the reply is saved with the documents of 1.9
- [ ] 1.8 Founder: create the contact mailbox as a new account used for nothing else, not at the holding domain, with two-step sign-in and no forwarding; verify a message sent to it arrives, and record its provider and region in `design.md`
- [ ] 1.9 Founder: save dated copies of the host's and the email service's data processing terms outside the repository, and read each for how it gives notice of a breach; verify both files exist and the notice address is a mailbox the founder reads daily

## 2. API changes

- [ ] 2.1 Add the real sender behind the email sender interface: one HTTPS request, the recipient as a one-element list equal to the input after re-checking its grammar, plain text, a fixed reply-to, redirects refused, aborted on timeout, no retry, the vendor's answer never logged or thrown; verify by test against a stubbed server: the request shape; a refusal, an exhausted allowance and a timeout each count as a delivery failure; and neither the credential, the address nor the vendor's answer appears in a log line
- [ ] 2.2 Key the start-up guards on the sender: with any sender other than `development`, refuse the example signing key, a missing `TRUSTED_PROXY_HEADER`, a missing credential or sending address, a database address that skips certificate verification, and certificate checking switched off for the process; verify by test including a real process that does not listen, and that the development sender's existing rules are unchanged
- [ ] 2.3 Count a caller-address header value that is not a network address in the shared bucket and log a warning without the value; verify by test
- [ ] 2.4 Run the purge inside the API shortly after start and every six hours, stopped with the process, and add the optional time of the last successful purge to the readiness answer in the contract; verify by test with an injected clock that it runs on schedule, that a failed run is logged and the next still happens, that readiness stays ready when the purge is late, and that the contract check reports the change as compatible; regenerate the OpenAPI baseline
- [ ] 2.5 Make the operator commands read an email address or an invitation code from standard input, add `account:delete` with the same result as deletion from the app, and let `data:purge` and `migrate` run with only the database address set; verify by test for each command, including that `account:delete` writes the same closed-account record and removes the same rows as the route
- [ ] 2.6 Wording: put a neutral first line before the code in the two emails, and add one sentence to the delete-account screen saying that backup copies are overwritten within about a week and that the email service keeps its record of emails for up to the stated days; raise the pinned wording test where it applies; verify by test and by a phone-size screenshot of the delete-account screen
- [ ] 2.7 Update `apps/api/README.md` and `.env.example` for the new settings, commands and guards; verify the documented start-up refusals happen as written

## 3. Images and the serving configuration

- [ ] 3.1 Add the API image as a multi-stage build that keeps the workspace layout, with a root `.dockerignore`, a non-root user and no package manager in the final stage; verify in CI that it starts, answers the health routes, runs `migrate` and each operator command as a one-off container, stops within a second on `SIGTERM` when idle, refuses to start with the development sender, and holds no `.env`, no tests, and none of typescript, vitest, drizzle-kit or pnpm
- [ ] 3.2 Add the Caddy configuration with names taken from settings: `/v1` to the API with the dedicated caller's-address header set from the connection without the port, the member export with direct addresses and its own not-found page, the public site, `www` redirected, HTTP redirected, HTTP/3 off, no access log, held requests during an API restart, compression, the cache rules of decision 2 and a persistent data directory; verify in CI that each name serves the right thing, each screen address loads directly, an unknown `/v1` address gets the API's JSON error, a missing hashed file is a 404 without the long-lived header, and scripts arrive compressed
- [ ] 3.3 Add the security and no-index headers of decision 4, with a build step that computes the inline script's hash from the export and fails on any other inline script; verify in CI that each header is present on a page, a script file, the not-found page, an API success, an API error and the web server's own error, and that changing the inline script fails the build
- [ ] 3.4 Add the web image holding the Caddy configuration and production builds of both exports, with addresses and the contact details taken from one settings file and the public site built as a preview; verify the exports contain the configured API address and no development address, and that no `EXPO_PUBLIC_*` variable was added, so the Android build is unaffected
- [ ] 3.5 Add the container arrangement: the API not published, a 30-second stop period, API logs to the system journal, the operator service with logging off; verify in CI that a log line survives recreating the API container and that the API's port does not answer from outside the containers' network
- [ ] 3.6 Add the operator wrapper, the `set-secret` script and the `diagnose` script; verify in CI that after creating an invitation, suspending and deleting an account, no address or code is found in the shell history, the journal, the container runtime's data directory or the process list, that `set-secret` writes a file only root can read, and that `diagnose` prints no setting
- [ ] 3.7 Add a tool test that every base image is pinned by digest and the Node version equals `.node-version`, and note the base images in the licence policy for legal review; verify the test fails for a tag without a digest

## 4. Checks on every change

- [ ] 4.1 Web: extract the sign-up, sign-in and delete-account journey into steps shared by the existing two-port integration test and a new one-origin test, and add a CI job that runs the production arrangement (both images, Postgres, the email vendor's name resolved to a recording stub inside the CI network) over HTTPS at phone size; verify the journey passes, the browser sent no preflight and no request outside the app's origin, the account is read with the cookie and no `Origin` header, `DELETE` with a body works through Caddy, the session survives recreating the API container, and an email in flight is still delivered when the container is stopped
- [ ] 4.2 In the same job verify the caller's-address rule in both directions: 21 calls to the invitation check, each on a new connection with different forged values in the dedicated header and the three common forwarding headers, end in "too many requests"; a call from a second source address at that moment does not; `/v1/health` on the public site's name is not answered by the API; a preflight from the public site's origin gets no permission; a plain HTTP request is redirected; the app cannot be framed; and with the API stopped, nothing Caddy records holds the caller's address, cookie or requested address
- [ ] 4.3 Web: run the one-origin journey in WebKit at iPhone size as well, in CI; verify it passes, or record in `design.md` exactly what differs
- [ ] 4.4 Add a CI check against `main` that fails when an existing migration file changed, or a new one drops, renames, retypes or adds a required column without a default, unless marked; verify it fails on a deliberately destructive migration
- [ ] 4.5 Add a test that the secret scan catches the email service's and the host's credential formats; verify it fails on a planted example of each
- [ ] 4.6 Have the security-engineer persona review the images, the Caddy configuration, the server scripts and the guards as built, and the privacy-specialist persona check logs and what leaves the server against the specs; record what they raise in `design.md` and resolve or record every blocker

## 5. Provisioning and the first deploy

- [ ] 5.1 Write the founder's provisioning checklist and the server start-up script (key-only login, no root login, a `deploy` user limited to the deploy command, automatic security updates with a reboot window, a swap file, IPv6 off, the journal's 30-day limit, image pruning that keeps the previous version); verify the checklist names every value to type and that the script contains no secret
- [ ] 5.2 Founder: follow the checklist to create the database with its own role and database and the server as its only trusted source, the server from the start-up script, a reserved address, and a firewall admitting 80, 443 and 22; enter the DNS records (no IPv6 record, no wildcard, CAA for one issuer, SPF, DKIM, DMARC at `p=none`, records "DNS only", a short lifetime); verify each name resolves to the reserved address, the database refuses a connection from outside, the database's own logging settings are recorded, and the founder can open a terminal on the server and copy a line of text out of it
- [ ] 5.3 Add the deploy script and the deploy workflow: images published only for a checked commit on `main`, run on the server by digest, migrate first, wait for ready, return to the previous pair on failure, success or failure only returned to the workflow; verify in CI with a deliberately broken version that the previous one is running again and the run fails, and with two versions that have a migration between them that going back works
- [ ] 5.4 Founder: create the `production` environment restricted to `main` with the founder as the only approver and bypass off, generate the deploy key and store it only as that environment's secret, pin the server's host key in the workflow, and set the runtime secrets on the server with `set-secret`; verify the agent's credential is refused when it tries to approve a deployment, change the environment, or run the deploy from another branch, and that no runtime secret exists in GitHub
- [ ] 5.5 Deploy the first version with draft document versions; verify readiness answers ready over a trusted certificate, the public site and the member app load on a phone, the founder signs up with an invitation created through the wrapper, and from outside only ports 22, 80 and 443 answer
- [ ] 5.6 Verify the caller's-address rule on the real service: from a CI runner use up the invitation-check allowance, and confirm the founder's phone on mobile data is not refused at that moment
- [ ] 5.7 Founder: receive a sign-in email at the founder's own mailboxes on each mail provider the invited people use; verify each arrives within a minute and not as spam, that Gmail shows SPF, DKIM and DMARC passing, then move DMARC to reject and raise the HTTPS-only period
- [ ] 5.8 Verify going back on the server: deploy the previous version with one action and confirm the founder is still signed in

## 6. Keeping it running

- [ ] 6.1 Add the scheduled monitoring workflow of decision 10, opening or updating an issue assigned to the founder on failure; verify in CI against the production arrangement that each of its checks fails when its condition is broken
- [ ] 6.2 Founder: with the service deployed, stop the API on the server; verify an issue assigned to the founder appears and the founder is notified, and that the check passes again once the API is back
- [ ] 6.3 Before anyone but the founder has an account, restore the database into a scratch copy by following the runbook, setting its trusted source before anything else; verify the copy holds the founder's test account, then destroy the copy
- [ ] 6.4 Write the runbook: deploy; go back; create and revoke an invitation; suspend, restore and delete an account; find a request's log lines; restore the database, including re-applying later deletions; replace each secret and what each replacement breaks; rebuild the server; raise the base images monthly; change the domain; and three sections on handling members' data, answering a member's request for a copy or deletion, and what to do in the first hour of a suspected breach; verify the founder completes "create an invitation", "find a request's log lines" and "replace the email credential" from it without help
- [ ] 6.5 Record for the privacy notice change, in `design.md`, the table the privacy review specified: each place data lives, who runs it and where, what it holds, why, for how long, whether one person's data can be erased, and the date and source of each fact; verify the privacy-specialist persona confirms nothing is missing
- [ ] 6.6 Update `CLAUDE.md` and the READMEs for what is deployed, where, and the commands that changed; verify the documented commands run as written

## 7. Checks that need a person

- [ ] 7.1 Web: on a real Android phone and a real iPhone, complete the hands-on check owed as task 9.1 of `add-invite-only-sign-in` against the deployed service, including still being signed in on the iPhone after eight days; verify by ticking that task there

## Workflow follow-up

- No invitation is created for anyone but the founder until the privacy notice naming these vendors is published. The founder's draft-version account is deleted and re-created afterwards. The terms and the privacy notice are a separate change.
- `add-invite-only-sign-in` can be archived once its task 9.1 is done here. Task 2.2 here changes files that change is still editing, so it starts after that work is committed.
- Before any Android or iOS build is distributed, the final domain must be chosen, because the API address is compiled into the build.
- The 30-day log period is a pilot decision to look at again before May 2027.
