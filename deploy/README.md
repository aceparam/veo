# deploy

How the product is put on a server and kept there: two container images, the
web server's configuration, the container arrangement, the scripts the server
runs, the checks that watch it from outside, and the tools that build and test
all of them. The decisions behind each part are in
`openspec/changes/deploy-invite-only-pilot/design.md` (decisions 1 to 4 and 6
to 11).

Nothing here names a domain, an address or the name the product runs under.
The domain, that name and the contact details are settings, given when the
images are built.

Two documents here are written for the person who runs the service, not for
somebody changing this code:

- [`PROVISIONING.md`](PROVISIONING.md): what the founder does by hand, once,
  in order: the database, the server, the domain's records, GitHub, the first
  deploy, monitoring.
- [`RUNBOOK.md`](RUNBOOK.md): everything after that: deploying and going
  back, invitations and accounts, finding a request's log lines, restoring
  the database, replacing each secret, rebuilding the server, the regular
  looks, and the rules for members' data, their requests and a suspected
  breach.

**Nothing here has run on a real server yet, and nothing is deployed.** The
images, the arrangement, the server's scripts and the monitoring checks are
built and tested on a developer's machine and in CI, under `.localhost` names
with certificates Caddy signs itself. [What has never run for
real](#what-has-never-run-for-real) lists the rest. Neither document has been
followed by anybody.

## What is here

| Path                                | What it is                                                                                                                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api.Dockerfile`                    | The API image: Node, the API's sources and migrations, the two shared packages it needs, its production dependencies. Runs as the user `node`.                                   |
| `web.Dockerfile`                    | The web image: Caddy, `Caddyfile`, the static exports of the member web app and the public site, and the API's settings, all made inside the build.                              |
| `Caddyfile`                         | The web server's configuration: three names, `/v1` to the API, the two exports, headers, caching, compression, and what is never logged.                                         |
| `compose.yaml`                      | The containers the server runs, and all that production uses: the web server, the API, and three one-off containers the scripts run.                                             |
| `compose.ci.yaml`                   | Laid over it for the checks and for a run on your own machine: a database, a stand-in for the email service, images from a registry on this machine.                             |
| `compose.no-journal.yaml`           | Laid over both on a machine with no system journal.                                                                                                                              |
| `settings.example.env`              | The deployment's settings that are not secret, with example values.                                                                                                              |
| `PROVISIONING.md`                   | The founder's checklist for setting everything up, once.                                                                                                                         |
| `RUNBOOK.md`                        | The founder's book for running it afterwards.                                                                                                                                    |
| `server/`                           | The scripts on the server. See [The server](#the-server).                                                                                                                        |
| `monitor/check.mjs`                 | The seven checks the monitoring workflow runs from outside every 15 minutes. See [Monitoring](#monitoring).                                                                      |
| `tools/settings.mjs`                | Reads and checks the settings, and derives from them what the two exports are built with and everything the API is told that is not a secret.                                    |
| `tools/export-member.mjs`           | Builds the member web export from the settings, under the configured name, and checks it. Runs inside the web image build.                                                       |
| `tools/export-site.mjs`             | Builds the public site's export under the configured name, as a preview (nothing indexable), and checks it. Runs inside the web image build.                                     |
| `tools/content-security-policy.mjs` | Makes the member app's content security policy from its export, and stops the build on an inline script it does not expect.                                                      |
| `tools/check-export.mjs`            | The checks the two export steps share: no development address, no `robots.txt`, every page marked not indexable, the configured name shown and the catalogue's own not.          |
| `test/images.test.mjs`              | Tests of the two images as built, with real containers. `test/stub-api.mjs` stands in for the API in most of them.                                                               |
| `test/arrangement.test.mjs`         | Tests of the arrangement and the server's scripts: what is published, the journal, the operator's tools, the caller's address, preparing the database, deploying and going back. |
| `test/monitor.test.mjs`             | Tests that each monitoring check passes when all is well and fails when what it watches is broken.                                                                               |
| `test/arrangement.mjs`              | The arrangement from the command line: `up`, `describe`, `down` and a few more. `test/lib/arrangement.mjs` is what all of the above share.                                       |
| `test/as-root.mjs`                  | Runs test files as root, which the server's scripts need; puts `sudo` in front when it is not root already.                                                                      |
| `test/lib/certificates.mjs`         | Makes an authority and a certificate for one run, wherever a check gives the API a database or an email service whose certificate it must verify.                                |
| `test/stub-email.mjs`               | The stand-in for the email delivery service. `test/ci/` holds the rules of the checks' database, and how its two users are made.                                                 |

The root `.dockerignore` belongs to both image builds. It lets nothing into a
build unless the file or directory is named there.

Tests that need no container are with the other tool tests, in `scripts/`,
and run with `pnpm test`: `caddyfile.test.mjs`, `content-security-policy.test.mjs`,
`deploy-settings.test.mjs`, `image-pinning.test.mjs`,
`deploy-arrangement.test.mjs` and `product-name.test.mjs`. The third also
reads the two workflows and `PROVISIONING.md`, and fails when they stop
agreeing with each other or with the scripts. The last searches every file
of the repository for the product's name written outside the message
catalogue, and for a value given to `PRODUCT_NAME` that is not a made-up
one.

## The settings

One file holds every setting that is not a secret. Copy the example and set
the values; `deploy/settings.env` is ignored by git, and the real domain,
name and addresses are never committed:

```sh
cp deploy/settings.example.env deploy/settings.env
```

| Setting                           | What it is                                                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `DOMAIN`                          | The bare domain. The member app and the API are at `app.DOMAIN`, the public site at `DOMAIN`, and `www.DOMAIN` redirects to `DOMAIN`. |
| `PRODUCT_NAME`                    | The name the product runs under: on every page and screen, as the sender of its email and in the emails' text. See below.             |
| `RESPONSIBLE_PERSON_NAME`         | The full legal name of the person who runs the service: the sign-up screen says it, and the terms and the privacy notice will.        |
| `RESPONSIBLE_PERSON_CITY`         | The city in India where that person is based, for the same two documents. Neither of the two is told to the API. See below.           |
| `CONTACT_EMAIL`                   | The address people write to. The member app shows it and every email ends with it.                                                    |
| `CONTACT_REPLY_DAYS`              | Working days within which a reply can be expected, 1 to 99.                                                                           |
| `HSTS_MAX_AGE`                    | Seconds a browser is told to use HTTPS only. Default 86400, one day; raise it once the first deployment is confirmed.                 |
| `MINIMUM_VERSION_ANDROID`, `_IOS` | The oldest app versions the API serves. Default `0.1.0`; no mobile build has been released.                                           |

**The versions of the documents are not settings** (task 6.1 of
`add-terms-and-privacy-notice`). The terms, the privacy notice and the age
declaration each have a version held with their text, in
`packages/i18n/src/documents/versions.ts`. `tools/settings.mjs` takes the
three from there, in the same build that renders the two pages from that
text, and tells the API them with the pages' addresses,
`https://DOMAIN/terms` and `https://DOMAIN/privacy`. So the API that runs
beside a web image records agreement to exactly the text that image's site
shows, and nobody types a version. Two checks hold it so:

- A value given all the same under the API's names
  (`DOCUMENT_TERMS_VERSION`, `DOCUMENT_PRIVACY_NOTICE_VERSION`,
  `DOCUMENT_AGE_DECLARATION_VERSION`: a copied settings file or a build
  argument) is compared with the version of the text, and one that differs
  stops the build, naming the setting and the version of the text, before
  any image exists. The deploy workflow no longer reads GitHub variables of
  these names, so one left in `pilot-settings` does nothing: delete it.
- `tools/export-site.mjs` refuses a site export whose `terms.html` and
  `privacy.html` do not say, in two `<meta>` elements (`document-id`,
  `document-version`), that they are those documents at the versions the
  API is told; and one whose privacy notice does not name the company of
  the email sender the API is told to use (`EMAIL_SENDER=resend`, whose
  company is in the facts the notice is written from).

A deployment always serves its documents. While a version is a draft, the
gate is on invitations instead (`invite:create` makes one only for the
founder; see `apps/api/README.md`).

Everything else follows from these, in `tools/settings.mjs`, so that the
member app, the API and the web server cannot be told different things:

```sh
node deploy/tools/settings.mjs build-args deploy/settings.env   # for `docker build`, one argument to a line
node deploy/tools/settings.mjs api-env deploy/settings.env      # everything the API is told that is not a secret
```

Without a file, both read the settings from the environment, which is how a
workflow passes them from its secrets.

`api-env` prints the API's whole configuration except its secrets:
`CORS_ALLOWED_ORIGINS` (the member app's origin alone), `MEMBER_APP_ORIGIN`,
`MEMBER_APP_URL`, `PRODUCT_NAME`, `CONTACT_EMAIL`, `CONTACT_REPLY_DAYS`,
`TRUSTED_PROXY_HEADER=X-Caller-Address`, `EMAIL_SENDER=resend`, `EMAIL_FROM`
(`signin@DOMAIN`), the two minimum versions and the five `DOCUMENT_` values
(the three versions of the text and the two pages' addresses). **The web image build writes this into the web
image**, at `/etc/deployment/api-settings.env`, and the deploy script reads
it out of the web image it is about to start, checks every line, and gives
the lines it checked to the API's container. So nobody types the API's
settings on the server, and the API that runs beside a web image is told
exactly what the member app inside that image was built with. The API's
secrets (`DATABASE_URL`, `SIGN_IN_CODE_KEY`, `RESEND_API_KEY`) are not
settings and exist on the server only.

### The name the product runs under

The message catalogue's `product.name` entry is a codename. A deployment
runs under another name, which is **written nowhere in this repository**: not
in the catalogue, a workflow, a test, a comment or a commit message. It is
the setting `PRODUCT_NAME`, and one image build decides it for all three
places a person meets it:

| Place                        | How the name gets there                                                                                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The public site's pages      | `tools/export-site.mjs` gives the build `PRODUCT_NAME`; `apps/site/src/wording.ts` creates the lookup with it while the pages are rendered.                                        |
| The member web app's screens | `tools/export-member.mjs` gives the build `PRODUCT_NAME`; `apps/member/app.config.ts` puts it into the configuration Expo compiles into the app, and `src/i18n.ts` reads it there. |
| The emails: sender, and text | `settings.mjs api-env` writes `PRODUCT_NAME` into the settings the web image carries; the deploy script hands them to the API, which words its emails and its "from" line with it. |

In each place the mechanism is the one `packages/i18n` documents: the lookup
is created with a product name, and the catalogue's entry is the default.
Nothing replaces text after the fact. No `EXPO_PUBLIC_` variable was added.

### The person who runs the service

The terms and the privacy notice name the person responsible for the
service and the city in India where that person is based, and the member
app's sign-up screen says the name. Both are settings of the build,
`RESPONSIBLE_PERSON_NAME` and `RESPONSIBLE_PERSON_CITY`, **written nowhere in
this repository**, and they travel as the product's name does, with one
difference: the API is not told either, because no email says them. So
neither is in the settings the web image carries for the API, in the
server's list of setting names, or on the server at all.

| Place                               | How the name gets there                                                                                                                                                                 |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The member web app's sign-up screen | `tools/export-member.mjs` gives the build `RESPONSIBLE_PERSON_NAME`; `apps/member/app.config.ts` puts it into the configuration Expo compiles into the app, and `src/i18n.ts` reads it. |
| The terms and the privacy notice    | `tools/export-site.mjs` gives the build both settings; the pages will render the documents with them (`@app/i18n/documents`). The pages are not built yet.                              |

A build of the web image refuses, naming the setting and never its value: a
missing name or city, and one that is not letters, full stops, apostrophes
and hyphens in words joined by single spaces, of at most 100 characters
(the rule is in `packages/i18n/src/responsible-person.ts`, which the code
that renders the documents and the sign-up screen applies too). It also
refuses a member export that does not hold the name it was given. A build
that was given neither setting (a developer's machine, the tests, the Pages
preview) shows the placeholders `[full name]` and `[city]`, which no
deployment can show. The images CI tests are built with the made-up values
`Asha Example Person` and `Example City`.

The member export is also refused if it holds a sentence of the terms or of
the privacy notice: the member app links to the two documents and does not
carry their text (`requireNoDocumentWording` in `tools/check-export.mjs`).

**What a build of the web image refuses**, naming the setting and never its
value, because the deploy workflow's log is public:

- no `PRODUCT_NAME`;
- the name in the message catalogue, in any letter case, alone or as one of
  the words;
- anything but unaccented letters and digits, in words joined by single
  spaces or single hyphens, or more than 30 characters (the rule is in
  `packages/i18n/src/product-name.ts`, and the API and the server's deploy
  script hold a name to the same one);
- an export whose pages turn out to show the catalogue's name, or not to
  show the configured one. That happens when a build step keeps what an
  earlier build compiled, which is why `export-member.mjs` gives the bundler
  an empty store of its own and removes it afterwards.

**The API refuses to start** with the real email sender when it has no
`PRODUCT_NAME` or the catalogue's name, so a deployment cannot send email
under the codename. **Everywhere else nothing changed:** a developer's
machine, the tests, CI's ordinary jobs, the GitHub Pages preview and the
Android debug build are given no name and show the catalogue's. The images
CI builds for the arrangement are given the made-up name `Pilot Name`, and
the arrangement and one-origin tests look for it on a page of the site, on a
screen of the member app and in an email, and for the catalogue's name in
none of them.

**What still carries the codename in a deployment:** the member app's
script files hold the whole message catalogue, its `product.name` entry
included, as data that no screen shows. Somebody who reads the served
scripts can find it. The rule kept here is the other direction: this
repository and its public logs never say the name a deployment runs under.

**An Android or iOS build** made today shows the catalogue's name, as its
label and on its screens: nothing gives a native build the setting, and no
check refuses one without it. Before a native build is distributed,
`PRODUCT_NAME` has to be in the environment of that build (the same
`app.config.ts` then carries it, which nobody has tried on a device), and
that build needs a check of its own.

**To add a setting of this kind** (the terms and privacy notice will bring
the responsible person's name and city): name it in `SETTING_NAMES` in
`tools/settings.mjs`, check it in `readSettings` without ever repeating its
value, and add it to `wordingBuildVariables` (what both exports are given)
and `imageBuildArguments`; if the API says it too, to `apiVariables` and to
`API_SETTING_NAMES` in `server/lib.sh`, which must reach the server with
`pilot-update-files` before the deploy that carries it. The tool tests then
fail until the rest follows: a line in `settings.example.env`, an `ARG` in
`web.Dockerfile`, the `build` job of `deploy.yml` (from `secrets` if it must
not appear in a log, by name), and the step of `PROVISIONING.md` that has
the founder enter it. A value that may hold a space needs a rule of its own
in `server/deploy.sh`, as the name has.

## Where the real values live: two environments on GitHub

The repository is public, so the real domain, the name the product runs
under, the contact address and the server's address are written nowhere in
it. They are held by two environments
of the repository, which `PROVISIONING.md` (section G) has the founder create:

| Environment      | Holds                                                                                                                                                                                                                                     | Used by                                                             | Rules                                                                                            |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `pilot-settings` | Secrets `DOMAIN`, `PRODUCT_NAME`, `RESPONSIBLE_PERSON_NAME`, `RESPONSIBLE_PERSON_CITY`, `CONTACT_EMAIL`, `SERVER_ADDRESS`. Variables `CONTACT_REPLY_DAYS`, `HSTS_MAX_AGE` and, optionally, the two minimum versions. No document version. | The `build` job of `deploy.yml`, and `monitor.yml`.                 | Only the branch `main`. No reviewer: neither job can wait for a person.                          |
| `production`     | Secrets `DEPLOY_SSH_KEY`, `SERVER_HOST_KEY`, `SERVER_ADDRESS`, and nothing else.                                                                                                                                                          | The `deploy` job of `deploy.yml`, and nothing else in any workflow. | Only the branch `main`. The founder as the only required reviewer. No bypass for administrators. |

The job that builds, which checks out the repository and runs its code, is
never inside the environment that holds the deploy key. No secret of the
running service is in GitHub at all. `scripts/deploy-arrangement.test.mjs`
fails if a job names the wrong environment or reads a secret that is not its
own, and if anything but the `build` job reads `PRODUCT_NAME`,
`RESPONSIBLE_PERSON_NAME` or `RESPONSIBLE_PERSON_CITY`: each is a secret
there only so that GitHub blanks it in the public logs. The repository variable `MONITORING` switches the monitoring workflow
on; `FOUNDER_LOGIN`, optional, names who its issue is assigned to when that
is not the repository's owner.

## Building the images

From the repository root. Both builds use the root as their context.

```sh
docker build --provenance=false --file deploy/api.Dockerfile --tag app-api .

# One build argument to a line, read a line at a time (bash): a name of two
# words holds a space.
mapfile -t settings < <(node deploy/tools/settings.mjs build-args deploy/settings.env)
docker build --provenance=false --file deploy/web.Dockerfile --tag app-web "${settings[@]}" .

# An image to test on this machine, with made-up settings and a .localhost
# domain: its site shows the terms and the privacy notice as drafts.
docker build --provenance=false --file deploy/web.Dockerfile --tag app-web:local \
  --build-arg WEB_IMAGE_PURPOSE=checks "${settings[@]}" .
```

- **What the web image is for: a deployment, or checks.** The build argument
  `WEB_IMAGE_PURPOSE` (`tools/image-purpose.mjs`) is not a setting: the
  settings file cannot hold it and the deploy workflow never passes it, so
  an image built there is a **deployment's**, the default. Its site shows
  the terms and the privacy notice with the real details of the person
  responsible, and the build **stops**, naming why and never a value, while
  one of those details is missing or not accepted, or `CONTACT_REPLY_DAYS`
  could be longer than the 30 days for a full answer to a complaint (more
  than 21 working days). Then, as the founder decided on 2026-12-01: while
  **any** version of the terms, the privacy notice or the age declaration
  is a draft, both documents are shown **as drafts**, with the draft
  statement and no version in force, and a fact still to confirm does not
  stop the build (a draft marks each sentence that rests on one); invitations
  are held back instead (`invite:create` makes one only for the founder, see
  `apps/api/README.md`). One draft beside an approved version shows both as
  drafts: the two documents point to each other and sign-up records all
  three versions together. When **no** version is a draft, both are
  **published**, with their versions, and the build also stops while a fact
  the documents use is still to confirm. Today every version is a draft, so
  a deployment's image shows drafts with the real details. CI and a
  developer build theirs with `WEB_IMAGE_PURPOSE=checks`, which shows both
  documents as drafts, with made-up details, a statement saying so and no
  version, and which is refused for any domain
  but `localhost` or a name under `.localhost`. `pnpm test:exports` builds
  real exports both ways, under names with an apostrophe and with a letter
  outside ASCII.
- **No provenance record.** Every image build here and in the workflows
  passes `--provenance=false`, so no attestation, which would record the
  build's arguments, goes with an image to the registry.

- **The API image is the same for every deployment.** It holds no setting but
  `HOST=0.0.0.0`, which is also why the development email sender can never
  start in it.
- **The web image is built for one domain and one name.** The API address,
  the contact details and the name the product runs under are compiled into
  the member app and the site, and `DOMAIN` and `HSTS_MAX_AGE` are fixed in
  the image, so it needs no setting where it runs. The image CI tests is
  built for `localhost` under the made-up name `Pilot Name`, for checks; the
  one that is deployed is built from the same file with the real settings,
  as a deployment's.
- The base images are pinned by digest and the Node version is the one in
  `.node-version`; `scripts/image-pinning.test.mjs` fails otherwise.

**Raising a base image**, which the runbook has the founder ask for every
month: change its tag and digest in every place that names it, and the note
about it in `scripts/licence-policy.mjs` if what it contains changed.

| Image    | Named in                                                                                                                                                        |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node     | `api.Dockerfile` (two `FROM` lines), `web.Dockerfile` (one `FROM` line), and `.node-version`, which must name the same version.                                 |
| Caddy    | `web.Dockerfile` (one `FROM` line), and the `caddy fmt` command at the end of this file.                                                                        |
| Postgres | For the checks only: `compose.ci.yaml`, `test/images.test.mjs`, and the `services` of two jobs in `.github/workflows/ci.yml`. Production's database is managed. |
| Registry | For the checks only: `test/lib/arrangement.mjs`.                                                                                                                |

A pull request with green checks is the proof that the new bases work: the
`images` job builds both images on them and the `arrangement` job runs the
whole arrangement.

**Where images are built.** CI builds both on every push and pull request (the
`images` job), tests them, hands them to the two jobs that run them and throws
them away; that proves the definitions on a clean machine. Images that are
deployed are built and published by the deploy workflow, described next.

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

## How a deploy flows

`.github/workflows/deploy.yml` is started by hand, on `main`, from the
Actions page. Nothing else starts it. It has three jobs:

1. **`gate`**, with no secret. It stops unless the run is for the head of
   `main` and `ci.yml` succeeded for exactly that commit.
2. **`build`**, in `pilot-settings`. It builds the two images from that
   commit with the real settings and publishes them to the account's
   container registry as `pilot-api` and `pilot-web`, which are the names
   `compose.yaml` pulls (the job fails if the two disagree). The packages
   must stay private: the web image holds the domain and the name. What names an image
   from here on is the digest the registry gave it.
3. **`deploy`**, in `production`, so it waits for the founder's approval:
   one approval per deploy, after the images exist and before the server is
   touched. The job checks out nothing and runs no action. It checks once
   more that `main` is still at the commit of the run (an old run started
   again, or one left waiting while `main` moved, stops with
   `deploy: failed (not-the-head-of-main)`), then logs in to the server as
   the user `deploy` with the deploy key, recognising the server by its
   pinned host key, and asks for the two digests.

On the server, whatever that login asks for, `server/deploy-gate` runs
instead. It accepts exactly two digests and hands them to `server/deploy.sh`
as root:

1. Refuses to go on if a secret or the database's authority is missing, or
   the file of the stored database address is not exactly what `set-secret`
   writes (`settings`).
2. Pulls the two images, unless both are on the disk already (`pull`).
3. Reads the API's settings out of the new web image, and refuses one that
   hands the API a name the server does not know, or a line that is not
   plain `NAME=value` (`settings`). The API is given the lines that passed,
   written out again, never the file the image printed.
4. Runs the migrations in a one-off container that is given the database
   address and nothing else (`migration`). Until here nothing that is
   running has been touched.
5. Starts the two containers and waits up to two minutes for the API to say
   it is ready. Docker Compose does the waiting, and its word is not taken
   on trust: the script then looks at each container itself, and counts it
   as not ready unless it is running the new image and the API's health
   check says healthy. If it is not ready, it starts the previous pair again
   (`not-ready-…`).
6. Notes the current and the previous pair of digests, and removes the
   images of every older version.

It ignores a dropped connection, so a deploy that has begun is finished
whatever happens to the login that asked for it. It prints one line and
nothing else, `deploy: ok` or `deploy: failed (<kind>)`, because the workflow
shows it in a public log; the workflow passes on only a line of exactly that
form, and says `deploy: failed (no-answer)` for anything else. The detail
stays in `/var/lib/pilot/deploy.log` on the server. The kinds are listed at
the top of `server/deploy.sh`, and with what to do about each in section 3.4
of the runbook.

**A deploy changes the two images and nothing else.** `compose.yaml` and the
scripts in `server/` reach the server with `pilot-update-files`, which must
be run before the deploy that needs them; see the next section but one.

**Sessions live in the database,** so a deploy signs nobody out, and going
back is deploying the previous pair (`pilot-redeploy previous`), which needs
neither the registry nor a sign-in to it.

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

This is for looking at the images one at a time, on a developer's machine.
**Never on the server:** there, whatever a container prints goes to the
journal for 180 days unless the arrangement says otherwise, so a command run
by hand would store the invitation link it printed. On the server everything
goes through the `pilot-` commands. To run the whole thing the way the server
does, use the arrangement below.

## The arrangement

`compose.yaml` is what the server runs, and all it runs:

- **`web`** publishes ports 80 and 443, over IPv4 and TCP. Its certificates
  are in a volume that outlives the container.
- **`api`** publishes nothing. Only `web` reaches it, by its name on the
  containers' own network. It is given 30 seconds to stop, which is longer
  than an email may take, so one that is being sent when a deploy starts is
  still handed over.
- Both write to the **system journal** (`journalctl -t pilot-api`,
  `-t pilot-web`), which keeps the lines for up to 180 days whatever happens
  to the containers. With Docker's own log files they would be deleted at
  every deploy.
- **`operator`, `migrate` and `settings`** are never started by `up`. The
  scripts run each once and remove it, and Docker stores nothing they print.
  They are given the database address and not the other two secrets.
- **`notifier`** is not started by `up` either. It runs one command,
  `members:notify`, which sends every member an email (and, for a breach,
  every former member whose closed-account record is kept) through the
  API's own sender, so it is given the API's three files, the sending credential
  among them (and the signing key, which shares its file and which it does
  not read). What it prints holds counts and no address, and is the record
  of each run: it goes to the system journal (`journalctl -t
pilot-notices`). `pilot-operator` starts it only after it has shown the
  email with a dry run in `operator` and the word `SEND` was typed.
- Images are named by digest only (`pilot-api@${API_DIGEST}`); the scripts
  set the digest. Every container has a read-only file system, no special
  permission and no way to gain one, and may not leave a copy of its memory
  behind when it crashes.

Where the API's configuration comes from is at the top of `compose.yaml`:
the settings out of the web image, and two files only root can read.

To run it on your own machine, with both images built for `localhost` under
the name `Pilot Name` (the top of `test/images.test.mjs` gives the commands):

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
`--http-port` and `--https-port` choose other ports of this machine than 80
and 443, and `--name` keeps two arrangements apart.

**The database is as a managed one is left by its host's control panel.** It
accepts encrypted connections only. An administrator, `doadmin`, owns the
database and is not a superuser: it may create users and databases, and no
more. The service's user, `app`, was merely created and may create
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
put on the PATH as `pilot-<name>`. All of it runs as root. `RUNBOOK.md` is
where each is explained to the person who types it.

| Script             | On the server            | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------ | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `start-up.sh`      | given as "user data"     | Sets a new server up, once. First of all: key-only login for two users, no root, no history of what is typed. Then updates, Docker and psql, IPv6 off, swap, no crash dumps, the journal's 180 days, automatic security updates, these files. **Has never run.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `deploy.sh`        | `pilot-deploy`           | Deploys two images by digest: pull (unless both are on the disk), migrate, start, wait until ready; goes back to the previous pair by itself if the new one is not. Prints one line.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `redeploy`         | `pilot-redeploy`         | `previous` goes back to the version before; `current` starts the running one again, which is how a replaced secret takes effect. Neither needs the registry.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `stop`             | `pilot-stop`             | `api` stops the API's container; `all` stops the web server's too. Finds them by the arrangement they belong to, takes the lock a deploy takes, reads no secret, prints one line. What it stopped stays stopped until `pilot-redeploy current`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `operator`         | `pilot-operator`         | Runs an operator command. It asks for the address, the invitation code or (with `--label`) an invitation's label, none of which is ever typed after the command, and asks again before deleting an account. While the documents are drafts, `invite:create` asks for `FOUNDER` on a terminal of the command's own, and each invitation made then leaves one line in the journal (`-t pilot-invitations`: the event, the count, and whether the word or `--founder-only` said so; never a code, a link or a label), after the wrapper has asked the command `invite:create --gate`. `members:notify` shows the email, asks for `SEND`, then sends from `notifier`. `members:count` prints numbers only. The profile commands (`profile:hide --reason R`, `profile:show`, `profile:remove --reason R`, `profile:delete`) ask for the account's email address or the profile's address, then for a word (`HIDE`, `SHOW`, `REMOVE`, `DELETE`), print the email for the founder to send, and leave one line in the journal (`-t pilot-profiles`: the action and the reason, never an address or anything the profile says); `profiles:clear-agreements`, for the restore procedure, asks for `CLEAR` and leaves the count there. Runs nothing while the stored database address is not as `set-secret` writes it. |
| `set-secret`       | `pilot-set-secret`       | Makes the signing key without showing it, and takes the database's connection string and the email credential at prompts that do not show them. Asks again when it refuses a value. Stores the connection string without anything that followed its `?`. Writes two files only root can read.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `prepare-database` | `pilot-prepare-database` | Once, before the first deploy: signs in as the database's administrator, whose password it asks for and keeps nowhere, and gives the service's user the two rights it needs to create its tables. Asks for nothing when they are there. Also prints three settings of the database's own log, for the founder to record.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `diagnose`         | `pilot-diagnose`         | Prints what somebody helping needs: versions, containers, readiness, disk, the space the system journal takes and the day of its oldest line, five counts from the API's log (four of a day, one of a week), recent log lines. Never a setting or a secret; the domain, the contact address and the product's name (as written, in small letters and in capitals) are blanked out. It is the only thing from the server that is ever shared.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `new-deploy-key`   | `pilot-new-deploy-key`   | Makes the key the deploy workflow logs in with, ties it to the deploy script alone, shows the private half once and removes it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `deploy-gate`      | what that key runs       | Accepts two digests and hands them to `deploy.sh`; refuses anything else.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `update-files`     | `pilot-update-files`     | Brings these files up to another commit, which must be on the main branch; lists what changes and asks before installing. A deploy changes the two images and nothing else, so a change to `compose.yaml` or to a script reaches the server this way.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `install.sh`       | run by the two above     | Copies `compose.yaml` and the scripts into place, and notes the commit they are from.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `lib.sh`           | read by the others       | That letters and bytes are read the same way whatever language the server is set to (`LC_ALL=C`), where things are on the server, the form of a digest, how a stored database address must end and the check that the file holding it is as `set-secret` writes it, and every setting a web image may hand the API.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

What is kept where on the server:

| Path                                 | Holds                                                                                                                    | Readable by |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ----------- |
| `/etc/pilot/api.env`                 | `SIGN_IN_CODE_KEY`, `RESEND_API_KEY`                                                                                     | root        |
| `/etc/pilot/database.env`            | `DATABASE_URL` and nothing else, always ending in `sslmode=verify-full` and the authority below                          | root        |
| `/etc/pilot/database-ca.crt`         | The database host's certificate authority. Not a secret. The API reads it again at every new connection to the database. | anyone      |
| `/var/lib/pilot/api-settings.env`    | The API's settings, copied out of the running web image at each deploy                                                   | root        |
| `/var/lib/pilot/current`, `previous` | The pair of digests that is running, and the one before                                                                  | root        |
| `/var/lib/pilot/deploy.log`          | What the last deploy did, in detail (`deploy.log.1`: the one before). The only place the detail is.                      | root        |
| `/var/lib/pilot/start-up-finished`   | The time `start-up.sh` finished                                                                                          | root        |
| `/opt/pilot/VERSION`                 | The commit the installed files are from                                                                                  | anyone      |
| `/root/.docker/config.json`          | The sign-in that lets the server fetch the private images (`docker login`)                                               | root        |

`/etc/pilot` and `/var/lib/pilot` are directories only root can enter, so
`sudo` is needed even to read a file in them that is not a secret.

**What a deploy refuses before it changes anything** (`settings`): a file of
the stored database address that is not exactly what `set-secret` writes;
and a web image whose settings for the API hold a name the server does not
know, or a value that is not plain text (for `PRODUCT_NAME`: words of
letters and digits joined by single spaces or single hyphens; for every
other setting, no space at all). Every line is held to that, the last one
too when no line end follows it (Docker Compose reads such a line like any
other); an empty line is refused, and so is the whole file when it holds a
NUL byte, which the script's shell would not see, or a carriage return. The
file the API's container is given is the checked lines written out again,
so it is what was checked and nothing else. The deploy log notes the name
of a setting the server does not know, and never a value. The first means one line, `DATABASE_URL='<address>?<the full check of
the database's certificate>'`, and nothing else: no second line or variable,
nothing else after the `?` (the driver lets `user`, `password`, `host` and
`port` there replace the ones in the address), no `#`, no NUL byte. `operator` and
`prepare-database` refuse the same file, by the same function in
`server/lib.sh`. The names it knows are in
`server/lib.sh` and are the ones `tools/settings.mjs` can produce; a tool
test fails when the two differ. **A change that adds a setting there, or
changes `compose.yaml` or a script, must reach the server with
`pilot-update-files` before the deploy that carries it.** These files run as
root, and the approval of a deploy shows no diff, so the runbook has the
founder ask for a security review of any change to `.github/`,
`deploy/server/`, `deploy/compose.yaml`, the two image definitions or
`deploy/Caddyfile` before approving a deploy or installing files.

**An email address or an invitation code is never on a command line.**
`operator` reads it at a prompt and gives it to the command on standard
input; `invite:create` refuses to print a link anywhere but on a terminal.
The tests search the shell's history, the list of running programs, the
journal and everything Docker stores for them.

**What no script does.** There is no command that lists accounts, ends every
member's sessions at once, produces a copy of one person's data, or revokes
an invitation whose code is no longer at hand. The runbook says so where each
would be wanted.

**The variables the scripts read for the checks** (`PILOT_ETC`,
`PILOT_STATE` and the like, at the top of `server/lib.sh`) point them at a
throwaway arrangement, and nothing on the server sets them. `sudo` takes none
over from its caller, and the sudo rules of `start-up.sh` refuse
`sudo NAME=value command` to both users (`NOSETENV` for `admin`). That keeps
one from being set by a pasted line; it is no wall against `admin`, who may
run any program as root.

## Monitoring

`.github/workflows/monitor.yml` runs `monitor/check.mjs` every 15 minutes,
once the repository variable `MONITORING` is `on`, with the domain and the
server's address from `pilot-settings`. Seven checks, each one line, `ok` or
`FAIL` with one of a fixed set of reasons:

| Check         | Passes when                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------- |
| `ready`       | The API says it is ready, which means it reaches its database.                                                  |
| `purge`       | The API's own purge last succeeded less than 26 hours ago.                                                      |
| `certificate` | Each of the three names presents a certificate the runner trusts, more than seven days from its end.            |
| `names`       | Each of the three names resolves to the server's address and nothing else, and has no IPv6 address.             |
| `ports`       | 22, 80 and 443 answer, and none of a list of ports that must be closed does.                                    |
| `redirect`    | Plain HTTP is answered with a redirect to HTTPS and nothing else.                                               |
| `headers`     | The protections the web server adds are on the member app's pages, on the API's answers and on the public site. |

When one fails, the workflow opens an issue assigned to the founder, or
updates the one that is open, and closes it when every check passes again.
What it prints is public, so no line holds the domain, the address or
anything the server sent. Scheduled runs can be late or dropped, and GitHub
switches a schedule off after 60 days without activity in a public
repository, so the promise is "normally within an hour". Section 11 of the
runbook says what each failure means and has the drill that proves an issue
reaches the founder.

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
  A profile's address, `/members/<id>`, is answered with the export's one
  page for that route, `members/[id].html`, for every id, whether or not the
  profile exists: the page holds no profile, no per-profile title and no
  preview tags, and the app fetches the profile with the member's session
  once it runs (decision 11 of `add-member-profiles`). `/members` and
  `/members/` are answered with `members/index.html`.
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
pnpm test:images        # the images as built, with real containers
pnpm test:arrangement   # the arrangement, the server's scripts and the monitoring checks, with real containers
pnpm --filter @app/member test:one-origin   # a person's journey in a browser, on one origin over HTTPS
```

`pnpm test` runs the first and not the other three, which need a container
daemon.

What each needs on the machine that runs it:

| Command                                     | Needs                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test:tools`                           | Node, and `git`. No container.                                                                                                                                                                                                                                                                                                               |
| `pnpm test:images`                          | A container daemon, on Linux. The two images. `openssl`.                                                                                                                                                                                                                                                                                     |
| `pnpm test:arrangement`                     | The same, and root (it puts `sudo` in front when it is not), `script` from util-linux, `git`, `visudo` and `cvtsudoers` (both come with `sudo`), and `psql` (the distribution's `postgresql-client`, as on the server). Port 5010 of this machine, for the registry. A system journal for three of its tests, which are skipped without one. |
| `pnpm --filter @app/member test:one-origin` | Everything `test:arrangement` needs, Playwright's Chromium, and ports 80 and 443 of this machine.                                                                                                                                                                                                                                            |

**The two images** are `app-api:ci` and `app-web:ci` unless `API_IMAGE` and
`WEB_IMAGE` name other tags:

```sh
API_IMAGE=app-api:local WEB_IMAGE=app-web:localhost pnpm test:arrangement
```

The web image is built for the domain `localhost`, with
`PRODUCT_NAME=Pilot Name` (two words, so the build argument is quoted),
`RESPONSIBLE_PERSON_NAME=Asha Example Person`,
`RESPONSIBLE_PERSON_CITY=Example City`, `CONTACT_EMAIL=help@example.com` and
`CONTACT_REPLY_DAYS=2`; the first lines of `test/images.test.mjs` give the
commands. The tests look for exactly those two names, and fail on an image
built under others. The image hands the API the document versions of the
checkout it was built from; `test:images` and `test:one-origin` fail on an
image built from another checkout whose versions differ.

**The system journal.** Five tests of `test:arrangement` are about the
journal: that the two long-running containers write to it, that a log line
outlives the API's container, that a run of `members:notify` leaves its
record there, for a breach with its former members, and that an invitation
made under the founder-only gate leaves its line. They run where
`/run/systemd/journal/socket` exists and `journalctl` works, and are
skipped with a message elsewhere (the founder-only and breach tests check
everything else first). With a journal `test:arrangement` runs 88 tests;
without one, 83 and five skipped.
`ARRANGEMENT_JOURNAL=off` skips them on purpose.
`ARRANGEMENT_REQUIRE_JOURNAL=1` makes them fail instead of being skipped
when no journal is found; CI sets it, so that a runner without a journal
cannot pass them over in silence. On a machine that has
systemd's programs but does not run it, a journal can be started by hand for
the length of a run:

```sh
sudo mkdir -p /run/systemd/journal /run/log/journal
sudo /lib/systemd/systemd-journald &
```

`test:images` reaches the containers at their own addresses, uses no port of
the machine, and removes everything it starts. `test:arrangement` and
`test:one-origin` each remove everything they made, the registry included. In
CI they are the `images`, `arrangement` and `arrangement-webkit` jobs; the
last two load the images the first one built.

What they prove:

- the API's port answers nowhere outside the containers' network;
- a log line outlives the API's container (where the machine has a journal);
- the caller's-address rule in both directions;
- operator commands leave no address or code in the history, the list of
  running programs, the journal or Docker's files;
- `set-secret`, `diagnose` and `stop`;
- that a web image cannot hand the API a setting past the check on a last
  line without a line end, or behind a NUL byte or a carriage return, and
  that the API is given exactly the lines that were checked;
- that a stored database address edited by hand stops a deploy, an operator
  command and `prepare-database` alike;
- that a service user who owns nothing cannot migrate, and can once
  `prepare-database` has run, which leaves the administrator's password
  nowhere;
- a broken version is replaced by the previous one; going back across a
  migration, and without the registry; a deploy is finished when the login
  that asked for it is lost;
- each monitoring check failing on its own fault;
- that the name the web image was built under is what a page of the site, a
  screen of the member app and an email say, sender and text, and that the
  name in the message catalogue is in none of them; and that `diagnose`
  blanks that name out.

## What has never run for real

Nothing below can be tried without the founder's accounts and a server. Each
is unproven until `PROVISIONING.md` has been followed.

- `server/start-up.sh` as a whole: it has been read and checked for syntax.
  No machine where it could be tried has systemd. A few of its lines are
  tried by themselves: the lines about the history and the sudo rules (in
  `test/arrangement.test.mjs`), and its two assertions, with stand-ins for
  the programs they ask (in `scripts/deploy-arrangement.test.mjs`). Whether
  the image the server is made from has an account numbered 1000, on which
  the script stops, is not known.
- The two workflows, `deploy.yml` and `monitor.yml`: the environments, the
  approval, the masking of secrets in logs, the schedule, the issue.
- The login of the deploy key: the SSH server's forced command and `sudo`
  for the user `deploy`. The tests cover `deploy-gate` and `deploy.sh` and
  not the login in front of them.
- The host's browser console logging in as `admin`, and its Recovery
  Console.
- Certificates from a public authority, and what Caddy writes while it
  obtains and renews them.
- The real email service: its answers, its dashboard, its do-not-send list.
- The managed database: what its administrator may grant, its certificate,
  restoring a backup into a new cluster, its own log.
- That the journal holds nothing older than 180 days, and nothing younger
  than about 178 days is gone. It is a setting in `start-up.sh`: 179 days,
  because the journal deletes a day's file at the first daily change of file
  after the file's first line has passed the limit. Two more settings there
  keep other limits from deleting lines sooner: 1000 files (the journal's
  own default of 100 would be 100 days) and 8 GB (about four times what an
  ordinary 180 days are estimated to take; the estimate is in the script). A
  flood of lines can still reach 8 GB and push the oldest lines out early,
  the API's, logins and `sudo`'s notes alike. The easiest flood is ordinary
  HTTPS requests: every request under `/v1` makes the API write a line and
  the web server limits nobody; strangers trying the SSH port, or a program
  logging in a loop, can do the same. The disk cannot fill, because of the
  limit. `pilot-diagnose` prints the journal's size and the day of its
  oldest line, and the runbook's weekly look reads them. The
  two limits were watched doing what the script says at a scale of seconds,
  with the same version of the journal on a developer's machine; nobody has
  watched them on a server.
- That GitHub blanks the product's name in the deploy workflow's log, and
  that nothing the build prints there holds it. The build was read for that
  on a developer's machine, where it prints the name nowhere.
- A native build under a name of its own (see "The name the product runs
  under").
- That real callers' network addresses reach the web server unchanged.
- Every procedure in `RUNBOOK.md` and every step of `PROVISIONING.md`.

After changing `Caddyfile`, format it the way Caddy does, or the image test
fails:

```sh
docker run --rm --volume "$PWD/deploy:/work" --workdir /work caddy:2.11.9-alpine caddy fmt --overwrite Caddyfile
```
