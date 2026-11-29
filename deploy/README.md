# deploy

How the product is put on a server: two container images, the web server's
configuration, and the tools that build and test them. The decisions behind
each part are in `openspec/changes/deploy-invite-only-pilot/design.md`
(decisions 2, 3, 4, 6 and 7).

Nothing here names a host, a domain or an address. The domain and the contact
details are settings, given when the images are built.

**Nothing here has run on a real server yet.** The images are built and tested
on a developer's machine and in CI, under `.localhost` names with certificates
Caddy signs itself. The container arrangement, the server scripts, the deploy
workflow and the runbook are later tasks of the same change and are not in
this directory yet.

## What is here

| Path                                | What it is                                                                                                                                     |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `api.Dockerfile`                    | The API image: Node, the API's sources and migrations, the two shared packages it needs, its production dependencies. Runs as the user `node`. |
| `web.Dockerfile`                    | The web image: Caddy, `Caddyfile`, and the static exports of the member web app and the public site, built inside the image build.             |
| `Caddyfile`                         | The web server's configuration: three names, `/v1` to the API, the two exports, headers, caching, compression, and what is never logged.       |
| `settings.example.env`              | The deployment's settings that are not secret, with example values.                                                                            |
| `tools/settings.mjs`                | Reads and checks the settings, and derives from them what the member app is built with and what the API must be told.                          |
| `tools/export-member.mjs`           | Builds the member web export from the settings and checks it. Runs inside the web image build.                                                 |
| `tools/export-site.mjs`             | Builds the public site's export as a preview (nothing indexable) and checks it. Runs inside the web image build.                               |
| `tools/content-security-policy.mjs` | Makes the member app's content security policy from its export, and stops the build on an inline script it does not expect.                    |
| `tools/check-export.mjs`            | The checks the two export steps share: no development address, no `robots.txt`, every page marked not indexable.                               |
| `test/images.test.mjs`              | Tests of the two images as built, with real containers. `test/stub-api.mjs` stands in for the API in most of them.                             |

The root `.dockerignore` belongs to both image builds. It lets nothing into a
build unless the file or directory is named there.

Tests that need no container are with the other tool tests, in `scripts/`,
and run with `pnpm test`: `caddyfile.test.mjs`, `content-security-policy.test.mjs`,
`deploy-settings.test.mjs` and `image-pinning.test.mjs`.

## The settings

One file holds every setting that is not a secret. Copy the example and set
the values; `deploy/settings.env` is ignored by git, and the real domain and
addresses are never committed:

```sh
cp deploy/settings.example.env deploy/settings.env
```

| Setting              | What it is                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `DOMAIN`             | The bare domain. The member app and the API are at `app.DOMAIN`, the public site at `DOMAIN`, and `www.DOMAIN` redirects to `DOMAIN`. |
| `CONTACT_EMAIL`      | The address people write to. The member app shows it and every email ends with it.                                                    |
| `CONTACT_REPLY_DAYS` | Working days within which a reply can be expected, 1 to 99.                                                                           |
| `HSTS_MAX_AGE`       | Seconds a browser is told to use HTTPS only. Default 86400, one day; raise it once the first deployment is confirmed.                 |

Everything else follows from these, in `tools/settings.mjs`, so that the
member app, the API and the web server cannot be told different things:

```sh
node deploy/tools/settings.mjs build-args deploy/settings.env   # for `docker build`
node deploy/tools/settings.mjs api-env deploy/settings.env      # what the API must be told
```

Without a file, both read the settings from the environment, which is how a
workflow passes them from its secrets.

`api-env` prints `CORS_ALLOWED_ORIGINS`, `MEMBER_APP_ORIGIN`, `MEMBER_APP_URL`,
`CONTACT_EMAIL`, `CONTACT_REPLY_DAYS` and `TRUSTED_PROXY_HEADER`. The API's
secrets (`DATABASE_URL`, `SIGN_IN_CODE_KEY`, `RESEND_API_KEY`) are not
settings and exist on the server only. Its remaining configuration
(`EMAIL_SENDER`, `EMAIL_FROM`, the minimum versions, the document versions)
belongs to the container arrangement, which is not written yet.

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
`images` job), tests them and throws them away; that proves the definitions on
a clean machine. Images that are deployed will be built and published by the
deploy workflow, for a commit on `main` whose checks passed. That workflow is
not written yet.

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
service's credential; see `apps/api/README.md` for every variable. The
operator commands run as one-off containers and read an address or an
invitation code from standard input:

```sh
docker run --rm --network pilot \
  --env DATABASE_URL=... --env MEMBER_APP_URL=https://app.localhost \
  app-api node src/operator.ts invite:create --count 1

docker run --rm --interactive --tty --network pilot --env DATABASE_URL=... \
  app-api node src/operator.ts account:suspend
```

This is for looking at the images. The arrangement a server runs (the API's
logs to the journal, the stop period, the operator wrapper) is a later task.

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
- **Nothing about a caller is logged.** There is no access log, and the
  loggers that would write a request down when something fails are excluded:
  see the comment in `Caddyfile`. The cost is that Caddy records nothing at
  all about a failed request; the API's own log and the container's state are
  where to look.
- **Certificates** are kept in `/data`, which must be a volume that outlives
  the container. The image holds none.
- **No search engines.** `X-Robots-Tag: noindex, nofollow` on every answer,
  and no `robots.txt`.

## Testing

```sh
pnpm test:tools      # with the other tool tests: the Caddyfile's rules, the policy step, the settings, image pinning
pnpm test:images     # the images as built; needs a container daemon and both images
```

`pnpm test:images` expects the images `app-api:ci` and `app-web:ci`, the web
image built with `DOMAIN=localhost`, `CONTACT_EMAIL=help@example.com` and
`CONTACT_REPLY_DAYS=2`; the first lines of `test/images.test.mjs` give the
commands. `API_IMAGE` and `WEB_IMAGE` name other tags. It reaches the
containers at their own addresses, uses no port of the machine, and removes
everything it starts. It runs on Linux.

After changing `Caddyfile`, format it the way Caddy does, or the image test
fails:

```sh
docker run --rm --volume "$PWD/deploy:/work" --workdir /work caddy:2.11.9-alpine caddy fmt --overwrite Caddyfile
```
