# Design

## Context

The repository holds only project instructions, persona definitions and the
OpenSpec scaffold. See `proposal.md` for motivation.

Constraints that shape the design:

- India is the confirmed first market: mostly Android, mid-range phones,
  variable mobile networks, members aged roughly 40 to 65.
- The team is assumed to be one to three engineers working with AI coding
  agents. This is unconfirmed and is the main reason for choosing one UI
  codebase.
- This change can use no cloud accounts. Everything must run locally and in
  CI. The build environment has Node 22, pnpm, Docker and Postgres 16, but no
  Android SDK, no emulator and no macOS.
- Package versions observed on npm on 2026-11-28: Expo 58.1.0, Next.js 16.4.6,
  Hono 4.13.23, Drizzle ORM 0.45.4.

## Goals / Non-Goals

**Goals:**

- One command installs, and one command starts the API, member app (web) and
  public site locally.
- The compatibility rules for installed mobile apps exist from the first
  build and are enforced by tests and CI.
- Accessibility and performance budgets are checked automatically from day
  one, so later changes inherit them.
- The decision to share one UI codebase between web and mobile is tested with
  a measurement, not assumed.

**Non-Goals:**

- Any feature that needs sign-in or stores personal data.
- Deployment, cloud provisioning, app store listings.
- Verifying the iOS build. That needs macOS and an Apple account, and is done
  when the iOS release is prepared.
- Realtime connections, a cache, a search engine, background jobs, payments.
  The personas agreed these are deliberately left out of the first phase.

## Decisions

### 1. Repository layout: pnpm workspace monorepo

```
apps/api       API service (Hono on Node)
apps/member    Member app (Expo: Android, iOS, web)
apps/site      Public site (Next.js)
packages/contract     zod schemas, error codes, generated OpenAPI document
packages/api-client   typed client built on the contract
packages/i18n         message catalogues (English first)
```

One language across server and clients lets types and validation be shared
and lets an agent check its own work with a single typecheck. A task runner
such as Turborepo is left out until build times call for it; pnpm's own
filtering is enough for six packages.

Internal packages use the neutral scope `@app/*`. The product's display name
lives in one place, the message catalogue, so replacing the codename "Veo"
later is a one-line change. No store identifier is registered in this change.

Alternative considered: separate repositories per application. Rejected
because the contract package must change in step with both clients.

### 2. Member app: one Expo codebase for Android, iOS and web

The member experience is built once with Expo and Expo Router and exported to
all three surfaces.

Alternative considered: a Next.js member site plus a separate Expo mobile app
(the architect's first preference). It gives lighter, more standard web pages,
but every screen is built twice. The architect said they would choose the
single codebase for a very small team, and the CTO recommended it outright.

This is the one decision with a known risk, so it carries a gate. See
decision 10.

Alternatives rejected by the personas: Flutter (two languages, nothing shared
with the server, and Flutter web is too heavy for public pages), native per
platform (three codebases), and a web-only start (weak iOS push, and this
audience expects a Play Store app).

### 3. Public site: Next.js, statically rendered

Public pages must be readable without scripts, indexable and very light, which
is what static rendering in Next.js gives. The site will later host legal
documents, editorial content and the moderation console. The console is not in
this change, since it needs sign-in.

The site and the member web app are separate deployments on separate origins.
The member app instructs search engines not to index it at all; the site marks
pages as public explicitly and everything else is not indexable by default.

### 4. API: a modular monolith that is the only path to data

`apps/api` is one Hono service. Code is organised as `src/modules/<name>`,
with a module allowed to reach another only through its exported functions,
never its tables. Only this service holds database credentials.

Where logic lives:

- Server: every rule, including the client version gate.
- Shared packages: request and response schemas, error codes, the API client,
  wording. Shared validation in a client is for a better experience only; the
  server validates again.
- Clients: rendering, navigation, local cache.

Alternative considered: clients querying a backend-as-a-service directly with
row-level security. Rejected by the architect, CTO and security engineer for
the same reasons: the database schema would become the public contract and
break installed apps on any change, and most of this product's rules are not
simple row ownership. Managed Postgres, sign-in and storage will still be
bought (Supabase in Mumbai is the intended provider), but behind this API.

### 5. Contract and compatibility with installed apps

The contract is defined once as zod schemas in `packages/contract`. The API
uses them to validate and to generate an OpenAPI document, which is committed
to the repository as the published baseline.

- All routes live under `/v1`. Changes are additive only.
- CI regenerates the OpenAPI document and compares it with the baseline on
  the main branch. Removals, renames and type changes fail the build. The
  intended tool is `oasdiff`; it has not been tried in this environment, and
  the task allows an equivalent if it does not fit.
- Clients parse responses leniently: unknown fields and unknown flag names are
  ignored. The server parses requests strictly.
- Identifiers and cursors are typed as plain strings in the contract.
- Clients send `X-Client-Platform` (`android`, `ios`, `web`) and
  `X-Client-Version` (semantic version). Middleware rejects missing values
  with 400 and outdated mobile versions with 426. Health routes skip the
  middleware entirely; `/v1/config` requires identification but is exempt
  from the version rejection, so an outdated app can still learn what the
  minimum is.
- The identification and version rules run before route lookup. A request
  to a path that is not a route is therefore answered 400 when it carries no
  identification, 426 when it comes from an outdated app, and 404 only for an
  identified client on a supported version. This was settled during
  implementation: an old app calling a route that has since been retired
  should be told to update, not shown a not-found error.
- Minimum versions and feature flags come from server environment
  configuration for now. Moving them to the database later does not change
  the contract.

Error codes are a closed list exported from `packages/contract`, so clients
switch on codes and never on message text.

### 6. Database: Postgres with Drizzle migrations

Postgres is the system of record. Connections, groups and discovery are
relational, and every persona who addressed it chose Postgres.

Drizzle ORM and drizzle-kit provide typed queries and SQL migrations.
Alternatives considered: Prisma (heavier runtime, less direct SQL) and Kysely
(good, but migrations are more manual). This choice is easy to change while
there are no tables.

This change adds the connection, the migration command and the readiness
check, and no tables. Migrations will follow an expand-then-contract policy
once tables exist: add the new shape, move clients over, remove the old shape
only after no supported app version uses it.

Local development and CI use a plain Postgres 16. Tests run against a real
database, not a mock.

### 7. Logging without personal data

Each request gets a generated identifier, returned in `X-Request-Id` and
written to a structured log line with route, status and duration. IP addresses
and device identifiers are not logged. Indian rules will later require
retaining access logs; that arrives with sign-in, in a separate store, with
its own privacy review.

### 8. Accessibility built into the shell

- Text sizes use scalable units and never disable font scaling. Layouts are
  tested at the largest system text size on mobile and at 200 percent on web.
- Shared button and text components carry accessibility roles and labels, so
  later screens get them by default.
- Colours are defined as tokens with contrast checked in tests.
- Automated checks: axe through Playwright on the site and the member web
  export; React Native Testing Library queries by role and label for the
  member app.

Automated checks do not prove screen-reader usability. A manual pass with
TalkBack on an Android device is a task for a person with a device.

### 9. Tests and CI

| Area | Tooling |
|---|---|
| API and packages | Vitest, against a real Postgres |
| Member app components and screens | Jest with the Expo preset, React Native Testing Library |
| Site and member web export | Playwright with axe |
| Site performance budget | Lighthouse CI, mobile profile |

GitHub Actions runs on every pull request: install, lint, typecheck, unit and
integration tests, the contract compatibility check, Playwright and
accessibility checks, the site performance budget, a dependency licence check
and a secret scan. A separate job builds the Android debug package to prove
the app compiles, and reports its size.

The licence check allows MIT, BSD, Apache-2.0, ISC and similar permissive
licences and fails on GPL or AGPL, as legal counsel advised.

Every dependency is pinned to an exact version. Expo shipped three SDK
releases in 2026, and unpinned versions would make builds unrepeatable.

### 10. Measuring the member web build

The CTO flagged that Expo's web output may be too heavy for a low-cost phone
on slow 4G, and the performance engineer set the budget: 170 KB of compressed
script on first load, largest content within 2.5 seconds, blocking time within
200 ms, under the standard mobile test profile.

This change exports the member web build, measures it against that budget, and
records the numbers in the Review section below. The budget is enforced on the
public site by its spec. For the member web app it is a measurement that
informs a decision:

- Within budget: the single codebase stands.
- Over budget: this change still completes, and the result goes to the user
  with both positions. A follow-up change would move the member web experience
  to Next.js while keeping Expo for Android and iOS.

A lab measurement in a throttled desktop browser is not a real phone. A check
on a physical Android phone in the INR 10,000 to 12,000 range is a task for a
person with such a device.

### 11. Configuration and secrets

All configuration comes from environment variables, validated at start-up with
a schema so that a missing value fails fast with a clear message. Each app
commits an `.env.example` with placeholders. No secret is committed. Nothing
in the member app or site bundles is treated as secret.

### 12. A preview of the public site on GitHub Pages

Added at the founder's request once the skeleton was built, so the site can be
looked at in a browser. It is a preview, not the production hosting decision,
which still belongs to the deployment change.

- The site is built as plain files (a static export) and served under the
  path prefix GitHub Pages gives a repository. The prefix is read from the
  Pages settings at build time, so a custom domain later needs no code change.
- The build is marked as a preview, which closes every page to search
  engines, including the landing page. The wording is placeholder copy under
  a codename with a known trademark conflict, and should not be indexed.
- GitHub lets only the default branch deploy to Pages, so the workflow runs
  on `main` and can be started by hand. Switching Pages on is a repository
  setting that only an administrator can change.
- The preview is tested as it is served: the workflow, and CI on every pull
  request, build the export and check it in a browser from a plain file
  server under a prefix.

Trade-offs: a static host cannot send the `X-Robots-Tag` header, so the
instruction to search engines is only the tag in each page. The preview is
public to anyone with the address, and GitHub as host sees visitors' IP
addresses; the site itself still sets no cookie and collects nothing. The
member web app is not published, because it needs the API, which is not
deployed.

## Risks / Trade-offs

- [Expo web output is too heavy for the target phones] → Measured in this
  change (decision 10), with a defined fallback.
- [Android and iOS builds cannot be run in the build environment] → CI builds
  the Android debug package; on-device checks are explicit manual tasks. iOS
  is unverified until an Apple account and macOS are available. This is
  stated in the tasks and must be stated again when the work is reported.
- [Expo and pnpm in a monorepo can need extra configuration] → Tried first, in
  task group 1, before anything depends on it. If it cannot be made to work,
  stop and report.
- [The contract check tool may not suit the generated document] → The
  requirement is the behaviour (breaking changes fail); the tool can be
  swapped.
- [Building a skeleton before demand is proven] → The CEO persona advised
  validating demand first, and the founder has no access to an exit cohort
  yet. The founder chose to start building. The skeleton is needed by every
  later path, including the waitlist page, so little of it is wasted if the
  product direction shifts.
- [The codename may have to change] → Legal counsel found a serious trademark
  conflict for "Veo". The name appears in one catalogue entry only.

## Migration Plan

Nothing is deployed, so there is nothing to migrate. Rollback is reverting the
commits. Deployment is a later change that needs the founder's accounts.

## Open Questions

- Which provider hosts the API in Mumbai. It must be always-on, not
  scale-to-zero. Decided in the deployment change.
- The final product name. Needs a lawyer's trademark clearance.
- Whether a task runner is worth adding. Revisit when builds feel slow.

## Review

The personas reviewed the direction during the exploration that preceded this
change. They have not yet read these written artifacts. Points below are the
ones that bear on this change.

| Persona | What it raised | Decision |
|---|---|---|
| ceo | Validate demand before building; build a narrower product launched cohort by cohort. | Narrower product accepted. The founder chose to start building now; see Risks. |
| cto | TypeScript everywhere, Expo for all three surfaces, small Next.js site, Supabase in Mumbai behind a thin Hono API; pin Expo versions; test on a low-cost Android phone from week one. | Adopted. Phone test is a manual task. |
| architect | Own API under `/v1` with additive-only changes, version header and 426, server-driven config, opaque identifiers, contract diff in CI, canonical data model later. Preferred a separate Next.js member site unless the team is very small. | API rules adopted in full. Member web follows the CTO's single codebase, gated by a measurement (decision 10). |
| security-engineer | Clients never query the database directly; deny by default; no secrets in bundles; secret scanning in CI. | Adopted. Sign-in, directory and anti-scam controls belong to later changes. |
| privacy-specialist | No public member content; nothing indexable when logged out; no third-party analytics or advertising identifiers at launch. | Adopted: member app is not indexable, site sets no cookies and loads no third-party scripts, logs carry no IP address. |
| performance-engineer | Budgets for web and mobile; database and API in the same Mumbai region; no scale-to-zero; no realtime in phase 1. | Site budget enforced; member web measured; hosting decided in the deployment change. |
| legal-counsel | "Veo" conflicts with existing trademarks; allow only permissive licences; add an open-source licences screen. | Codename isolated; licence check in CI. The licences screen is deferred to the first release change. |
| compliance-officer | Build to WCAG 2.2 AA on every surface; keep evidence such as accessibility results per release. | Adopted for the shell and the site; CI keeps the results. |

Unresolved, visible until settled:

- **Member web weight.** Measured on 2026-11-29 (task 6.1). Three of the four
  measurements are over budget. Decided by the user on 2026-11-29 (task 6.2):
  keep the single codebase and accept a slower member web app for now. The
  reasons: only three shell screens exist, members are expected mainly on the
  Android app, and moving the web experience to a separate site later costs
  about the same as doing it now. What is given up: someone who opens the
  member web app from a shared link on mobile data waits longer than the
  budget allows. Revisit when the low-cost phone check (task 9.3) is done, or
  if the web turns out to be where members arrive.

  | Measurement | Median of five runs | Range of the runs | Budget | Result |
  |---|---|---|---|---|
  | Compressed script on first load | 411.9 kB (411,908 bytes) | the same in every run | 170 kB | over, 2.4 times the budget |
  | Largest content visible | 3.86 s | 3.78 s to 3.94 s | 2.5 s | over |
  | Blocking time | 730 ms | 653 ms to 797 ms | 200 ms | over |
  | Layout shift | 0 | 0 in every run | 0.1 | within |

  The first three budgets are the ones decision 10 sets for the member web
  app. Decision 10 sets no layout-shift budget; the 0.1 shown is the public
  site's limit.

  Method: `pnpm --filter @app/member measure:web`, which anyone can run again.
  It builds the production web export of the member app (Expo 58.1.0, static
  output), starts the real API against the local Postgres 16, serves the
  export gzip-compressed at the default compression level, and loads the home
  page five times with Lighthouse 13.6.0 (through Lighthouse CI 0.16.1) in
  headless Chromium 158. The settings are the ones the public site's budget
  check uses: Lighthouse's default mobile profile, which simulates a
  mid-range phone (4 times CPU slowdown) on slow 4G (150 ms round trip,
  1.6 Mbit/s). In every run the app fetched its configuration from the API
  and the home screen rendered; the home screen's sentence is the element
  timed as the largest content. The loading state built into the page is
  painted first, at about 0.6 s. Script size is the bytes transferred for the
  five scripts the home page requests. The command reports and never fails a
  build. A second run the same day, from a fresh clone, gave the same script
  size, 3.74 s and 649 ms, so the two timings move by about a tenth between
  runs.

  Where the script weight is, as gzip-compressed files: the entry chunk
  (Expo Router with its navigation library, React Native for Web and React
  DOM) is 297.5 kB, and the layout chunk is 103.0 kB, nearly all of it zod,
  of which zod's bundled locale files are about 41 kB (measured by building
  once with those files left out: 368.9 kB in total).

  This is a lab measurement on the development machine, not on a phone. The
  check on a low-cost Android phone is task 9.3.
- **On-device checks.** Not done. The user decided on 2026-11-29 to carry
  them forward to the first Android or iOS release, and to include an iPhone
  as well as an Android phone. They are listed in `CLAUDE.md`.
- **iOS.** Not built or verified in this change. Accepted by the user on the
  same date, with the iPhone checks carried forward as above.
- **Site preview on GitHub Pages.** Added after the persona reviews, at the
  founder's request; no persona has reviewed it. It makes the landing page's
  placeholder wording, including the phrase "a verified community", readable
  by anyone with the address, though not indexable. The first deployment ran
  on 2026-11-29 and the preview is live at <https://aceparam.github.io/veo/>:
  the landing page returns 200 with its styles and scripts and a
  not-indexable instruction, and an unknown address returns 404.
- **Dependency licences.** The licence check passes, but only with decisions
  recorded in `scripts/licence-policy.mjs` that legal counsel has not seen and
  that are pending confirmation by a qualified lawyer:
  - `axe-core` and `@axe-core/playwright` (MPL-2.0): development-only test
    tools, never shipped.
  - `lightningcss` (MPL-2.0): a build-time CSS compiler that arrives with
    Expo and is not in any shipped output.
  - `caniuse-lite` (CC-BY-4.0): build-time data, not redistributed.
  - `sentry` (FSL-1.1-Apache-2.0, which is not an open-source licence): the
    Sentry command-line tool, pulled in by the performance measurement tool,
    development-only and never run.
  - Licences treated as equivalent to the permissive list: 0BSD, MIT-0,
    BlueOak-1.0.0, Unlicense, CC0-1.0, Python-2.0, PSF-2.0.

  The LGPL image library that comes with Next.js is excluded from the
  install, since the site does not optimise images, so no LGPL exception was
  needed.
