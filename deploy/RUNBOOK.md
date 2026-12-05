# Runbook: keeping the pilot running

Open this when something needs doing on the running service, or when
something has gone wrong. It is written for one person who is not a server
administrator, working alone, possibly on a phone and possibly at night. Every
procedure says what to open, what to type, what a good result looks like, what
a bad one looks like, and what to do then.

`deploy/PROVISIONING.md` (called "the checklist" below) is the list you
followed once to set everything up. This book is for every day after that.

**Nothing in this book has been done on a real server yet.** It was written
from the scripts and from tests that run them on a developer's machine. The
two workflows on GitHub, the script that sets the server up, real
certificates, the real email service, the managed database and the host's
console have never been used for real. Where a step depends on a vendor's
screen that nobody has seen, it says what to look for and is marked **not yet
confirmed on the real service**. If a screen or an answer is not what a step
says, stop there and ask for help with the output of `sudo pilot-diagnose`. Do
not improvise around it.

How to read it:

- Text `like this` is typed exactly as written. Text in angle brackets, like
  `<domain>`, stands for a value of yours: type the value, without the
  brackets.
- Each grey block holds **one** command. Type it, press Enter, and wait for
  the prompt that ends in `$` before you type the next.
- Commands are typed in the server's console (section 1) unless a step says
  "on GitHub" or "in the host's control panel".
- "The assistant" is the AI assistant that works on the repository with you
  (the checklist calls it "the agent"). It cannot see the server. It sees only
  what you paste to it.

## Find what you need

| I want to…                                                                | Section  |
| ------------------------------------------------------------------------- | -------- |
| Open the server's console                                                 | 1        |
| See how the service is, or collect what to share for help                 | 2        |
| Deploy a new version                                                      | 3        |
| Understand why a deploy failed                                            | 3.4      |
| Change a setting (reply days, HTTPS-only, your details)                   | 3.5      |
| Change the name the pilot runs under                                      | 3.6      |
| Go back to the previous version                                           | 4        |
| Restart the service, or stop it                                           | 5        |
| Bring the server's own files up to a newer commit                         | 6        |
| Check that only I can release (the two GitHub environments)               | 7        |
| Create, send or revoke an invitation                                      | 8        |
| Suspend, restore, sign out or delete an account                           | 9        |
| Answer a member who is made to wait after wrong codes                     | 9.2      |
| Find the log lines of one request                                         | 10       |
| Act on a monitoring issue ("The service is not well")                     | 11       |
| Prepare the database, or restore it from a backup                         | 12       |
| Replace a secret (a key, a password, a token)                             | 13       |
| Rebuild the server                                                        | 14       |
| Raise the base images (every month)                                       | 15       |
| Change the domain                                                         | 16       |
| Do the regular looks (weekly, monthly, after a reboot)                    | 17       |
| Know the rules for handling members' data                                 | 18       |
| Answer a member who asks for a copy, for deletion, or withdraws agreement | 19       |
| Act in the first hour of a suspected breach                               | 20       |
| Find where something is kept                                              | 21       |
| Tell every member something by email (a change, a breach…)                | 22       |
| Keep a promise the terms or the privacy notice make                       | 23       |
| Keep my request list and incident list as the notice says                 | 23.1     |
| Change the terms or the privacy notice (or the name, my details)          | 23.2     |
| Save the copies of a published version                                    | 23.3     |
| Re-check the vendors' facts and the Board at a new version                | 23.4     |
| Send somebody a past version of a document                                | 23.5     |
| Do what follows every deletion (the do-not-send list)                     | 23.6     |
| Answer a member whose address is wrong or has changed                     | 23.7     |
| Answer somebody who can no longer use their address                       | 23.8     |
| Give a postal address for a formal notice                                 | 23.9     |
| Answer a complaint (28 days)                                              | 23.10    |
| Suspend an account and tell the member, or end a membership               | 23.11    |
| Close the account of somebody under 18                                    | 23.12    |
| Act on a demand from the police, a court or an authority                  | 23.13    |
| Know which email to every member to send, and when                        | 23.14    |
| Count the members before an invitation (at most ten)                      | 8, 23.15 |
| End the pilot                                                             | 23.16    |
| Report an incident to CERT-In (within six hours)                          | 20.4     |
| Hide a profile (the first thing for any report about one)                 | 24.1     |
| Know the times for reports, orders and complaints about profiles          | 24.2     |
| Answer a report or a complaint about a profile (24 hours, 7 days)         | 24.3     |
| Show a profile again, or remove it                                        | 24.4     |
| Delete a profile because its member asked                                 | 24.5     |
| Act on an order or an information request about a profile                 | 24.6     |
| Be away while profiles are on                                             | 24.7     |
| Send the reminder of the rules for profiles (every three months)          | 24.8     |
| Switch profiles on                                                        | 24.9     |
| Switch profiles off                                                       | 24.10    |
| Write my request-list lines for profiles, and the complaint register      | 24.11    |

## Never

These are short on purpose. Each is explained in the section named.

1. **Never paste a secret anywhere** but the one question that asks for it:
   not into a conversation with the assistant, an email, a note or a document,
   not even to ask why it does not work (section 13).
2. **Never paste anything that shows the secrets:** the files in `/etc/pilot`,
   what `docker inspect` or `docker compose config` prints, or a file under
   `/proc` such as `/proc/<a number>/environ`. Somebody helping, the assistant
   included, may ask for one. The answer is no. **The only thing you share
   from the server is the output of `sudo pilot-diagnose`** (section 2).
3. **Never paste at the prompt that ends in `$`.** Paste only when a question
   ending in a colon is waiting. What is pasted at `$` is shown on the screen
   and run as a command.
4. **Never type `docker run` or `docker compose` on the server.** Everything
   goes through the `pilot-` commands (section 5 says why).
5. **Never edit `/etc/pilot/api.env` or `/etc/pilot/database.env` by hand.**
   Only `pilot-set-secret` writes them (sections 12 and 13).
6. **Never use the database's administrator for the service, and never run
   the migrations as the administrator** (section 12).
7. **Never start an old Deploy run again, and never approve a run that
   waited while `main` moved on.** Always start a new run (section 3).
8. **Never approve a deploy while one of the two packages is not Private, and
   never press "Change visibility"** (section 3).
9. **Never approve a deploy, or type `INSTALL`, when the files that guard the
   release changed and nobody reviewed that change for security** (section
   3.1).
10. **Never repair a server on which the start-up did not finish.** Destroy
    it and make it again (section 14).
11. **Never release the reserved address while the domain points at it**
    (section 14).
12. **Never add a key of your own to the user `admin`, never take a snapshot
    of the server and never switch its backups on** (sections 1 and 14).
13. **Never destroy the database cluster once somebody is invited:** its
    backups are destroyed with it (section 12).
14. **Never put a person's name, or anything that describes a person, in an
    invitation's label** (section 8).
15. **Never invite anyone but yourself until the privacy notice that names
    the vendors is published** (section 18).
16. **Never paste anything about a member to the assistant or any other AI
    tool:** not an address, not a message they wrote, not what a profile
    says, not a line that names them (section 18).
17. **Never write the real domain, the name the pilot runs under, the
    server's address or the contact address in the repository,** an issue, a
    pull request or a commit message. The repository is public. The name is
    typed in one place, the secret `PRODUCT_NAME` of `pilot-settings`
    (section 3.6).
18. **Never give the environment `pilot-settings` a reviewer or the deploy
    key, and never put anything in `production` but its three secrets**
    (section 7).
19. **Never answer a demand from the police, a court or an authority
    yourself,** and never give it anything: contact the lawyer (section
    23.13).
20. **Never leave a reported profile showing while you look into it.**
    Hide it first, decide afterwards (section 24.1).
21. **Never use `profile:remove` for a member who asked you to delete
    their profile:** that is `profile:delete`, which keeps no copy (section
    24.5).

---

## 1. Open the server's console

You reach the server in one way only: through the host's control panel, in a
browser.

1. Sign in to the host's control panel (DigitalOcean).
2. Open the server (the Droplet called `pilot`) and press **Console**.
3. Where it asks which user to log in as, type `admin`. Not `root`: root
   cannot log in.
4. A terminal opens in the browser. The line it waits on ends in `$`. That is
   "the prompt".

Good: you can type this, and it prints a date and time.

```bash
sudo cat /var/lib/pilot/start-up-finished
```

Bad: the console cannot log in as `admin`, or stays black. Do not try `root`
and do not look for another way in. Section 14 says what the last way in is
(the host's Recovery Console) and when to use it.

Things to know about this console:

- **The shell keeps no history on the server.** Nothing you type is written
  to a file, and it is forgotten when the console closes. It is still shown on
  the screen, so type `clear` after anything you would not want read over your
  shoulder.
- **Every command typed with `sudo` in front is noted in the system's
  journal,** with everything typed after it, and the journal deletes the note
  after 180 days (sooner only if a flood of lines fills the journal, section
  17.2). That is why an email address, an invitation code or a label is never
  typed after a command: the `pilot-` commands ask for it instead. You cannot
  take one line out of the journal yourself. So **a secret that was typed or
  pasted after `sudo` counts as seen: replace it now** (section 13). Never
  leave it for the line to "expire".
- **`sudo` takes no setting typed in front of a command.** Something like
  `sudo NAME=value pilot-diagnose` is answered
  `sudo: sorry, you are not allowed to set the following environment variables: NAME`
  and nothing runs. No step in this book has you type that. If somebody
  helping, the assistant included, asks you to: the answer is no.
- What you type here and what the console prints passes through the host's
  own console service on its way to your browser. That includes an invitation
  link while it is on the screen.
- `admin` has no password and no key. **Never add a key of your own to
  `admin`** to log in from your computer: the host's console is the one door,
  and the host's account with its two-step sign-in is what guards it.
- The root password in your password manager ("pilot server, root") is for
  the host's **Recovery Console** only (section 14). It opens nothing over the
  network.

When a command answers
`This must be run as root. Put "sudo" in front of the command.`, do that.

## 2. See how the service is, and what to share when asking for help

One command collects everything somebody helping needs, and nothing that
must stay on the server:

```bash
sudo pilot-diagnose
```

It prints several parts, each under a heading between `==` signs. Select all
of it, copy it, and paste it into the conversation with whoever is helping.
It is the **only** thing from the server that is ever shared.

What it holds, and what good looks like:

| Part                                        | Good                                                                                                                                                                | Look closer when                                                                                                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First line                                  | `Collected <time>. Nothing below is a setting or a secret.`                                                                                                         |                                                                                                                                                                        |
| `System`                                    | The system's and Docker's versions, and `server files from commit <40 letters and digits>`.                                                                         | It says `A restart of the server is waiting (security updates).` for more than a day. The server restarts itself at 03:00 India time when an update needs it.          |
| `Deployed version`                          | `current:` with two long identifiers that start `sha256:`, `previous:` the same or `none`, and "the last deploy, step by step" ending in `done`.                    | It says `Nothing is deployed yet.`, or the last step is not `done` (section 3.4).                                                                                      |
| `Containers`                                | `api` with `running` and `healthy`; `web` with `running`.                                                                                                           | Either says `exited` or `restarting`, or "the API's container has been restarted by Docker" a number of times that is not 0.                                           |
| `Readiness, asked inside the API container` | `200 {"status":"ready","lastPurgeAt":"<a time today>"}`                                                                                                             | `503`, or `The API did not answer.` In the first seconds after a start `lastPurgeAt` is missing; that is normal for a minute.                                          |
| `Memory and disk`                           | The line for `/` shows less than 80% under `Use%`. Two lines about the system journal: the space it takes and the day of its oldest line.                           | 80% or more: say so, with this output. Section 17.2 says what the two lines about the journal should show.                                                             |
| `The API's log, last 24 hours`              | Six counts, all `0`, or a small number of "requests refused as too many (429)" or of "sign-in answers later than the floor". The last of the six covers seven days. | Section 17 says what each count means.                                                                                                                                 |
| `The API's last 50 log lines`               | Lines with `"event":"request"` and a `status` of 200, 202 or 400.                                                                                                   | A line with `"level":"error"`, or the events `uncaught_exception` or `unhandled_rejection`, which mean the API stopped on a fault it did not expect and started again. |
| `The web server's last 20 log lines`        | Lines about starting and about certificates.                                                                                                                        | A line with `"level":"error"`.                                                                                                                                         |

Where the output says `[hidden]`, the command blanked out a value on purpose:
a secret, the database's name on the network, the domain, the contact
address or the name the pilot runs under, should one ever turn up in a line.
The name is blanked out as you entered it, all in small letters and all in
capitals, and only whole: one word of a name of two is left alone.

## 3. Deploy a new version

A deploy puts the newest commit of the `main` branch on the server. It is
started by you, on GitHub, and approved by you **once**, after the two images
are built and before the server is touched. Members stay signed in. For a few
seconds during the restart a request waits, or the app shows its
cannot-connect screen with "Try again".

Do the three parts in order: 3.1, 3.2, 3.3.

### 3.1 Before you start: look at what changed

**Why this step exists.** The approval screen shows no diff: you approve a
button, not a change. And a small set of files runs with the deploy key (the
workflows) or as root on the server (the scripts, the container arrangement,
the image definitions and the web server's configuration), so a wrong line in
one of them reaches much further than any change to the app.

1. Find the commit of the last deploy. On GitHub, in the repository:
   **Actions** → **Deploy** → the newest run with a green tick. Under its
   title is a short identifier of seven letters and digits. Click it and copy
   the full identifier from the page that opens (40 letters and digits). If
   there has never been a deploy, use the commit you wrote in your table at
   checklist step B.2.
2. Open the comparison. In the browser's address bar, after the repository's
   address, add `/compare/`, the identifier you copied, three dots, and
   `main`, so that it reads
   `https://github.com/<account>/<repository>/compare/<older commit>...main`.
3. Open the tab **Files changed**. Read the list of file names (you do not
   have to read the changes).
4. **If any name starts with `.github/` or `deploy/server/`, or is
   `deploy/compose.yaml`, `deploy/Caddyfile`, `deploy/api.Dockerfile` or
   `deploy/web.Dockerfile`:** ask for a security review before going on. Ask
   the assistant, in these words:

   > Have the security-engineer persona review everything that changed
   > between commit `<older commit>` and the head of `main` in `.github/`,
   > `deploy/server/`, `deploy/compose.yaml`, `deploy/api.Dockerfile`,
   > `deploy/web.Dockerfile` and `deploy/Caddyfile`. Tell me its conclusion in
   > plain words: may I approve a deploy of this, and may I install these
   > files on the server, yes or no, and why.

   Read the conclusion. If it is "no", or you cannot tell, do not deploy.

5. **If any name is `deploy/compose.yaml` or starts with `deploy/server/`:**
   the server's own files must be brought up to date **before** this deploy.
   A deploy changes the two images and nothing else. Do section 6 now, then
   come back. (The list of settings the server accepts for the API is one of
   those files, `deploy/server/lib.sh`. A deploy that carries a setting the
   server does not know yet fails with `settings`.)
6. If `.github/workflows/deploy.yml` is among the names, or you changed
   what the assistant may do on GitHub, or either environment: do section 7
   before approving.

If none of the names match steps 4 to 6, go on.

### 3.2 Start the deploy and approve it

1. The checks must have passed for the newest commit on `main`: on the
   repository's **Actions** page, the newest **CI** run on `main` has a green
   tick.
2. **Actions** → **Deploy** → **Run workflow** → branch `main` → **Run
   workflow**. It builds the two images, about ten minutes, without asking
   you anything.
3. It then stops and asks for a review. **Before you approve, check both
   packages are Private.** Your picture → **Your profile** → **Packages**:
   `pilot-api` and `pilot-web`, each marked **Private**. If one is not, do not
   approve: cancel the run and say so. Never press **Change visibility**: a
   package made public cannot be made private again.
4. **Check that `main` has not moved** while the run was building or waiting.
   The run's page shows the commit it was started for; the repository's front
   page shows the newest commit. If they differ, press **Cancel run** and
   start a new one (step 2). Do not approve the old one. (If you did, the
   last job would stop with `deploy: failed (not-the-head-of-main)` and
   nothing would be touched, but do not lean on that.)
5. Press **Review deployments**, tick `production`, **Approve and deploy**.
   **A deploy asks for your approval once.** If a run ever asks twice, or
   asks before the images are built, do not approve: something changed in the
   workflow. Say so.
6. A minute or two later the last step prints one line.

Good:

```
deploy: ok
```

Bad: `deploy: failed (<a word>)`, or a red cross on an earlier job. Go to
section 3.4. **Never press "Re-run jobs" or "Re-run failed jobs" on a Deploy
run.** Starting an old run again skips the check that it is still the newest
commit and uses the images it built then. When a deploy is to be tried again,
start a new run with **Run workflow**.

### 3.3 Afterwards

1. On your phone, on mobile data, open `https://app.<domain>`. The sign-in
   screen appears, with a padlock. If you were signed in, you still are.
2. In the server's console:

   ```bash
   sudo pilot-diagnose
   ```

   Under "Deployed version" the last step is `done`. Under "Readiness" it
   says `200 {"status":"ready","lastPurgeAt":"…"}` (the time appears a few
   seconds after the start).

3. A tab that a member had open from before the deploy may fail to open
   another screen until it is reloaded. That is expected.

### 3.4 When a deploy fails

The run on GitHub shows where it stopped. For every row: afterwards run
`sudo pilot-diagnose` and share what it prints, unless the row says the
answer is simply to start a new run.

"Touched" means: was the version that was running changed or interrupted?

| What the run shows                                                                           | What it means                                                                                                                                                                                                                                                        | Touched?                                                                                   | What to do                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The first job, "Only the head of main, and only when its checks passed", is red              | It says which: `A deploy is started on the main branch and on no other.`, or `The main branch has moved on since this run was started. Start a new one.`, or `The checks have not passed for this commit on main. Wait for them, or look at why they failed.`        | No                                                                                         | Wait for CI to be green on the newest commit, then start a new run on `main`.                                                                                                                                                                        |
| The second job, "Build and publish the two images", is red                                   | A setting in `pilot-settings` is missing or unusable (it is named, without its value), or the images could not be built or published.                                                                                                                                | No                                                                                         | Correct the setting (checklist steps G.10 and G.11) and start a new run. For anything else, give the assistant the address of the run: its log is public and holds no secret.                                                                        |
| `deploy: failed (not-the-head-of-main)`                                                      | `main` moved on since the run was started, or an old run was started again, or GitHub could not be asked.                                                                                                                                                            | No                                                                                         | Start a **new** run. Never re-run the old one.                                                                                                                                                                                                       |
| `deploy: failed (no-answer)`                                                                 | The workflow got no line it knows from the server. The server could not be reached, or did not accept the key, or is not recognised (the host key), **or the connection dropped while the server carried on**: a deploy that has begun is finished whatever happens. | **Not known.** Look before doing anything.                                                 | `sudo pilot-diagnose`. Under "the last deploy, step by step": if the newest lines are from now and end in `done`, the deploy worked; do not retry. If they are old, the server never heard the request: see below the table.                         |
| `deploy: failed (arguments)`                                                                 | The server was asked for something that is not two image identifiers.                                                                                                                                                                                                | No                                                                                         | This should not happen. Share the run's address with the assistant; do not retry.                                                                                                                                                                    |
| `deploy: failed (busy)`                                                                      | Another deploy is running on the server at this moment, for example a `pilot-redeploy` you typed, or a `pilot-stop` is stopping the service.                                                                                                                         | No                                                                                         | Wait two minutes and start a new run.                                                                                                                                                                                                                |
| `deploy: failed (not-root)`                                                                  | The deploy script was not run as root.                                                                                                                                                                                                                               | No                                                                                         | This should not happen on a server made by the start-up script. Share `sudo pilot-diagnose`.                                                                                                                                                         |
| `deploy: failed (pull)`                                                                      | The server could not fetch the images. The image token has expired (90 days), or was never entered, or GitHub's registry could not be reached.                                                                                                                       | No                                                                                         | Renew the token (section 13.6) and start a new run.                                                                                                                                                                                                  |
| `deploy: failed (settings)`                                                                  | A secret or the database's certificate is missing; or the stored connection string was not written by `pilot-set-secret` (somebody edited the file); or the server's files are older than this version needs.                                                        | No                                                                                         | `sudo ls -l /etc/pilot` must list three files (checklist step F.6). If a secret is missing or was edited: `sudo pilot-set-secret <NAME>` (section 13). If the comparison of section 3.1 showed `deploy/server/` or `deploy/compose.yaml`: section 6. |
| `deploy: failed (migration)`                                                                 | The changes to the database's tables could not be made. Before the first deploy, or after the database or its user was made again: the service's user may not create its tables yet.                                                                                 | No. The running version goes on as before.                                                 | `sudo pilot-prepare-database` (section 12.1). If that answers `ALREADY PREPARED`, the fault is in the change itself: share `sudo pilot-diagnose` and do not retry until it is understood.                                                            |
| `deploy: failed (not-ready-previous-restored)`                                               | The new version started but did not say it was ready within two minutes, or the server's own check found it not ready when Docker Compose said it was. **The previous version is running again**, put back by the server itself.                                     | Yes: a pause of up to a few minutes. The database's tables already have the new additions. | Nothing urgent. Check your phone can open the app. Share `sudo pilot-diagnose`. Do not deploy that commit again until it is fixed.                                                                                                                   |
| `deploy: failed (not-ready-previous-not-restored)`                                           | The new version did not become ready, **and neither did the previous one. The service is down.**                                                                                                                                                                     | Yes: down                                                                                  | Something both versions need is broken, most likely the database or a secret. `sudo pilot-diagnose`, share it, then try `sudo pilot-redeploy current` once (it starts the last version that worked). Section 11 has the causes for "not ready".      |
| `deploy: failed (not-ready-no-previous)`                                                     | The first version ever did not become ready. The API is stopped; the web server is up and shows the app's cannot-connect screen.                                                                                                                                     | Nothing ran before                                                                         | `sudo pilot-diagnose` and share it. Most often a secret or the database (checklist steps F.5 to F.7).                                                                                                                                                |
| `deploy: failed (internal)`                                                                  | Something the script did not foresee.                                                                                                                                                                                                                                | Not known                                                                                  | `sudo pilot-diagnose`, share it, and do not retry until it is understood.                                                                                                                                                                            |
| The last job is still running after 15 minutes and is stopped by GitHub, or you cancelled it | As `no-answer`: the server may have carried on.                                                                                                                                                                                                                      | Not known                                                                                  | As `no-answer`.                                                                                                                                                                                                                                      |

**After `no-answer`, when the server never heard the request**, the cause is
between GitHub and the server:

- The server is off or unreachable: can you open its console (section 1)? Is
  the app answering on your phone?
- The firewall no longer admits port 22 (checklist step C.3).
- The secret `SERVER_ADDRESS` in `production` is not the reserved address.
- The secrets `DEPLOY_SSH_KEY` and `SERVER_HOST_KEY` in `production` are not
  the ones this server made. That is so after a rebuild (section 14) until
  you enter the new ones. **If you did not rebuild the server and the key it
  shows has changed, stop and treat it as section 20:** something else may be
  answering at that address.

The detail of the last deploy is kept on the server only, in
`/var/lib/pilot/deploy.log`, which only root can read. `pilot-diagnose` prints
the steps from it, without what the programs wrote. Do not paste the file
itself.

### 3.5 Change a setting

The settings that are not secret live on GitHub, in the environment
`pilot-settings` (checklist steps G.10 and G.11): the reply days, the
HTTPS-only period (`HSTS_MAX_AGE`), the contact address, the name the pilot
runs under (`PRODUCT_NAME`), your name and city, and the domain. They are
compiled into the web image, so a changed setting takes effect with the next
deploy. The versions of the terms, the privacy notice and the age
declaration are not settings: each deploy takes them from the text it
deploys (section 23.2).

1. On GitHub: **Settings** → **Environments** → `pilot-settings`. Change the
   value.
2. Deploy (sections 3.1 to 3.3). A new run builds new images with the new
   value even when `main` has not changed.

If the step "Build the web image" fails after a change, open it: a line
names the setting that is missing or not allowed, never its value. Correct
the value and start a new run.

Changing the name is more than a setting once anybody but you has an
account: section 3.6. Changing the domain is more again: section 16. No
secret of the running service is ever entered on GitHub: section 13.

**Some settings are part of the terms and the privacy notice:** your name
and city (`RESPONSIBLE_PERSON_NAME`, `RESPONSIBLE_PERSON_CITY`), the contact
address (`CONTACT_EMAIL`), the reply days (`CONTACT_REPLY_DAYS`) and the
name (`PRODUCT_NAME`). Once the documents are published, changing one of
these is a new version of both documents: section 23.2, not this section
alone.

### 3.6 Change the name the pilot runs under

The name is one setting, the secret `PRODUCT_NAME` of `pilot-settings`
(checklist step G.10). One build puts it in three places, which therefore
never differ: every page of the public site, every screen of the member
app, and the sign-in emails, as the name they come from and in their text.
It is **not written anywhere in the repository** and you never type it
anywhere but in that one field: not in an issue, a pull request, a commit
message or a file. If you tell the assistant the name, it must still not
write it down.

What the name may be: unaccented letters and digits, in words joined by
single spaces or single hyphens, 30 characters at the most. Not the
codename, alone or as one of the words. **Choose a made-up word of five or
more letters, not an ordinary English word:** `sudo pilot-diagnose` and
GitHub's logs blank the name out wherever those letters stand, and an
ordinary or very short word would leave gaps all over ordinary text, which
hides nothing and shows where the name was.

**Before anybody but you has an account,** changing it is a setting like the
others:

1. On GitHub: **Settings** → **Environments** → `pilot-settings` →
   **Environment secrets** → `PRODUCT_NAME` → **Update**. GitHub never shows
   a secret again, so type the whole name, as people should read it.
2. Deploy (sections 3.1 to 3.3).
3. Good: `https://<domain>` and `https://app.<domain>` both show the new
   name. Ask for a sign-in code for your own account: the email comes from
   the new name and names it on the line with the code.

Bad:

- The step "Build the web image" fails with a line starting
  `- PRODUCT_NAME`. `is not set`: the secret is missing or empty.
  `must not be, or contain as a word, the name in the message catalogue`:
  you typed the codename. `may hold only unaccented letters and digits …`:
  a character that is not allowed, two spaces together, or more than 30
  characters. `These pages show the name in the message catalogue` or
  `No page … shows the name in PRODUCT_NAME`: the build did not use the
  setting; say so, and do not deploy.
- The deploy ends `deploy: failed (settings)` straight after a change that
  added a setting: the server's files are older than the version (section
  6). Nothing that was running was touched.
- A page or an email still shows the old name after `deploy: ok`: reload
  the page once (a tab opened before a deploy keeps its old scripts). If it
  stays, say so.

**Once somebody else has an account,** a new name is something they are
told about first, as with a new domain (section 16, step 1): the sign-in
emails will arrive from a name they have not seen, and the box they ticked
at sign-up, and the short notice above it, name the product. The terms and
the privacy notice treat a change of name as something members are told by
email, not as a new agreement: an ordinary change, told at least 14 days
before the new name takes effect. A rename is a new version of both
documents with new saved copies. Do it as section 23.2 says, with the email
of section 22.2. The name and the domain are meant to be the same word, so
they normally change together: section 16.

**What the name does not change:** the address of the app, anybody's
sign-in, the database, any secret. The server learns the name from the web
image at each deploy and keeps it in `/var/lib/pilot/api-settings.env`;
`sudo pilot-diagnose` blanks it out of what it prints, as it does the
domain.

## 4. Go back to the previous version

When a version that deployed without complaint turns out to be wrong, go
back with one command. It needs neither GitHub nor the image token: both
versions are on the server's disk.

```bash
sudo pilot-redeploy previous
```

Good, after half a minute or so:

```
deploy: ok
```

Members stay signed in. Then look with `sudo pilot-diagnose`: "current" and
"previous" have changed places.

Bad:

- `There is no previous version on record.` Only one version has ever been
  deployed. There is nothing to go back to.
- `deploy: failed (…)`: read it as in section 3.4.

Things to know:

- **Going back swaps the two.** Typing the command a second time brings the
  newer version back.
- **Going back does not undo changes to the database's tables.** The rule
  that makes this safe: a change may only add to the tables, and CI fails a
  change that alters or removes something unless it is marked with a line
  that starts `-- cannot-be-undone:`. **Going back past a change marked that
  way means restoring a backup instead** (section 12.3). Before you go back,
  ask the assistant: "Is any migration between the two deployed versions
  marked cannot-be-undone?" If none is, go back.
- `main` still holds the wrong version. The next deploy would put it on the
  server again. Have it corrected on `main` first.
- Only the version before the current one is kept. Older images are removed
  at every deploy.
- **Going back past the version that brought eight-digit codes brings
  six-digit codes back**, with no waits after wrong codes and no half-second
  floor. The API and the app move together, because both images do: the app
  asks for six digits again. A code already sent with eight digits no longer
  works, and its person asks for a new one. The table that counts wrong codes
  stays, unused, and its rows are gone within a day.

## 5. Restart the service, or stop it

**Restart.** This starts the running version again. It is how a replaced
secret takes effect (section 13), and the first thing to try when the API
has stopped. It needs neither GitHub nor the image token.

```bash
sudo pilot-redeploy current
```

Good: `deploy: ok`. Members stay signed in.

**Stop.** One command, with one of two words after it.

To stop the API only (the app then shows its cannot-connect screen, and the
monitoring check opens an issue, which is the drill of section 11):

```bash
sudo pilot-stop api
```

Good:

```
STOPPED: the API. The web server still answers, and the app shows its cannot-connect screen. To start it again: sudo pilot-redeploy current
```

To close the service altogether (nothing answers at the domain):

```bash
sudo pilot-stop all
```

Good:

```
STOPPED: the API and the web server. Nothing answers at the domain. To start both again: sudo pilot-redeploy current
```

It stores nothing and shows nothing secret. What was stopped stays stopped,
also after the server restarts itself. To open again, restart as above:
`sudo pilot-redeploy current` starts both.

Other answers:

| It says                                                                                                                           | What it means, and what to do                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ALREADY STOPPED: the API was not running. Nothing was changed.`                                                                  | It was stopped before. (After `sudo pilot-stop all`: `ALREADY STOPPED: neither the API nor the web server was running. Nothing was changed.`)        |
| `A DEPLOY IS RUNNING at this moment, so nothing was stopped. Wait until it has finished (a minute or two), then type this again.` | A deploy, or a `pilot-redeploy`, is half way. It is not cut in two. Wait, and type the command again.                                                |
| `Usage: pilot-stop api \| all`                                                                                                    | The word after the command was not `api` or `all`.                                                                                                   |
| A line starting `COULD NOT STOP` or `COULD NOT ASK DOCKER`                                                                        | `sudo pilot-diagnose`, and share that. Nothing in this book closes the service another way: say that it must close, and that this command could not. |

**Why never `docker run` or `docker compose` by hand.** On this server,
whatever a container prints goes to the system's journal, which deletes it
after 180 days, unless the arrangement says otherwise. The `pilot-` commands
run their containers with that switched off. A command typed by hand would
not: an invitation link it printed would sit in the journal until it is
deleted, and
`docker compose config` prints all three secrets on the screen. The one
`docker` command in this book, `docker login` in section 13.6, is the only
one you ever type.

## 6. Bring the server's own files up to a newer commit

The server keeps its own copy of two things from the repository: the
container arrangement (`deploy/compose.yaml`) and the scripts behind the
`pilot-` commands (`deploy/server/`). A deploy does not change them. When a
change touches them, they are brought up to date **before** the deploy that
needs them.

**These files run as root on the server.** Nothing but this command and you
stands between a commit and that. So the security review of section 3.1,
step 4, comes first, and you read its conclusion.

1. On GitHub, on the repository's page, press **Commits** and copy the
   identifier of the newest commit on `main` with the copy button beside it
   (40 letters and digits).
2. In the server's console, type the command, a space, and paste the
   identifier (it is not a secret, so pasting it at the prompt is right
   here):

   ```bash
   sudo pilot-update-files <commit>
   ```

3. It prints `The files of this server that differ in that commit:` and a
   list. **Read the list.** It should name only files you expected from the
   comparison of section 3.1. If it says
   `NOTE: that commit is OLDER than the one installed now. This goes back.`
   and you did not mean to go back, stop.
4. It asks
   `Type INSTALL in capital letters to install them, or anything else to stop:`.
   Type `INSTALL` and press Enter.

Good:

```
The server's files are in place.
```

Then `sudo pilot-diagnose` shows `server files from commit` and the
identifier you gave. Write it in your table (checklist, "The commit the
server's files are from"). Then deploy (section 3).

Bad:

- `That commit is not on the main branch of the repository. Nothing was changed.`
  Only commits on `main` are accepted. Copy the identifier again from the
  **Commits** page of `main`.
- `The repository could not be reached. Nothing was changed.` Try again in a
  few minutes.
- `Stopped. Nothing was changed.` You typed something other than `INSTALL`.
- `Usage: pilot-update-files <the 40-character identifier of a commit on the main branch>`:
  the identifier was not 40 letters and digits.

Installing files changes nothing that is running. The running version keeps
going until the next deploy or restart.

**A new setting of the API is one of these changes.** The names the server
accepts are in one of its files (`deploy/server/lib.sh`), so a version that
carries a new setting needs `sudo pilot-update-files` before its deploy, and
a setting's name is never taken off the server's list while the previous
version still uses it, or going back (section 4) fails with
`deploy: failed (settings)`.

## 7. GitHub: the two environments, and proof that only you can release

The repository has two environments (checklist section G):

| Environment      | Holds                                                                                                                                                                                                                                                                              | Rules                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `production`     | Three secrets and **nothing else**: `DEPLOY_SSH_KEY`, `SERVER_HOST_KEY`, `SERVER_ADDRESS`. No variables.                                                                                                                                                                           | Only the branch `main`. You as the only required reviewer. Administrators may not bypass.                          |
| `pilot-settings` | Six secrets (`DOMAIN`, `PRODUCT_NAME`, `RESPONSIBLE_PERSON_NAME`, `RESPONSIBLE_PERSON_CITY`, `CONTACT_EMAIL`, `SERVER_ADDRESS`) and the variables (`CONTACT_REPLY_DAYS`, `HSTS_MAX_AGE`); no document version. Read by the job that builds the images and by the monitoring check. | Only the branch `main`. **No** reviewer, ever: the monitoring check runs every 15 minutes and cannot wait for you. |

Rules that never change:

- `production` holds those three secrets and nothing else. Only the last job
  of a deploy uses it, and that job runs no code from the repository.
- `pilot-settings` never gets a reviewer, and never gets the deploy key.
- No secret of the running service (the database's connection string, the
  email credential, the signing key) is ever entered on GitHub.
- The server's address is entered in both, on purpose. When it changes,
  change both.

**Repeat the three-refusals check (checklist steps G.6 and I.4) after any
change to what the assistant may do on GitHub, to either environment, or to
`.github/workflows/deploy.yml`.** "What the assistant may do" changes with
another token or app for it, another permission or another tool. The
assistant can write to the repository; it must not be able to release. The
check asks it to try three things and shows you what a refusal looks like.
The first two (it changes the `production` environment; it starts a deploy
on a branch) can be asked at any time, in the words of checklist step G.6.
The third (it approves a waiting deploy) needs a deploy that is waiting for
review, so it is done at step 3 of section 3.2, before you approve, in the
words of checklist step I.4. If any one of the three is not refused: do not
deploy, delete the secret `DEPLOY_SSH_KEY` from `production`, and say what
happened.

## 8. Invitations: create, send, revoke

An account can only be created with an invitation, and only you can create
one. An invitation is a link. Whoever holds the link can create an account,
once, within 14 days.

**Before you create one:** invitations go only to people you know, and to
nobody but yourself until the privacy notice that names the vendors is
published (section 18). **Count first:** the pilot is for at most ten
members besides you. Before every invitation, type

```bash
sudo pilot-operator members:count
```

and create it only if the last line says `One more invitation fits the limit.`
Section 23.15 says what the lines mean. `invite:create` also counts by
itself and refuses, creating nothing, an invitation that would take the
pilot past the limit; counting first tells you where you stand before you
choose how many to create.

### 8.1 Create an invitation

1. Open the server's console (section 1).
2. Type:

   ```bash
   sudo pilot-operator invite:create --count 1
   ```

3. **While the documents are drafts.** Until the terms and the privacy
   notice are published at the versions the service is configured with, and
   every fact they state is confirmed, it first prints

   ```
   The documents are drafts / not yet published: only the founder may use an invitation now.
   The terms and the privacy notice are not published at the configured versions, or a fact they state is not yet confirmed.
   Until both are published and the founder has approved their text, an invitation may only be for the founder, to try the service. Nobody else may be invited.
   Type FOUNDER in capital letters if this invitation is for the founder alone, or anything else to stop:
   ```

   Type `FOUNDER` only if the invitation is for you. Anything else stops it
   and nothing is created (`Stopped. Nothing was created.`). It makes one
   invitation at a time then: `--count 2` or more is refused. This goes
   away by itself once the documents are published and their facts
   confirmed (tasks 6.2 and 6.3 of add-terms-and-privacy-notice): nothing
   needs switching off. Where nobody can type, as in a script, it is
   refused unless `--founder-only` is added after the command, which says
   the same as typing `FOUNDER`; never add it for anyone else.
   Each invitation made this way is recorded in one line of the system
   journal, with the count and whether you typed `FOUNDER` or added
   `--founder-only`, never the code or the link: `sudo journalctl -t
pilot-invitations _UID=0` (only lines written by root count; anyone on the
   server can write a line under that name). If it prints `WARNING: the line that records this
invitation could not be written …`, write the date in your notes.

4. Good: after a few seconds it prints

   ```
   Created 1 invitation. Each works once, until <a date and time>.
   The codes are shown now and stored nowhere: they cannot be shown again.

   Link: https://app.<domain>/invitation#<a long code>
   Code: <the same long code>
   ```

5. Select the address after `Link:`, from `https` to the end of the line,
   and copy it.
6. Send it to the one person it is for (section 8.2).
7. Type `clear`, so that the link is no longer on the screen.

The link cannot be shown again. If you lost it before sending it, create
another and let the lost one expire, or revoke it if you still have it
somewhere.

For several invitations at once, once the documents are published, change
the number: `--count 3` prints three links. One link per person; a link
works once.

Bad:

| It says                                                                                                                                  | What to do                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `Nothing is deployed yet, so there is no service to run a command on.`                                                                   | Deploy first (section 3).                                                                                                           |
| `--count must be a whole number from 1 to 50.`                                                                                           | Type the command again with `--count` and a number from 1 to 50. `--count` cannot be left out.                                      |
| A line starting `REFUSED: the stored database address is not as "pilot-set-secret" writes it.`                                           | Nothing was run. Section 12, the rule about `/etc/pilot/database.env`.                                                              |
| The list of commands, starting `Usage:`                                                                                                  | Something was typed after the command that it does not take. Type it exactly as above.                                              |
| `invite:create prints invitation links, so it only runs with its output on a terminal: not into a file or a pipe.`                       | Type the command by itself, with nothing after it but `--count 1`.                                                                  |
| `The command failed (<a short word or code>).` and a line about the database                                                             | The database could not be reached or is not set up. `sudo pilot-diagnose`, and share that. The failure line itself holds no secret. |
| `Stopped. Nothing was created.`                                                                                                          | You typed something other than `FOUNDER`. Nothing was created. Nobody but you may be invited while the documents are drafts.        |
| `Nothing was created. While the documents are drafts or not yet published, invite:create makes one invitation at a time: use --count 1.` | Type it again with `--count 1`.                                                                                                     |
| `Nothing was created. Nobody is at a terminal to be asked. …`                                                                            | It was run where it cannot ask. Run it by itself in the server's console, and type `FOUNDER` when asked.                            |
| `Could not tell whether invitations are for the founder alone. Nothing was created.`                                                     | The check before it failed, usually because the database could not be reached. `sudo pilot-diagnose`, and share that.               |
| `Nothing was created: it would pass the pilot’s limit. …` and how many more fit                                                          | Ask for no more than the number at the end, or make room first. There is no option past it. Section 23.15.                          |

**A label, if you want one.** A label is a note for you that is stored with
the invitation, such as `pilot-1`. Add `--label` and nothing after it:

```bash
sudo pilot-operator invite:create --count 1 --label
```

It asks
`A label for these invitations, such as pilot-1. NEVER A PERSON'S NAME, and nothing else that describes a person. (Enter for none):`.
Type the label there, not after the command. It is 1 to 24 lower-case
letters, digits or hyphens; anything else is refused and asked for again. **Never a person's
name, initials, place of work or anything else that describes a person.** The
command cannot tell a name from a note. The label stays in the database for
as long as the invitation does (30 days after it was used or expired).

### 8.2 Send the link

- Send it **to the one person, alone**, in a channel where you already talk
  with that person privately: a direct message or an email to them only.
  Never in a group, never where others can read it.
- Use the same kind of channel every time, and write in your table which
  one. (Nobody has decided the channel for you; this rule is the least that
  keeps a link from reaching the wrong person.)
- Send the link and nothing that is not needed. The link holds nothing about
  the person.
- **Afterwards, delete it from where it passed through on your side:** the
  clipboard (copy something else), any note you parked it in, and your own
  copy of the message if the channel lets you. The person's copy stops
  working the moment it is used.
- If the person says the link does not work: it was used already, it is older
  than 14 days, or it was revoked. Create a new one. Do not ask them to send
  the link back to you.

### 8.3 Revoke an invitation

For a link that went to the wrong person or is no longer wanted. You need
the link or its code.

```bash
sudo pilot-operator invite:revoke
```

It asks `Invitation code or link (not shown while you type):`. Paste the
link or the code at that question and press Enter. Nothing appears as you
paste.

Good: `The invitation is revoked. It is refused from now on.`

Bad:

- `No invitation was revoked. The code is unknown, or the invitation was already used or revoked.`
  If it was already used, an account exists: suspend or delete it (section
  9).
- `That is not an invitation code.` Paste the whole link, or only the part
  after `#`.

**If you no longer have the link or its code, there is no command that
revokes it.** Only a scrambled form of the code is stored, so nothing can
look an invitation up by anything else. It stops working by itself 14 days
after it was created.

## 9. Accounts: suspend, restore, sign out everywhere, delete

All four ask for the account's email address at a question. **Never type
the address after the command.** The address is shown as you type it, so
that you can see a mistake; type `clear` afterwards.

| To…                                             | Type                                       | Good                                                                      |
| ----------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------- |
| Suspend: sign the person out and stop new codes | `sudo pilot-operator account:suspend`      | `The account is suspended. Sessions ended: <a number>.`                   |
| Restore: lift a suspension                      | `sudo pilot-operator account:restore`      | `The suspension is lifted. The person can sign in again.`                 |
| Sign out everywhere (they can sign in again)    | `sudo pilot-operator account:end-sessions` | `Sessions ended: <a number>. The person has to sign in again everywhere.` |
| Delete the account for good                     | `sudo pilot-operator account:delete`       | See 9.1                                                                   |

Each asks `Email address of the account:`. Type the address and press Enter.

Bad, for all four:

- `No account has that email address.` Nothing was changed. Check the
  spelling.
- `That is not an email address.` Nothing was changed.
- `Nothing is typed after "account:suspend". You will be asked for what it acts on.`
  You typed the address after the command. Nothing was done with it, but it
  is now in the journal's note of that command, which the journal deletes
  after 180 days; you cannot take the line out sooner. Type the command by
  itself. (Had it been a secret: replace it now, section 13.)
- A line starting
  `REFUSED: the stored database address is not as "pilot-set-secret" writes it.`
  Nothing was run and nothing was asked. Section 12, the rule about
  `/etc/pilot/database.env`.
- `The command failed (…).`: `sudo pilot-diagnose`, and share that.

A suspended person is told nothing by the service: they are signed out, and
codes they ask for do not arrive. Their profile, if they have one, is
hidden from other members until the suspension is lifted (section 24). **The terms promise to tell them that the
account is suspended, and why, as soon as you can:** do it yourself, from
the contact mailbox, to them alone (section 23.11).

### 9.1 Delete an account

Use this when a person asks for their account to be deleted and cannot do it
themselves in the app, for example because it is suspended. **Be sure the
request comes from the account's own address** (section 19). A person who
can sign in deletes the account in the app: "Your account" → "Delete your
account", confirmed with a code sent to their address.

```bash
sudo pilot-operator account:delete
```

1. `Email address of the account:` Type the address, press Enter.
2. It says `This deletes the account for good. It cannot be undone.` and
   asks `Type DELETE in capital letters to go on, or anything else to stop:`.
   Type `DELETE` and press Enter.

Good:

```
The account is deleted and its sessions are ended. This cannot be undone.
One closed-account record is kept until <a date 180 days from now>, as after deletion from the app.
```

`Stopped. Nothing was deleted.` means you typed something other than
`DELETE`.

The result is exactly what deletion in the app leaves. Section 19 lists what
remains afterwards and for how long, and what else you do by hand (the email
service's do-not-send list, your request list).

### 9.2 A member is made to wait after wrong codes

After three wrong codes for one address, the service makes that address
wait before it takes another code: 1 minute, then 2, 4 and so on, up to an
hour, for each further wrong code. Signing in and confirming a deletion are
counted apart. The member sees, under the code field:

```
You have tried too many times. Please wait <minutes> minutes and try again.
```

What they typed stays in the field. A correct code, once the wait is over,
ends it, and the count ends by itself 11 hours less a minute after its
first wrong code.

**To end a wait by hand, you end them all.** The counts are stored under a
coded form of the address that only the running service can make, so no
command can find one member's wait. When a member cannot wait the time
shown (at most an hour):

```bash
sudo pilot-operator waits:clear-all
```

1. It says `This ends every wait after wrong codes, for every address.` and
   asks `Type CLEAR in capital letters to go on, or anything else to stop:`.
   Type `CLEAR` and press Enter. It asks for no address: never type one.
2. Good: `Waits cleared: <a number>.` The journal keeps one line with the
   count and nothing else (`journalctl -t pilot-sign-in`).

`Stopped. Nothing was changed.` means you typed something other than
`CLEAR`. Clearing costs little: anyone who was trying codes simply starts
counting from zero again. Do not use it while many waits are starting (see
below): that is somebody trying codes, and the waits are what slows them.

**Answers of about half a second are normal.** Asking for a code, entering
one and confirming a deletion each take at least 500 milliseconds, on
purpose, so that the time an answer takes does not say whether an address
has an account. An answer whose work took longer is sent at once, and the
log says `sign_in_answer_late` with the route and nothing else;
`pilot-diagnose` counts them under "sign-in answers later than the floor".
More than a few on most days means the half second is too short for this
server: share the output. The half second is not a setting on the server:
raising it is a change to its default in the code, reviewed and deployed
like any other change.

**Many waits mean somebody is trying codes for an address.** Each wrong
code that sets a wait writes a line `wrong_code_wait_set`, with the route
and nothing about the address: the third wrong code in a count, and each
one after it, which sets a longer wait. A member who mistypes three times
writes one; somebody trying codes writes one for each try. A few in a week
are members mistyping. Many over a few
days mean somebody is trying codes for one address or several: share the
output of `sudo pilot-diagnose` (its last 50 lines show them) and treat it
as a possible incident (section 20).

## 10. Find the log lines of one request

**You find a request by when it happened.** A member who reports a problem
can tell you the time and what they were doing; that is all you need, and
all they have. No screen of the app shows a reference for a request: a
screen says, for example, "Something went wrong. Please try again." and no
more. So never ask a member for a number or a code from their screen.

The API writes one line for every request, with the time, the kind of
request and how it ended. The lines hold no email address, network address,
code or secret, so they name nobody. They are kept across deploys and
deleted after 180 days: no line is older than that. Normally a line lasts
about 178 days or more, but a flood of lines that fills the journal deletes
the oldest sooner (section 17.2), so an old line you look for may be gone.

Each line also carries a **request identifier**: 36 letters, digits and
hyphens, such as `3f2a9c1e-7b4d-4e8a-9c55-0d1e2f3a4b5c` (a made-up one),
which is the same in every line written for one request. It is how you get
from the one line you found by its time to the others of the same request
(10.2). It travels with every answer too, in the header `X-Request-Id` and
as `requestId` inside an error, where only somebody with a browser's
developer tools open can read it: that is you, on your own computer (10.3),
and never a member.

### 10.1 By time (how a request is found)

1. Ask the member **when** it happened, to within a few minutes, and **what
   they were doing** (signing in, entering the code, deleting the account).
   Never ask for a code, and do not ask them to send a screenshot of an
   email.
2. The server's clock is in UTC. India is 5 hours 30 minutes ahead: 14:10 in
   India is 08:40 UTC, on the same date unless it is before 05:30 in India,
   when UTC is still the day before.
3. In the server's console, with a start a few minutes before and an end a
   few minutes after, each written as `YYYY-MM-DD HH:MM` in UTC:

   ```bash
   sudo journalctl -t pilot-api --since "<date> <time>" --until "<date> <time>" --output cat --no-pager | grep -v '/v1/health/ready'
   ```

   For example `--since "2026-12-10 08:30" --until "2026-12-10 08:50"`. The
   last part of the command leaves out the check the server makes of itself
   every 30 seconds.

4. Good: a handful of lines, one request on each, oldest first. Find the one
   whose `route` fits what the member was doing (the table in 10.4) and
   whose `time` fits. That line is usually all you need. Its `requestId` is
   the identifier; 10.2 shows every other line of that request.

Nothing printed: no request reached the API in those minutes. Widen the
times. If still nothing, the request never arrived: the member's connection,
or the web server answering by itself while the API was restarting (that
answer has no identifier).

### 10.2 Every line of the request you found

With the identifier from the line you found in 10.1, or from your own
browser (10.3):

```bash
sudo journalctl -t pilot-api --since "-180 days" --output cat --no-pager | grep -F "<request identifier>"
```

Good: one line or a few, the last of them the request itself. They look like
this (a made-up example of a code that was not accepted):

```
{"level":"info","time":"2026-12-10T08:41:07.874Z","event":"verification_failed","requestId":"3f2a9c1e-7b4d-4e8a-9c55-0d1e2f3a4b5c","code":"code_not_accepted"}
{"level":"info","time":"2026-12-10T08:41:07.874Z","event":"request","requestId":"3f2a9c1e-7b4d-4e8a-9c55-0d1e2f3a4b5c","method":"POST","route":"/v1/sign-in/sessions","status":400,"durationMs":3.5}
```

Nothing printed: the identifier was mistyped, or the request is older than
180 days, or it was not this service.

### 10.3 Getting an identifier yourself, from your own browser

Only for a problem you can make happen with your own account, on a computer
(a phone's browser cannot show this, and a member is never asked to do it):

1. Open `https://app.<domain>` in a desktop browser and open its developer
   tools (F12, or the browser's menu → More tools → Developer tools). Choose
   the **Network** tab.
2. Do what fails.
3. Click the request to an address starting `/v1/` that is marked red or has
   the status you are after. Under **Headers**, **Response headers**, find
   `x-request-id`. The same value is in the **Response** tab as `requestId`
   when the answer is an error.

### 10.4 Reading the lines

| In the line                                                               | Meaning                                                                                                                                                                        |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `"event":"request"`                                                       | One request: its `method`, `route`, `status` and how long it took in milliseconds.                                                                                             |
| `"route":"/v1/sign-in/codes"`                                             | Somebody asked for a code to sign in or sign up. The answer is always 202, whether or not a code is sent.                                                                      |
| `"route":"/v1/sign-in/sessions"`                                          | `POST`: a code was entered. 200 signed in; 400 the code or the invitation was not accepted. `DELETE` on `/v1/sign-in/sessions/current`: signed out.                            |
| `"route":"/v1/invitations/check"`                                         | An invitation link was opened. 200 usable; 400 not usable.                                                                                                                     |
| `"route":"/v1/account"`                                                   | `GET`: the account screen. `DELETE`: the account was deleted (200) or the code was not accepted (400). `/v1/account/deletion-codes`: a code to confirm deletion was asked for. |
| `"status":401`                                                            | Not signed in, or the session has ended.                                                                                                                                       |
| `"status":429`                                                            | Too many tries in an hour, from that address or that network. The person waits and tries again.                                                                                |
| `"status":500` with `"event":"unhandled_error"` before it                 | A fault in the service. This is one to report.                                                                                                                                 |
| `"status":503` on `/v1/health/ready`, or `"event":"database_unreachable"` | The API could not reach its database.                                                                                                                                          |
| `"event":"verification_failed"`                                           | Why a code was refused, as a word such as `code_not_accepted`. Never the code itself.                                                                                          |
| `"event":"background_task_failed"` with `"reason":"email_…"`              | An email could not be handed to the email service (section 17 lists the reasons). The identifier is the one of the request that asked for the code.                            |
| `"event":"caller_address_unusable"`                                       | The API was not told the caller's network address. This must never appear; if it does, say so at once (section 17).                                                            |

**What to share.** The rule stands: only `sudo pilot-diagnose` output is
pasted to the assistant. Do not paste the lines from the commands above. Tell
it in your own words what you found: the route, the status, the event's name,
the time, and the identifier (which is random and names nobody). If the
assistant needs the lines themselves, make the problem happen again and run
`sudo pilot-diagnose` straight afterwards: it prints the API's last 50 lines
through its filter.

## 11. Monitoring: when "The service is not well" arrives

Every 15 minutes GitHub looks at the service from outside (the workflow
called **Monitor**). When a check fails it opens an issue in the repository
called **The service is not well**, assigned to you, and GitHub notifies you
as it does for any issue assigned to you. ("You" is the owner of the
repository, unless a repository variable `FOUNDER_LOGIN` names another
account.) While the fault lasts the same issue is updated; when every check
passes again the issue is closed by itself with "Every check passes again".

**How fast.** Scheduled runs on GitHub can start late or be dropped when
GitHub is busy. Expect to hear of a fault **normally within an hour**, not
within 15 minutes.

**The schedule can switch itself off.** GitHub disables a schedule after 60
days without activity in a public repository. It says so by email and on the
**Actions** page. To switch it on again: **Actions** → **Monitor** →
**Enable workflow** (**not yet confirmed on the real service**). The monthly
look of section 17 checks that the newest Monitor run is less than an hour
old.

The issue and the run's log are public, so they never hold the domain, the
address or anything the server sent: only which check failed and one of a
fixed set of reasons.

### 11.1 What to do first

1. Open the issue and read the lines that start `FAIL`.
2. Open the app on your phone, on mobile data. Does the sign-in screen
   appear?
3. Open the server's console and run `sudo pilot-diagnose`.
4. Find the failing check below.
5. **If it looks deliberate**, start section 20 at once: a flood of
   requests that keeps the service down (a denial of service), pages that
   show what you did not publish (a defacement), scanning aimed at this
   server rather than the background noise every server sees, or a program
   on the server you did not put there (malicious code). Each of these is an
   incident to report to CERT-In within six hours of noticing it, even if
   no member's details were touched: write the time in the incident list
   (20.1) and follow 20.4, step 2. If you are not sure, treat it as
   deliberate: a report costs nothing.

### 11.2 The seven checks

| Check         | It fails when                                                                                                                                                                                                     | What it means, and what to do                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ready`       | `no answer over HTTPS`, `answered with status <number>`, `the answer is not JSON`, `the answer does not say ready`                                                                                                | The API is down, or cannot reach its database (status 503), or the web server is down or shows a certificate that is not trusted. In `pilot-diagnose`: if `api` or `web` is not `running`, `sudo pilot-redeploy current`. If the API runs and readiness says 503, the database is the cause: in the host's control panel, is the database active, and is the server still its only trusted source? Share the diagnose output.                       |
| `purge`       | `no purge has succeeded since the API started`, `the last purge was <number> hours ago, more than 26`, `readiness could not be read`, `the time of the last purge is not a time`                                  | The API deletes what is past its time every six hours; that has stopped working. Records may be kept longer than promised. In `pilot-diagnose`, "purges that failed" counts the failures. Run `sudo pilot-operator data:purge` now (it deletes what is due and prints eight counts), then `sudo pilot-redeploy current` to start the schedule again, and share the diagnose output.                                                                 |
| `certificate` | `<a name>: no answer with a certificate this machine trusts`, `<a name>: the certificate expires in <number> days, not more than 7`, `<a name>: the certificate has no end date`                                  | The web server renews certificates by itself about a month before they end; renewal is failing, or a name answers with the wrong certificate. Check `names` and `ports` below pass, and that the DNS record of type CAA still names `letsencrypt.org` (checklist section E). Do not restart again and again: the certificate authority limits how often it will be asked. Share the diagnose output; the web server's last lines say what it tried. |
| `names`       | `<a name>: the name does not point at the server's address alone`, `<a name>: the name has no address`, `<a name>: the name has an IPv6 address`, `<a name>: the name could not be looked up` (also `… for IPv6`) | A DNS record at the registrar is not what the checklist set, or `SERVER_ADDRESS` in `pilot-settings` is not the server's reserved address. If you changed neither: **somebody else may have changed your DNS. Go to section 20.**                                                                                                                                                                                                                   |
| `ports`       | `port <number> does not answer` (22, 80 or 443), or `port <numbers> answers and must not`                                                                                                                         | The first: the server is off, or the firewall is too strict (checklist step C.3). The second is serious: something answers from outside that must not. In the host's control panel, the firewall `pilot-web` must have exactly three inbound rules and be applied to the server. If it is as it should be and the check still fails, go to section 20.                                                                                              |
| `redirect`    | `<a name>: plain HTTP is not redirected to HTTPS`, `<a name>: something is sent over plain HTTP besides the redirect`, `<a name>: no answer over plain HTTP`                                                      | The web server's configuration is not what was tested, or port 80 is closed. If it began with a deploy: `sudo pilot-redeploy previous`, and say so.                                                                                                                                                                                                                                                                                                 |
| `headers`     | `<which answer>: <a header's name> is missing`, `… is not what it must be`, `<which answer>: no answer`                                                                                                           | A protection the web server adds to every answer is gone. If it began with a deploy: `sudo pilot-redeploy previous`, and say so. Do not leave it until morning: these headers are part of what protects a signed-in member.                                                                                                                                                                                                                         |

`<a name>` is one of "the member app", "the public site" and "the www name".
Any check can also say `the check itself could not run`, which is a fault of
the check and not of the service: share the run's address with the assistant.

A run can also fail before any check with a line such as
`DOMAIN is not set to a bare domain.` or
`SERVER_ADDRESS is not set to an IPv4 address.`: a
secret of `pilot-settings` is missing or mistyped (checklist step G.10).

### 11.3 The drill

Do this once after the first deploy (task 6.2 of the change), and **again
after any change to `.github/workflows/monitor.yml` or
`deploy/monitor/check.mjs`**. It proves that a fault really reaches you.

1. Stop the API (section 5):

   ```bash
   sudo pilot-stop api
   ```

   Good: a line starting `STOPPED: the API.`

2. On GitHub: **Actions** → **Monitor** → **Run workflow**, or wait for the
   next scheduled run.
3. Good: the run is red; an issue "The service is not well" appears,
   assigned to you, with `FAIL  ready` among its lines; and you are notified
   the way you would be at night (look at your phone).
4. Start the API again:

   ```bash
   sudo pilot-redeploy current
   ```

5. Run **Monitor** again. Good: all seven lines say `ok`, and the issue is
   closed by itself.

Bad: no issue, or no notification. Then a real fault would not reach you
either. Say so before anybody is invited.

## 12. The database

The database is a managed one beside the server (checklist section A). The
host backs it up daily and can take it back to any moment of the last seven
days. The service signs in as its own user, `app`, which owns only what it
created. The administrator, `doadmin`, is used once, by one command, and its
password is reset straight afterwards.

Rules:

- **Never use the administrator for the service.** The service refuses it,
  and so does `pilot-prepare-database`.
- **Never run the migrations as the administrator.** They run by themselves,
  as the service's user, at every deploy.
- **Never edit `/etc/pilot/database.env` by hand.** The file holds one line,
  written by `pilot-set-secret`, and every command looks at it before it
  does anything. With a file that is not exactly that, a deploy fails with
  `deploy: failed (settings)`; `pilot-prepare-database` answers
  `The stored connection string is not in the form "pilot-set-secret" writes.`;
  and every `pilot-operator` command answers
  `REFUSED: the stored database address is not as "pilot-set-secret" writes it. Nothing was run. Set it again with "sudo pilot-set-secret DATABASE_URL", never by hand.`
  The running service is not touched by any of these. The only way to
  change the file, and the way to put it right, is
  `sudo pilot-set-secret DATABASE_URL` (section 13.2).
- **Backups are used only to restore the whole database.** Never to look
  something up, and never to bring back one person's data.
- **Destroying the database cluster destroys its backups with it.** There is
  no second copy anywhere.
- The database's "Trusted sources" hold the server and nothing else: never
  your home address, never "everyone".

### 12.1 Prepare the database

Do this before the first deploy (checklist steps F.7 and F.8), and again
**whenever the database or its user `app` has been made anew**. Without it a
deploy stops with `deploy: failed (migration)`.

1. In the host's control panel, on the database's page, **Users &
   Databases**: beside the user `doadmin`, show its password and copy it.
2. In the server's console:

   ```bash
   sudo pilot-prepare-database
   ```

3. It says the service's user cannot create its tables yet and asks
   `The password of the database's administrator "doadmin" (not shown while you paste):`.
   Paste the password **at that question** and press Enter. Nothing appears
   as you paste.
4. Good: a line starting `PREPARED:`, then three lines about the database's
   own log, then `NOW RESET THE ADMINISTRATOR'S PASSWORD.`
5. **Reset the administrator's password at once.** In the host's control
   panel: the database, **Users & Databases**, the `…` menu beside `doadmin`,
   **Reset password**. The password that was typed on the server then no
   longer exists.
6. Run the command once more:

   ```bash
   sudo pilot-prepare-database
   ```

   Good: a line starting `ALREADY PREPARED:`, and it asks for nothing.

7. **Write the three log lines in your table** every time they are printed:
   `log_min_duration_statement`, `log_statement` and `log_error_verbosity`.
   **`log_min_duration_statement` must be `-1`** (off) before anybody is
   invited. The database's own log can print a member's email address in the
   line about a slow statement; `-1` means it writes no such line. If it is
   anything else, say so and invite nobody.

On another host the administrator may have another name. Then:
`sudo pilot-prepare-database --administrator <name>`.

Bad:

| It says                                                                        | What it means                                                                                                                                                                                     |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A line starting `COULD NOT SIGN IN to the database as the service's own user.` | Before it asked for anything: the server cannot reach the database (is the server its trusted source?), or the certificate in `/etc/pilot` is not this database's, or the stored string is wrong. |
| A line starting `COULD NOT SIGN IN as "doadmin":`                              | The password was not right. It asks again: paste it again at the question, or press Enter to stop.                                                                                                |
| A line starting `REFUSED:`                                                     | The service is set up to sign in as the administrator, or as a user that can create users or databases. Make a plain user `app` and set its connection string (section 13.2).                     |
| A line starting `THE DATABASE REFUSED:` or `THE TWO RIGHTS WERE GIVEN, BUT`    | Reset the administrator's password all the same, and ask for help with that line. It holds no secret.                                                                                             |
| `The stored connection string is not in the form "pilot-set-secret" writes.`   | Set it again: `sudo pilot-set-secret DATABASE_URL` (section 13.2).                                                                                                                                |

Every one of these lines may be shared: none repeats anything that was
typed.

### 12.2 Practise a restore (once, before anybody else has an account)

Task 6.3 of the change. It proves that a backup can be brought back and that
you can do it. Do it in one sitting, on a day when only you have an account.
The running service stays on the real database; only the stored connection
string is pointed at the copy for a few minutes, to look into it.

The host's screens for this are **not yet confirmed on the real service**.
Look for what each step names.

1. In the host's control panel, open the database `pilot-db`. Look for
   **Backups** or **Restore from backup**. Choose **the latest moment**
   offered (a point in time, as late as it lets you), not an earlier day.
   Restoring makes a **new** database cluster beside the old one. Name it
   `pilot-db-copy`. Wait until it is active.
2. **Before anything else: set the copy's trusted sources.** On the copy's
   page, **Settings** → **Trusted sources**: add the server, by choosing the
   Droplet from the list. It must be the only entry. A copy does not inherit
   this from the original, and until it is set the copy can be reached from
   anywhere by whoever has a password.
3. From the copy's **Connection details** choose the network **VPC
   network**, the user **app**, the database **app**, the format
   **Connection string**, and copy it. Then:

   ```bash
   sudo pilot-set-secret DATABASE_URL
   ```

   Paste at its question. Good: a line starting `DATABASE_URL: stored.`
   **Do not restart the service now.**

4. Ask the copy whether the server can reach it as the service's user:

   ```bash
   sudo pilot-prepare-database
   ```

   Good: a line starting `ALREADY PREPARED:`. The copy is reached, and the
   certificate already on the server proves it. Go to step 5.

   If it asks for the administrator's password, the copy did not keep the
   two rights: paste the **copy's** `doadmin` password. The copy is
   destroyed below, so nothing has to be reset.

   If it answers with a line starting
   `COULD NOT SIGN IN to the database as the service's own user.`: look at
   step 2 again first. If the trusted source is right, the copy has a
   certificate of its own. Then, and only then, download the CA certificate from the copy's page and put it on the
   server as in checklist steps F.1 and F.2, and run the command again.
   **Know what that does:** the running service reads that file every time
   it opens a connection to the database, so from this moment until step 6
   has put the original certificate back, the app will show "cannot connect"
   and the monitoring check may open an issue. That is acceptable in this
   drill only because nobody but you has an account.

5. Ask the copy whether your own test account is in it:

   ```bash
   sudo pilot-operator account:end-sessions
   ```

   Type your own address at the question. Good:
   `Sessions ended: <a number>. The person has to sign in again everywhere.`
   That answer comes from the copy, and proves it holds your account.
   `No account has that email address.` means the copy does not hold it: the
   restore did not bring back what it should. Say so.

6. **Point the server back at the real database.** If you replaced the
   certificate in step 4, first put the original's back (checklist steps F.1
   and F.2, from the page of `pilot-db`). Copy the original's connection
   string as in step 3, and:

   ```bash
   sudo pilot-set-secret DATABASE_URL
   ```

7. Check, then restart so that nothing is left in doubt:

   ```bash
   sudo pilot-prepare-database
   ```

   Good: a line starting `ALREADY PREPARED:`. Then:

   ```bash
   sudo pilot-redeploy current
   ```

   Good: `deploy: ok`. Open the app on your phone: you are still signed in.
   (The sessions that step 5 ended were the copy's.)

8. **Destroy the copy** in the host's control panel (`pilot-db-copy`,
   **Destroy**). Read the name twice before confirming: destroying
   `pilot-db` would destroy the real data and its backups.
9. Write in your table: the date of the drill, and whether the copy had a
   certificate of its own. You will want to know that in a real restore.

### 12.3 Restore the database for real

When the database is lost or damaged, or when a version must be undone past
a change marked `cannot-be-undone` (section 4).

**What a restore brings back that should stay gone.** A backup is the
database as it was at one moment. Everything after that moment is undone: an
account deleted since then **exists again, with its sessions**; a suspension
made since then is lifted; a person who signed out since then is signed in
again; an invitation revoked since then works again. So the service **stays
closed** until the steps below have put those right.

1. **Write down the time now** (in your incident list, section 20). Note the
   last time you know the database was right.
2. **Close the service.** Nobody may sign in until the end of this procedure:

   ```bash
   sudo pilot-stop all
   ```

   Good: a line starting `STOPPED: the API and the web server.`

3. In the host's control panel, restore as in 12.2 step 1, choosing **the
   latest moment** that is still before the damage. The later the moment,
   the less is undone. Name the new cluster `pilot-db-2` (or the next
   number). **Not yet confirmed on the real service.**
4. **Before anything else: set the new cluster's trusted sources** to the
   server alone (12.2 step 2).
5. Download the new cluster's CA certificate from its page and put it on the
   server as in checklist steps F.1 and F.2. (The service is closed, so this
   interrupts nothing.) Store the new cluster's connection string and check
   it, as in steps 3 and 4 of 12.2: a line starting `ALREADY PREPARED:` is
   good. If `pilot-prepare-database` asks for the administrator's password,
   give the new cluster's, and **reset it straight afterwards** as in 12.1.
6. **Run the purge on the restored data,** while the service is closed. It
   deletes everything that was already past its time, or has passed it since
   the backup's moment:

   ```bash
   sudo pilot-operator data:purge
   ```

   Good: `Deleted what has been kept as long as it may be:` and eight counts.

7. **Apply again every deletion and suspension made after the backup's
   moment.** Take them from your request list (section 19) and your own
   notes of what you did:
   - for each account you deleted since then, on request or not:
     `sudo pilot-operator account:delete`;
   - for each account you suspended since then:
     `sudo pilot-operator account:suspend`;
   - for each person who asked to be signed out, or reported a lost phone,
     since then: `sudo pilot-operator account:end-sessions`;
   - for each invitation you revoked since then, if you still have its link:
     `sudo pilot-operator invite:revoke`. If you do not have the link, it
     cannot be revoked again (section 8.3); it expires 14 days after it was
     created;
   - for each profile you hid since then: `sudo pilot-operator
profile:hide`, with the same reason (section 24.1);
   - for each profile you removed since then: `sudo pilot-operator
profile:remove`, with the same reason (section 24.4). The copy it keeps
     is dated today; nothing more is needed;
   - for each profile you deleted at its member's request since then:
     `sudo pilot-operator profile:delete` (section 24.5);
   - for each profile you showed again since then (its line has no
     address: find the member from the email you sent them from the
     contact mailbox): `sudo pilot-operator profile:show`. **Do not send
     any of the emails these print:** the member already had them.

   `No account has that email address.` is a good answer here: that deletion
   was already in the backup. So is a profile that is not found.

   **Then, while profiles have ever been on, clear every profile
   agreement,** so that no profile is shown to anybody until its member
   has checked it and agreed again (a profile deleted in the app since the
   backup's moment is back, and nobody can know which):

   ```bash
   sudo pilot-operator profiles:clear-agreements
   ```

   It asks you to type a word in capital letters to go on; anything else
   stops it and clears nothing. Good: it prints how many agreements it
   cleared. Profiles stay in place, shown to nobody until each member
   checks theirs on the Your profile page and agrees again. The restore
   email of step 8 tells them so. **Not yet run anywhere.**

8. **What you cannot know.** A member who deleted their own account in the
   app after the backup's moment left no trace outside the database. If the
   moment you restored to is more than a few minutes before the service was
   closed, you cannot be sure nobody did. Then **tell all members that a
   restore happened**, with `sudo pilot-operator members:notify --kind
restore` (section 22.6): it says when, from which day the copy was, and
   that a person who deleted their account since should do it again or
   write to you. Never from the contact mailbox: there every address would
   pass through one message. This is what the specification requires when
   a deletion cannot be identified. **While profiles have ever been on,
   send it after every restore,** however recent the copy: it also tells
   every member that their profile is shown to nobody until they check it
   on the Your profile page and agree again.

   **Members who joined after the copy was made** are not in the restored
   database at all: their accounts are gone, and the restore notice cannot
   reach them, because it goes to the accounts the database holds. You know
   who you invited since that day (your invitation notes, section 8.2).
   **Write to each of them individually** (section 23: from the contact
   mailbox, to that one person alone): that the database was restored from
   a copy older than their account, that their account no longer exists,
   and that you will send a new invitation if they want one. Write each one
   in your incident list, without the address.

9. **Open the service:**

   ```bash
   sudo pilot-redeploy current
   ```

   Good: `deploy: ok`. Then `sudo pilot-diagnose`: readiness is 200. Sign in
   on your phone.

   If you restored in order to go back past a change marked
   `cannot-be-undone`, the moment you restored to is before that version was
   deployed, and here you type `sudo pilot-redeploy previous` instead, so
   that the version from before the change runs. Have `main` corrected
   before the next deploy (section 4).

10. In the host's control panel, check the new cluster makes backups of its
    own (its **Backups** page lists them, within a day). Check the three log
    settings printed in step 5 and write them in your table.
11. **The old cluster.** Leave it, untouched and unused, until the new one
    has run for a week and has backups of its own. Then destroy it.
    Destroying it destroys its backups; until then they are the only copy of
    what the old one held.
12. Write in your incident list what was done and when. If the restore
    followed a fault that may have exposed data, section 20 applies.

## 13. Replace a secret

A secret is replaced when it may have been seen by anyone, when a person or
a tool that knew it should no longer, and for the image token every 90 days.

The rules for typing one, every time:

- Paste **only** at the question the command asks, never at the `$` prompt.
- `pilot-set-secret` refuses a value that cannot be right, says why without
  repeating it, and **asks again**. Paste again at the question. To give up,
  press Enter on an empty line. Do not close the console or press Ctrl+C
  while a paste may still be on its way: what arrives after the command has
  ended lands at the `$` prompt, on the screen.
- **A secret that landed anywhere else is replaced now,** by this section:
  typed or pasted after a command, at the `$` prompt, or into a
  conversation. It counts as seen. It is never left to "expire": the
  system's note of a command typed with `sudo` is in the journal until the
  journal deletes it, after 180 days, and you cannot take one line out
  sooner.
- A replaced secret takes effect only when the service is restarted:
  `sudo pilot-redeploy current`.

What each replacement breaks:

| Secret                                          | Where it lives                                           | Replace it with | What breaks                                                                                                                                                               |
| ----------------------------------------------- | -------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The signing key                                 | The server, `/etc/pilot/api.env`                         | 13.1            | Codes that were sent and not yet used stop working; the person asks for a new one. The counts behind the hourly limits start again. Nobody is signed out.                 |
| The database's password (the connection string) | The host; the server, `/etc/pilot/database.env`          | 13.2            | Between resetting the password and restarting, the service cannot reach its database: a few minutes of "cannot connect". Nobody is signed out.                            |
| The email service's sending credential          | The email service; the server, `/etc/pilot/api.env`      | 13.3            | Nothing, when done in the order given. If the old one is deleted first, no sign-in email goes out until the new one is in place; people already signed in are unaffected. |
| The deploy key                                  | GitHub, `production`, `DEPLOY_SSH_KEY`                   | 13.4            | Deploys from GitHub answer `no-answer` until the new key is entered there. The running service is untouched.                                                              |
| The server's host key                           | GitHub, `production`, `SERVER_HOST_KEY`                  | 13.5            | It changes only when the server is made anew. Until the new one is entered, deploys answer `no-answer`.                                                                   |
| The image token                                 | GitHub (your account); the server, root's Docker sign-in | 13.6            | When it has expired (90 days): only a **new** version cannot be fetched (`pull`). The running version, going back and restarting are unaffected.                          |
| The administrator's password (`doadmin`)        | The host only                                            | 13.7            | Nothing. Nothing uses it.                                                                                                                                                 |
| The server's root password                      | Your password manager; the host                          | 13.8            | Nothing over the network. It opens the host's Recovery Console only.                                                                                                      |

### 13.1 The signing key

Nobody ever sees this key; the server makes it. Replace it at once if the
files in `/etc/pilot` may have been read by anyone, or if a copy of the
database may have been taken.

```bash
sudo pilot-set-secret SIGN_IN_CODE_KEY
```

It says
`A signing key is already set. A new one makes every code that has been sent and not yet used stop working.`
and asks `Type REPLACE to make a new one, or anything else to keep it:`.
Type `REPLACE`.

Good:
`SIGN_IN_CODE_KEY: a new key was made and stored. It was not shown, and nobody needs it.`
Then:

```bash
sudo pilot-redeploy current
```

Good: `deploy: ok`.

### 13.2 The database's password

**Not yet confirmed on the real service** for the host's screens. Do it at a
quiet hour: the service is unreachable for the minutes between steps 1 and 4.

1. In the host's control panel, the database, **Users & Databases**: the `…`
   menu beside the user **app**, **Reset password**.
2. **Connection details**: network **VPC network**, user **app**, database
   **app**, format **Connection string**. Press **Copy**.
3. In the server's console:

   ```bash
   sudo pilot-set-secret DATABASE_URL
   ```

   It asks
   `The connection string of the database, as its host shows it (not shown while you paste):`.
   Paste and press Enter.

   Good:
   `DATABASE_URL: stored. The service will check the database's certificate against /etc/pilot/database-ca.crt.`

   The command keeps the string up to its `?` (the address, the user, the
   password, the database) and nothing of what follows the `?`; in its
   place it writes the full check of the database's certificate. The host's
   string is expected to hold nothing else there. If the answer also has a
   line starting
   `DATABASE_URL: NOTE: the string held settings after its "?" other than sslmode. They were LEFT OUT:`,
   it did hold something else, which was not stored. Go on, and say so.

   If it says `STOP, AND DO NOT PASTE THE CONNECTION STRING`, the database's
   certificate is not on the server: do checklist steps F.1 and F.2, then
   this step again. If it refuses the value, it says why (it is not a
   connection string, or it holds a character that cannot be stored, or it
   asks for the certificate not to be checked) and asks again.

4. Check, then restart:

   ```bash
   sudo pilot-prepare-database
   ```

   Good: `ALREADY PREPARED:`. Then:

   ```bash
   sudo pilot-redeploy current
   ```

   Good: `deploy: ok`, and `sudo pilot-diagnose` shows readiness 200.

5. Clear the clipboard (copy something else).

### 13.3 The email service's sending credential

The email service's dashboard is as sensitive as the database: whoever can
open it can read the sign-in emails of the last 30 days. Its screens here
are **not yet confirmed on the real service**.

In this order nothing breaks:

1. In the email service's dashboard (Resend): **API Keys** → **Create API
   Key**. Name: `pilot-sending` and today's date. Permission: **Sending
   access**. Domain: your domain, not "all domains". Copy the key it shows;
   it is shown once.
2. In the server's console:

   ```bash
   sudo pilot-set-secret RESEND_API_KEY
   ```

3. It asks
   `The credential of the email service, limited to sending (not shown while you paste):`.
   Paste the key at that question and press Enter. Nothing appears as you
   paste.

   Good:

   ```
   RESEND_API_KEY: stored.
   The running service keeps what it had until it is restarted: sudo pilot-redeploy current
   ```

   If it answers
   `RESEND_API_KEY: that is not a credential as the email service shows it: 8 to 200 letters, digits, "_" and "-", with no spaces.`,
   the paste was not the key (often a connection string or two lines). It
   asks again: copy the key once more and paste it at the question. To give
   up, press Enter on the empty question; it then says
   `RESEND_API_KEY: nothing was entered. Nothing was changed.` and the old
   credential is still in place.

4. Restart, so that the service uses the new credential:

   ```bash
   sudo pilot-redeploy current
   ```

   Good: `deploy: ok`.

5. **Prove it sends.** On your phone, sign out of the app and sign in again.
   The email with the code arrives within a minute.

   If it does not arrive after two minutes:

   ```bash
   sudo pilot-diagnose
   ```

   "emails that could not be handed over" is 1 or more, and a line holds
   `"reason":"email_refused"`: the email service did not accept the new key
   (it was made for another domain, or without sending access). Make a new
   key and do steps 1 to 5 again. The old key still exists, so do not delete
   it yet.

6. **Only now delete the old key** in the dashboard: the `…` menu beside it,
   delete. The dashboard then lists one key, with sending access for your
   domain only, and one user.
7. Clear the clipboard (copy something else).

**If the old credential may have been seen by somebody else,** change the
order: delete the old key in the dashboard **first**, then steps 1 to 5.
Sign-in emails fail for those few minutes; people who are signed in notice
nothing. A leaked sending credential can send email as the service; it
cannot read past emails or the list of recipients.

### 13.4 The deploy key

Replace it if the secret `DEPLOY_SSH_KEY` may have been read, and after any
doubt about who can change the `production` environment.

```bash
sudo pilot-new-deploy-key
```

It prints two things, once: the private key under
`1. The secret DEPLOY_SSH_KEY.` and one line under
`2. The secret SERVER_HOST_KEY.` **The old key stops working at once.**

1. On GitHub: **Settings** → **Environments** → `production` →
   `DEPLOY_SSH_KEY` → update its value with the first block, every line from
   `-----BEGIN OPENSSH PRIVATE KEY-----` to
   `-----END OPENSSH PRIVATE KEY-----`.
2. The second line is the server's host key. It has not changed unless the
   server was rebuilt; you need not enter it again.
3. Type `clear`. The key exists on GitHub only. If it was not copied in
   time, run the command again.
4. This was a change to the environment: do the check of section 7.

### 13.5 The server's host key

The line in `SERVER_HOST_KEY` is how the deploy recognises the server. It is
made when the server is made and changes only with a rebuild (section 14),
which enters the new one. There is nothing to replace otherwise.

**If a deploy answers `no-answer` and you did not rebuild the server, do not
"fix" it by entering whatever key the address now shows.** A changed key at
the same address can mean that something else is answering there. Section 20.

### 13.6 The image token (every 90 days)

The token lets the server fetch the two private images. Put its end date in
your calendar and renew it a week before. **Not yet confirmed on the real
service.**

1. On GitHub: your picture → **Settings** → **Developer settings** →
   **Personal access tokens** → **Tokens (classic)** → **Generate new token
   (classic)**. Note: `pilot server, read images`. Expiration: **90 days**.
   Tick exactly one box: **read:packages**. **Generate token** and copy it.
2. In the server's console:

   ```bash
   sudo docker login ghcr.io --username <your GitHub user name>
   ```

   At `Password:` paste the token and press Enter. Nothing appears as you
   paste. Good: `Login Succeeded`.

3. On GitHub, delete the old token from the same page.
4. Write the new end date in your table and your calendar.

It needs no restart. If it has already expired, nothing is wrong with the
running service: only the next deploy of a new version would fail with
`deploy: failed (pull)`.

### 13.7 The administrator's password of the database

In the host's control panel, the database, **Users & Databases**: the `…`
menu beside `doadmin`, **Reset password**. Do it straight after every time
it was typed on the server (section 12.1), and whenever it may have been
seen. Nothing uses it, so nothing breaks.

### 13.8 The server's root password

It is in your password manager and nowhere else. Nobody can log in with it
over the network. It is asked for only by the host's Recovery Console, which
itself needs your host account. If it may have been seen together with
access to the host account, the host account is the problem: section 20.
There is no `pilot-` command that changes it; a rebuild (section 14) sets a
new one.

## 14. Rebuild the server

**A server is never repaired by hand.** If the start-up script did not
finish, or you cannot tell which of its protections are in place, or
somebody may have been inside it: destroy it and make it again. Nothing that
matters lives only on the server.

What is lost with the old server, and what it means:

- The secrets in `/etc/pilot`: entered again below. The signing key is made
  new, so codes that were sent and not yet used stop working.
- The certificates: the web server obtains new ones at its first start. Do
  not rebuild several times in one week: the certificate authority limits
  how many certificates it gives for the same names.
- The journal: the last 180 days of log lines are gone. If the rebuild
  follows a suspected breach, save `sudo pilot-diagnose` output first
  (section 20).
- The deploy key, the host key and the image sign-in: made again below.

The database is not on the server and is untouched. Members are still
signed in when the service is back.

**The last way in.** If the console cannot log in as `admin` but the server
runs, the host's **Recovery Console** logs in as root with the password from
your password manager (**not yet confirmed on the real service**). Use it
for one thing: `sudo pilot-diagnose`, to have something to share. Then
rebuild.

Steps. The letters are the checklist's sections; follow each there.

1. If the old server still runs and is to be replaced, close the service
   first (section 5), so that two servers never answer at once.
2. **B**: make a new server from `deploy/server/start-up.sh`, with the
   newest commit on `main` in `COMMIT=`, and a new root password in your
   password manager.
3. **C.1**: move the reserved address to the new server (in the host's
   control panel, **Networking** → **Reserved IPs**: reassign it). **Never
   release the reserved address while the domain's records point at it.** A
   released address can be given to somebody else, who would then receive
   your members' visits. If the address did change, for any reason: change
   the three DNS records of type A (checklist section E), and
   `SERVER_ADDRESS` in **both** environments.
4. **C.2 and C.3**: apply the firewall `pilot-web` to the new server.
5. **C.4**: in the database's **Trusted sources**, add the new server and
   remove the old one, so that the new server is the only entry. The entry
   is the server itself, so this is needed even when the address is the same.
6. **D**: look at the server. If its start-up did not finish, destroy it and
   start again from step 2.
7. **F.1, F.2**: the database's certificate. **F.5**: `sudo pilot-set-secret`
   (it makes a new signing key, and asks for the connection string and the
   email credential; make a new email key for this as in section 13.3, and
   delete the old key afterwards).
8. **F.7**: `sudo pilot-prepare-database`. With the same database it answers
   `ALREADY PREPARED:` and asks for nothing.
9. **G.7**: `sudo pilot-new-deploy-key`, and enter **both** things it prints
   in `production`: `DEPLOY_SSH_KEY` and `SERVER_HOST_KEY`. A new server has
   a new host key.
10. **H**: a new image token and `sudo docker login` (section 13.6). Delete
    the old token on GitHub.
11. Deploy (section 3). It is this server's first deploy, so there is no
    previous version to go back to yet.
12. **J**: run **Monitor** by hand. All seven lines say `ok`.
13. Do the check of section 7: the environment changed.
14. Destroy the old server in the host's control panel, if it still exists.
    After a suspected breach, a professional may want to look at it first:
    then switch it off instead and keep it until you are told (section 20).
15. Do the looks of section 17 that follow a first deploy and a restart.
    Write the new commit and dates in your table.

If the rebuild followed a suspected breach, the secrets that were on the old
server are replaced at their source as well: reset the password of the
database's user `app` (section 13.2) before step 7, and delete the old email
key before making the new one.

## 15. Raise the base images (every month)

The two images are built on top of two public ones: Node (for the API and
for building) and Caddy (the web server). Each is named in the repository
by an exact version and a fingerprint, so nothing changes by itself. That
also means their security fixes arrive only when somebody raises them. Once
a month:

1. Ask the assistant: "Raise the base images to their current versions and
   fingerprints, as `deploy/README.md` describes, and open a pull request."
   The files that hold them:
   - `deploy/api.Dockerfile`: two lines that start `FROM node:`;
   - `deploy/web.Dockerfile`: one line that starts `FROM node:` and one that
     starts `FROM caddy:`;
   - `.node-version`, which must name the same Node version;
   - for the checks only: the Postgres image in `deploy/compose.ci.yaml` and
     `deploy/test/images.test.mjs`, and the registry image in
     `deploy/test/lib/arrangement.mjs`.
2. **The pull request with green checks is the proof.** The jobs "Container
   images" and "Production arrangement on one origin" build both images on
   the new bases and run the whole arrangement on them. A red check means
   the new base broke something: do not merge.
3. Merge it. This change touches `deploy/*.Dockerfile`, so the security
   review of section 3.1 applies: ask for it, and read its conclusion.
4. Deploy (section 3).

The server's own system (Ubuntu and Docker) updates itself every night and
restarts at 03:00 India time when an update needs it. Nothing to do there
but the look after a restart (section 17).

In the same sitting: renew the image token if it ends within a month
(section 13.6).

## 16. Change the domain

The pilot runs on a holding domain. When the final name is chosen, the
domain changes. **This is a day's work spread over about a week, not a
setting.** Nothing in it has been tried.

What changes for members: the address of the app; they have to sign in
again, because a browser keeps the sign-in for the old address only; and
emails come from a new sending address.

**A mobile build must not be given to anyone before the final domain
exists.** The API's address is compiled into a build.

1. **Tell every member beforehand.** The design says they are told from the
   old sender. The service has no command that sends an announcement, so
   write from the contact mailbox, which does not change and which every
   email already names: the new address, the date, that they will sign in
   once more, and that nothing else changes.
2. Buy the new domain and set it up as the old one was (task 1.3 of the
   change: two-step sign-in, transfer lock, DNSSEC).
3. Enter **every** record of checklist section E for the new domain, the
   same reserved address. DMARC starts at `p=none` again.
4. In the email service: add the new domain, enter the records it shows,
   wait until it is verified. Make a new sending key limited to the new
   domain (section 13.3 enters it, at step 7 below).
5. Publish what the change of name requires of the terms and the privacy
   notice, if the name appears in them. That is a change of its own.
6. On GitHub, in `pilot-settings`: change the secret `DOMAIN` to the new
   bare domain, and the secret `PRODUCT_NAME` to the new name if the name
   changes with it, as it normally does (section 3.6 says what the name may
   be). Nothing else there changes (the contact address is not at the
   domain). Neither is written anywhere else.
7. `sudo pilot-set-secret RESEND_API_KEY` with the new key (section 13.3,
   steps 2 and 3; the restart comes with the deploy).
8. Deploy (section 3). The web server obtains certificates for the three
   new names at its first start; the names must already resolve to the
   server.
9. Repeat the delivery check (task 5.7 of the change): a sign-in email
   arrives, not as spam, at a mailbox of each mail provider the members use;
   then move the new domain's DMARC to reject.
10. Run **Monitor** by hand: all seven `ok`.
11. **Outstanding invitation links** name the old address. Nothing is built
    that sends a visitor of the old address on to the new one. Either wait
    with the change until no invitation is outstanding (they last 14 days),
    or revoke those you still have the links of (section 8.3) and send new
    ones afterwards.
12. **Keep the old domain for a year.** Do not let it lapse: whoever
    registers it next would receive your members' visits and could send
    email in its name. Leave its SPF record at `v=spf1 -all`, set its DMARC
    record to `p=reject`, and remove its three A records once members have
    moved. Delete the old domain and its key in the email service.

## 17. Regular looks

Put each in your calendar. Each takes a few minutes.

### 17.1 Once, after the first real deploy

1. **The web server wrote nothing about a caller.** It is built to write
   down only its start, its stop and what it does about certificates, and to
   strip the fields a caller's address would travel in. This counts the
   lines that suggest otherwise:

   ```bash
   sudo journalctl -t pilot-web --output cat --no-pager | grep -c -E 'remote|user_agent|acme-challenge'
   ```

   Good: `0`. Anything else: **do not paste those lines**; they may hold
   network addresses. Say the number, and invite nobody until it is
   understood. Repeat this look after the first certificate renewal, about
   two months later.

2. **The clock.**

   ```bash
   timedatectl
   ```

   Good: `Time zone: Etc/UTC`, `System clock synchronized: yes` and
   `NTP service: active`. Write the date you looked in your table. Log times
   and the lifetime of a code depend on it.

3. The checks still owed by the change, in its task list: the caller's
   address on the real service (5.6), delivery to each mail provider and
   then DMARC to reject and a longer HTTPS-only period (5.7; section 3.5
   changes `HSTS_MAX_AGE`), going back once (5.8; section 4), the
   monitoring drill (6.2; section 11.3) and the restore drill (6.3; section
   12.2).

### 17.2 Every week

1. In the server's console:

   ```bash
   sudo pilot-diagnose
   ```

   Read the part "The API's log, last 24 hours", and the disk and the two
   lines about the system journal under "Memory and disk":

   | Line                                                               | Good                                                                                                                                                                        | Otherwise                                                                                                                                                                                                                                                                                             |
   | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `emails that could not be handed over:`                            | `0`                                                                                                                                                                         | Look in the 50 lines below for `"reason"`: `email_refused` (the credential or the sending domain is not accepted: section 13.3), `email_quota_exhausted` (the day's free allowance is used up, or requests came too fast), `email_timeout`, `email_network` (the email service could not be reached). |
   | `requests refused as too many (429):`                              | `0` or a few                                                                                                                                                                | Many, on a day with few people: somebody is trying addresses or codes, or the next line is not 0.                                                                                                                                                                                                     |
   | `requests with no usable caller address:`                          | **`0`, always**                                                                                                                                                             | The API is not being told who is calling, so everybody shares one hourly allowance and people will be refused. Say so at once.                                                                                                                                                                        |
   | `purges that failed:`                                              | `0`                                                                                                                                                                         | Section 11.2, `purge`.                                                                                                                                                                                                                                                                                |
   | `sign-in answers later than the floor:`                            | `0` or a few                                                                                                                                                                | Many, most days: the server takes longer than half a second over some sign-in answers, so how long one takes may again say something about the address. Share the output (section 9.2).                                                                                                               |
   | `times the API stopped on a fault it did not expect, last 7 days:` | `0`                                                                                                                                                                         | The API stopped on a fault that many times in the week, and started again by itself. Say so, and share the output.                                                                                                                                                                                    |
   | The line for `/` under "Memory and disk"                           | `Use%` under 80%                                                                                                                                                            | Say so, with the output.                                                                                                                                                                                                                                                                              |
   | "the API's container has been restarted by Docker"                 | `0 times`                                                                                                                                                                   | The API stopped by itself and was started again. Share the output.                                                                                                                                                                                                                                    |
   | `the system journal takes up:`                                     | About 10 MB more for each day since the server was made (`M` is MB, `G` is GB): about 70 MB more than last week, about 2 GB after six months, and about level from then on. | More than about 350 MB above last week's number (50 MB a day), or more than `4G` at any time: something is writing far more lines than expected. Say so, with the output and last week's number. `could not be read`: say so.                                                                         |
   | `the oldest line in the system journal is from:`                   | In the first six months: the day the server was made (your table has the date). Afterwards: a day 178 to 180 days ago.                                                      | A later day than that: lines are being deleted before their 180 days. Say so, with the output. `could not be read`: say so.                                                                                                                                                                           |

   The other counts are of one day. The one about faults is of the whole
   week, so that this weekly look misses none.

   **Note the journal's number each week,** with the date, wherever you
   keep your notes of this look (it is no secret): the look compares it
   with the week before. A sudden rise means the journal is being flooded.
   The easiest way to do that is ordinary requests to the app's address:
   the API writes one line for every request under `/v1`, also for one it
   refuses, and nothing in front of it limits how many arrive. Strangers
   trying the SSH port, or a program that writes in a loop, can do the same.
   **The disk cannot fill:** the journal is allowed 8 GB and no more. What a
   flood costs is the oldest lines, which are deleted before their 180 days
   once the 8 GB are reached: the API's lines, and the system's own notes
   of every login and of every command typed with `sudo`, alike. The
   service keeps running; what is lost is part of the record.

2. **The email service's do-not-send list** (it may be called
   "Suppressions"; **not yet confirmed on the real service**). When an email
   to an address bounced or was reported as unwanted, the email service
   stops sending to that address and keeps it on a list **until somebody
   removes it**, also after the account is deleted. Sign-in email to that
   person then silently stops. Each week: open the list; for each entry,
   find out from the person (in your usual channel) whether their address is
   right; remove the entry. **And remove a person's entry whenever you
   delete an account or learn of a deletion** (section 23.6). A member who
   deletes their own account in the app does not tell you; this weekly look
   is what removes their entry, so no entry stays more than about a week
   after it appeared. Open only the settings and this list: the list of
   sent emails is opened only to fix a delivery problem or to answer a
   member's request, as the privacy notice says.
3. **The email service's account** still shows one user (you) and one
   credential, with sending access for your domain only; tracking is off;
   no contact lists, webhooks or inbound mail exist.
4. On GitHub: **Actions** → **Monitor**. The newest run is green and less
   than an hour old, and no issue "The service is not well" is open.
5. **The contact mailbox:** delete every thread whose matter closed 83 days
   ago or more. Done each week, that keeps the privacy notice's promise
   that a thread is gone 90 days after its matter closed (section 18).
6. **Your two private lists** (section 23.1): strike out every address in
   the request list whose line is 14 days old or more, and delete every
   line, of either list, that is 180 days old or more. The calendar
   reminders of section 23.1 should already have had you do it; this look
   catches one that was missed.
7. **While profiles are on** (section 24): the last reminder of the rules
   is less than 85 days old, or send it now (24.8); every line of the
   complaint register (24.11) less than 7 days old is acknowledged, and
   every older one is decided; no reported profile is still showing.

### 17.3 Every month

1. Raise the base images (section 15).
2. The image token: renew it if it ends within a month (section 13.6).
3. **Monitor still runs on its schedule** (section 11): the newest run is
   less than an hour old.
4. **The journal deletes its lines after 180 days.** Nobody has
   watched that happen on a server, so once a month look at it by itself.
   The two lines are the ones the weekly look reads, in the output of
   `sudo pilot-diagnose` under "Memory and disk":

   ```
   the system journal takes up: <a number and M or G>
   the oldest line in the system journal is from: <a date>
   ```

   **During the first six months** after the server was made, the oldest
   line must be from the day the server was made (your table has the date).
   A later date means lines are being deleted early: say so, with the
   output. The space is expected to grow by about 10 MB a day, towards
   about 2 GB; the journal is allowed 8 GB. Section 17.2 says what counts
   as too much, and what a flood is and is not: the disk cannot fill, and
   what is lost at 8 GB is the oldest lines, whatever their age and
   whatever wrote them.

   **From the seventh month on,** the date of the oldest line must be
   between 178 and 180 days ago. Write the date you looked in your table.
   Older than 180 days, or much younger than 178: say so; the limits were
   worked out and tried at a small scale, not watched on a server.

### 17.4 After each restart of the server

The server restarts itself at 03:00 India time when a security update needs
it. `sudo pilot-diagnose` shows under "System" how long it has been up.
After a restart:

```bash
cat /proc/sys/kernel/core_pattern
```

Good: `|/bin/false`. That is what keeps a copy of a crashed program's
memory, with members' addresses and the secrets in it, from being written to
the disk. Anything else: say so at once.

Then `sudo pilot-diagnose`: both containers are `running` and readiness is 200.

## 18. Members' data: the rules

What the service holds about a person is little: an email address, what they
agreed to and when, and the records of their sign-ins. These rules keep it
that way. They are rules for you; nothing built enforces them.

1. **Who is invited.** Only people you know. **Nobody but yourself until the
   privacy notice that names the vendors is published**, deployed with its
   approved versions. Your own account, made on
   draft versions to check the deployment, is deleted and made again
   afterwards.
2. **Invitation links** go to the one person, alone, in one kind of private
   channel, and are deleted from your clipboard and notes afterwards
   (section 8.2). A label never names or describes a person.
3. **The contact mailbox** is used for nothing else, has two-step sign-in
   and no forwarding. **A thread is gone 90 days after its matter is
   closed:** the weekly look deletes every thread closed 83 days ago or
   more (section 17.2). Do not copy what members write into other tools.
4. **Backups are used only to restore the whole database** (section 12).
   Never to look at, or bring back, one person's data.
5. **Nothing about a member goes into an AI tool:** not the assistant, and
   not any other, including an assistant built into your mailbox, your
   phone or your browser that offers to summarise or draft a reply. Not an
   address, not what they wrote, not a screenshot. The privacy notice says
   the AI coding tool is given no member's details; this rule is what
   makes that true. Describe the problem in your own words. The only thing
   from the server that is shared is `sudo pilot-diagnose` output. If such
   a feature is switched on in the contact mailbox, switch it off.
6. **Do not look members up.** There is no command that lists accounts.
   The email service's dashboard shows who was sent an email in the last 30
   days and what it said, codes included: the weekly look opens only its
   settings and its do-not-send list (section 17.2); open the list of sent
   emails only to fix a delivery problem or to answer a member's request,
   never out of curiosity.
7. **An address is typed only at a question** of a `pilot-` command, never
   after one, and `clear` follows.
8. **Nothing personal goes into the repository,** an issue or a pull
   request: it is public.
9. **Collect nothing more.** If a member offers information you did not ask
   for, do not keep it beyond answering.
10. The database's own log must not write slow statements
    (`log_min_duration_statement` is `-1`, section 12.1), and nothing
    forwards the database's or the server's logs anywhere else.

## 19. A member asks for a copy of their data, or for deletion

This section describes what the service can do. **It is not legal advice.**
Whether the law sets a time limit or a form for the answer is a question for
a lawyer, listed among the open questions of the change.

### 19.1 Keep a request list, outside the repository

On paper or in a file on your own computer that no service copies: not in a
password manager, a notes app or a folder that syncs to a cloud service
(decided by the founder on 2026-12-01, so that the privacy notice needs no
further company). One line per request, and no
more of the person's data than is needed to answer:

| Date received | What was asked | Date answered | What was done |
| ------------- | -------------- | ------------- | ------------- |

This list is also what a restore of the database is put right from (section
12.3, step 7), so write every deletion and suspension **you** make in it,
on request or not, with the address, on the day you do it, and every
profile you hide, remove or delete (section 24.11). A deletion a
member makes in the app gets no line: you are not told of it. **The privacy notice states the rule, so
keep it exactly** (section 23.1 says how):

- the address is struck out of the line **14 days** after it was written
  (a restore can reach back seven days, so 14 is enough);
- the line itself, with its dates and no address, is deleted **180 days**
  after it was written.

Nothing else about the person goes in the list: no name, no message.

### 19.2 Make sure who is asking

A request counts when it comes **from the email address it is about** to
the contact mailbox. If it comes from another address, answer that address
with one sentence asking them to write from the address the request is
about, and say nothing about whether an account exists. **If they say they
can no longer use that address,** the privacy notice promises to check it
is them another way: section 23.8. Never ask for an identity document. A
person who is not a member can ask the same way. A person who can sign in
needs nothing from you to delete their account: point them to "Your
account" → "Delete your account".

Two times, both promised in the documents:

1. **Reply** within the reply days (the setting `CONTACT_REPLY_DAYS`,
   working days), even if only to say you have it.
2. **Do what was asked, or say why you cannot, within 30 days** of
   receiving it. Write that date in the line when you write the line, and
   put a reminder in your calendar a week before it (the reminder says
   "request list: line of <date>", never a name or an address).

### 19.3 A copy

**There is no operator command that produces a copy of one person's data.**
Do not look in the database by hand and do not ask anyone to write a query
for you to run. Answer with what can be produced, and describe the rest:

What exists about one person, and where:

| What                                                                                                                                           | Kept                                  | How to give it                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Their email address, the date they joined, and the three things they agreed to with the versions                                               | For as long as the account exists     | The member sees exactly this on the "Your account" screen. Tell them where.                                                                                                                                                                                                                                                                |
| Whether the account is active or suspended                                                                                                     | For as long as the account exists     | You know it if you suspended it; say so.                                                                                                                                                                                                                                                                                                   |
| Their sign-ins: for each, the start, the last use, the end, and whether it was a browser or an app. No device, no location, no network address | Until 30 days after a sign-in ended   | No command reads these out. Describe them in words, as here.                                                                                                                                                                                                                                                                               |
| Events on the account (such as "suspended", "sessions ended"), with times                                                                      | 90 days                               | No command reads these out. Say which you know of from your request list.                                                                                                                                                                                                                                                                  |
| A code that is waiting to be used, in scrambled form                                                                                           | At most 24 hours                      | Nothing to give.                                                                                                                                                                                                                                                                                                                           |
| Which emails to every member they were sent (`members:notify`), and when each was handed to the email service                                  | For as long as the account exists     | No command reads these out. Tell them which notices went to every member, with their dates, from the records of each run you keep (section 23.14); each went to every member, so it says nothing about them alone.                                                                                                                         |
| The invitation they used: its dates and your label, in scrambled form                                                                          | 30 days after it was used             | Say that it exists; the label, if you gave one, names no person.                                                                                                                                                                                                                                                                           |
| Counts behind the hourly limits (sign-in, and profile saves and reads)                                                                         | At most 24 hours                      | A coded form of the address, made with a key that changes daily. It cannot be turned back into the address, but whoever has the day's key could check a guess against it, so it is treated as personal data. No command reads them out, and nothing in them can be looked up by address: say that they exist and are deleted within a day. |
| Each email the service sent them, with its text                                                                                                | 30 days, at the email service         | They have these in their own mailbox. The dashboard is expected to list them by recipient, if they ask for the list (not yet confirmed on the real service).                                                                                                                                                                               |
| An entry on the email service's do-not-send list, if their address bounced                                                                     | Until removed                         | Look in the dashboard; say so, and remove it.                                                                                                                                                                                                                                                                                              |
| What they wrote to the contact mailbox                                                                                                         | Until 90 days after the matter closed | It is their own correspondence; send the thread back if asked.                                                                                                                                                                                                                                                                             |
| Log lines                                                                                                                                      | Deleted after 180 days                | They hold no member's address, network address or code; there is nothing to give.                                                                                                                                                                                                                                                          |
| The line in your request list                                                                                                                  | Address 14 days, line 180 days        | Say that it exists and what it holds.                                                                                                                                                                                                                                                                                                      |
| Their profile: the name, and the employer, role and year left if given; when it was made and last changed                                      | Until they delete it or the account   | They see the fields on the Your profile page. Tell them where. No command reads out the two times: say they exist.                                                                                                                                                                                                                         |
| Whether their profile is hidden                                                                                                                | While it is hidden                    | You know from your request list (section 24.11). Say whether it is, and why.                                                                                                                                                                                                                                                               |
| Their agreement to show a profile, with the versions and the time                                                                              | Until they delete the profile         | The "Your account" screen lists it with the other agreements. Tell them where.                                                                                                                                                                                                                                                             |
| A copy of a profile you removed, with the rule and the date                                                                                    | 180 days from the removal             | Not linked to the account, and no command reads it out. If you removed theirs, say so, what it holds and until when; if they want its text, ask the assistant for a command, as below.                                                                                                                                                     |
| A report or complaint someone made about their profile, in the contact mailbox                                                                 | Until 90 days after the matter closed | Say that it exists and what it was about. Never give the name or address of the person who made it; if they ask for more, ask the lawyer.                                                                                                                                                                                                  |
| Copies of all of the above database records in the backups                                                                                     | About a week                          | Not readable one person at a time; say that they exist and for how long.                                                                                                                                                                                                                                                                   |

If a request needs more than this (the exact times of each sign-in, for
example), say to the assistant that a command for it has to be built, as a
change of its own, before the answer can be complete; and tell the member
what you can give now and what will follow. The answer, complete or not,
goes within 30 days of the request (section 19.2).

A person who is **not a member** can ask the same way. What there may be
about them: counts (gone within a day, not readable), a code from a sign-up
they did not finish (gone within a day), the email the email service sent
them (30 days), and their thread in the contact mailbox. A **former
member** whose account was deleted less than 180 days ago also has the
closed-account record (section 19.4's table) and, if a breach notice went
out since, a note that it was sent to them, kept with that record and
deleted with it. Say so; there is nothing else to give.

### 19.4 Deletion

A member who writes that they **no longer agree to their email address
being used** is asking for this: the privacy notice says withdrawing
agreement is deleting the account. Tell them so, and what remains (step 5),
before you delete it, unless they have already said to go ahead.

1. If they can sign in: "Your account" → "Delete your account", confirmed
   with a code. Nothing for you to do but steps 3 to 5.
2. If they cannot (the account is suspended, or they no longer manage):
   `sudo pilot-operator account:delete` (section 9.1), after 19.2.
3. Do the steps that follow every deletion (section 23.6): the do-not-send
   list, and the line in your request list with the address.
4. Write in the line the date you answered.
5. Answer them, and say plainly what remains and for how long:

| What remains                                                                                  | For how long                             | Can it go sooner?                                                                                                   |
| --------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| One closed-account record: the address, the dates of joining and deleting, what was agreed to | 180 days, then it is deleted by itself   | No. It is kept as the record that the account existed and what was agreed.                                          |
| Their profile and the agreement to show it                                                    | Nothing: deleted with the account        | Already gone (backups apart).                                                                                       |
| A copy of a profile you removed, if you removed one                                           | 180 days from the removal                | No, unless a court or an authority lawfully asks for it to be kept longer. It is not linked to the account.         |
| One note that an account was deleted, with no address                                         | 90 days                                  | No                                                                                                                  |
| Copies in the database's backups                                                              | About a week (gone within 8 days)        | No. Backups cannot be changed one person at a time.                                                                 |
| The email service's own record of each email it sent them, with its text                      | Up to 30 days after each email was sent  | Only by asking the email service's support to erase them; you cannot do it yourself. Say so if they ask for sooner. |
| An entry on the email service's do-not-send list                                              | Until you remove it: do so now (step 3)  | Yes                                                                                                                 |
| The thread in the contact mailbox                                                             | Until 90 days after the matter is closed | Yes, delete it sooner if they ask.                                                                                  |
| The line in your request list                                                                 | The address 14 days, the line 180 days   | No: the address is needed if a backup is restored (section 19.1).                                                   |

The emails themselves also remain in the person's own mailbox, which is
theirs.

**A request to erase one person's sent emails before the 30 days are up**
goes to the email service's support, in writing, from your account there.
It needs the identifiers of the emails, which the dashboard shows when you
look up the recipient. **Not yet confirmed on the real service.** Note in
your request list when you asked and what they answered.

## 20. The first hour of a suspected breach

A breach is anything that may have let somebody else read or change
members' data, or act as you: a sign-in to one of your accounts that was not
yours, a secret that was shown or pasted somewhere, a server that behaves as
if somebody else was on it, a DNS record you did not change, an email from a
vendor about an incident on their side.

**This section is not legal advice.** It says what the service lets you do
and whom the design says to call.

Suspecting is enough to start. Do the steps in order; they are written to be
done by one person in about an hour.

### 20.1 Start a list (2 minutes)

Outside the repository, on paper or in a file on your own computer that no
service copies (as the request list, section 19.1): an incident list. Four
columns, filled in as you go, with times:

| Time noticed | What was seen | What was done | When |
| ------------ | ------------- | ------------- | ---- |

Write the first line now, with the time you noticed, **and beside it the
time six hours later: that is when the report to CERT-In is due** (20.4,
step 2). **If a vendor told you by email, the time noticed is the time that
email arrived** (the time your mailbox shows on it), not the time you read
it: the six hours may already be running. Everything below gets a line. Lines hold no member's name or
address, and each is deleted 180 days after it was written, as the privacy
notice says (section 23.1). **Do not describe
the incident in the repository, an issue or a pull request,** and tell the
assistant only what it needs to help, without anything about a member.

### 20.2 Keep what the server knows (3 minutes)

Before restarting, going back or rebuilding anything:

```bash
sudo pilot-diagnose
```

Copy all of it into a file on your own computer, next to the incident list.
A rebuild destroys the journal; this is what will be left of it.

### 20.3 Contain (20 minutes)

Pick what fits. When in doubt, do more.

| What may have happened                                                               | Do now                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Somebody signed in as a member, or a member's phone or mailbox is in the wrong hands | `sudo pilot-operator account:end-sessions` for that address; `account:suspend` if they could sign in again (section 9).                                                                                                                                                                                                           |
| Several accounts, or you cannot tell which                                           | **There is no command that signs everybody out at once, and none that lists the accounts.** Run `account:end-sessions` once for each person you invited; you know who they are. If that is not fast enough or not sure enough, stop the API (next row).                                                                           |
| It is still going on, or you do not understand it                                    | Stop the service: `sudo pilot-stop api`, or `sudo pilot-stop all` to close it altogether (section 5). A stopped service leaks nothing more. Members see "cannot connect".                                                                                                                                                         |
| The email service's account or its credential                                        | In its dashboard: change the password, check two-step sign-in is on, delete every key and every user that is not yours, then make a new key (section 13.3, with the old one deleted first). Whoever was in there could read 30 days of sign-in emails and ask for codes: end the sessions of every account, as in the second row. |
| The files on the server, or the server itself                                        | Everything on it counts as seen: replace the signing key (13.1), the database's password (13.2), the email credential (13.3), the image token (13.6) and the deploy key (13.4). If somebody may have been **inside** the server: stop it, and rebuild (section 14).                                                               |
| A copy of the database                                                               | Replace the signing key at once (13.1) and the database's password (13.2). The copy holds members' email addresses; it does not hold codes or sign-ins in usable form.                                                                                                                                                            |
| Your GitHub account, the deploy key, or a deploy you did not approve                 | `sudo pilot-new-deploy-key` at once: the old key stops working that second (13.4). On GitHub: change the password, check two-step sign-in, look at the newest Deploy runs. If a version is running that you did not approve: `sudo pilot-redeploy previous`, or stop the service.                                                 |
| The registrar or DNS (a record you did not change; the `names` check failing)        | In the registrar's account: change the password, check two-step sign-in, put the records back as in checklist section E. While a name pointed elsewhere, visitors may have reached somebody else's server: treat every sign-in of that time as exposed and end the sessions of every account.                                     |
| The host's account                                                                   | It is the key to everything: change its password, check two-step sign-in and that no API token and no other member exists; then treat the server and the database as seen (the rows above), and rebuild.                                                                                                                          |
| Your own mailbox                                                                     | It can reset every account above. Secure it first, then go through each vendor's account and look at its recent sign-ins.                                                                                                                                                                                                         |

Write each thing you did in the incident list, with the time.

### 20.4 Tell (the rest of the hour)

1. **Call the lawyer.** Say what you saw, what you did, and when. Ask what
   has to be reported, to whom and by when.
2. **Report to CERT-In within six hours of noticing it** (the time you
   wrote in 20.1), whether or not the lawyer has answered. Indian rules may
   require an incident to be reported to CERT-In within six hours of
   noticing it, and may require telling the people affected and the data
   protection board. Whether these apply to an individual running a small
   pilot is an open question for a lawyer; until one has answered it, act
   as if they do: a report costs nothing.
   - **How to report is not yet known.** Looking it up on CERT-In's own
     website, and checking whether the data protection Act's start dates
     changed, is a task of yours still to do (task 1.5 of
     add-terms-and-privacy-notice), **before the first invitee**, not
     during an incident. Keep what you find with the documents of task 1.9,
     never in the repository.
   - Say what you saw, when you noticed it, what you have done, and that
     the service is run by one person. No member's name or address.
   - Write the time you sent it, and any reference you are given, in the
     incident list.
3. **The vendors.** If the host's or the email service's systems are
   involved, write to the breach-notice address in the terms you saved in
   task 1.9, from your account's address. If the notice came from them, read
   what they say was affected and for how long; it decides whom you tell.
4. **The members, and the former members.** Tell them without delay, as the
   notice promises, with `sudo pilot-operator members:notify --kind breach`
   (section 22.7), never from the contact mailbox: it sends each member an
   email of their own, and each former member whose closed-account record
   is still kept (an account deleted in the last 180 days) one in words of
   their own. It says what happened and when, what it may mean for them (it
   names everything held about them: the address, when they joined and
   signed in, the versions they agreed to, which notices were sent, their
   messages if they wrote, and the emails at the email service for 30
   days; that these may have been seen, changed or lost; that someone may
   now know they are a member; and that someone could write pretending to
   be you; there are no passwords), what you are doing, that you will write
   again if you learn more, and what they can do (never send or type a
   code you did not ask for). You type what happened and what you are
   doing yourself, by the rules of section 22.7; the rest is fixed wording.
   It goes to every member and every such former member: there is no way
   to pick some. Do not wait for certainty to tell them the service is
   closed. **Copy the email it shows you into your incident file** (on the
   same computer as the list), with the time you sent it.
   - **People who began signing up and did not finish** are not reached by
     the command. If you know of any (someone you invited who told you they
     did not finish), write to each of them individually, from the contact
     mailbox, to that one person alone.
   - **If the command cannot run.** It needs a deployed version, the
     database and the email service's credential. It **still works after
     `sudo pilot-stop api`** or `pilot-stop all`: it runs in a container of
     its own and does not need the API or the web server. It does not work
     while the server is being rebuilt (section 14) or before anything is
     deployed on it, while the database cannot be reached, or once the
     email credential was deleted (section 13.3) and no new one is set; nor
     should it be used if the email service itself is what was breached.
     Then write to each member and former member **individually from the
     contact mailbox**, one message per person with only their address in
     the To line, never Cc or Bcc, using the same words as the dry run
     showed (`--dry-run` works while the database can be reached), or
     through the private channel you sent each invitation in (section 8.2).
     You know each member personally. Write in the incident list why the
     command was not used and how each person was told, without addresses.
5. Write every message and its time in the incident list.

### 20.5 Afterwards

- Do not open the service again until you know how it happened, or have
  rebuilt everything that might have been touched.
- Keep the incident list and the saved diagnose output. The privacy notice
  says a line of your lists is deleted 180 days after it was written
  (section 23.1). If the lawyer says to keep something about an incident
  longer, the notice must say so first: ask the assistant to change it
  (section 23.2).
- Tell the assistant what happened, without members' data, and ask for the
  security-engineer persona's review of what should change.

## 21. What is where

### The commands on the server

All are typed in the server's console with `sudo` in front.

| Command                                    | What it does                                                                                                                                                   |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pilot-diagnose`                           | Prints what to share when asking for help. Never a setting or a secret. (Section 2)                                                                            |
| `pilot-redeploy previous`                  | Goes back to the version before. (Section 4)                                                                                                                   |
| `pilot-redeploy current`                   | Starts the running version again; how a replaced secret takes effect, and how a stopped service is opened again. (Section 5)                                   |
| `pilot-stop api`                           | Stops the API; the web server still answers. It stays stopped until `pilot-redeploy current`. (Section 5)                                                      |
| `pilot-stop all`                           | Stops the API and the web server: nothing answers at the domain. (Section 5)                                                                                   |
| `pilot-operator invite:create --count N`   | Creates invitations and prints their links once. `--label` asks for a label. (Section 8)                                                                       |
| `pilot-operator invite:revoke`             | Revokes an unused invitation; asks for its link or code. (Section 8.3)                                                                                         |
| `pilot-operator account:suspend`           | Suspends an account and signs it out; asks for the address. (Section 9)                                                                                        |
| `pilot-operator account:restore`           | Lifts a suspension. (Section 9)                                                                                                                                |
| `pilot-operator account:end-sessions`      | Signs a person out everywhere. (Section 9)                                                                                                                     |
| `pilot-operator account:delete`            | Deletes an account for good; asks for the address, then for the word `DELETE`. (Section 9.1)                                                                   |
| `pilot-operator data:purge`                | Deletes everything past its time, now. The service also does it every six hours. (Sections 11 and 12.3)                                                        |
| `pilot-operator members:count`             | Counts the accounts and the open invitations, and says whether one more invitation fits the limit. Numbers only. (Sections 8 and 23.15)                        |
| `pilot-operator members:notify --kind K`   | Sends every member one email of their own (a breach: former members too): a change, a breach, a restore, the end of the pilot. Asks for `SEND`. (Section 22)   |
| `pilot-operator profile:hide`              | Hides a profile from other members at once; asks for the profile and the reason, prints the email to send. (Section 24.1)                                      |
| `pilot-operator profile:show`              | Shows a hidden profile again, unchanged; prints the email to send. (Section 24.4)                                                                              |
| `pilot-operator profile:remove`            | Removes a profile for breaking a rule of the terms or on an order; keeps a copy 180 days; prints the email to send. (Section 24.4)                             |
| `pilot-operator profiles:clear-agreements` | After a restore: clears every profile agreement, so no profile is shown until its member agrees again; asks for a typed word, prints the count. (Section 12.3) |
| `pilot-operator waits:clear-all`           | Ends every wait after wrong codes, for every address; asks for a typed word, takes no address, prints the count. (Section 9.2)                                 |
| `pilot-operator profile:delete`            | Deletes a profile because its member asked; keeps no copy; prints the email to send. (Section 24.5)                                                            |
| `pilot-set-secret`                         | Asks for each secret that is not set yet. With `SIGN_IN_CODE_KEY`, `DATABASE_URL` or `RESEND_API_KEY` after it: replaces that one. (Section 13)                |
| `pilot-prepare-database`                   | Lets the service's user create its tables; asks for the administrator's password once. `--administrator <name>` on another host. (Section 12.1)                |
| `pilot-new-deploy-key`                     | Makes a new deploy key, shows it once, and shows the server's host key. The old key stops working. (Section 13.4)                                              |
| `pilot-update-files <commit>`              | Brings the server's own files up to a commit on `main`; lists what changes and asks for `INSTALL`. (Section 6)                                                 |
| `pilot-deploy`                             | The deploy itself. The workflow asks for it; you never type it. Use `pilot-redeploy`.                                                                          |

Besides these, the only commands in this book are `docker login` (section
13.6), `journalctl` (sections 10 and 17), `timedatectl`, `cat`, `ls` and
`clear`.

### The files on the server

You never open, edit or paste the first two. They are listed so that you
know what a command or a message means.

| Path                               | Holds                                                                                                                                                                                                                                 | Who can read it      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `/etc/pilot/api.env`               | The signing key and the email credential. **Secret.**                                                                                                                                                                                 | root                 |
| `/etc/pilot/database.env`          | The database's connection string, with its password. **Secret.** Written only by `pilot-set-secret`.                                                                                                                                  | root                 |
| `/etc/pilot/database-ca.crt`       | The certificate that proves the database is the real one. Not a secret. Replaced only as checklist steps F.1 and F.2 say; the running service reads it at every new connection, so a wrong one cuts it off from the database at once. | anyone on the server |
| `/var/lib/pilot/current`           | The two image identifiers of the version that is running.                                                                                                                                                                             | root                 |
| `/var/lib/pilot/previous`          | The two image identifiers of the version before.                                                                                                                                                                                      | root                 |
| `/var/lib/pilot/api-settings.env`  | The API's settings that are not secret, copied out of the web image at each deploy. Holds the domain and the name the pilot runs under.                                                                                               | root                 |
| `/var/lib/pilot/deploy.log`        | What the last deploy did, in detail (`deploy.log.1`: the one before). `pilot-diagnose` prints its steps.                                                                                                                              | root                 |
| `/var/lib/pilot/start-up-finished` | The time the start-up script finished. If it is missing, the server is not to be used.                                                                                                                                                | root                 |
| `/opt/pilot/compose.yaml`          | The container arrangement, as installed.                                                                                                                                                                                              | anyone on the server |
| `/opt/pilot/bin/`                  | The scripts behind the `pilot-` commands.                                                                                                                                                                                             | anyone on the server |
| `/opt/pilot/src/`                  | The server's copy of the repository, which `pilot-update-files` installs from.                                                                                                                                                        | anyone on the server |
| `/opt/pilot/VERSION`               | The commit the installed files are from.                                                                                                                                                                                              | anyone on the server |
| `/var/log/pilot-start-up.log`      | What the start-up script did when the server was made.                                                                                                                                                                                | read it with `sudo`  |
| `/etc/ssh/pilot-deploy-keys`       | The public half of the deploy key, tied to the deploy command alone. Not a secret.                                                                                                                                                    | anyone on the server |
| `/root/.docker/config.json`        | The sign-in that lets the server fetch the images (the image token). **Secret.**                                                                                                                                                      | root                 |

The web server's certificates and their keys are in a storage volume that
Docker keeps (`pilot_caddy-data`), which outlives every deploy and is lost
only with the server. The log lines are in the system's journal, under the
names `pilot-api` and `pilot-web`, the record of each notice sent to every
member under `pilot-notices` (section 22), and the record of each
invitation made while invitations were for you alone under
`pilot-invitations` (section 8.1). The journal deletes them
after 180 days, or sooner if a flood fills it (section 17.2).

### On GitHub

| Where                                | Holds                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Environment `production`             | The secrets `DEPLOY_SSH_KEY`, `SERVER_HOST_KEY`, `SERVER_ADDRESS`, and nothing else. Only `main`; you as the only reviewer; no bypass.                                                                                                                                                                                                                                                                                |
| Environment `pilot-settings`         | The secrets `DOMAIN`, `PRODUCT_NAME` (the name the pilot runs under, typed here and nowhere else), `RESPONSIBLE_PERSON_NAME` and `RESPONSIBLE_PERSON_CITY` (your full legal name and your city, as the terms and the privacy notice show them, typed here and nowhere else), `CONTACT_EMAIL`, `SERVER_ADDRESS`; the variables `CONTACT_REPLY_DAYS` and `HSTS_MAX_AGE`; no document version. Only `main`; no reviewer. |
| Repository variable `MONITORING`     | `on` while the monitoring check runs. Anything else switches it off.                                                                                                                                                                                                                                                                                                                                                  |
| Workflow **Deploy**                  | Started by hand on `main`; builds the images, waits for your approval, asks the server to deploy. (Section 3)                                                                                                                                                                                                                                                                                                         |
| Workflow **Monitor**                 | Every 15 minutes; opens or updates the issue "The service is not well". (Section 11)                                                                                                                                                                                                                                                                                                                                  |
| Packages `pilot-api` and `pilot-web` | The images, under your account. **Private**, always: the web image holds the domain and the name.                                                                                                                                                                                                                                                                                                                     |
| Your account, personal access tokens | The image token `pilot server, read images`: `read:packages` only, 90 days.                                                                                                                                                                                                                                                                                                                                           |

### At the vendors, and with you

| Where                                                        | What                                                                                                                                                         |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The host's control panel                                     | The server `pilot`, its reserved address, the firewall `pilot-web`, the database `pilot-db` with its users `app` and `doadmin`, backups and trusted sources. |
| The registrar's DNS page                                     | The records of checklist section E.                                                                                                                          |
| The email service's dashboard                                | The sending domain, one sending key, the emails of the last 30 days, the do-not-send list.                                                                   |
| The contact mailbox                                          | What members wrote. Threads deleted 90 days after the matter closed.                                                                                         |
| Your password manager or paper                               | The table of the checklist, the server's root password, the vendors' terms and breach-notice addresses (task 1.9).                                           |
| Paper, or a file on your own computer that no service copies | Your request list and your incident list, with the incident files (sections 19.1, 20.1, 23.1): never a password manager or anything that syncs.              |
| With the documents of task 1.9                               | The saved copies of each published version of the terms and the privacy notice and of the sign-up screen, and CERT-In's reporting route (section 23.3).      |
| Nowhere in the repository                                    | The real domain, the name the pilot runs under, the server's address, the contact address, any secret, anything about a member.                              |

## 22. Telling every member by email

The terms and the privacy notice promise to tell members by email when
certain things happen. `pilot-operator members:notify` sends each member one
email of their own, worded in advance, through the email service the
service already uses. It is the only way to write to every member: never
from the contact mailbox, where every address would pass through one
message and one slip would put them all in one recipient list.

What it does, whatever the kind:

- It sends to **every account**, suspended ones included, one email each.
  It never prints or records an address. A breach notice also goes, one
  email each, in words of their own, to every **former member** whose
  closed-account record is still kept (section 22.7).
- It **shows the email first**, and the number of members it goes to, then
  asks `Type SEND in capital letters to send it, or anything else to stop:`.
  Anything else sends nothing. `--dry-run` shows the email and stops.
- **If the same notice went out before in other words**, it says so before
  you type anything: `WARNING: a notice of this kind for the same date was
already run in other words. It reached N members; …`. This happens when a
  message, a setting (the name, the contact address, a document's address)
  or a breach sentence changed between two runs. The new one is a separate
  notice and goes to **every member again**, those who already have the
  earlier one included. Usually you want to finish the earlier one instead:
  run it exactly as before, with the same `--sooner` and, for a breach, the
  same words. If you do mean everyone to get the new words, after `SEND` it
  asks you to type `AGAIN`. Anything else sends nothing.
  Once you have sent new words with `AGAIN`, never go back to finish the
  earlier wording: it would reach people the new one already reached, and
  it does not warn you.
- The words are fixed. You give the kind and a few values: dates as
  `2026-12-20`, which document, why a change comes sooner. A change to a
  document takes no date: it announces the version the service runs, and
  takes that version's date and its line of what changed from the
  catalogue. A breach notice asks for two lines, which may hold only
  letters, digits and `. , ; : ' ( ) -`: no address, no web address, no
  name of a person (section 22.7 has the rules). A company taking over asks
  for its postal address on one line, which may also hold `/` and `#` for
  flat and plot numbers.
- It refuses a run that would send more than the email service allows in a
  day (100 on its free plan, counting the notices of the last 24 hours) and
  says so. Sign-in codes use the same allowance; with ten members there is
  room for both.
- At the end it says `Sent: N. Not sent: N. No answer, so not known: N.`
  and writes one line that records the run: the kind, the dates, the three
  document versions, the counts and the time, with no address and no name.
  Read it with `sudo journalctl -t pilot-notices`. The system journal
  deletes it after 180 days, or sooner if a flood fills it (section 17.2),
  so **keep a record of each run** yourself: copy that line, with the
  email the dry run showed, into a file kept **with the saved copies of the
  version it announces** (section 23.3, with the documents of task 1.9).
  It is the proof that members were told, so it is not part of your two
  lists and is not deleted after 180 days; it holds no address. Never put
  it on a public issue, the approval issue included.
- **If not everybody was reached**, run exactly the same command again,
  with the same values and, for a breach, the same words. It sends only to
  those it did not reach, and never twice to anyone. A member who joined
  after the first run is not sent it. Where the email service gave no
  answer, or answered that it was busy with the same email or failed on its
  side, the email may have arrived; it is sent again only if you add
  `--include-uncertain`, and the email service then drops a repeat made
  within a day of the first attempt.
- **A run again on a later day is held to the first run's day.** The 14 or
  30 days are counted from the day the notice was first sent, so a run
  that finishes it is not refused for coming later. A member it reaches
  late was told fewer days ahead than promised. Then either choose a later
  date and send a new notice (for a document, a new version with a later
  date, section 23.2), or accept it, and write in the record of the run
  how many were reached late and on which day. **Never use `--sooner` to
  get past the check**: it would tell every member something that is not
  true.
- Which notices each member was sent is kept with their account, and goes
  when the account is deleted. The privacy notice says so.

`R` below is why a change comes sooner than promised: `safety`, `law` or
`company-failed`, and for the end of the pilot alone `pilot-cannot-continue`.
The email then says why. **Use `law` only once a lawyer has told you in
writing that a law demands the change**, and keep that writing with the
version's saved copies (section 23.3); `company-failed` only when a
company the service depends on has stopped; `safety` only when waiting
would put members at risk.

### 22.1 A document changes

After the new version is published (deploy it, save the copies), tell
members on the day it is published, at least 14 days before it takes
effect:

```bash
sudo pilot-operator members:notify --kind document-change --document terms
```

`--document privacy-notice` for the privacy notice; if both change, run it
once for each. **There is no `--date`:** it announces the version the
service now runs, and takes from that version's entry in the catalogue the
day it takes effect and its line in the page's list "What changed". So
that line must say, in words a member understands, what is changing
(section 23.2, step 2). The email says which document, what is changing,
the day it takes effect, where to read it, and that a member who does not
agree can delete their account from the Your account page before that day
or write to you and you will delete it; for the terms, that keeping the
account after that day means the new version applies. A day less than 14
days ahead is refused unless `--sooner R` says why. It is refused for a
draft, for a version members must agree to again in the app, and for a
correction of spelling or layout, which is sent to nobody.

A new email service, or a period something is kept for that changes, is a
change to the privacy notice like any other: this section, with
`--document privacy-notice`, sent the day the new version naming the
company or the period is published.

### 22.2 The name changes

A new name is an ordinary change (decided on 2026-12-01): members are told
at least 14 days before it takes effect. It is a new version of both
documents (section 23.2), so send this the day those are published, with
`--date` the day the new name takes effect:

```bash
sudo pilot-operator members:notify --kind name-change --new-name "New Name" --date 2027-01-20
```

A date less than 14 days ahead is refused unless `--sooner R` says why
(safety, a law, or a company the service depends on failed); the email then
says why. **Before you send it, the checks of the new name in task 1.3 of
add-terms-and-privacy-notice must be done** (that nobody else uses it for a
similar service, and the trade mark search): an email cannot be taken
back, and a second rename is a second change. Send it before you change
`PRODUCT_NAME` (section 3.6), and
change the name on the day it takes effect: the email is sent under the
name the service runs under now, and says the new one. The new name is held
to the same rule as `PRODUCT_NAME`.

### 22.3 The email service changes

A change to the privacy notice: section 22.1, with `--document
privacy-notice`, once the version that names the new company is published.
If the company you use has failed, that version is an urgent change and
the run adds `--sooner company-failed`.

### 22.4 A period we keep something changes

A change to the privacy notice: section 22.1, with `--document
privacy-notice`, once the version with the new period is published.
`--sooner law` only once a lawyer has said so in writing.

### 22.5 A company takes over

```bash
sudo pilot-operator members:notify --kind company-takeover --company "Example Labs" --date 2027-02-20
```

At least 30 days ahead; an earlier date is refused. It asks for the
company's postal address on one line. Speak to the lawyer before this, and
with ten members, ask each to agree again as well.

1. **First publish the new versions** of the terms and the privacy notice
   that describe the takeover and name the company (section 23.2), so that
   the address the email points to already says what the company will
   hold. Then send this the same day.
2. **Type the company's name and its registered office exactly as its
   certificate of incorporation gives them**, and nothing else: the name
   after `--company` (letters, digits, spaces and hyphens; if the
   certificate's name has other characters, ask the assistant before
   sending), the address at the question.
3. The email says, besides, that the record kept for 180 days after an
   account is deleted passes to the company too, and that you stay
   answerable for anything that happened before that day.

### 22.6 A restore after which a deletion may not have been repeated

Section 12.3, step 8. While profiles have ever been on, it goes after every
restore. `--date` is the day of the restore, `--since` the day the backup
copy was made:

```bash
sudo pilot-operator members:notify --kind restore --date 2026-12-10 --since 2026-12-08
```

### 22.7 Details have been exposed

Section 20.4. `--date` is the day you found it, today or earlier:

```bash
sudo pilot-operator members:notify --kind breach --date 2026-12-10
```

It asks two questions. **What happened**, as the end of the sentence "On
that day we found that …", such as
`on 8 December a copy of the database, with every member's email address and sign-in times, was left where others could read it for two days.`;
and **what you are doing about it**, such as
`We have removed it, replaced every key, and are finding out who opened it.`
Each is 20 to 400 characters and ends with a full stop.

**The rules for what you type** (it reaches every member and the email
service, and cannot be taken back):

- **What happened says when it happened** (not only when you found it),
  **which of the details** the email lists were affected, whether all or
  some, and where (in the database, at the email service, a copy).
- Say **what was affected, not who is to blame**. Name a company by its
  role ("our email service", "our host"), unless it has published the
  incident itself.
- **Never name or describe a person**: no member, no attacker, no employee
  of a vendor.
- Write **"may"** or **"we believe"** for anything not confirmed. Write
  nothing you do not know.
- **No promises**: no compensation, no "it will not happen again", and
  nothing about which law was or was not broken.
- Say what members need to know to protect themselves, **not how the
  weakness works**.

The email adds, in fixed words: everything held about the member, that it
may have been seen, changed or lost, that someone may now know they are a
member, and that someone could write pretending to be you; after what you
are doing, `We are still finding out more, and will write again if we learn
something that changes this email.`; and what they can do. Former members
whose closed-account record is kept are sent the same with the paragraphs
that fit them (the record of the deleted account; no account to delete),
and the run prints their counts on a line of their own
(`To former members: sent: N. …`).

Read both emails it shows you in full before typing `SEND`, and copy them
into your incident file. To send it again to those it did not reach, type
the two answers exactly as before. If you type them differently, it warns
you that this is a new notice for everyone and asks for `AGAIN`: type
anything else and start again with the earlier words. **When you learn
something that changes the email**, as it promises, send a second notice
on purpose: new words, `AGAIN`, and the same rules. If the command cannot
run, section 20.4, step 4, says what to do.

### 22.8 The pilot ends

```bash
sudo pilot-operator members:notify --kind pilot-ending --date 2027-03-31
```

**Not before the command that deletes every account exists** (section
23.16, step 3): the email promises every account is deleted that day.

At least 30 days ahead, unless `--sooner R`; if the pilot cannot be kept
running that long, `--sooner pilot-cannot-continue`, which says so in those
words. The email says every account is deleted that day, that a member can
delete theirs before then from the Your account page or by writing to you,
and where the privacy notice says what is kept afterwards.

Bad:

| It says                                                                             | What to do                                                                                                                                            |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Stopped. Nothing was sent.`                                                        | You typed something other than `SEND` (or `AGAIN`).                                                                                                   |
| `WARNING: a notice of this kind for the same date was already run in other words …` | The words differ from an earlier run. Run the earlier one again exactly as before, or type `AGAIN` after `SEND` if everyone should get the new words. |
| `Refused: the same notice went out before in other words …`                         | You ran it without a terminal. Nothing was sent. Add `--new-wording` only if everyone should get the new words.                                       |
| `--date must be <a date> or later: …`                                               | The notice the documents promise is longer. Choose a later day. `--sooner` only for what truly could not wait (above), never to get past this.        |
| `The configured version, <v>, takes effect on <d>, and that day must be … or later` | The version takes effect too soon after today. Ask the assistant for a version with a later date (section 23.2).                                      |
| `--kind document-change does not take --date. …`                                    | Leave `--date` out: the date is the version's.                                                                                                        |
| `The configured version of … is a draft …`                                          | Nothing is published to tell members of. Publish the approved version first (section 23.2).                                                           |
| `… needs members to agree again in the app …`                                       | Stop: an email is not enough for this change, and nothing for it is built. Ask the assistant.                                                         |
| `… is a correction of spelling or layout …`                                         | Nothing to send: a correction is sent to nobody.                                                                                                      |
| `It may hold only letters …`, `It must end with a full stop.`                       | A typed line was refused, and not repeated. Type it again within the rules.                                                                           |
| `Refused: this run would send N emails, …`                                          | Nothing was sent. Run the same command tomorrow.                                                                                                      |
| `Nothing to send: every member this notice is for has been sent it.`                | It had already reached everybody. Nothing more to do.                                                                                                 |
| `Sent: … Not sent: 1 …` or `No answer, so not known: 1`                             | Run the same command again later (above). If it keeps failing, look at the email service's dashboard: an address may be on its do-not-send list.      |
| `This notice points to a document, and the service has no document addresses …`     | The document settings are not set (section 3.5): nobody can sign up either. Set them first.                                                           |

### 22.9 The reminder of the rules for profiles

While profiles are on, at most 92 days apart (section 24.8):

```bash
sudo pilot-operator members:notify --kind rules-reminder
```

It takes no date. It goes to every member, those without a profile too.

## 23. What the documents promise, and how you keep each promise

The terms and the privacy notice promise things that nothing built does for
you. This section has a procedure for each one that is done by hand.
Section 22 has the emails to every member, and sections 19 and 20 the copy,
the deletion and the breach; this section points to them rather than
repeating them.

**This section is not legal advice.** It says what the documents promise
and how to keep it. Where a step depends on what the law asks, it says to
ask the lawyer.

The times the documents promise, which every procedure below keeps:

| What                                                            | Time                                                                     | Where it comes from                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| A first reply to anyone who writes                              | Within the reply days: the setting `CONTACT_REPLY_DAYS`, in working days | Both documents                                                        |
| Doing what a person asks about their details, or saying why not | Within 30 days of receiving it                                           | The privacy notice, "Your choices"                                    |
| A full answer to a complaint                                    | Within 30 days of receiving it. **Your own deadline: 28 days**           | The privacy notice, "Complaints"                                      |
| Telling members before a document changes                       | At least 14 days before it takes effect                                  | Both documents                                                        |
| Ending one membership for no breach                             | 14 days' notice                                                          | The terms, "Suspending an account"                                    |
| A company taking over, or the pilot ending                      | At least 30 days' notice (the pilot: "where we can")                     | Both documents                                                        |
| Telling a suspended member                                      | As soon as you can                                                       | The terms, "Suspending an account"                                    |
| Telling members their details were exposed                      | Without delay                                                            | The privacy notice, "If something goes wrong"                         |
| An address in your request list                                 | Struck out 14 days after the line was written                            | The privacy notice, "The full list"                                   |
| A line in your request list or incident list                    | Deleted 180 days after it was written                                    | The privacy notice, "The full list"                                   |
| A thread in the contact mailbox                                 | Deleted 90 days after its matter closed                                  | The privacy notice                                                    |
| Reporting an incident to CERT-In                                | Within six hours of noticing it (a vendor's email: from its arrival)     | Section 20.4: treated as applying until a lawyer says whether it does |
| A report or complaint about a profile: acknowledged, decided    | Within 24 hours; within 7 days                                           | The terms, "Profiles"; section 24.2 has the shorter times             |
| The reminder of the rules for profiles                          | Every three months: at most 92 days apart                                | The terms, "Profiles"; section 24.8                                   |

"Write to them" below always means: from the contact mailbox, to that one
person alone, never with anyone else in the To, Cc or Bcc lines.

### 23.1 Your two private lists

You keep two lists, outside the repository, on paper or in a file on your
own computer that no service copies (never a password manager, a notes app
or a folder that syncs), as sections 19.1 and 20.1 say: **the request
list** and **the incident list**. The privacy notice describes them to members, so
keep them exactly as it says.

1. **One line per request or event**: the date, what was asked or seen,
   and what was done and when. No name, no message, nothing else about a
   person.
2. **An email address goes in a line only** when you delete or suspend an
   account (on request, or for one of the reasons in 23.11, 23.12 and
   23.16), or hide, remove or delete a profile (section 24.11), so that it
   can be done again if a backup is restored (section 12.3). A deletion a
   member makes in the app gets no line.
3. **When you write a line,** put reminders in your calendar for the day
   14 days later ("request list: strike the address of the line of
   <date>") if the line holds an address, and for the day 180 days later
   ("request list: delete the line of <date>"). A reminder never holds a
   name or an address: the calendar is another company's service.
4. **On the 14th day,** strike the address out so that it cannot be read
   (on paper, black it out; in a note, delete it). Keep the rest of the
   line.
5. **On the 180th day,** delete the line.
6. The weekly look (section 17.2) catches a reminder you missed.

### 23.2 Change a document

For any change to the terms or the privacy notice once they are published,
and also for: a new name (`PRODUCT_NAME`), a change of your name or city,
the contact address or the reply days, a new email service, a period that
changes, a company that takes over. Each of these is a new version of the
document, or of both, with new saved copies. Allow a working day for
steps 1 to 7, then 14 days of waiting, then one more deploy.

1. **Decide what kind of change it is** (5 minutes):
   - **A correction of spelling or layout:** a new version, and no email.
     Skip steps 8 and 9.
   - **An ordinary change:** members are told by email at least 14 days
     before it takes effect. **A new name is one** (decided on
     2026-12-01): a new version of both documents, each of the kind
     `change`, taking effect at least 14 days after it is published.
   - **An urgent change**, needed at once for safety, because a law
     demands it, or because a company the service depends on failed: it may
     take effect sooner, and the email says why.
   - **A charge, a new use of members' details, a new kind of detail, or
     rights over what members post:** **stop.** The documents promise that
     this is never done by an email alone; members must agree in the app
     first, and nothing for that is built yet. Ask the assistant.
   - If the words people tick at sign-up change (the consent sentence, the
     age declaration or "I accept the terms"), ask the assistant to have
     the privacy-specialist and legal-counsel personas say whether members
     must agree again before you go on.
2. **Ask the assistant to make the change** in the repository, in your own
   words and without anything about a member. It changes the text, adds a
   new version at the end of the document's list in
   `packages/i18n/src/documents/versions.ts`, labelled with **the date you
   will publish it** (step 6) and taking effect **at least 14 days later**
   for an ordinary change, with a line for the page's list of what changed.
   **That line is also what the email to every member says is changing**
   (`What is changing: …`), so make sure it says it plainly.
   The tests refuse a text changed without a new version, and an ordinary
   change that takes effect sooner than 14 days after its label. A change
   to a setting such as your name is not seen by the tests: say that it is
   a new version all the same. Changing what the service does goes through
   an OpenSpec change first.
3. **Re-check the facts** the privacy notice states (section 23.4), at
   every new version. 30 to 60 minutes.
4. **Read the new version in full on your phone**, in the build the
   assistant tells you to open, with your real details in it. Then
   **approve it from your own GitHub account**, on an issue that names the
   version and the fingerprint of each document that changed, as for the
   first approval (task 6.2 of add-terms-and-privacy-notice). Nobody else,
   the assistant included, writes that approval. 30 minutes.
5. **The versions are not set anywhere.** The deploy takes them from the
   text in the commit it deploys, for the pages and for the service alike,
   and its build stops if a page would show another version than the
   service records. Change a setting the change is about (such as your
   name or the reply days) now. **A new name is different:** it is an
   ordinary change of both documents, whose new versions say the new name
   takes effect at least 14 days after they are published. Publish them,
   send the email of section 22.2 the same day (step 8), and change
   `PRODUCT_NAME` (section 3.6) only on the day the new name takes effect
   (step 10). If a variable `DOCUMENT_TERMS_VERSION`,
   `DOCUMENT_PRIVACY_NOTICE_VERSION` or `DOCUMENT_AGE_DECLARATION_VERSION`
   is still in `pilot-settings` from an earlier checklist, delete it: the
   deploy no longer reads it.
6. **Deploy on the date in the label** (sections 3.1 to 3.3). Then, on your
   phone, open `https://<domain>/terms` and `https://<domain>/privacy`:
   each shows the new version, the day it was published and the day it
   takes effect, and it is the version in the approval. About 30 minutes.
7. **Save the copies** of the new version (section 23.3), the same day. 15
   minutes.
8. **Tell members, the same day** (section 22.1):

   ```bash
   sudo pilot-operator members:notify --kind document-change --document terms
   ```

   `--document privacy-notice` for the notice; if both changed, run it once
   for each. It takes the day the version takes effect and its line of
   what changed from the catalogue: no date is typed. A new email service
   or a changed period is the same, with `--document privacy-notice`. For
   a new name, section 22.2, with `--date` the day the new name takes
   effect, at least 14 days ahead; for a company, 22.5. An urgent change
   adds `--sooner safety`, `--sooner law` (only once a lawyer has said so
   in writing) or `--sooner company-failed`. 10 minutes, and run it again
   later if not everybody was reached. Keep the record of each run with
   the version's saved copies (section 22).

9. **Wait until the day it takes effect.** A member who does not agree may
   delete their account meanwhile; answer any question within the reply
   days. Nothing else to do.
10. **On the day it takes effect, or the day after, deploy again**
    (sections 3.1 to 3.3), even if nothing changed on `main`. For a new
    name, change `PRODUCT_NAME` (section 3.6) just before this deploy. The pages are
    built once, at the deploy, and go on saying "takes effect on …" until
    they are built again. Good: each page says
    `Version <label>, in force since <date>.` 30 minutes.

### 23.3 Save the copies of a published version

The privacy notice and the terms can only be sent as they were if you keep
a copy: they cannot be rebuilt from the repository, which does not hold
your name, the name or the addresses. On the day each version is published
(23.2, step 7, and task 6.3 of add-terms-and-privacy-notice for the
first). On a computer; 15 minutes.

1. Open `https://<domain>/terms` in the browser. Save it: **File** → **Save
   Page As** → "Web Page, Complete" or "Single File", or **Print** →
   **Save as PDF**. Name it `terms-<version>-saved-<today's date>`.
2. The same for `https://<domain>/privacy`: `privacy-<version>-saved-<date>`.
3. **The sign-up screen** is reached only with an invitation. Create one
   for yourself (section 8.1, with the label `copy-<date>`), open its link
   on your phone, and take a screenshot of the whole sign-up screen,
   scrolling if needed, **without signing up**. Name it
   `sign-up-<privacy notice version>-saved-<date>`. Then revoke the
   invitation at once (section 8.3): you have its link.
4. Put the files **with the documents of task 1.9**, outside the
   repository, never in it.
5. **Record a fingerprint of each saved file** with the approval of that
   version. On the computer, in a terminal, in the folder of the files:

   ```bash
   sha256sum <file>
   ```

   (On a Mac, `shasum -a 256 <file>`; on Windows,
   `certutil -hashfile <file> SHA256`.) Add each file's name and the long
   number it prints as a comment on the approval issue of 23.2, step 4.
   The number shows the file was not changed later and gives nothing of
   its contents away.

### 23.4 Re-check the facts at each new version

The privacy notice states facts about the companies involved, each with the
date it was last checked, and what is known of the Data Protection Board.
They are checked again at every new version of the notice, before it is
approved. 30 to 60 minutes.

1. Ask the assistant: "List every fact the privacy notice uses, with its
   source and the date it was checked." (They are in
   `packages/i18n/src/facts/deployment-facts.ts`.)
2. For each company, open the page or document its source names (the
   host's, the email service's, the contact mailbox's provider's, the DNS
   company's, the code host's) and read whether what it says still holds:
   where data is kept, for how long, which other companies it uses.
3. **The Data Protection Board:** look on the ministry's site, or in the
   news, for whether it now takes complaints and how to reach it. **The
   data protection Act's start dates:** check on the ministry's site or in
   the Gazette whether they changed (task 1.5 of the change asks for this
   before the first invitee; it is still to be done).
4. Tell the assistant, in your own words, what each source says now. It
   changes each fact's value and its date together; a fact that changed is
   a change to the notice (23.2).
5. Keep a dated copy of any vendor page you relied on with the documents
   of task 1.9.

### 23.5 Send a past version

When anyone, member or not, writes to the contact mailbox for an earlier
version of the terms or the privacy notice. The documents promise it is
sent; reply within the reply days. 15 minutes.

1. **Write the line** in your request list: the date, "a past version of
   the terms" (or of the privacy notice). No address: this is not a
   deletion.
2. **Find out which version.** If they did not say, the page's list "What
   changed" names each version with its dates, and a member's account
   screen shows the version they agreed to: ask them for it, or for the
   date they joined. Never look them up.
3. **Find the saved copy** with the documents of task 1.9 (23.3): the file
   named with that document and version.
4. On a computer, **check it is the file you saved**: run `sha256sum
<file>` (23.3, step 5) and compare the number with the one on that
   version's approval issue. Equal: go on. Different: do not send it; write
   it in your incident list and ask the assistant what to do.
5. **Write to them**, with the file attached: which document, which
   version, and the days it was in force (from the list "What changed").
   Attach the copy of the sign-up screen too if they ask what they were
   shown at sign-up.
6. **Write in the line** the date you answered, and set the 180-day
   reminder (23.1).

If no copy of that version exists, say so in your reply and in the
incident list, and ask the assistant how it can be rebuilt from the
version's tagged commit. Do not send a page rebuilt from today's
repository as if it were the old one.

### 23.6 After every deletion

Whoever deleted the account (the member in the app, you on their request,
you for one of the reasons below), the service deletes what it holds. Two
things are yours, on the same day. 5 minutes.

1. **The email service's do-not-send list:** open its dashboard and remove
   the person's address if it is there (section 17.2). The privacy notice
   promises the address is taken off when they ask; a deletion counts as
   asking. A deletion you do not hear of, made in the app, is caught by
   the weekly look.
2. **The request list** (23.1), when **you** deleted it: one line with the
   date, "account deleted" and why in a word (request, address, under 18,
   membership ended, pilot ended), and the address, with the 14-day and
   180-day reminders. A deletion the member made in the app gets no line.

Then `clear` the console. **A restore** that reaches back past the deletion
is put right from that line (section 12.3, step 7).

The privacy notice says the same: when you delete or suspend an account,
whether the member asked or not (23.11, 23.12, 23.16 as much as a
request), the line holds the address for 14 days, so that a restore can
apply it again, and the line itself is deleted after 180 days (19.1).

### 23.7 A wrong or changed address

The privacy notice says that during the pilot an account's address cannot
be changed: the account is deleted and a new invitation sent. Within the
reply days, and done within 30 days.

1. **Make sure it is them** (section 19.2): the request comes from the
   address of the account. If it comes from the new address only, check as
   in 23.8.
2. **Tell them what happens** before you do it: the account is deleted,
   one record of it is kept for 180 days as after any deletion, and they
   join again with a new invitation and the right address. Wait for their
   yes.
3. **Delete the account:**

   ```bash
   sudo pilot-operator account:delete
   ```

   Type the **old** address at the question, then `DELETE` (section 9.1).
   Then `clear`.

4. Do the steps after every deletion (23.6).
5. **Create a new invitation** (section 8.1; count first, 23.15, but the
   deleted account no longer counts) and send the link to them alone in
   your usual private channel (section 8.2). They sign up with the right
   address.
6. Write in the line the date you answered.

### 23.8 Somebody who can no longer use their address

The privacy notice promises: write from another address, and we check it
is you in another way, never with an identity document.

1. **Reply to the new address** within the reply days with one sentence:
   that you will check another way, and nothing about whether an account
   exists.
2. **Check through the channel you already share with the person you
   invited** (section 8.2: the private channel you sent the invitation
   in). You know each member personally: ask them there whether they
   wrote. Never ask for a document, a code or a photo.
3. Not confirmed there: answer the new address that you could not check
   it, and do nothing to any account. Write it in the request list.
4. Confirmed: carry out what they asked (a deletion, 19.4; a new address,
   23.7; a copy, 19.3), answering at the new address only what they asked
   for.
5. Someone who is not a member asks the same way; if there is no channel
   you share, say you cannot check it and do nothing.

### 23.9 A postal address for a formal notice

The documents publish no postal address and say: write and ask for one.

1. **Decide once, before the first invitee,** which postal address you give
   for this, and keep it in your password manager's notes, never in the
   repository. Give the same one every time.
2. Reply within the reply days with that address, to them alone.
3. Write the line in the request list (no address of theirs).
4. **If a formal notice then arrives** by post or email, treat it as a
   legal matter: do not answer its substance yourself, contact the lawyer,
   and write it in the incident list.

### 23.10 A complaint

**A complaint about a profile, or about your decision on one, is not
this:** it has shorter times (24 hours and 7 days) and is section 24.3.

The privacy notice: write to the contact address and say it is a
complaint; you reply within the reply days and give a full answer within
30 days of receiving it. Work to **28 days**, because some months are
shorter than 30 days and a weekend may fall at the end.

1. **On the day it arrives,** write the line in the request list:
   the date received, "complaint", and the date 28 days later. Put a
   calendar reminder for 21 days after receipt ("request list: complaint
   of <date>, 7 days left").
2. **Reply within the reply days:** that you have it, that it is handled
   by you, and the date by which they will have a full answer (the 28th
   day).
3. **If it suggests their details were exposed,** start section 20 now.
   **If it mentions a lawyer, a court, the police or an authority,** read
   23.13 before answering.
4. **Work it out.** Ask the assistant for help with what the service did,
   in your own words, without their name, address or message.
5. **Give the full answer by the 28th day:** what happened, what you have
   done, and, if they are not satisfied, that nothing stops them going to a
   court or another authority (the privacy notice says so, and says what
   is known of the Data Protection Board).
6. Write in the line the date you answered.

### 23.11 Suspend an account, or end one membership

**Suspending** (the terms: if a member breaks the terms, or to protect
them, another member or the service):

1. `sudo pilot-operator account:suspend` (section 9), then `clear`.
2. Write the line in the request list, with the address (23.1).
3. **Write to them as soon as you can, the same day if possible:** that the
   account is suspended, why, that they cannot sign in meanwhile, and that
   they can write to ask about it or to have the account deleted. The terms
   promise this.
4. Lifting it: `sudo pilot-operator account:restore`, and tell them.

**Ending one membership** (the terms: at once for a serious breach, or
when the member no longer meets the conditions for joining, for example
they no longer live in India; otherwise with 14 days' notice; the account
is then deleted):

1. **Write the line** in the request list: the date, "membership ended",
   and why in a word.
2. **Write to them:** that their membership ends, why, and on which day:
   today if for a serious breach or because they no longer meet the
   conditions, otherwise a day at least 14 days ahead. Say that they can
   delete the account themselves before then, and that the privacy notice
   says what is kept afterwards.
3. **With 14 days' notice:** put the day in your calendar ("request list:
   line of <date>, end membership") and suspend nothing meanwhile unless
   one of the reasons for suspending applies.
4. **On the day,** delete the account:

   ```bash
   sudo pilot-operator account:delete
   ```

   Type their address at the question, then `DELETE`; then `clear`.

5. Do the steps after every deletion (23.6), and write the date in the
   line.

If you are not sure that what happened is a serious breach, ask the lawyer
before ending it at once.

### 23.12 An account of someone under 18

The terms and the privacy notice: the service is for people aged 18 or
over, declared by ticking a box; if you learn an account belongs to someone
younger, it is deleted.

1. **Do not ask for proof of age or any document.** What you learned is
   enough to act on; if you are not sure, ask the person through the channel
   you share (section 8.2).
2. **Delete the account at once:**

   ```bash
   sudo pilot-operator account:delete
   ```

   Type the address, then `DELETE`; then `clear`.

3. Do the steps after every deletion (23.6).
4. **Write to them** that the account is deleted because the service is for
   people aged 18 or over, and what remains (section 19.4's table).
5. **Write it in the incident list** too. The deletion keeps one
   closed-account record for 180 days, as for every account. Whether that
   record may be kept for someone under 18 is one of the questions listed
   for the lawyer in the change's design: ask at the next opportunity, and
   do not delete the record by hand (no command does).

### 23.13 A demand from the police, a court or an authority

A letter, an email, a phone call or a visit that asks for anything about a
member or the service: an address, whether someone is a member, records.
The privacy notice says details are given to a court or an authority only
when the law makes you. Whether it does is for the lawyer.

1. **Do not answer it,** and give nothing, not even whether someone is a
   member. If someone is in front of you or on the phone, say only that
   you will reply after taking advice, and ask for the demand in writing
   with a way to reach them.
2. **Contact the lawyer** the same day. Send them the demand. **If no lawyer
   can be reached that day:** still answer nothing about its substance and
   give nothing. Reply in writing, to the sender alone, only that you have
   received it and will answer after taking advice, and ask for its
   deadline in writing if it gives none. Try the lawyer's contact you keep
   for this (and another lawyer if that one cannot help) each working day,
   and write each attempt and its time in the incident list. If someone
   insists in person or says it cannot wait, do not hand anything over on
   the spot: ask for the demand in writing, with their name, office and a
   way to reach them, and say you will act on it once you have advice.
3. **Write it in the incident list:** the date and time it arrived, who it
   is from in a word ("police", "court"), and when you contacted the
   lawyer. Keep the demand itself with the documents of task 1.9, not in
   the list.
4. **Change nothing because of it:** do not delete, suspend or look up
   anything about the person it concerns until the lawyer has said what to
   do, and do not tell the member about it unless the lawyer says you may.
5. Do what the lawyer says, and write each step in the incident list.

**About a profile,** two things differ: an order to take one down is
hidden within 3 hours, before the lawyer answers, and a request for
information must be answered within 72 hours (section 24.6).

### 23.14 Which email to every member, and when

Each email is sent with `sudo pilot-operator members:notify`; section 22
gives each command.

| When                                                                           | Kind                          | Sent                                                             | Section |
| ------------------------------------------------------------------------------ | ----------------------------- | ---------------------------------------------------------------- | ------- |
| A new version of the terms or the privacy notice, other than a correction      | `document-change`             | The day it is published, at least 14 days before it takes effect | 22.1    |
| The name changes                                                               | `name-change`                 | With the new versions published, at least 14 days ahead          | 22.2    |
| Another company will deliver the emails                                        | `document-change`             | With the new notice published, at least 14 days ahead            | 22.1    |
| A period something is kept for changes                                         | `document-change`             | With the new notice published, at least 14 days ahead            | 22.1    |
| A company takes over                                                           | `company-takeover`            | At least 30 days ahead, after speaking to the lawyer             | 22.5    |
| A restore, after which a deletion may not have been done again                 | `restore`                     | Before the service is opened again                               | 22.6    |
| Members' details were, or may have been, lost, changed or seen by someone else | `breach` (former members too) | Without delay, within the first hour where possible              | 22.7    |
| The pilot ends                                                                 | `pilot-ending`                | 30 days ahead where possible                                     | 22.8    |
| Profiles are on: the reminder of the rules                                     | `rules-reminder`              | The day profiles go on, then at most 92 days apart               | 22.9    |

A correction of spelling or layout is sent to nobody. After each run, keep
its record (the line `sudo journalctl -t pilot-notices` shows, with the
date, the kind, the versions and the counts, and the email the dry run
showed) **with the saved copies of the version it announces** (section
23.3), outside the repository and outside your two lists: it is the proof
that members were told, so it is not deleted after 180 days, and the
journal's own copy is. It holds no address. For a notice that announces
no version (a restore, a breach, the end of the pilot), keep it with the
saved copies of the versions in force that day, and for a breach in your
incident file too.

### 23.15 Count the members before each invitation

The pilot is for **at most ten members besides you** (decision 1 of the change). Count
before every invitation. 1 minute.

```bash
sudo pilot-operator members:count
```

It prints four lines, of numbers only, and changes nothing:

```
Accounts: 4, of which suspended: 1. Suspended accounts and the founder’s own count.
Open invitations: 2. These were created in the last 14 days and are not used, revoked or expired.
Accounts, plus open invitations, plus the one about to be created: 7. The limit is 11: ten members besides the founder, and the founder’s own account.
One more invitation fits the limit.
```

- **Accounts** are every account, suspended ones and your own included.
- **Open invitations** are those that could still create an account: not
  used, not revoked and less than 14 days old. One that was used is not
  counted here, because its account is.
- **Accounts plus open invitations, plus the one you are about to create,
  must be 11 or fewer**: ten members besides you, and your own account. The
  command adds them up and says so on the last line. If it says
  `One more invitation does NOT fit the limit. Do not create it.`, do not
  create it.

**`invite:create` refuses by itself** an invitation that would take the
pilot past the limit, counting exactly as above with the invitations you
asked for in place of "the one about to be created". It creates none of
them, asks you nothing (not even `FOUNDER`), and prints one line of
numbers, such as

```
Nothing was created: it would pass the pilot’s limit. Accounts: 6, open invitations: 2, asked for: 4, in all: 12. The limit is 11. 3 more invitations fit.
```

A count that does not all fit is refused whole: ask again for no more than
the number at the end (`No more invitations fit.` when it is none). There is
no option that gets past it; a place comes free when you revoke an open
invitation (section 8.3), when one expires, or when an account is deleted.
Two runs at the same moment cannot both pass: the second counts what the
first created. Counting first with `members:count` is still worth the
minute: it tells you how many fit before you choose.

Your own account does not count as one of the ten (decided by the founder
on 2026-12-01), which is why the limit is 11.

**Before the first invitation for anyone but you**, once the documents are
published at approved versions (tasks 6.2 and 6.3), the count must say
`Accounts: 1, of which suspended: 0.`: your own account and nobody else's.
Write that line and the date in your notes. If it says more, somebody
joined while the documents were drafts, which only you may: write to them
(section 23, "Write to them") that their account is deleted because it was
made before the documents were published, delete it (section 9.1, then
23.6), and invite them again on the approved versions.

Bad:

| It says                                                                                             | What to do                                                                                                                          |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `Nothing is deployed yet, so there is no service to run a command on.`                              | Deploy first (section 3).                                                                                                           |
| `Nothing is typed after "members:count". It takes nothing and asks for nothing: type it by itself.` | Type it by itself, with nothing after it.                                                                                           |
| A line starting `REFUSED: the stored database address is not as "pilot-set-secret" writes it.`      | Nothing was run. Section 12, the rule about `/etc/pilot/database.env`.                                                              |
| `The command failed (<a short word or code>).` and a line about the database                        | The database could not be reached or is not set up. `sudo pilot-diagnose`, and share that. The failure line itself holds no secret. |

### 23.16 End the pilot

The terms: you tell members by email, 30 days before where you can; on the
day, every account is deleted, and what is kept afterwards is deleted when
its time is up.

1. **Choose the day** at least 30 days ahead, and speak to the lawyer.
2. **Stop inviting.** Create no invitation from now on; revoke any you
   still have the link of (section 8.3). Those you cannot revoke expire 14
   days after they were made.
3. **Have the command that deletes every account built and deployed
   first.** **There is none today, and none that lists the accounts.** Ask
   the assistant for one as soon as you choose the day (a change of its
   own; it must leave each account the same closed-account record as a
   deletion in the app). **Do not send the email of step 4 until it is
   deployed and you have run its dry run:** the email promises that every
   account is deleted that day, and `account:delete` once per address you
   know cannot keep that promise for an account whose address you do not
   know.
4. **Tell members** (section 22.8):

   ```bash
   sudo pilot-operator members:notify --kind pilot-ending --date <the day>
   ```

   If the pilot cannot be kept running 30 days, add
   `--sooner pilot-cannot-continue`.

5. **On the day, delete every account** with that command. Then the count
   of 23.15 must say `Accounts: 0`.
6. Do the steps after every deletion (23.6) for each.
7. **What is kept runs out by itself** only while the service purges: the
   closed-account records (180 days), the email service's records (30
   days), the mailbox threads (90 days after closing), your lists (180
   days), the journal (180 days). If you close the service
   (`sudo pilot-stop all`), run `sudo pilot-operator data:purge` on the
   first of every month until 180 days after the last deletion, and keep
   the weekly look of the mailbox and your lists. What to do with the
   server and the database after that is not yet planned: ask the
   assistant.

## 24. Profiles

A member may make a profile: a name and, only if they choose, a former
employer, a role and the year they left. Every signed-in member can see it.
Nobody else can. You may hide a profile at once, show it again, or remove
it; a member may ask you to delete theirs. The terms' section "Profiles"
holds the rules, and makes you the grievance officer who answers
complaints about profiles.

**Profiles are off until you switch them on** (24.9), and they cannot be
switched on before the terms and the privacy notice that describe them are
published and in force. Until then nothing in this section applies.

**The commands of this section were written into this book while they
were being built** (`profile:hide`, `profile:show`, `profile:remove`,
`profile:delete`, `profiles:clear-agreements`, and `members:notify --kind
rules-reminder`). Like
everything else here they have never run on the real server. If a question
or an answer is not as described, stop, `sudo pilot-diagnose`, and share
that.

Four rules for every command of this section:

- **Never type an address after the command.** Each asks for the profile
  at a question: the member's email address, or the profile's address (the
  line that starts `https://app.<domain>/members/`). Type or paste it
  there. Then type `clear`.
- **Never paste what a profile says, or a report about one, to the
  assistant or any other AI tool** (rule 16 of "Never"). Say what kind of
  thing it is in your own words.
- Each command writes one line in the system journal: what was done and
  the reason, never the address or what the profile said.
- Each prints the email to send the member. **Send it yourself, from the
  contact mailbox, to that member alone** (To only, never Cc or Bcc),
  unless the lawyer has told you the law stops you telling them (24.6).
  The member's address is the one the command shows, or the one you typed.
  When it shows the address, the line above it says: "Do not paste this
  output anywhere; it holds a member's email address." Do not: copy only
  the address into the email, then `clear`.

### 24.1 Hide a profile

The first thing you do with **any** report about a profile. Hiding takes
effect at once, deletes nothing, and can be undone with `profile:show`.
You do not need to have decided anything to hide.

1. Open the server's console (section 1).
2. Type:

   ```bash
   sudo pilot-operator profile:hide
   ```

3. It asks for the profile. Paste the profile's address from the report
   (or type the member's email address), and press Enter.
4. It asks why, from a fixed list:
   - the rule of the terms the report says it breaks, if the report says
     which;
   - a court's or an authority's order, only for an order (24.6);
   - a report not yet read closely, if you do not know yet, or the rule
     should not be repeated to the member.
5. It asks you to confirm. Confirm.
6. Good: it says the profile is hidden, and prints the email to send. No
   other member can see the profile from their next request; the member
   still sees it on their Your profile page and can change or delete it.
   The hiding is held on the account: if the member deletes the profile
   and makes a new one, the new one is hidden too, until you show it
   (24.4). The email tells them so.
7. Send the printed email (the four rules above).
8. Type `clear`.
9. Write the line in the request list (24.11), with the time.

Bad:

- It says no profile was found: check the address. A profile the member
  deleted, or one already removed, is not found; that is a good answer
  (write it in the line).
- `The command failed (…)`: `sudo pilot-diagnose`, and share that.

**Suspending an account hides its profile** by itself (section 9), and
lifting the suspension shows it again, unchanged.

### 24.2 The times you keep

The intermediary rules set short times for a service on which members show
each other what they write. Until the lawyer has said which apply to you,
keep all of them. The clock starts **when the email arrives**, not when you
read it.

| What                                                                       | Time                                                                       |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| A profile that pretends to be someone (impersonation)                      | Hidden within **2 hours**                                                  |
| An order from a court or an authority to take a profile down               | Hidden within **3 hours** (24.6)                                           |
| **Every other report about a profile**                                     | Treated as a **36-hour** item: hidden at once, and within 36 hours at most |
| Telling the person who complained that you have their complaint            | Within **24 hours**                                                        |
| Deciding a report or a complaint, and telling both people what you decided | Within **7 days** (the terms state it)                                     |
| A request for information from a government body                           | Within **72 hours**, through the lawyer (24.6)                             |
| The reminder of the rules to every member                                  | At most **92 days** apart (24.8)                                           |

**Hide first, decide afterwards.** Every report is treated as a 36-hour
item, because some kinds of report must be acted on within 36 hours and
you cannot always tell at once which kind it is. So hide the profile as
soon as you read the report (24.1), and only then work out whether it
breaks a rule.

**So that the 2 and 3 hours can be kept,** while profiles are on turn on
notifications for the contact mailbox on your phone, and read each new
email when it arrives. Nobody alone can do that at night or on a flight:
24.7 says what to do when you cannot, and whether one person may answer
more slowly at night is a question for the lawyer before profiles go on.

### 24.3 A report or a complaint about a profile

A report arrives in the contact mailbox, usually through "Report this
profile": an email whose text is the profile's address. A complaint about
**your decision** on a profile (from its member, or from the person who
reported it) is handled the same way.

1. **Write the line in the complaint register** (24.11) with the time it
   arrived.
2. **Hide the profile now** (24.1), unless it is already hidden. For a
   complaint against your decision to remove a profile, there is nothing
   to hide.
3. **Acknowledge within 24 hours.** Reply to the person who wrote, to them
   alone: that you have their report, that the profile is hidden while you
   look into it, and that they will have your decision by the date 7 days
   from its arrival. Write the time in the line.
4. **Look at it, by the 7th day.** Read the profile (open its address,
   signed in on your phone) and the terms' section "Profiles". Ask
   yourself only: does it break one of the rules there? If you need help,
   describe it to the assistant in your own words, never by pasting it. If
   it is about a crime, a threat to someone, or a child, call the lawyer the
   same day.
5. **Decide:**
   - **It breaks a rule:** remove it (24.4). The member is emailed which
     rule.
   - **It does not:** show it again (24.4). The member is emailed that it
     is shown again.
   - **You cannot tell, or a lawyer is needed:** leave it hidden, ask the
     lawyer, and still give both people an answer by the 7th day, even if
     it is that the profile stays hidden while you take advice.
6. **Tell the person who complained** what you decided, to them alone, by
   the 7th day. Do not tell them anything else about the member.
7. Write the time of the decision and what it was in the line. The
   contact mailbox keeps the thread until 90 days after the matter is
   closed (section 17.2, step 5).

A member who **disagrees with your decision** writes to the contact
address; that is a new complaint, from step 1, and you look at it again
within 7 days.

If the report says that **someone's details were exposed** through the
service, section 20 applies as well.

### 24.4 Show a profile again, or remove it

**Show again** (the report was not upheld, or the order was withdrawn):

```bash
sudo pilot-operator profile:show
```

It asks for the profile, then for confirmation, and prints the email to
send: that the profile is shown again, as it was. Send it, `clear`, and
write the line (24.11). It also lifts the hold on the account.

If the member **deleted the hidden profile** meanwhile, its address names
nothing and the command says no profile was found. Run it again with the
member's **email address**: it says the account has no profile now and
that the hold is lifted, so a profile the member makes later will be
shown. There is no email to send for that; write the line.

Removing (below) and deleting at the member's request (24.5) lift the hold
too.

**Remove** (it breaks a rule of the terms, or a court or an authority
ordered it removed and the lawyer has confirmed the order):

```bash
sudo pilot-operator profile:remove
```

1. It asks for the profile. Paste its address or type the member's email
   address.
2. It asks for the reason, from a fixed list: **one rule of the terms'
   section "Profiles", or a court's or an authority's order.** Choose the
   rule the profile breaks. There is no other reason: a member who asks you
   to delete their profile is 24.5, not this; a report you are still
   looking into is a hidden profile, not a removed one.
3. It asks you to confirm. Confirm.
4. Good: it says the profile is removed and prints the email to send,
   which names the rule (or says there was an order), that the account
   stays, and that a copy is kept for 180 days that only you can read.
   The profile and the member's agreement to show it are deleted, and the
   copy is kept apart from the account.
5. Send the email (the four rules at the top of section 24), `clear`, and
   write the line (24.11).

The copy is deleted by itself 180 days after the removal. **If a court or
an authority lawfully asks you to keep one longer,** tell the assistant
before the 180 days are up, in those words and nothing about the person:
nothing keeps it longer today.

Removing a profile leaves the account. If the member keeps breaking the
rules, suspending or ending the membership is section 23.11.

### 24.5 A member asks you to delete their profile

A member can delete their own profile on the Your profile page, which
deletes it with their agreement and keeps no copy. If they cannot, or ask
you to do it:

1. Make sure the request comes from the account's own address (section
   19.2).
2. Type:

   ```bash
   sudo pilot-operator profile:delete
   ```

   It asks for the profile, then for confirmation. Good: it says the
   profile and its agreement are deleted and **no copy is kept**, and
   prints the email to send.

3. Send it, `clear`, and write the line in the request list (24.11), with
   the address, so that a restore can delete it again.

Never use `profile:remove` for a member's own request: that keeps a copy
for 180 days, and the privacy notice says a profile deleted at the
member's request is not kept.

### 24.6 An order, or a request for information, from a court or an authority

Section 23.13 still applies: answer nothing about its substance, give
nothing, and call the lawyer the same day. Two things are different for a
profile:

- **An order to take a profile down: hide it within 3 hours of its
  arrival** (24.1, the reason "a court's or an authority's order"). Hiding
  gives nothing away and can be undone. Then call the lawyer. Remove it
  (24.4) only once the lawyer has confirmed that the order is genuine and
  what it asks for. **Ask the lawyer whether you may tell the member;**
  until they say you may, do not send the printed email. Write in the line
  that it was not sent and why ("lawyer"), never what the order said.
- **A request for information** (who wrote a profile, what it said, an
  address) **must be answered within 72 hours.** Call the lawyer at once
  and tell them the deadline and when it arrived. Give nothing without the
  lawyer's advice. If no lawyer can be reached within a day, try another
  (23.13, step 2), and write each attempt in the incident list.

Write each in the incident list with its time of arrival (section 23.13,
step 3), and the profile action in the request list (24.11).

### 24.7 When you cannot answer in time

The times of 24.2 assume you read the contact mailbox through the day.

- **For a few hours** (asleep, at work): when you next read the mailbox,
  hide every reported profile first, before reading anything else closely.
- **For more than about a day** (travel, illness, no network), and nobody
  else can act for you (nobody else may: the service is run by you
  alone): **switch profiles off before you go** (24.10), and on again when
  you are back. Profiles are hidden, not deleted, and come back unchanged.
- **If you are taken away without warning** and come back to reports,
  hide each reported profile at once, then work through them in the order
  they arrived, and write in each line when you hid it.

### 24.8 The reminder of the rules, every three months

The terms promise every member a reminder of the rules for profiles every
three months: that breaking them can lead to removal or suspension, that
some breaches are offences that must be reported to the authorities, and
where the terms and the privacy notice are. Every member gets it, those
without a profile too.

1. **The first one** goes out on the day you switch profiles on, after
   your own profile is made (24.9).
2. **Then at most 92 days apart.** When you send one, put a reminder in
   your calendar for 85 days later ("profiles: rules reminder due").
3. To send it:

   ```bash
   sudo pilot-operator members:notify --kind rules-reminder --dry-run
   ```

   Read the email it shows. Then the same without `--dry-run`, and `SEND`
   when asked. Everything in section 22 applies: one email each, never from
   the contact mailbox, and run it again the same way if not everybody was
   reached.

4. **Keep the record of the run** (section 22, with the saved copies of
   the versions in force that day). The weekly look (section 17.2) checks
   that the last one is less than 85 days old.

While profiles are switched off, no reminder is sent. When you switch them
back on, send one the same day if the last one is more than 85 days old.

### 24.9 Switch profiles on

**Before** (all of them; write each date in your table):

1. **The terms and the privacy notice that describe profiles are published
   and in force:** approved by you, deployed, their copies saved (23.3),
   and the day they take effect has come. The build refuses to switch
   profiles on otherwise, and says why.
2. **The change email went to every member at least 14 days before that
   day** (22.1), and you kept its record.
3. **A qualified lawyer has read both versions** and answered the
   questions the assistant listed for them. Tell the assistant only the
   date and the two versions read ("the lawyer read terms <version> and
   the privacy notice <version> on <date>"), to be recorded in the change.
   What the lawyer said stays with you.
4. **Each member has been asked which language they want the documents
   in**, through the private channel you sent their invitation in (section
   8.2). Write down only how many chose each language, in your own notes,
   never who. If anyone chose a language other than English, tell the
   assistant before going on: the documents in that language come first.
5. **The commands of this section are deployed,** with
   `profiles:clear-agreements`, which a restore uses (section 12.3, step
   7).
6. **Notifications of the contact mailbox are on** on your phone (24.2).
7. You have read 24.1 to 24.8.

**Then:**

1. Ask the assistant for the commit that switches profiles on
   (`PROFILES_ON` in the code). It is reviewed like any change.
2. Deploy it (section 3), on or after the day the documents take effect.
   If the build stops with a line about the documents, nothing was
   switched on: read the line, and do not go on until it is fixed.
3. **Make your own profile first,** on your phone: Your profile, tick the
   box, save. Then open Members: you are listed.
4. **Practise 24.1 on your own profile:** hide it, then show it again with
   `profile:show`. You do not need to send yourself the emails. Write the
   two lines as "drill". You should be able to do this from the book
   alone; if a step was unclear, tell the assistant which.
5. Ask one member you have told to check, on their phone, that they can
   see your profile.
6. Send the first reminder of the rules (24.8).

### 24.10 Switch profiles off

For a long absence (24.7), a fault, or if the lawyer says so.

1. Ask the assistant for the commit that switches profiles off.
2. Deploy it (section 3).
3. Good: on your phone, Members and Your profile's link to it are gone;
   your own profile can still be seen and deleted on the Your profile
   page. Every profile is kept, hidden from other members, and comes back
   unchanged when profiles are switched on again (24.9, steps 1, 2 and 6
   of "Then").

Reports may still arrive about what was shown before: answer them as in
24.3. No reminder is sent while profiles are off. If profiles are to stay
off for good, ask the assistant for new versions of the documents (23.2).

### 24.11 The lines you write

All in your **request list** (sections 19.1 and 23.1), with its rules: an
address only where this says, struck out after 14 days, every line
deleted after 180 days, calendar reminders as in 23.1. Write the **time**
as well as the date: the times of 24.2 are in hours.

**A profile action**, one line each, with the member's email address (it
is what a restore of the database repeats the action from, section 12.3):

| Action                           | The line                                                           |
| -------------------------------- | ------------------------------------------------------------------ |
| Hidden (24.1)                    | date and time, "profile hidden", the reason in a word, the address |
| Shown again (24.4)               | date and time, "profile shown", no address                         |
| Removed (24.4)                   | date and time, "profile removed", the rule or "order", the address |
| Deleted at the member's request  | date and time, "profile deleted on request", the address           |
| The email to the member not sent | add "email not sent: lawyer" to that line                          |

**The complaint register:** one line for each report or complaint about a
profile, with **no address** (the thread in the contact mailbox holds the
profile's address):

| Received (date, time) | Kind (report, complaint about a decision) | Acknowledged (time) | Hidden (time) | Decided (time) | Outcome |
| --------------------- | ----------------------------------------- | ------------------- | ------------- | -------------- | ------- |

It is the evidence that each time of 24.2 was kept. If one was missed,
write by how much and why in the same line.
