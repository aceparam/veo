# Veo

Veo is a product delivered as a website and a companion mobile app. The two
surfaces are one product: a feature is not done until it is specified, built
and checked on every surface it applies to.

## Current state

The technology stack is chosen and the foundation is built: a TypeScript
monorepo (pnpm workspace) with three applications and three shared packages,
from the archived OpenSpec change `establish-product-foundation`. On top of it,
the change `add-invite-only-sign-in` adds invitations, sign-up and sign-in by
a code sent by email, sessions, the account screen and account deletion. That
change stays open until a person has checked it on real phones, which needs
the product deployed. There are no other member features. Nothing is deployed
except a non-indexable preview of the public site on GitHub Pages.

| Path | What it is |
|---|---|
| `apps/api` | The API: Hono on Node, Postgres 16 through Drizzle. The only path to data. Routes live under `/v1` and change additively only, because installed app versions stay in use for months. |
| `apps/member` | The member app: one Expo (React Native) codebase for Android, iOS and web. The shell (start-up, cannot-connect, update-required) and the sign-in screens: invitation, sign-up, sign-in, code entry, account, delete account. |
| `apps/site` | The public site: Next.js, statically rendered. A landing page and a not-found page. |
| `packages/contract` | zod schemas, error codes and the published OpenAPI baseline, shared by server and clients. |
| `packages/api-client` | The typed API client both surfaces use. |
| `packages/i18n` | Message catalogues, English first. All wording shown to people comes from here. |

Each of these has a README with its rules and layout; read it before changing
that code. `openspec/specs/` holds the current behaviour, and the archived
change's `design.md` (under `openspec/changes/archive/`) records the
decisions and, under `## Review`, what was left open.

- Personal data is stored: email address, the agreements given at sign-up,
  sessions, account events, a closed-account record kept 180 days after
  deletion, and day-long counters that limit abuse. The specs
  (`member-sign-in`, `member-account`) say what each is for and when it is
  removed; a change that stores anything new says the same in its spec.
- Sign-in is our own code, not a bought service. Read `apps/api/README.md`
  and the change's `design.md` before touching it: answers must not reveal
  whether an address is a member, secrets are stored only as hashes, and
  codes, session secrets and email addresses never reach a log line.
- The API can only send email through a development sender that prints to
  its own output and refuses to start on an address other machines can
  reach. A real email service comes with the deployment change.
- The founder works alone, with Claude, and has no registered company yet.
  The running-cost budget is about USD 50 a month. The first release is an
  invite-only pilot on the web for a handful of people the founder knows,
  targeted for mid-December 2026: email sign-in, no phone OTP, no public app
  store listing.
- Members will mostly open the web app on a phone. Every web screen must
  render properly at phone width, and is tested there.
- India is the confirmed first market. The kinds of personal data handled and
  the monetization model are still undecided. The privacy, legal and
  compliance personas depend on those answers, so ask the user rather than
  guessing when a question turns on them.
- Decided by the user, for the later change that builds verification of
  former employment: the team checks a document first and deletes it once the
  decision is made; confirmation by a cohort's admin and vouching by verified
  members come later. A badge says how the person was checked, never a bare
  "Verified".
- The member web app is known to be heavier than the web performance budget.
  The user chose to keep one codebase for Android, iOS and web for now; the
  measurement and the reasons are in the archived change's `design.md`.
- "Veo" is a codename with a known trademark conflict. Its display name is
  written once, in the `product.name` entry of `packages/i18n`; never write it
  anywhere else in code. Internal packages use the neutral scope `@app/*`.
- Every dependency and tool is pinned to an exact version.
- Nobody has run the app on an Android or iOS device yet, and iOS has never
  been built; the only Android build is the debug package a CI job compiles.
  Say so when reporting work on mobile: on-device checks need a person.

Owed before the product goes beyond the invite-only pilot, carried forward by
the user's decision so that they are not lost:

- Before any Android or iOS release, on a real Android phone and a real
  iPhone: every screen at the largest system text size; TalkBack and
  VoiceOver announcing each screen change and control; cold-start time on a
  low-cost Android phone on mobile data.
- A qualified lawyer's confirmation of the dependency licence exceptions in
  `scripts/licence-policy.mjs`, of the product name, and of the open
  questions listed in each change's `design.md`.
- A human security specialist's review of the sign-in code.

## How work happens: OpenSpec

This repo is spec-driven. `openspec/specs/` describes how the product behaves
today, and `openspec/changes/<name>/` holds one planned change (proposal, spec
deltas, design, tasks). Archiving a finished change merges its deltas into the
specs.

Anything that adds or alters product behavior goes through a change:

1. `/openspec-explore` to think an idea through (optional).
2. `/openspec-propose` to write the proposal, spec deltas, design and tasks.
3. Persona review of the plan (see below), then the user approves it.
4. `/openspec-apply-change` to implement the tasks.
5. `/openspec-archive-change` once it is built and checked.

Typo fixes, formatting, refactors with no behavior change, and routine
dependency bumps do not need a change.

The skills call the `openspec` CLI, which needs Node 22.20 or later. If it is
not on the PATH, install it with `npm install -g @fission-ai/openspec`. Useful
commands: `openspec list`, `openspec status --change "<name>"`,
`openspec show "<name>"`, `openspec validate --all --strict`.

Every requirement in a spec says which surface it applies to (web, mobile, or
both). Where behavior legitimately differs between surfaces, the spec says how.

## Personas

Nine subagents live in `.claude/agents/`. Each brings one professional
perspective. They exist because a single pass tends to optimize for shipping
and miss what a specialist would catch. Delegate to them with the Agent tool
and brief them fully: they start with no knowledge of the conversation, so name
the change, the files to read, and the specific question.

| Persona | Bring it in when |
|---|---|
| `ceo` | Deciding whether something is worth building, what to cut, what comes first, how it serves users and the business. |
| `cto` | Choosing technology, build versus buy, sequencing, cost, operational risk, technical debt trade-offs. |
| `architect` | Designing a change: system boundaries, data model, API contracts, what web and mobile share. |
| `developer` | Implementing tasks from an approved change. The only persona that edits application code. |
| `security-engineer` | Authentication, sessions, payments, file uploads, secrets, new endpoints, new dependencies, anything reachable by an attacker. |
| `privacy-specialist` | Collecting, storing, sharing or deleting personal data; analytics and tracking; third-party SDKs; app store privacy declarations. |
| `performance-engineer` | Critical user paths, page load, app start-up, lists and media, bundle size, API latency, database queries. |
| `legal-counsel` | Terms and policies, licences of dependencies and assets, user-generated content, marketing claims, app store rules, contracts with vendors. |
| `compliance-officer` | Obligations from regulation or standards: data protection law, accessibility, payments, children's data, retention, audit evidence. |

Typical sequence for a change: `ceo` and `cto` on the proposal; `architect` on
the design; whichever of security, privacy, performance, legal and compliance
the change touches; `developer` to build; security and performance again on the
finished diff when the change is in their territory. Run independent reviews in
parallel. Skip personas a change plainly does not touch: a copy tweak does not
need nine reviews.

Record what the personas said in the change's `design.md` under a `## Review`
heading: who reviewed, what they raised, and what was decided about each point.
An unresolved blocker stays visible there until the user resolves it.

The personas advise and the user decides. When two personas disagree, present
both positions and the trade-off to the user instead of picking a winner
silently.

The `legal-counsel` and `compliance-officer` personas spot issues and explain
them. They are not a substitute for a qualified lawyer or auditor, and their
output is not legal advice. Anything they mark as needing professional review
should reach a human professional before launch.

## Conventions

- Secrets, keys and credentials never go in the repository. Use environment
  configuration and commit an example file with placeholder values.
- Collect the least personal data a feature needs, and say in the spec what is
  collected and why.
- Accessibility is part of done on both surfaces, not a later pass.
- Report what was actually verified. If a test was not run or a check was
  skipped, say so.

## Commands

Run everything from the repository root. Node 22.20 or later (CI uses the
version in `.node-version`), pnpm (the version in `package.json`), a local
Postgres 16, and Go for two tools that are not on npm.

Set up once:

```sh
pnpm install
sudo -u postgres psql -c "CREATE ROLE app LOGIN PASSWORD 'local-dev-only'"
sudo -u postgres createdb --owner app app_dev
sudo -u postgres createdb --owner app app_test
cp apps/api/.env.example apps/api/.env
cp apps/member/.env.example apps/member/.env
pnpm --filter @app/api migrate
pnpm --filter @app/api contract:install-tool                 # oasdiff, built with Go
pnpm secrets:install-tool                                    # gitleaks, built with Go
pnpm --filter @app/member exec playwright install chromium   # browser for the tests
```

Run and check:

| Command | What it does |
|---|---|
| `pnpm dev` | Starts the API (3001), the member web app (8081) and the site (3100) together. Ctrl+C stops all three. |
| `pnpm lint` | ESLint and the Prettier check. `pnpm format` rewrites files. |
| `pnpm typecheck` | Type-checks every workspace. |
| `pnpm test` | Tool tests, package tests, member component tests, API tests against Postgres, and the site's browser tests. |
| `pnpm --filter @app/member test:e2e` | Member web browser tests with the API stubbed, at desktop and phone size: every screen and journey, accessibility, keyboard, large text. CI also runs them in WebKit at iPhone size, which this machine cannot. |
| `pnpm --filter @app/member test:integration` | Member web in a browser against the real API and Postgres: the whole sign-up, sign-in and delete-account journey, at desktop and phone size. Uses the test database. |
| `pnpm --filter @app/site budget` | The site's performance budget. Fails when a limit is exceeded. |
| `pnpm --filter @app/api contract:check` | Fails on a breaking change to the API contract. CI adds `--baseline-ref origin/main`. |
| `pnpm check:licences` | Fails on a dependency licence the policy in `scripts/licence-policy.mjs` does not allow. |
| `pnpm check:secrets` | Scans the history and the current files for credentials. |
| `pnpm --filter @app/member measure:web` | Measures the member web export against the web budget. Reports only. |
| `openspec validate --all --strict` | Validates the specs and changes. |
| `pnpm --filter @app/api invite:create --count 1` | Creates an invitation and prints its link and code. `invite:revoke`, `account:suspend`, `account:restore`, `account:end-sessions` and `data:purge` are run the same way; `apps/api/README.md` describes each. |

To work on one workspace, filter: `pnpm --filter @app/api test`,
`pnpm --filter @app/site dev`. After changing the contract, run
`pnpm --filter @app/contract openapi:generate` and commit the result.
`.github/workflows/ci.yml` runs all of the above except `dev` and
`measure:web`, plus an Android debug build. Nothing is deployed except a
preview of the public site: `.github/workflows/pages.yml` publishes it to
GitHub Pages when `main` changes (`pnpm --filter @app/site test:preview`
builds and tests the same thing locally). It is a preview, kept out of search
engines, and not production hosting.
