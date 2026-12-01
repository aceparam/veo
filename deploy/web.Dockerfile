# The web image (design decision 7): the web server, its configuration, and
# the static exports of the member web app and the public site. Build it from
# the repository root, with the deployment's settings as build arguments:
#
#   mapfile -t settings < <(node deploy/tools/settings.mjs build-args deploy/settings.env)
#   docker build --file deploy/web.Dockerfile --tag app-web "${settings[@]}" .
#
# The exports are built here, inside the image build, from the settings and
# from nothing on the machine that builds: the API address, the contact
# details and the name the product runs under are compiled into the member
# app from the same settings the API is given (deploy/tools/settings.mjs),
# together with the name of the person who runs the service, which the API is
# not given; and the public site is built under that name and as a preview,
# so that no page of it is indexable. An image is therefore built for one
# domain and one name. The image CI tests is built for a ".localhost" domain
# and made-up names from this same file, with WEB_IMAGE_PURPOSE=checks so
# that its site shows the terms and the privacy notice as drafts; the one
# that is deployed differs from it in those settings, and shows them with the
# real details: as drafts while a version is one, published otherwise.
#
# Both base images are pinned by digest, and the Node version is the one in
# .node-version; scripts/image-pinning.test.mjs fails if either stops being
# true.

# --- Stage 1: build both exports ----------------------------------------------
FROM node:22.23.5-trixie-slim@sha256:f0960f8dc047f358e3fb428f36ccba21732194fa5f0cac849f401e63e62fb9e6 AS exports

# pnpm at the version package.json names, as in deploy/api.Dockerfile. Neither
# build tool reports usage to its maker.
ENV CI=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0 EXPO_NO_TELEMETRY=1 NEXT_TELEMETRY_DISABLED=1
RUN corepack enable pnpm

WORKDIR /workspace

# Manifests first, so that the installed dependencies are rebuilt only when a
# manifest or the lockfile changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/member/package.json apps/member/
COPY apps/site/package.json apps/site/
COPY packages/api-client/package.json packages/api-client/
COPY packages/contract/package.json packages/contract/
COPY packages/i18n/package.json packages/i18n/

# Exactly what the lockfile records, for the two applications and the
# workspace packages they depend on. Building needs their development
# dependencies too (the site's build type-checks it); none of this stage
# reaches the final image.
RUN pnpm install --frozen-lockfile --filter "@app/member..." --filter "@app/site..."

COPY tsconfig.base.json ./
COPY packages packages
COPY apps/member apps/member
COPY apps/site apps/site
COPY deploy/tools deploy/tools

# The settings. The first six are required: export-member.mjs stops the
# build, naming the one at fault and never its value, when one is missing or
# unusable. PRODUCT_NAME is the name the product runs under: a build without
# one, or with the message catalogue's own name, which is a codename, stops
# here, and so does one whose pages turn out not to show it.
# RESPONSIBLE_PERSON_NAME and RESPONSIBLE_PERSON_CITY are the full legal name
# of the person who runs the service and the city in India where they are
# based: a build without either stops here too, because the sign-up screen
# and the two documents would show a placeholder in their place.
ARG DOMAIN
ARG PRODUCT_NAME
ARG RESPONSIBLE_PERSON_NAME
ARG RESPONSIBLE_PERSON_CITY
ARG CONTACT_EMAIL
ARG CONTACT_REPLY_DAYS

# What the image is for (deploy/tools/image-purpose.mjs). Not a setting: the
# deploy workflow never passes it, so a deployment's image is always built
# with this default: its site shows the terms and the privacy notice with the
# real details, as drafts while any version is a draft and published once
# none is, and the build stops while they cannot be shown so. Only CI and a
# developer's machine pass "checks", which shows them as drafts with made-up
# details and is refused for a domain other than a .localhost one.
ARG WEB_IMAGE_PURPOSE=deployment

RUN node deploy/tools/export-member.mjs /exports/member
RUN node deploy/tools/export-site.mjs /exports/site

# The content security policy, with the hash of the member export's one
# inline script. Stops the build if a page holds any other inline script.
RUN node deploy/tools/content-security-policy.mjs /exports/member /exports/member-content-security-policy.caddy

# Everything the API is told that is not a secret, made from the same
# settings as the member app above, so that the API which runs beside this
# image cannot be told anything else (design decision 2). The server gives
# this file to the API's container; see deploy/compose.yaml. It holds no
# secret. The two minimum versions are optional settings: see
# deploy/settings.example.env. The three document versions are not settings:
# the API is told those of the text in this checkout, which the site export
# above was checked to show. They are declared only so that one given all the
# same reaches the settings tool, which stops the build if it differs.
ARG MINIMUM_VERSION_ANDROID
ARG MINIMUM_VERSION_IOS
ARG DOCUMENT_TERMS_VERSION
ARG DOCUMENT_PRIVACY_NOTICE_VERSION
ARG DOCUMENT_AGE_DECLARATION_VERSION
RUN node deploy/tools/settings.mjs api-env > /exports/api-settings.env

# --- Stage 2: the image that runs -----------------------------------------------
# The official Caddy image as it is published: no plugin is built in.
FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0

COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=exports /exports/member-content-security-policy.caddy /etc/caddy/member-content-security-policy.caddy
COPY --from=exports /exports/member /srv/member
COPY --from=exports /exports/site /srv/site
# Not served: nothing under /etc is. Read by the server when it deploys.
COPY --from=exports /exports/api-settings.env /etc/deployment/api-settings.env

# The names this image answers on are the ones its member app was built to
# call, so they are fixed here and need no setting where the image runs.
ARG DOMAIN
ARG HSTS_MAX_AGE=86400
ENV DOMAIN=${DOMAIN} HSTS_MAX_AGE=${HSTS_MAX_AGE}

# Stops the build if the configuration cannot be loaded. For a ".localhost"
# domain, loading it creates Caddy's own certificate authority, key included.
# That must not be left in the image, where every copy would share it, so the
# check keeps its files in a directory that is removed in the same step.
RUN XDG_DATA_HOME=/tmp/validate XDG_CONFIG_HOME=/tmp/validate \
      caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile \
 && rm -rf /tmp/validate

# The web server runs as a user of its own, not as root. It can still listen
# on ports 80 and 443: inside a container Docker opens the low ports to every
# user. (Tested with every capability dropped, no new privileges and a
# read-only file system.) The files it serves and its configuration belong to
# root, so it cannot change them.
#
# Certificates and their keys are kept in /data, which must be a volume that
# outlives the container, so that a deploy does not ask for new certificates.
# The directory belongs to the user before it is declared a volume, and a new
# volume takes its ownership from it.
RUN addgroup -S -g 1000 caddy \
 && adduser -S -D -H -u 1000 -G caddy caddy \
 && mkdir -p /data /config \
 && chown caddy:caddy /data /config
VOLUME /data
USER caddy

# The base image's command stays as it is:
#   caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
