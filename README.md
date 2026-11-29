# Veo

A website and its companion mobile app. "Veo" is a codename.

This repository holds the foundation: an API, a member app for Android, iOS
and the web, a public site, and the packages they share. It is a tested
skeleton. There are no member features yet and nothing is deployed.

## What is here

| Path                  | What it is                                                               |
| --------------------- | ------------------------------------------------------------------------ |
| `apps/api`            | The API: Hono on Node, with Postgres. The only path to data.             |
| `apps/member`         | The member app: one Expo (React Native) codebase for Android, iOS, web.  |
| `apps/site`           | The public site: Next.js, statically rendered.                           |
| `packages/contract`   | The API contract: schemas, error codes, the published OpenAPI document.  |
| `packages/api-client` | The typed API client the member app and the site use.                    |
| `packages/i18n`       | Message catalogues. All wording shown to people, and the product's name. |
| `scripts/`            | The `dev` command, the dependency licence check and the secret scan.     |
| `openspec/`           | Specs of how the product behaves, and planned changes.                   |
| `.claude/`            | Project instructions for Claude Code and nine specialist personas.       |

Everything is TypeScript, in one [pnpm](https://pnpm.io) workspace. Each
application and package has its own README with the details.

## Getting started

You need:

- Node 22.20 or later. CI uses the version in `.node-version`.
- pnpm, at the version in the `packageManager` field of `package.json`.
- A Postgres 16 server on this machine.
- Go, to build two tools that are not published to npm.

Set up once, from the repository root:

```sh
pnpm install

# The local databases: one for running the API, one for the tests. The
# password is a placeholder for a database that only listens on this machine.
sudo -u postgres psql -c "CREATE ROLE app LOGIN PASSWORD 'local-dev-only'"
sudo -u postgres createdb --owner app app_dev
sudo -u postgres createdb --owner app app_test

# Local configuration. The .env files are ignored by git.
cp apps/api/.env.example apps/api/.env
cp apps/member/.env.example apps/member/.env
pnpm --filter @app/api migrate

# Tools the checks need.
pnpm --filter @app/api contract:install-tool                 # oasdiff, for the contract check
pnpm secrets:install-tool                                    # gitleaks, for the secret scan
pnpm --filter @app/member exec playwright install chromium   # the browser for the tests
```

Then start everything:

```sh
pnpm dev
```

| Application    | Address                         |
| -------------- | ------------------------------- |
| API            | http://127.0.0.1:3001/v1/health |
| Member web app | http://localhost:8081           |
| Public site    | http://localhost:3100           |

Ctrl+C stops all three. The command refuses to start if a `.env` file is
missing or one of the ports is taken. Running the member app on an Android
phone or emulator is described in `apps/member/README.md`.

## Checks

| Command                                      | What it does                                                                                    |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm lint`                                  | ESLint and the Prettier check. `pnpm format` rewrites files.                                    |
| `pnpm typecheck`                             | Type-checks every workspace.                                                                    |
| `pnpm test`                                  | Tool, package and member component tests, API tests against Postgres, the site's browser tests. |
| `pnpm --filter @app/member test:e2e`         | Member web browser tests: every state of the shell, accessibility, keyboard, large text.        |
| `pnpm --filter @app/member test:integration` | The member web app in a browser against the real API and Postgres.                              |
| `pnpm --filter @app/site budget`             | The public site's performance budget.                                                           |
| `pnpm --filter @app/api contract:check`      | Fails on a change to the API contract that would break an installed app.                        |
| `pnpm check:licences`                        | Fails on a dependency whose licence is not allowed.                                             |
| `pnpm check:secrets`                         | Scans every commit and the current files for credentials.                                       |

`.github/workflows/ci.yml` runs all of them on every pull request, and also
compiles the Android debug package. `.github/workflows/pages.yml` publishes a
preview of the public site to GitHub Pages when `main` changes; see
`apps/site/README.md`. `pnpm --filter @app/member measure:web`
measures the member web app against the web performance budget; it reports
and never fails a build.

### Dependency licences

Permissive licences are allowed (MIT, BSD, Apache-2.0, ISC and equivalents);
GPL and AGPL always fail. Anything else fails until a decision about that
package is recorded, with its reason, in `scripts/licence-policy.mjs`. Every
recorded exception is pending confirmation by a qualified lawyer.

### Secrets

Secrets, keys and credentials never go in the repository: configuration comes
from environment variables, and each application commits an `.env.example`
with placeholders. `pnpm check:secrets` uses
[gitleaks](https://github.com/gitleaks/gitleaks) and can be run before
committing, since it also reads files that are not committed yet.

## How this repository works

Work is spec-driven with [OpenSpec](https://github.com/Fission-AI/OpenSpec)
and built with [Claude Code](https://claude.com/claude-code).

- `CLAUDE.md` holds the project instructions Claude reads in every session.
- `.claude/agents/` holds nine specialist personas: developer, architect, CTO,
  CEO, security engineer, privacy specialist, performance engineer, legal
  counsel and compliance officer. `CLAUDE.md` says when each is consulted.
- `openspec/specs/` describes how the product behaves today.
- `openspec/changes/` holds planned changes, each with a proposal, spec
  deltas, a design and tasks.
- `openspec/config.yaml` holds the project rules applied to every change.
- `.agents/skills/` holds the OpenSpec skills, linked into `.claude/skills/`.

To propose a change, install the OpenSpec CLI:

```sh
npm install -g @fission-ai/openspec
```

Then, in Claude Code, describe what you want to build:

```
/openspec-propose <what you want to build>
```

Review the plan it writes under `openspec/changes/`, then build it with
`/openspec-apply-change` and finish with `/openspec-archive-change`.
`openspec validate --all --strict` checks the specs and changes.

The legal counsel and compliance officer personas spot issues for the team to
consider. They are not a substitute for a qualified lawyer or auditor.
