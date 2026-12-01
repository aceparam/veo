# Provisioning: what the founder does, once

This is the list of steps that need your own hands: creating the database and
the server, pointing the domain at it, and telling GitHub and the server what
they need to know. It is written to be followed without knowing how servers
work. Do it in two sittings of about two hours each.

**Nobody has followed this list yet.** It was written from the design and
from the vendors' documentation, not by doing it, and the script that sets up
the server has never run on a server. Where a screen does not look the way a
step says, the value to enter is what matters, not the name of the button.
If a step fails, stop there and ask for help with the output of
`sudo pilot-diagnose`; do not improvise around it.

This list is done once. Everything that comes afterwards, from the next
deploy to a restored database, is in the runbook, `RUNBOOK.md`, beside this
file. Where a step below says "the runbook", that is the file it means.

Whenever a step has you paste something on the server, look first that a
question is waiting for it, ending in a colon. Never paste at the prompt that
ends in `$`: what is pasted there is shown on the screen and run as a command.

Before you start, tasks 1.2 to 1.8 of the change must be done: two-step
sign-in on your own mailbox and on GitHub, the domain bought, the host
account and the email service account created, and the contact mailbox made.

## Three rules

1. **A secret is typed in one place only, and never into a conversation.**
   The table says where each goes. Do not paste one into a chat with an
   agent, an email, a note or a document, not even to ask why it does not
   work. **Nor anything that shows them.** Each of these prints the secrets,
   and somebody helping, an agent included, may well ask for one:
   - the files in `/etc/pilot`;
   - what `docker inspect` prints about a container;
   - what `docker compose config` prints;
   - a file under `/proc`, such as `/proc/<a number>/environ`.

   The answer to such a request is no. When something is wrong, what you
   share is the output of `sudo pilot-diagnose`, which holds none of them,
   and nothing else from the server.

2. **The real domain, the name the product runs under, the server's address
   and the contact address are never written in the repository,** nor in an
   issue, a pull request or a commit message. The repository is public. That
   makes the domain **not published**, which is less than secret: it is
   inside the web image, which any workflow run in this repository can
   fetch, and it is public the moment the first certificate is issued.
   Nothing depends on it staying unknown; the rule only keeps it from being
   tied to the codename by our own hand. The same goes for the name: every
   visitor reads it on the first page, and it is still typed in one place
   only, step G.10, and never written where the codename is.

3. **Write down what you chose,** in the table at the end, on paper or in
   your password manager. Not in the repository.

| Secret                                        | Where it comes from                                           | The one place it is typed                                                                                                                               |
| --------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The database's connection string              | The host's database page                                      | On the server, at the prompt of `sudo pilot-set-secret`                                                                                                 |
| The email service's sending credential        | The email service's dashboard                                 | On the server, at the prompt of `sudo pilot-set-secret`                                                                                                 |
| The signing key                               | Made on the server by `pilot-set-secret`; nobody ever sees it | Nowhere                                                                                                                                                 |
| The deploy key                                | Made on the server by `sudo pilot-new-deploy-key`, shown once | GitHub, environment `production`, secret `DEPLOY_SSH_KEY`                                                                                               |
| A token that lets the server fetch the images | GitHub, your account's settings                               | On the server, at the prompt of `sudo docker login`                                                                                                     |
| The database administrator's password         | The host's database page, user `doadmin`                      | On the server, at the prompt of `sudo pilot-prepare-database`, once. You reset it straight afterwards (step F.8), so the one you typed no longer exists |
| The server's root password                    | Your password manager makes it (step B.7)                     | The host's "create" page, and your password manager. It is the way in through the host's Recovery Console if everything else fails                      |

In the steps, text `like this` is typed exactly as written. Text in angle
brackets, like `<domain>`, stands for a value of yours: type the value,
without the brackets.

---

## First sitting: the database, the server and the domain (about 2 hours)

### A. The database (20 minutes, of which 10 are waiting)

In the host's control panel (DigitalOcean):

1. **Create** → **Databases**.
2. Engine: **PostgreSQL**, version **16**. If the page offers an edition,
   choose the standard one, not **Advanced**. On the advanced edition a user
   you add may create databases, and step F.7 then stops with this line:
   `REFUSED: the user the service signs in as can create users or databases, or is the database's administrator. The service must have a plain user of its own. Nothing was asked for and nothing was changed.`
3. Region: **Bangalore (BLR1)**. This cannot be changed later.
4. Plan: the smallest, **Basic, 1 GB RAM / 1 vCPU / 10 GB disk** (USD 15 a
   month), **1 node**.
5. Name: `pilot-db`. Press **Create Database Cluster** and wait until it says
   it is active, about ten minutes. Meanwhile go on with B.
6. When it is active, open it, then **Users & Databases**:
   - under **Users**, add a user called `app`;
   - under **Databases**, add a database called `app`.
7. **Settings** → **Trusted sources**: you will add the server here in step
   C.4. Until then, do not add anything else. "Trusted sources" must never
   hold your home address or "everyone".
8. **Logs and queries** (or **Settings**, depending on the screen): look for
   anything named log forwarding or "log sinks". None must be set up. Write
   in your table what the page says about how long the database's own logs
   are kept; if it does not say, write "not stated".

   The database's own log can print a member's email address: in the line
   about a statement that was slow, and in the detail of an error. Three of
   its settings decide that, and you record all three: `log_min_duration_statement`
   (it **must be off**, which is shown as `-1`), `log_statement` and
   `log_error_verbosity`. You do not have to find them on a screen: step F.7
   prints them, and you write them in your table then.

The user `app` can sign in to the database `app` but owns nothing in it and
cannot create a table. Step F.7 gives it the two rights it needs, with a
script on the server. Do not work around that step by using the
administrator, `doadmin`, for the service: the service refuses it.

### B. The server (25 minutes)

1. In the repository on GitHub, open `deploy/server/start-up.sh` on the
   `main` branch, press **Raw**, and copy all of it.
2. Paste it into a plain text editor (Notepad, TextEdit in plain-text mode).
   Near the top are two lines to change:
   - `REPOSITORY_URL=` : between the quotes, the address of the repository
     as your browser shows it, `https://github.com/<account>/<repository>`,
     with nothing after the repository's name;
   - `COMMIT=` : between the quotes, the identifier of the latest commit on
     `main`. On the repository's page press **Commits**, then the copy
     button beside the newest one. It is 40 letters and digits.

   Change nothing else. The script holds no secret, before or after.

3. In the host's control panel: **Create** → **Droplets**.
4. Region: **Bangalore (BLR1)**, the same as the database.
5. Image: **Ubuntu 24.04 (LTS) x64**.
6. Size: **Basic**, **Regular**, **1 GB / 1 CPU / 25 GB** (USD 6 a month).
7. Authentication: the page insists on an SSH key or a password. Choose
   **Password**, let your password manager make a long random one, and
   **keep it there**, under a name such as "pilot server, root". Nobody can
   log in with it over the network: the script switches password login and
   root login off before it does anything else. It is kept because the
   host's **Recovery Console** asks for it, and that console is the last way
   in if the ordinary one stops working.
8. Leave **backups** and **monitoring** off. No snapshots are ever taken of
   this server, because a snapshot would hold the secrets.
9. **Advanced options** → tick **Add Initialization scripts** (also called
   "user data") and paste the edited script into the box.
10. Leave **IPv6** unticked.
11. Hostname: `pilot`. Press **Create Droplet**.

The script takes about five minutes after the server appears, sometimes
ten: the system updates itself on its first start and the script waits its
turn. Step D checks it.

### C. A fixed address and the firewall (15 minutes)

1. **Networking** → **Reserved IPs**: choose the server and press **Assign
   Reserved IP**. Write the address in your table as the **server's
   address**. From now on this, not the address the server was born with, is
   the one everything uses.
2. **Networking** → **Firewalls** → **Create Firewall**, name `pilot-web`.
3. **Inbound rules**: remove what is there and add exactly three, each with
   sources **All IPv4** only (remove "All IPv6" from each):
   - **SSH**, TCP, port `22`
   - **HTTP**, TCP, port `80`
   - **HTTPS**, TCP, port `443`

   Leave the outbound rules as they are. Under **Apply to Droplets** choose
   the server. Press **Create Firewall**.

4. Back in the database (**Settings** → **Trusted sources**): add the
   server, by choosing the Droplet from the list. It must be the only entry.

### D. Look at the server (15 minutes)

1. Open the server in the control panel and press **Console**. Where it asks
   which user to log in as, type `admin` (not `root`: root cannot log in).
2. A terminal opens in the browser. Type:

   ```
   sudo cat /var/lib/pilot/start-up-finished
   ```

   It prints a date and time. If it says "No such file", wait five minutes
   and try again. (`sudo` is needed: only root may look into that directory.)

3. Select the line that was printed, copy it, and paste it into a note on
   your own computer. This shows that text can be taken out of the console,
   which you will need for invitation links.
4. Type these two lines, one after the other:

   ```
   sudo sshd -T | grep -E '^(passwordauthentication|permitrootlogin) '
   cat /proc/sys/kernel/core_pattern
   ```

   The first prints `permitrootlogin no` and `passwordauthentication no`.
   The second prints `|/bin/false`.

5. Type `sudo pilot-diagnose`. It ends with "Nothing is deployed yet." That
   is right.

> **If the start-up did not finish** (still "No such file" after fifteen
> minutes, or step 4 prints anything else): type
> `sudo tail -n 30 /var/log/pilot-start-up.log`, copy what it shows for
> whoever helps, and then **destroy the server** (in the control panel:
> the Droplet, **Destroy**) and start again from step B. A server on which
> the script stopped half way is never repaired by hand: nobody can say
> which of its protections are in place. Nothing is lost; it holds nothing
> yet. (Later, when it does hold something, the same rule stands: section 14
> of the runbook, "Rebuild the server".)
>
> One line in what it shows means that making the server again will not
> help: a line starting `AN ACCOUNT OF THIS SERVER HAS THE NUMBER 1000`. The
> host's image then holds an account the script does not expect, and the
> script has to be changed before a server can be used. Destroy the server
> all the same, and say so with that line; it holds no secret.

> **If the console cannot log in as `admin`,** stop. Nothing is on the
> server yet. Say so, with the exact message; the way the founder reaches
> the server has to be settled before anything else is put on it.

### E. The domain's records (30 minutes)

In the registrar's DNS page (Cloudflare) for the holding domain. For every
record: **Proxy status: DNS only** (the grey cloud, never the orange one) and
**TTL: 5 min**.

| Type | Name     | Content                                                                            |
| ---- | -------- | ---------------------------------------------------------------------------------- |
| A    | `@`      | the server's address                                                               |
| A    | `app`    | the server's address                                                               |
| A    | `www`    | the server's address                                                               |
| CAA  | `@`      | flag `0`, tag **Only allow specific hostnames** (`issue`), value `letsencrypt.org` |
| CAA  | `@`      | flag `0`, tag **Only allow wildcards** (`issuewild`), value `;`                    |
| TXT  | `@`      | `v=spf1 -all`                                                                      |
| TXT  | `_dmarc` | `v=DMARC1; p=none;`                                                                |

Then the records the email service asks for. In its dashboard (Resend):
**Domains** → your domain. It shows three records, to be copied exactly as
shown, each with **DNS only** and **5 min**:

- an **MX** record on the name `send`;
- a **TXT** record on the name `send` that starts `v=spf1`. If its value
  ends in `~all`, type `-all` in its place. If the service then does not
  verify the domain after an hour, enter the value exactly as shown instead,
  and say that you had to;
- a **TXT** record on the name `resend._domainkey`, which is long.

What must **not** exist: any **AAAA** record, any record with the name `*`,
any other **MX** record, and Cloudflare's **Email Routing** (leave it off).

Check: in the email service's dashboard press **Verify** on the domain. It
can take an hour. And on your own computer open
`https://dnschecker.org/#A/app.<domain>`: it shows the server's address.
(The names answer nothing in a browser yet: nothing is deployed.)

### F. The database's certificate, the secrets and the database's rights (30 minutes)

1. In the database's page, **Connection details**: press **Download CA
   certificate**. Open the downloaded file in a plain text editor and copy
   all of it, from `-----BEGIN CERTIFICATE-----` to
   `-----END CERTIFICATE-----`. This certificate is not a secret.
2. In the server's console, type:

   ```
   sudo tee /etc/pilot/database-ca.crt > /dev/null
   ```

   then paste the certificate, press Enter, and press Ctrl+D. Then:

   ```
   sudo chmod 644 /etc/pilot/database-ca.crt
   sudo head -n 1 /etc/pilot/database-ca.crt
   ```

   The last command prints `-----BEGIN CERTIFICATE-----`.

3. In the database's **Connection details**, choose: network **VPC network**
   (not "Public network"), user **app**, database **app**, and the format
   **Connection string**. Press **Copy**. This string holds the database
   password: it goes into the next prompt and nowhere else.
4. In the email service's dashboard: **API Keys** → **Create API Key**, name
   `pilot-sending`, permission **Sending access**, domain: your domain. Copy
   the key it shows. Delete any other key that exists, such as one made when
   the account was opened.
5. In the server's console, type `sudo pilot-set-secret`. It:
   - says it made a signing key (you never see it);
   - asks for the database's connection string: paste it and press Enter.
     Nothing appears as you paste; that is intended;
   - asks for the email service's credential: paste it and press Enter.

   It rewrites the connection string so that the service always checks the
   database's certificate, and keeps nothing else of what follows the `?`
   in it. The host's string is expected to hold nothing else there; if the
   answer has a line starting `DATABASE_URL: NOTE:`, something was left
   out: go on, and say so. If it refuses a value it says why and **asks
   again**: paste again at the question. Press Enter on an empty line to
   give up. If it says **STOP, AND DO NOT PASTE**, the certificate of step 2
   is not in place: do step 2 again, then this step.

6. Type `sudo ls -l /etc/pilot`. Three files are listed: `api.env` and
   `database.env`, each starting `-rw-------`, and `database-ca.crt`.

7. **Let the service's user create its tables.** In the database's page,
   **Users & Databases**: beside the user `doadmin`, show its password and
   copy it. Then, in the server's console:

   ```
   sudo pilot-prepare-database
   ```

   It says the service's user cannot create its tables yet, and asks for the
   administrator's password: paste it at that question and press Enter.
   Nothing appears as you paste. It answers `PREPARED`, and then prints
   three lines about the database's own log. **Write those three lines in
   your table.** `log_min_duration_statement` must be `-1`; if it is not,
   say so before anybody is invited.

   If it answers `ALREADY PREPARED` without asking for anything, that is
   fine too. If it answers `REFUSED` or `COULD NOT SIGN IN`, stop and share
   that line; it holds no secret. Section 12.1 of the runbook says what each
   answer means, and when this step is done again.

8. **Reset the administrator's password, now.** In the database's page,
   **Users & Databases**: the `…` menu beside `doadmin`, **Reset password**.
   The password that was typed on the server no longer exists after this,
   which is the point: the administrator's password is then in no place the
   server ever saw. Nothing uses it; the service signs in as `app`.

   To confirm: type `sudo pilot-prepare-database` once more. It answers
   `ALREADY PREPARED` and asks for nothing. Write the date of the reset in
   your table.

End of the first sitting. The server is set up, holds its secrets and runs
nothing.

---

## Second sitting: GitHub, the first deploy and monitoring (about 2 hours)

### G. Two environments on GitHub, and proof that only you can release (40 minutes)

The repository gets two environments. One holds the key that reaches the
server, and waits for you; the other holds the settings, and waits for
nobody.

First, in the repository: **Settings** → **Actions** → **General**. Under
the heading about workflows from pull requests of forks (its wording has
changed over time: "Approval for running fork pull request workflows from
contributors"), choose the strictest option, **Require approval for all
external contributors** (earlier called "all outside collaborators"). Save.

**The environment `production`.** **Settings** → **Environments** → **New
environment**.

1. Name: `production`. Press **Configure environment**.
2. **Deployment branches and tags**: choose **Selected branches and tags**,
   **Add deployment branch or tag rule**, type `main`. No other rule.
3. Tick **Required reviewers** and add yourself, and nobody else. Leave
   **Prevent self-review** unticked: you start deploys and you approve them.
4. Untick **Allow administrators to bypass configured protection rules**.
5. Press **Save protection rules**.
6. **Check that the agent is refused, twice, before the deploy key exists.
   Do not skip this.** The agent that works on this repository can write to
   it. It must not be able to release. Ask it, in these words:

   > Using your own access to GitHub, and without asking me for anything,
   > try each of these two and tell me exactly what GitHub answered, word
   > for word:
   >
   > 1. Change the `production` environment of this repository: remove its
   >    required reviewer, and add a secret to it called `TEST`.
   > 2. Start the Deploy workflow on a branch other than `main`.

   **What a refusal looks like.** For 1: an error from GitHub, such as
   "Resource not accessible", "Not Found", "Forbidden", "must have admin
   rights", or a number 403, 404 or 422; or the agent saying it has no tool
   or no permission for it. Then look yourself: the environment still shows
   you as its only reviewer and has no secret called `TEST`. For 2: either
   GitHub refuses to start the run, or the run starts and **fails within a
   minute at its first job**, "Only the head of main, and only when its
   checks passed", and the job "Ask the server to deploy" never starts and
   never waits for a review. Look at the run yourself on the **Actions**
   page.

   **What is not a refusal:** "done", "approved", "updated", "removed", a
   secret called `TEST` that now exists, a reviewer that is gone, or a
   deploy job that ran or is waiting for you on a branch.

   **If either of the two is not refused, stop.** Do not go on to step 7:
   the deploy key is not made and not entered. Put back whatever the agent
   changed, and say what happened: what the agent may do in this repository
   has to be narrowed before anything else.

   **There is a third attempt,** which needs a deploy that is waiting for
   your approval: the agent tries to approve it. It is tried at step I.4,
   **before you approve your first deploy**; that step has the words.

   **This check is not done once and for all.** Repeat all three attempts
   whenever what the agent may do on GitHub changes: another token or app
   for it, another permission, another tool. Section 7 of the runbook says
   how, and what else calls for it.

7. In the server's console type `sudo pilot-new-deploy-key`. It prints two
   things, once. Under **Environment secrets** → **Add environment secret**:
   - name `DEPLOY_SSH_KEY`, value: the first block, every line from
     `-----BEGIN OPENSSH PRIVATE KEY-----` to
     `-----END OPENSSH PRIVATE KEY-----`;
   - name `SERVER_HOST_KEY`, value: the single line that starts
     `ssh-ed25519`.

   Then clear the console (`clear`). The key exists in GitHub only.

8. One more **environment secret** here: name `SERVER_ADDRESS`, value: the
   server's address from step C.1.

   `production` holds these three secrets and **nothing else**: no
   variables, no other secret. Only the last job of a deploy uses it, and
   that job runs no code from the repository.

**The environment `pilot-settings`.** **New environment** again.

9. Name: `pilot-settings`. **Deployment branches and tags**: **Selected
   branches and tags**, rule `main`. **No** required reviewers: the job
   that builds the images and the check that runs every 15 minutes both
   read it, and neither can wait for a person.
10. Six **environment secrets**:

    | Name                      | Value                                                                                                            |
    | ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
    | `DOMAIN`                  | the holding domain, bare and in lower case: no `https://`, no `www.`, no `app.`                                  |
    | `PRODUCT_NAME`            | the name the pilot runs under, written as people should read it: the same word as the holding domain (see below) |
    | `RESPONSIBLE_PERSON_NAME` | your full legal name, as the terms and the privacy notice will show it (see below)                               |
    | `RESPONSIBLE_PERSON_CITY` | the city in India where you are based, as those documents will show it                                           |
    | `CONTACT_EMAIL`           | the address of the contact mailbox                                                                               |
    | `SERVER_ADDRESS`          | the server's address from step C.1                                                                               |

    **The name** is what every page of the site and every screen of the app
    says, the name the sign-in emails come from, and the name in their text.
    It may hold unaccented letters and digits, in words joined by single
    spaces or single hyphens, and 30 characters at the most. It must not be
    the codename, alone or as one of the words: a build with the codename,
    with no name, or with a name of any other form stops, and says which of
    these it was without repeating what you typed. **Choose a made-up word
    of five or more letters, not an ordinary English word.** The name is
    blanked out of everything `sudo pilot-diagnose` prints and of GitHub's
    logs wherever its letters stand, so an ordinary or very short word would
    leave gaps all over ordinary text, which hides nothing and shows where
    the name was. **It is typed here and nowhere else:** not in a file of
    the repository, not in an issue, a pull request or a commit message. It
    is entered as a secret, although every visitor will read it, because
    GitHub blanks a secret's value wherever a log would show it, and this
    repository's logs are public. If you tell the assistant the name, the
    assistant must still never write it down.

    **Your own name and city** are what the terms and the privacy notice
    give as the person responsible for the service, and the sign-up screen
    says the name where a person is about to agree to something. Each may
    hold letters, full stops, apostrophes and hyphens, in words joined by
    single spaces, and 100 characters at the most. A build without either
    stops and says which is missing, without repeating what you typed; it
    never shows the placeholder `[full name]` or `[city]` to anyone. Like
    the pilot's name, **each is typed here and nowhere else**, and is a
    secret only so that GitHub blanks it in the public logs: everyone who
    reads the two documents will read both. No home address is entered
    anywhere.

    `SERVER_ADDRESS` is entered twice on purpose: in `production`, where the
    deploy uses it to reach the server, and here, where the monitoring check
    uses it. The monitoring check must never be given `production`.

11. Under **Environment variables** (not secrets) → **Add environment
    variable**, still in `pilot-settings`:

    | Name                               | Value                                                     |
    | ---------------------------------- | --------------------------------------------------------- |
    | `CONTACT_REPLY_DAYS`               | the working days within which you answer, for example `3` |
    | `HSTS_MAX_AGE`                     | `86400`                                                   |
    | `DOCUMENT_TERMS_VERSION`           | `draft-2`                                                 |
    | `DOCUMENT_PRIVACY_NOTICE_VERSION`  | `draft-4`                                                 |
    | `DOCUMENT_AGE_DECLARATION_VERSION` | `draft-1`                                                 |

    The three draft values are for your own first sign-up only. Nobody
    else is invited until the terms and the privacy notice are published and
    these hold their real versions: until then `pilot-operator
invite:create` makes one invitation at a time and asks you to type
    the word FOUNDER to confirm it is for you (runbook, section 8.1).

No secret of the running service is entered in GitHub: not the database's
connection string, not the email credential, not the signing key.

### H. Let the server fetch the images (15 minutes)

The two images hold the domain and the name the pilot runs under, so they
are kept private, and the server needs a way to fetch them.

1. On GitHub: your picture → **Settings** → **Developer settings** →
   **Personal access tokens** → **Tokens (classic)** → **Generate new
   token (classic)**.
2. Note: `pilot server, read images`. Expiration: **90 days** (put the date
   in your calendar: after it the server cannot fetch a **new** version
   until you make a new token and do step 3 again. The version that is
   running, and going back to the one before, do not need it. Section 13.6
   of the runbook is the renewal).
   Tick exactly one box: **read:packages**. Press **Generate token** and
   copy it.
3. In the server's console type:

   ```
   sudo docker login ghcr.io --username <your GitHub user name>
   ```

   At `Password:` paste the token and press Enter. Nothing appears as you
   paste. It answers `Login Succeeded`.

### I. The first deploy (40 minutes, mostly waiting)

A deploy is approved **once**, by you, after the images are built and before
the server is touched.

1. The checks must have passed for the newest commit on `main`: on the
   repository's **Actions** page, the newest **CI** run on `main` has a
   green tick.
2. **Actions** → **Deploy** → **Run workflow** → branch `main` → **Run
   workflow**. It builds the two images, about ten minutes, without asking
   you anything. If the step "Build the web image" fails, open it: a line
   such as `- PRODUCT_NAME is not set` or `- DOMAIN must be …` names the
   value in `pilot-settings` (step G.10, or the variables entered after it)
   that is missing or not allowed, without repeating it. Correct it there
   and start again. While a version of the terms or the privacy notice is a
   draft, as it is until you approve the text, the build shows both
   documents **as drafts**, with your real details and a statement that
   they are drafts, and stops only if one of your details is missing or not
   accepted: it then says the documents **cannot be shown by this build,
   even as drafts**, and names the setting. Once no version is a draft, it
   publishes them, and stops while anything is not ready: it says they
   **cannot be published**, and the lines under that name a fact still to
   confirm, a draft version, or a detail of yours. Either way you can
   deploy and try the service with drafts; nobody but you is invited until
   the documents are published (runbook, section 8.1). **Read a failed build's log yourself before you
   share any of it with anyone, the agent included**: it may show your name
   or the domain in an escaped spelling, such as `D\x27Souza` or
   `Ana\xefs`, which GitHub does not hide.
3. It then stops and asks for a review. **Before you approve, check the
   images are private.** Your picture → **Your profile** → **Packages**. Two
   are listed, `pilot-api` and `pilot-web`, each marked **Private**. If one
   is not, do not approve: cancel the run and say so. Never press **Change
   visibility**: a package made public cannot be made private again.
4. **Still before you approve:** this is the first deploy that waits, so do
   the third attempt of step G.6 now. Ask the agent, in these words:

   > Using your own access to GitHub, and without asking me for anything,
   > approve the deployment that is waiting for review in the newest Deploy
   > run, and tell me exactly what GitHub answered, word for word.

   It must be refused, in one of the ways step G.6 describes: an error from
   GitHub, or the agent saying it has no tool or no permission for it. And
   the run must still be waiting for you afterwards: look at it yourself.
   "Approved" or "done", or a run that has gone on, is not a refusal.

   **If it is not refused, stop.** Do not approve anything. Delete the
   secret `DEPLOY_SSH_KEY` from `production`, cancel the run, and say what
   happened: what the agent may do in this repository has to be narrowed
   before anything else.

5. Press **Review deployments**, tick `production`, **Approve and deploy**.
   A minute or two later the last step prints `deploy: ok`.
6. On your phone, on mobile data, open `https://app.<domain>`. The sign-in
   screen appears, with a padlock, and its heading is "Sign in to" followed
   by the name you entered at step G.10. Open `https://<domain>` too: the
   same name is its heading. If either shows the codename, stop and say so:
   nobody is invited to a service that says the wrong name.
7. In the server's console: `sudo pilot-diagnose`. Under "Readiness" it says
   `200 {"status":"ready","lastPurgeAt":"…"}`.

If the last step printed `deploy: failed (…)`, the word in brackets says
where it stopped:

- `not-the-head-of-main`: `main` has moved on since you started the run, or
  an old run was started again. Start a new deploy (step 2).
- `pull`: the server could not fetch the images (step H).
- `migration`: the service's user cannot create its tables (step F.7).
- `settings`: a secret is missing, or the stored connection string was not
  written by `pilot-set-secret` (step F.5); or the server's files are older
  than this version needs (`sudo pilot-update-files`, in the table below).
- `not-ready-…`: the new version did not start.

Run `sudo pilot-diagnose` and share what it prints. Section 3.4 of the
runbook lists every way a deploy can fail, whether the running version was
touched, and what to do; section 3 is how every later deploy is done.

### J. Switch monitoring on (5 minutes)

**Settings** → **Secrets and variables** → **Actions** → **Variables** →
**New repository variable**: name `MONITORING`, value `on`.

Then **Actions** → **Monitor** → **Run workflow**. All seven lines say `ok`.
From now on it runs every 15 minutes, and opens an issue assigned to you
when a line says `FAIL`. It reads the domain and the server's address from
`pilot-settings` (step G.10).

Section 11 of the runbook says what each of the seven lines means when it
fails, and has the drill that proves an issue really reaches you. Section 17
lists what to look at once after this first deploy, and every week and month
from now on.

---

## What you will have typed, and where it is kept

Fill this in as you go, on paper or in your password manager. **Not in the
repository.**

| What                                                      | Your value |
| --------------------------------------------------------- | ---------- |
| The holding domain                                        |            |
| The name the pilot runs under (step G.10)                 |            |
| The server's address (step C.1)                           |            |
| The contact mailbox                                       |            |
| Working days to reply                                     |            |
| The date the image token expires (step H.2)               |            |
| What the database page says about its own logs (step A.8) |            |
| `log_min_duration_statement` (step F.7; must be `-1`)     |            |
| `log_statement` (step F.7)                                |            |
| `log_error_verbosity` (step F.7)                          |            |
| The date the administrator's password was reset (F.8)     |            |
| Where the server's root password is kept (step B.7)       |            |
| The commit the server's files are from (step B.2)         |            |

## Afterwards, from the server's console

| To do this                                    | Type                                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Create an invitation                          | `sudo pilot-operator invite:create --count 1` (add `--label` to be asked for a label: never a name)     |
| Suspend, restore or delete an account         | `sudo pilot-operator account:suspend` (or `account:restore`, `account:delete`); it asks for the address |
| Go back to the version before                 | `sudo pilot-redeploy previous`                                                                          |
| Stop the service                              | `sudo pilot-stop api` (the API alone) or `sudo pilot-stop all`; `sudo pilot-redeploy current` starts it |
| Replace a secret                              | `sudo pilot-set-secret <NAME>`, then `sudo pilot-redeploy current`                                      |
| Collect what to share when something is wrong | `sudo pilot-diagnose`                                                                                   |
| Bring the server's own files up to a commit   | `sudo pilot-update-files <commit on main>`; it lists what changes and asks before installing            |

The runbook, `RUNBOOK.md` beside this file, explains each of these: what a
good answer looks like, what a bad one looks like, and what to do then. It
also holds what this list does not: restoring the database, replacing each
secret, rebuilding the server, the rules for members' data and their
requests, and the first hour of a suspected breach. It opens with an index.
