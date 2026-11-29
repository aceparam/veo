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

Before you start, tasks 1.2 to 1.8 of the change must be done: two-step
sign-in on your own mailbox and on GitHub, the domain bought, the host
account and the email service account created, and the contact mailbox made.

## Three rules

1. **A secret is typed in one place only, and never into a conversation.**
   The table says where each goes. Do not paste one into a chat with an
   agent, an email, a note or a document, not even to ask why it does not
   work. When something is wrong, what you share is the output of
   `sudo pilot-diagnose`, which holds none of them.
2. **The real domain, the server's address and the contact address are never
   written in the repository,** nor in an issue, a pull request or a commit
   message. The repository is public.
3. **Write down what you chose,** in the table at the end, on paper or in
   your password manager. Not in the repository.

| Secret                                        | Where it comes from                                           | The one place it is typed                                 |
| --------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------- |
| The database's connection string              | The host's database page                                      | On the server, at the prompt of `sudo pilot-set-secret`   |
| The email service's sending credential        | The email service's dashboard                                 | On the server, at the prompt of `sudo pilot-set-secret`   |
| The signing key                               | Made on the server by `pilot-set-secret`; nobody ever sees it | Nowhere                                                   |
| The deploy key                                | Made on the server by `sudo pilot-new-deploy-key`, shown once | GitHub, environment `production`, secret `DEPLOY_SSH_KEY` |
| A token that lets the server fetch the images | GitHub, your account's settings                               | On the server, at the prompt of `sudo docker login`       |

In the steps, text `like this` is typed exactly as written. Text in angle
brackets, like `<domain>`, stands for a value of yours: type the value,
without the brackets.

---

## First sitting: the database, the server and the domain (about 2 hours)

### A. The database (20 minutes, of which 10 are waiting)

In the host's control panel (DigitalOcean):

1. **Create** → **Databases**.
2. Engine: **PostgreSQL**, version **16**.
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

> **Not decided yet: making the `app` user the owner of the `app` database.**
> A new user can sign in but cannot create tables, so the first deploy would
> stop with `deploy: failed (migration)`. Giving it its database takes one
> command run as the database's administrator (`doadmin`), and the plan says
> both that the administrator's password never reaches the server and that
> the server is the only machine the database accepts. Those two cannot both
> hold for this one command. The options are in the developer's report for
> this change; this step is completed once one of them is chosen. Do not
> work around it by using `doadmin` for the service.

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
   **Password** and type a long random one from your password manager. It is
   never used: the script switches password login off and root login off.
8. Leave **backups** and **monitoring** off. No snapshots are ever taken of
   this server, because a snapshot would hold the secrets.
9. **Advanced options** → tick **Add Initialization scripts** (also called
   "user data") and paste the edited script into the box.
10. Leave **IPv6** unticked.
11. Hostname: `pilot`. Press **Create Droplet**.

The script takes about five minutes after the server appears. Step D checks
it.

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
   cat /var/lib/pilot/start-up-finished
   ```

   It prints a date and time. If it says "No such file", wait two minutes
   and try again; if it still does, type
   `sudo tail -n 30 /var/log/pilot-start-up.log` and stop here with what it
   shows.

3. Select the line that was printed, copy it, and paste it into a note on
   your own computer. This shows that text can be taken out of the console,
   which you will need for invitation links.
4. Type `sudo pilot-diagnose`. It ends with "Nothing is deployed yet." That
   is right.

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

### F. The database's certificate and the secrets (20 minutes)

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
   database's certificate. If it refuses a value it says why and changes
   nothing; run it again.

6. Type `sudo ls -l /etc/pilot`. Three files are listed: `api.env` and
   `database.env`, each starting `-rw-------`, and `database-ca.crt`.

End of the first sitting. The server is set up, holds its secrets and runs
nothing.

---

## Second sitting: GitHub, the first deploy and monitoring (about 2 hours)

### G. The `production` environment on GitHub (30 minutes)

In the repository: **Settings** → **Environments** → **New environment**.

1. Name: `production`. Press **Configure environment**.
2. **Deployment branches and tags**: choose **Selected branches and tags**,
   **Add deployment branch or tag rule**, type `main`. No other rule.
3. Tick **Required reviewers** and add yourself, and nobody else. Leave
   **Prevent self-review** unticked: you start deploys and you approve them.
4. Untick **Allow administrators to bypass configured protection rules**.
5. Press **Save protection rules**.
6. In the server's console type `sudo pilot-new-deploy-key`. It prints two
   things, once. Under **Environment secrets** → **Add environment secret**:
   - name `DEPLOY_SSH_KEY`, value: the first block, every line from
     `-----BEGIN OPENSSH PRIVATE KEY-----` to
     `-----END OPENSSH PRIVATE KEY-----`;
   - name `SERVER_HOST_KEY`, value: the single line that starts
     `ssh-ed25519`.

   Then clear the console (`clear`). The key exists in GitHub only.

7. Three more **environment secrets**:

   | Name             | Value                                                                           |
   | ---------------- | ------------------------------------------------------------------------------- |
   | `DOMAIN`         | the holding domain, bare and in lower case: no `https://`, no `www.`, no `app.` |
   | `CONTACT_EMAIL`  | the address of the contact mailbox                                              |
   | `SERVER_ADDRESS` | the server's address from step C.1                                              |

8. Under **Environment variables** (not secrets) → **Add environment
   variable**:

   | Name                               | Value                                                     |
   | ---------------------------------- | --------------------------------------------------------- |
   | `CONTACT_REPLY_DAYS`               | the working days within which you answer, for example `3` |
   | `HSTS_MAX_AGE`                     | `86400`                                                   |
   | `DOCUMENT_TERMS_VERSION`           | `draft-1`                                                 |
   | `DOCUMENT_PRIVACY_NOTICE_VERSION`  | `draft-1`                                                 |
   | `DOCUMENT_AGE_DECLARATION_VERSION` | `draft-1`                                                 |

   The three `draft-1` values are for your own first sign-up only. Nobody
   else is invited until the terms and the privacy notice are published and
   these hold their real versions.

No secret of the running service is entered in GitHub: not the database's
connection string, not the email credential, not the signing key.

### H. The `monitoring` environment (10 minutes)

**Settings** → **Environments** → **New environment**, name `monitoring`.

1. **Deployment branches and tags**: **Selected branches and tags**, rule
   `main`.
2. **No** required reviewers: the check runs every 15 minutes by itself.
3. Two **environment secrets**, with the same values as in `production`:
   `DOMAIN` and `SERVER_ADDRESS`.

### I. Let the server fetch the images (15 minutes)

The two images hold the domain, so they are kept private, and the server
needs a way to fetch them.

1. On GitHub: your picture → **Settings** → **Developer settings** →
   **Personal access tokens** → **Tokens (classic)** → **Generate new
   token (classic)**.
2. Note: `pilot server, read images`. Expiration: **90 days** (put the date
   in your calendar: the server cannot deploy a new version after it).
   Tick exactly one box: **read:packages**. Press **Generate token** and
   copy it.
3. In the server's console type:

   ```
   sudo docker login ghcr.io --username <your GitHub user name>
   ```

   At `Password:` paste the token and press Enter. Nothing appears as you
   paste. It answers `Login Succeeded`.

### J. The first deploy (40 minutes, mostly waiting)

1. The checks must have passed for the newest commit on `main`: on the
   repository's **Actions** page, the newest **CI** run on `main` has a
   green tick.
2. **Actions** → **Deploy** → **Run workflow** → branch `main` → **Run
   workflow**.
3. The run stops and asks for a review. Press **Review deployments**, tick
   `production`, **Approve and deploy**. It builds the two images, about ten
   minutes.
4. It stops and asks a second time, before it touches the server. Approve
   again. A minute or two later the last step prints `deploy: ok`.
5. **Check the images are private.** Your picture → **Your profile** →
   **Packages**. Two are listed, `pilot-api` and `pilot-web`, each marked
   **Private**. Never press **Change visibility**: a package made public
   cannot be made private again.
6. On your phone, on mobile data, open `https://app.<domain>`. The sign-in
   screen appears, with a padlock.
7. In the server's console: `sudo pilot-diagnose`. Under "Readiness" it says
   `200 {"status":"ready","lastPurgeAt":"…"}`.

If the last step printed `deploy: failed (…)`, the word in brackets says
where it stopped: `pull` (step I), `migration` (the note in step A),
`settings`, or `not-ready-…`. Run `sudo pilot-diagnose` and share what it
prints.

### K. Switch monitoring on (5 minutes)

**Settings** → **Secrets and variables** → **Actions** → **Variables** →
**New repository variable**: name `MONITORING`, value `on`.

Then **Actions** → **Monitor** → **Run workflow**. All seven lines say `ok`.
From now on it runs every 15 minutes, and opens an issue assigned to you
when a line says `FAIL`.

---

## What you will have typed, and where it is kept

Fill this in as you go, on paper or in your password manager. **Not in the
repository.**

| What                                                      | Your value |
| --------------------------------------------------------- | ---------- |
| The holding domain                                        |            |
| The server's address (step C.1)                           |            |
| The contact mailbox                                       |            |
| Working days to reply                                     |            |
| The date the image token expires (step I.2)               |            |
| What the database page says about its own logs (step A.8) |            |
| The commit the server's files are from (step B.2)         |            |

## Afterwards, from the server's console

| To do this                                    | Type                                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Create an invitation                          | `sudo pilot-operator invite:create --count 1`                                                           |
| Suspend, restore or delete an account         | `sudo pilot-operator account:suspend` (or `account:restore`, `account:delete`); it asks for the address |
| Go back to the version before                 | `sudo pilot-redeploy previous`                                                                          |
| Replace a secret                              | `sudo pilot-set-secret <NAME>`, then `sudo pilot-redeploy current`                                      |
| Collect what to share when something is wrong | `sudo pilot-diagnose`                                                                                   |

The runbook, a later task of this change, explains each of these.
