# deploy

How the product is put on a server: two container images, the web server's
configuration, the container arrangement, the scripts the server runs, the
checks that watch it from outside, and the tools that build and test all of
them. The decisions behind each part are in
`openspec/changes/deploy-invite-only-pilot/design.md` (decisions 2 to 4 and 6
to 10).

Nothing here names a host, a domain or an address. The domain and the contact
details are settings, given when the images are built.

**Nothing here has run on a real server yet.** The images, the arrangement,
the server's scripts and the monitoring checks are built and tested on a
developer's machine and in CI, under `.localhost` names with certificates
Caddy signs itself. Three things have never run anywhere, because they need
the server and the founder's accounts: `server/start-up.sh`, and the two
workflows `.github/workflows/deploy.yml` and `monitor.yml`. The runbook is a
later task of the same change.

## What is here

| Path                                | What it is                                                                                                                                               |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api.Dockerfile`                    | The API image: Node, the API's sources and migrations, the two shared packages it needs, its production dependencies. Runs as the user `node`.           |
| `web.Dockerfile`                    | The web image: Caddy, `Caddyfile`, the static exports of the member web app and the public site, and the API's settings, all made inside the build.      |
| `Caddyfile`                         | The web server's configuration: three names, `/v1` to the API, the two exports, headers, caching, compression, and what is never logged.                 |
| `compose.yaml`                      | The containers the server runs, and all that production uses: the web server, the API, and three one-off containers the scripts run.                     |
| `compose.ci.yaml`                   | Laid over it for the checks and for a run on your own machine: a database, a stand-in for the email service, images from a registry on this machine.     |
| `compose.no-journal.yaml`           | Laid over both on a machine with no system journal.                                                                                                      |
| `settings.example.env`              | The deployment's settings that are not secret, with example values.                                                                                      |
| `PROVISIONING.md`                   | What the founder does by hand, once, in order: the database, the server, the domain's records, GitHub, the first deploy.                                 |
| `server/`                           | The scripts on the server: `start-up.sh`, `deploy.sh`, `operator`, `set-secret`, `diagnose` and their helpers. See [The server](#the-server).            |
| `monitor/check.mjs`                 | The checks the monitoring workflow runs from outside every 15 minutes.                                                                                   |
| `tools/settings.mjs`                | Reads and checks the settings, and derives from them what the member app is built with and everything the API is told that is not a secret.              |
| `tools/export-member.mjs`           | Builds the member web export from the settings and checks it. Runs inside the web image build.                                                           |
| `tools/export-site.mjs`             | Builds the public site's export as a preview (nothing indexable) and checks it. Runs inside the web image build.                                         |
| `tools/content-security-policy.mjs` | Makes the member app's content security policy from its export, and stops the build on an inline script it does not expect.                              |
| `tools/check-export.mjs`            | The checks the two export steps share: no development address, no `robots.txt`, every page marked not indexable.                                         |
| `test/images.test.mjs`              | Tests of the two images as built, with real containers. `test/stub-api.mjs` stands in for the API in most of them.                                       |
| `test/arrangement.test.mjs`         | Tests of the arrangement and the server's scripts: what is published, the journal, the operator's tools, the caller's address, deploying and going back. |
| `test/monitor.test.mjs`             | Tests that each monitoring check passes when all is well and fails when what it watches is broken.                                                       |
| `test/arrangement.mjs`              | The arrangement from the command line: `up`, `describe`, `down`. `test/lib/arrangement.mjs` is what all of the above share.                              |
| `test/lib/certificates.mjs`         | Makes an authority and a certificate for one run, wherever a check gives the API a database or an email service whose certificate it must verify.        |
| `test/stub-email.mjs`               | The stand-in for the email delivery service. `test/ci/` holds the rules of the checks' database, and how its user for the service is made.               |

The root `.dockerignore` belongs to both image builds. It lets nothing into a
build unless the file or directory is named there.

Tests that need no container are with the other tool tests, in `scripts/`,
and run with `pnpm test`: `caddyfile.test.mjs`, `content-security-policy.test.mjs`,
`deploy-settings.test.mjs`, `image-pinning.test.mjs` and
`deploy-arrangement.test.mjs`.

## The settings

One file holds every setting that is not a secret. Copy the example and set
the values; `deploy/settings.env` is ignored by git, and the real domain and
addresses are never committed:

```sh
cp deploy/settings.example.env deploy/settings.env
```

| Setting                            | What it is                                                                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `DOMAIN`                           | The bare domain. The member app and the API are at `app.DOMAIN`, the public site at `DOMAIN`, and `www.DOMAIN` redirects to `DOMAIN`. |
| `CONTACT_EMAIL`                    | The address people write to. The member app shows it and every email ends with it.                                                    |
| `CONTACT_REPLY_DAYS`               | Working days within which a reply can be expected, 1 to 99.                                                                           |
| `HSTS_MAX_AGE`                     | Seconds a browser is told to use HTTPS only. Default 86400, one day; raise it once the first deployment is confirmed.                 |
| `MINIMUM_VERSION_ANDROID`, `_IOS`  | The oldest app versions the API serves. Default `0.1.0`; no mobile build has been released.                                           |
| `DOCUMENT_TERMS_VERSION`           | The version of the terms a person accepts at sign-up. The terms are read at `https://DOMAIN/terms`.                                   |
| `DOCUMENT_PRIVACY_NOTICE_VERSION`  | The version of the privacy notice, read at `https://DOMAIN/privacy`.                                                                  |
| `DOCUMENT_AGE_DECLARATION_VERSION` | The version of the wording of the declaration of being 18 or older.                                                                   |

The three `DOCUMENT_` versions are set together or not at all. Without them
the API serves no documents and nobody can sign up; signing in still works.

Everything else follows from these, in `tools/settings.mjs`, so that the
member app, the API and the web server cannot be told different things:

```sh
node deploy/tools/settings.mjs build-args deploy/settings.env   # for `docker build`
node deploy/tools/settings.mjs api-env deploy/settings.env      # everything the API is told that is not a secret
```

Without a file, both read the settings from the environment, which is how a
workflow passes them from its secrets.

`api-env` prints the API's whole configuration except its secrets:
`CORS_ALLOWED_ORIGINS` (the member app's origin alone), `MEMBER_APP_ORIGIN`,
`MEMBER_APP_URL`, `CONTACT_EMAIL`, `CONTACT_REPLY_DAYS`,
`TRUSTED_PROXY_HEADER=X-Caller-Address`, `EMAIL_SENDER=resend`, `EMAIL_FROM`
(`signin@DOMAIN`), the two minimum versions and, when the versions are set,
the five `DOCUMENT_` values. **The web image build writes this into the web
image**, at `/etc/deployment/api-settings.env`, and the deploy script copies
it out of the web image it is about to start and gives it to the API's
container. So nobody types the API's settings on the server, and the API that
runs beside a web image is told exactly what the member app inside that image
was built with. The API's secrets (`DATABASE_URL`, `SIGN_IN_CODE_KEY`,
`RESEND_API_KEY`) are not settings and exist on the server only.

## Building the images

From the repository root. Both builds use the root as their context.

```sh
docker build --file deploy/api.Dockerfile --tag app-api .

docker build --file deploy/web.Dockerfile --tag app-web \
  $(node deploy/tools/settings.mjs build-args deploy/settings.env) .
```

- **The API image is the same for every deployment.** It holds no setting but
  `HOST=0.0.0.0`, which is also why the development email sender can never
  start in it.
- **The web image is built for one domain.** The API address and the contact
  details are compiled into the member app, and `DOMAIN` and `HSTS_MAX_AGE`
  are fixed in the image, so it needs no setting where it runs. The image CI
  tests is built for `localhost`; the one that is deployed is built from the
  same file with the real settings.
- The base images are pinned by digest and the Node version is the one in
  `.node-version`; `scripts/image-pinning.test.mjs` fails otherwise. To raise
  a base image, change its tag and digest in every `FROM` that names it, and
  the note about it in `scripts/licence-policy.mjs` if what it contains
  changed.

**Where images are built.** CI builds both on every push and pull request (the
`images` job), tests them, hands them to the two jobs that run them and throws
them away; that proves the definitions on a clean machine. Images that are
deployed are built and published by the deploy workflow
(`.github/workflows/deploy.yml`), for the head of `main` once its checks have
passed. They are published to the account's container registry as
`pilot-api` and `pilot-web`, which are the names `compose.yaml` pulls, and
must stay private there: the web image holds the domain. That workflow has
never run.

**Behind a proxy that re-signs HTTPS**, the build stages cannot reach the npm
registry, because they do not trust the proxy's certificate authority. Do not
add the authority to the image definitions. Build a copy of the pinned Node
image that trusts it, build each definition's first stage on that copy, and
build the final stage from the definition as committed:

```sh
NODE_BASE=$(sed -n 's/^FROM \(node:[^ ]*\) AS workspace$/\1/p' deploy/api.Dockerfile)

# 1. Once: the pinned image plus the authority, used for build stages only.
mkdir -p /tmp/with-ca && cp /path/to/the/proxy/authority.crt /tmp/with-ca/ca.crt
printf 'ARG BASE\nFROM ${BASE}\nCOPY ca.crt /etc/local-proxy-ca.crt\nENV NODE_EXTRA_CA_CERTS=/etc/local-proxy-ca.crt\n' > /tmp/with-ca/Dockerfile
docker build --build-arg BASE="$NODE_BASE" --tag local/node-with-proxy-ca /tmp/with-ca

# 2. The build stage, on that image, with the machine's own network.
docker build --network host --target workspace \
  --build-context "$NODE_BASE=docker-image://local/node-with-proxy-ca" \
  --file deploy/api.Dockerfile --tag local/api-workspace .

# 3. The image itself, from the pinned base, with no network, taking the stage from step 2.
docker build --network none --build-context workspace=docker-image://local/api-workspace \
  --file deploy/api.Dockerfile --tag app-api .
```

The web image is built the same way; its first stage is called `exports`.

## Running the images on your own machine

The images built for `localhost` answer on `app.localhost`, `localhost` and
`www.localhost`, which a browser resolves to this machine by itself.

```sh
docker network create pilot
docker volume create pilot-caddy-data

docker run --detach --name pilot-postgres --network pilot \
  --env POSTGRES_USER=app --env POSTGRES_PASSWORD=local-dev-only --env POSTGRES_DB=app \
  postgres:16.15

docker run --rm --network pilot \
  --env DATABASE_URL=postgres://app:local-dev-only@pilot-postgres:5432/app \
  app-api node src/migrate.ts

docker run --detach --name pilot-web --network pilot \
  --publish 127.0.0.1:80:80 --publish 127.0.0.1:443:443 \
  --volume pilot-caddy-data:/data app-web
```

`https://app.localhost/` then shows the member app, with a certificate warning
unless you trust Caddy's own authority (`docker exec pilot-web cat
/data/caddy/pki/authorities/local/root.crt`), and its cannot-connect screen,
because no API is running yet.

The API must run under the name `api` on the same network, and publishes no
port. It starts only with the real email sender, which needs the delivery
service's credential and a database address that says `sslmode=verify-full`,
so a database with a certificate the API can check; see `apps/api/README.md`
for every variable. The arrangement below gives it both. The
operator commands run as one-off containers and read an address or an
invitation code from standard input:

```sh
docker run --rm --network pilot \
  --env DATABASE_URL=... --env MEMBER_APP_URL=https://app.localhost \
  app-api node src/operator.ts invite:create --count 1

docker run --rm --interactive --tty --network pilot --env DATABASE_URL=... \
  app-api node src/operator.ts account:suspend
```

This is for looking at the images one at a time. To run the whole thing the
way the server does, use the arrangement below.

## The arrangement

`compose.yaml` is what the server runs, and all it runs:

- **`web`** publishes ports 80 and 443, over IPv4 and TCP. Its certificates
  are in a volume that outlives the container.
- **`api`** publishes nothing. Only `web` reaches it, by its name on the
  containers' own network. It is given 30 seconds to stop, which is longer
  than an email may take, so one that is being sent when a deploy starts is
  still handed over.
- Both write to the **system journal** (`journalctl -t pilot-api`,
  `-t pilot-web`), which keeps the lines for up to 30 days whatever happens
  to the containers. With Docker's own log files they would be deleted at
  every deploy.
- **`operator`, `migrate` and `settings`** are never started by `up`. The
  scripts run each once and remove it, and Docker stores nothing they print.
  They are given the database address and not the other two secrets.
- Images are named by digest only (`pilot-api@${API_DIGEST}`); the scripts
  set the digest. Every container has a read-only file system, no special
  permission and no way to gain one, and may not leave a copy of its memory
  behind when it crashes.

Where the API's configuration comes from is at the top of `compose.yaml`:
the settings out of the web image, and two files only root can read.

To run it on your own machine, with both images built for `localhost` (the
top of `test/images.test.mjs` gives the commands; the web image also needs
the three `DOCUMENT_` versions as build arguments):

```sh
API_IMAGE=app-api:ci WEB_IMAGE=app-web:ci node deploy/test/arrangement.mjs up
# https://app.localhost in a browser; ports 80 and 443 of this machine must be free
node deploy/test/arrangement.mjs invite      # an invitation, through the operator wrapper
node deploy/test/arrangement.mjs log api     # what the API has written
node deploy/test/arrangement.mjs down        # removes everything it made
```

`up` starts a registry on this machine (port 5010), pushes the two images to
it, and deploys them with `server/deploy.sh`, so the images are pulled and
run by digest as on the server. `compose.ci.yaml` adds what a server gets
from elsewhere: a Postgres and a stand-in for the email delivery service.

**The database is as a managed one is left by its host's control panel.** It
accepts encrypted connections only. An administrator, `doadmin`, owns the
database; the service's user, `app`, was merely created and may create
nothing. So `up` does what the founder does on the server: a deploy, which
must stop with `deploy: failed (migration)`; then `server/prepare-database`,
with the administrator's password; then the deploy that works. If the first
deploy does not fail, `up` stops and says that the checks no longer stand
for the server.

**The API cannot be pointed at the stand-in.** It sends to
`https://api.resend.com` as always; inside the arrangement's network, and
nowhere else, that name is the stand-in, which holds a certificate for it
from an authority made for the run. The API there trusts that authority in
addition to the public ones (`NODE_EXTRA_CA_CERTS`); certificate checking is
never switched off. The database's certificate is from a second authority,
which the API is not told to trust that way: it is accepted only because the
stored connection string names its file, as on the server. The commands run
the server's scripts, which run as root, so they put `sudo` in front of
themselves.

On a machine with no system journal, `compose.no-journal.yaml` is added by
itself and the tool says so: the log is then kept with the container, and
nothing about the journal is proved there.

## The server

Everything the server runs is in `server/`, installed to `/opt/pilot/bin` and
put on the PATH as `pilot-<name>`. All of it runs as root.

| Script             | On the server            | What it does                                                                                                                                                                                                                                                    |
| ------------------ | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start-up.sh`      | given as "user data"     | Sets a new server up, once. First of all: key-only login for two users, no root, no history of what is typed. Then updates, Docker and psql, IPv6 off, swap, no crash dumps, the journal's 30 days, automatic security updates, these files. **Has never run.** |
| `deploy.sh`        | `pilot-deploy`           | Deploys two images by digest: pull (unless both are on the disk), migrate, start, wait until ready; goes back to the previous pair by itself if the new one is not. Prints one line.                                                                            |
| `redeploy`         | `pilot-redeploy`         | `previous` goes back to the version before; `current` starts the running one again, which is how a replaced secret takes effect. Neither needs the registry.                                                                                                    |
| `operator`         | `pilot-operator`         | Runs an operator command. It asks for the address, the invitation code or (with `--label`) an invitation's label, none of which is ever typed after the command, and asks again before deleting an account.                                                     |
| `set-secret`       | `pilot-set-secret`       | Makes the signing key without showing it, and takes the database's connection string and the email credential at prompts that do not show them. Asks again when it refuses a value. Writes two files only root can read.                                        |
| `prepare-database` | `pilot-prepare-database` | Once, before the first deploy: signs in as the database's administrator, whose password it asks for and keeps nowhere, and gives the service's user the two rights it needs to create its tables. Asks for nothing when they are there.                         |
| `diagnose`         | `pilot-diagnose`         | Prints what somebody helping needs: versions, containers, readiness, disk, three counts from the API's log, recent log lines. Never a setting or a secret.                                                                                                      |
| `new-deploy-key`   | `pilot-new-deploy-key`   | Makes the key the deploy workflow logs in with, ties it to the deploy script alone, shows the private half once and removes it.                                                                                                                                 |
| `deploy-gate`      | what that key runs       | Accepts two digests and hands them to `deploy.sh`; refuses anything else.                                                                                                                                                                                       |
| `update-files`     | `pilot-update-files`     | Brings these files up to another commit, which must be on the main branch; lists what changes and asks before installing. A deploy changes the two images and nothing else, so a change to `compose.yaml` or to a script reaches the server this way.           |
| `install.sh`       | run by the two above     | Copies `compose.yaml` and the scripts into place.                                                                                                                                                                                                               |

What is kept where on the server:

| Path                                 | Holds                                                                      | Readable by |
| ------------------------------------ | -------------------------------------------------------------------------- | ----------- |
| `/etc/pilot/api.env`                 | `SIGN_IN_CODE_KEY`, `RESEND_API_KEY`                                       | root        |
| `/etc/pilot/database.env`            | `DATABASE_URL`, always with `sslmode=verify-full` and the authority below  | root        |
| `/etc/pilot/database-ca.crt`         | The database host's certificate authority. Not a secret.                   | anyone      |
| `/var/lib/pilot/api-settings.env`    | The API's settings, copied out of the running web image at each deploy     | anyone      |
| `/var/lib/pilot/current`, `previous` | The pair of digests that is running, and the one before                    | root        |
| `/var/lib/pilot/deploy.log`          | What the last deploy did, in detail. The only place the detail is.         | root        |
| `/root/.docker/config.json`          | The sign-in that lets the server fetch the private images (`docker login`) | root        |

**What a deploy says.** `deploy.sh` prints `deploy: ok` or
`deploy: failed (<kind>)` and nothing else, because the deploy workflow shows
it where anyone can read it. The kinds are listed at the top of the script.

**What a deploy refuses before it changes anything** (`settings`): a stored
database address that does not end the way `set-secret` writes it, with the
full check of the database's certificate; and a web image whose settings for
the API hold a name the server does not know. The names it knows are in
`server/lib.sh` and are the ones `tools/settings.mjs` can produce; a tool
test fails when the two differ. **A change that adds a setting there must
reach the server with `pilot-update-files` before the deploy that carries
it.**

**An email address or an invitation code is never on a command line.**
`operator` reads it at a prompt and gives it to the command on standard
input; `invite:create` refuses to print a link anywhere but on a terminal.
The tests search the shell's history, the list of running programs, the
journal and everything Docker stores for them.

## What the web server guarantees

Each of these is tested against the running image by `test/images.test.mjs`.

- **One origin.** `app.DOMAIN` serves the member app, and passes everything
  under `/v1` to the API, whether or not it is a route. The public site's name
  does not reach the API.
- **The caller's address.** The API is told the caller's network address in
  `X-Caller-Address`, set from the connection without its port. A value the
  caller sent is replaced, and `X-Forwarded-For`, `X-Real-IP` and `Forwarded`
  are not passed on. The API must be started with
  `TRUSTED_PROXY_HEADER=X-Caller-Address`.
- **Addresses.** `/invitation` is answered from `invitation.html`; an address
  that is no screen gets the export's own not-found page with status 404.
- **Caching.** Pages are `no-cache`. Files under `/_expo/static/` and
  `/_next/static/` are long-lived and immutable when they exist; a missing one
  is a 404 without that header.
- **Compression.** zstd and gzip, for the two exports. Answers from the API are
  passed on as they are.
- **Headers.** Design decision 4, on pages, files, the not-found page, API
  answers and Caddy's own errors. The member app's content security policy is
  enforced; the hash of its one inline script is computed when the image is
  built.
- **HTTPS only.** Plain HTTP is redirected. HTTP/3 is off.
- **While the API restarts**, a request is held for up to eight seconds, then
  answered 502.
- **Nothing about a caller is logged.** There is no access log, the loggers
  that would write a request down when something fails are excluded, and
  every line that is written passes through a filter that removes the fields
  a caller's address, user agent or requested address travel in, because the
  part of Caddy that obtains certificates writes those under loggers that
  must stay: see the comment in `Caddyfile`. The cost is that Caddy records
  nothing at all about a failed request; the API's own log and the
  container's state are where to look.
- **Certificates** are kept in `/data`, which must be a volume that outlives
  the container. The image holds none.
- **No search engines.** `X-Robots-Tag: noindex, nofollow` on every answer,
  and no `robots.txt`.

## Testing

```sh
pnpm test:tools         # with the other tool tests: the Caddyfile's rules, the policy step, the settings, image pinning,
                        # and what can be read from the arrangement, the scripts, the workflows and the checklist
pnpm test:images        # the images as built; needs a container daemon and both images
pnpm test:arrangement   # the arrangement, the server's scripts and the monitoring checks, with real containers
pnpm --filter @app/member test:one-origin   # a person's journey in a browser, on one origin over HTTPS
```

`pnpm test:images` expects the images `app-api:ci` and `app-web:ci`, the web
image built with `DOMAIN=localhost`, `CONTACT_EMAIL=help@example.com` and
`CONTACT_REPLY_DAYS=2`; the first lines of `test/images.test.mjs` give the
commands. `API_IMAGE` and `WEB_IMAGE` name other tags. It needs `openssl`,
for the certificate of the database the API is run against. It reaches the
containers at their own addresses, uses no port of the machine, and removes
everything it starts. It runs on Linux.

`pnpm test:arrangement` and `test:one-origin` need the same two images, with
the web image also built with `DOCUMENT_TERMS_VERSION`,
`DOCUMENT_PRIVACY_NOTICE_VERSION` and `DOCUMENT_AGE_DECLARATION_VERSION` (any
values), `openssl`, `script` from util-linux, `git`, and `psql` (the
distribution's `postgresql-client`, as on the server). They run the server's
scripts as root and put `sudo` in front when they are not. They use port 5010
of this machine for the registry, and the browser test also 80 and 443. Each
removes everything it made. In CI they are the `arrangement` and
`arrangement-webkit` jobs, which load the images the `images` job built.

What they prove, and what they cannot:

- **Proved with real containers:** the API's port answers nowhere outside the
  containers' network; a log line outlives the API's container (where the
  machine has a journal); the caller's-address rule in both directions;
  operator commands leave no address or code in the history, the list of
  running programs, the journal or Docker's files; `set-secret` and
  `diagnose`; that a service user who owns nothing cannot migrate, and can
  once `prepare-database` has run, which leaves the administrator's password
  nowhere; a broken version is replaced by the previous one; going back
  across a migration, and without the registry; each monitoring check
  failing on its own fault.
- **Not proved until there is a server:** that the journal holds nothing
  older than 30 days (a setting in `start-up.sh`: 29 days, because the
  journal deletes a day's file at the first daily change of file after the
  file's first line has passed the limit); `start-up.sh` as a whole; what a
  real managed database lets its administrator grant; the deploy and
  monitoring workflows; certificates from a public authority, and what
  Caddy writes while it obtains them.

After changing `Caddyfile`, format it the way Caddy does, or the image test
fails:

```sh
docker run --rm --volume "$PWD/deploy:/work" --workdir /work caddy:2.11.9-alpine caddy fmt --overwrite Caddyfile
```
