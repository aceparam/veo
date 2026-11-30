# Proposal

## Why

The repository has no code and no chosen stack, so no member feature can be
built. The exploration with the personas settled the direction (a verified
community for people around a voluntary exit, India first) and the technology,
and several of the decisions cannot be added later: mobile app versions stay
installed for months, so the rules that keep old versions working have to be
in the very first build.

This change turns those decisions into a running, tested skeleton. It is for
the team building the product, and it succeeds when a developer can clone the
repository, run one command to start the API, the member app and the public
site, and see every check pass in CI.

## What Changes

- Add a TypeScript monorepo with three applications and three shared packages.
- Add an API under `/v1` that is the only path to data, with a standard error
  shape, a health report, a client configuration endpoint, and a rule that
  rejects app versions older than the minimum supported one.
- Add a member app shell built once for Android, web and iOS. It starts, reads
  its configuration, and handles "update required" and "cannot reach the
  service" without any member feature behind it.
- Add a public site with a landing page.
- Add a Postgres database with migration tooling, reachable only by the API.
- Add CI checks: lint, types, tests, accessibility, an API compatibility check
  that fails on breaking contract changes, size budgets for the web surfaces,
  a dependency licence check and a secret scan.
- Measure the member app's web build against the performance budget and record
  the result, because the choice of one codebase for web and mobile depends on
  it.
- Record the stack and the build, test, lint and run commands in `CLAUDE.md`.
- Publish a preview of the public site to GitHub Pages, kept out of search
  engines, so the founder can look at it in a browser.

Surfaces: web and mobile are both affected. The API serves both.

Sensitive areas: this change touches no personal data, no authentication, no
payments and no user-facing legal text. Request logs deliberately carry no IP
address or device identifier at this stage.

Out of scope, each a later change:

- Sign-in, profiles, verification, groups, Q&A and every other member feature.
- The moderation console.
- Creating cloud accounts and production deployment. This needs the founder's
  accounts (hosting, app stores, SMS sender registration). The one exception,
  added at the founder's request after the skeleton was built, is a preview of
  the public site on GitHub Pages, which needs no new account.
- The phase 0 waitlist page, which collects personal data and needs its own
  privacy review.
- A final product name. "Veo" is treated as a codename, so nothing in the code
  that is hard to rename depends on it.

## Capabilities

### New Capabilities

- `api-platform`: the versioned API that every client talks to: routing under
  a version prefix, error shape, health reporting, client configuration, and
  the compatibility rules that keep released app versions working.
- `member-app-shell`: the frame of the member app on Android, web and iOS:
  start-up, reading configuration, the update-required and offline states,
  text scaling, screen-reader support and externalised wording.
- `public-site`: the pages anyone can see without signing in, and the rule for
  which pages search engines may index.

### Modified Capabilities

None. No specs exist yet.

## Impact

- New code: `apps/api`, `apps/member`, `apps/site`, `packages/contract`,
  `packages/api-client`, `packages/i18n`, root workspace configuration and
  `.github/workflows`.
- New dependencies, all to be pinned to exact versions: Expo and React Native,
  Next.js, Hono, Drizzle, zod, and test tooling (Vitest, Jest, Playwright).
- New local requirement: Node 22.20 or later, pnpm, and a local Postgres 16.
- `CLAUDE.md` and `README.md` are updated to describe the stack and commands.
- No deployed systems are affected, because nothing is deployed yet.
