# The API image (design decision 7). Build it from the repository root:
#
#   docker build --file deploy/api.Dockerfile --tag app-api .
#
# The image keeps the workspace layout. The shared packages (@app/contract,
# @app/i18n) export their TypeScript sources, and Node runs TypeScript only
# from files that are not under node_modules. In a pnpm workspace those
# packages are links from node_modules to packages/, which Node follows, so
# keeping the layout is what makes `node src/main.ts` work. Bundling the
# service or copying it out with `pnpm deploy` would both break that.
#
# Start-up and one-off commands, all from the working directory:
#
#   node src/main.ts                  the service (the default command)
#   node src/migrate.ts               applies migrations; needs only DATABASE_URL
#   node src/operator.ts <command>    an operator command
#
# The base image is pinned by digest, and its Node version is the one in
# .node-version; scripts/image-pinning.test.mjs fails if either stops being
# true. To raise it, change the tag and the digest in both stages together.

# --- Stage 1: install the production dependencies ---------------------------
FROM node:22.23.5-trixie-slim@sha256:f0960f8dc047f358e3fb428f36ccba21732194fa5f0cac849f401e63e62fb9e6 AS workspace

# pnpm at the version package.json names ("packageManager"), fetched by the
# Corepack that ships with Node. CI=1 keeps pnpm from asking questions.
ENV CI=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm

WORKDIR /workspace

# Manifests first, so that the installed dependencies are rebuilt only when a
# manifest or the lockfile changes, not when a source file does.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/contract/package.json packages/contract/
COPY packages/i18n/package.json packages/i18n/

# Exactly what the lockfile records, for the API and the workspace packages it
# depends on, without anything from devDependencies: no typescript, vitest or
# drizzle-kit.
RUN pnpm install --frozen-lockfile --prod --filter "@app/api..."

# What `node src/main.ts`, `src/migrate.ts` and `src/operator.ts` read when
# they run: the API's sources and migrations, and the sources of the two
# shared packages.
COPY apps/api/src apps/api/src
COPY apps/api/drizzle apps/api/drizzle
COPY packages/contract/src packages/contract/src
COPY packages/i18n/src packages/i18n/src

# Only pnpm reads these, and pnpm is not in the final image.
RUN rm package.json pnpm-lock.yaml pnpm-workspace.yaml

# --- Stage 2: the image that runs --------------------------------------------
FROM node:22.23.5-trixie-slim@sha256:f0960f8dc047f358e3fb428f36ccba21732194fa5f0cac849f401e63e62fb9e6

# The base image carries npm, Corepack and Yarn. Nothing here installs
# anything when it runs, so they are removed: a process in this image has no
# package manager to call. (The operating system's own, apt and dpkg, stay:
# the record of installed system packages is what a vulnerability scanner
# reads.)
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg

# Owned by root and not writable by the user the service runs as, so the
# service cannot change its own code.
COPY --from=workspace /workspace /workspace

WORKDIR /workspace/apps/api

# Listen on every address of the container, so that the web server's container
# can reach the service. This is also a guard: the development email sender,
# which prints sign-in codes instead of sending them, is refused on any
# address other than this machine alone, so it can never start in this image.
ENV HOST=0.0.0.0
EXPOSE 3001

# The unprivileged user the base image provides.
USER node

# The exec form: Node is the container's first process and receives SIGTERM
# itself, which is what starts the service's orderly stop.
CMD ["node", "src/main.ts"]
