# Tasks

## 1. Workspace and tooling

- [x] 1.1 Create the pnpm workspace (root `package.json`, `pnpm-workspace.yaml`, shared TypeScript base config, Node 22.20 engine requirement, exact-version saving) and verify `pnpm install` succeeds from a clean clone
- [x] 1.2 Add shared ESLint and Prettier configuration with root `lint`, `typecheck` and `test` scripts, and verify all three run across the workspace and pass
- [x] 1.3 Prove Expo works inside the workspace: create a minimal `apps/member` and verify that its web export succeeds and one trivial Jest test passes. If this cannot be made to work, stop and report before continuing
- [x] 1.4 Extend `.gitignore` for the new build outputs and verify `git status` is clean after a full build and test run

## 2. Shared packages

- [x] 2.1 Build `packages/contract` with the error codes, error shape, health, configuration and client-identification schemas, and verify with unit tests that requests parse strictly and that client-side response parsing ignores unknown fields
- [x] 2.2 Add the OpenAPI generation script and commit the generated document as the baseline; verify that regenerating produces no difference and that identifier fields are typed as plain strings
- [x] 2.3 Build `packages/i18n` with the English catalogue and a lookup that falls back to English, and verify with unit tests for a present key, a missing translation and an unsupported locale
- [x] 2.4 Build `packages/api-client` so every request carries platform and version, times out after a fixed limit, and turns error responses into typed codes; verify with unit tests against a stubbed server for success, timeout, network failure and `update_required`
- [x] 2.5 Document each package's purpose and public entry points in its README and verify the examples compile

## 3. API

- [x] 3.1 Create the `apps/api` service with start-up validation of environment variables and an `.env.example`; verify by test that a missing required variable stops start-up with a message naming it
- [x] 3.2 Add request identifiers and structured request logging; verify by test that every response has a unique `X-Request-Id`, that the log line carries it with route, status and duration, and that no IP address or device identifier is logged
- [x] 3.3 Add error handling in the standard shape; verify by test the 404 for an unknown route, the 400 listing invalid fields, and that a forced failure returns 500 with no stack trace or internal detail
- [x] 3.4 Add the Postgres connection, Drizzle and a `migrate` command; verify the command succeeds against a local Postgres 16 and is safe to run twice
- [x] 3.5 Add `GET /v1/health` and `GET /v1/health/ready`; verify by test 200 for both with the database up, and 503 `not_ready` for readiness with 200 for health when the database is unreachable
- [x] 3.6 Add client identification and the minimum-version rule; verify by test: missing identification returns 400, an outdated Android or iOS version returns 426, a supported version is served, web is never rejected for version, and health routes need no identification
- [x] 3.7 Add `GET /v1/config` returning minimum versions and feature flags from configuration; verify by test the response shape and that an outdated app still receives 200
- [x] 3.8 Restrict cross-origin access to configured origins; verify by test that a configured origin is permitted and an unknown origin is not
- [x] 3.9 Add the contract compatibility check comparing the generated OpenAPI document with the baseline; verify it passes for an added optional field and fails, naming the difference, for a removed field
- [x] 3.10 Write `apps/api/README.md` covering how to run, test and migrate, and verify each documented command runs as written

## 4. Member app shell

- [x] 4.1 Build shared text, button and screen components with accessibility roles and labels, scalable text and colour tokens; verify by test that text scaling is never disabled and that every token pair meets 4.5 to 1 contrast
- [x] 4.2 Build start-up: request configuration with a timeout, show an announced loading state, then the home screen with wording from the catalogue; verify with component tests for success and for a pending request
- [x] 4.3 Build the cannot-connect screen with retry; verify with component tests for no network, timeout, a server error, and a successful retry reaching the home screen
- [x] 4.4 Verify by test that configuration containing an unknown feature flag or field starts the app normally
- [x] 4.5 Mobile: build the update-required screen, shown when configuration reports a newer minimum version or any call returns `update_required`, with a store button for the platform; verify with component tests for both triggers on Android and iOS
- [x] 4.6 Mobile: verify by component test that the retry and update buttons are at least 48 by 48 density-independent pixels and that all three screens render their full text at the largest font scale
- [x] 4.7 Web: verify by test that the update-required screen never appears on web, including when configuration reports a newer minimum version
- [x] 4.8 Web: make the export instruct search engines not to index any page; verify with a Playwright test on every route
- [x] 4.9 Web: add Playwright tests with axe for the home, loading and cannot-connect states, keyboard-only operation with visible focus, and a readable layout at 200 percent text size; verify all pass with no violations
- [x] 4.10 Write `apps/member/README.md` covering how to run on web and Android and how to run the tests, and verify the web and test commands run as written

## 5. Public site

- [x] 5.1 Create `apps/site` with a statically rendered landing page using catalogue wording; verify with a Playwright test that the description is visible with scripts disabled
- [x] 5.2 Add the not-found page linking back to the landing page; verify by test the 404 status and the link
- [x] 5.3 Make routes non-indexable by default with the landing page marked public; verify by test that the landing page permits indexing and an unmarked route does not
- [x] 5.4 Verify with a Playwright test that loading the landing page sets no cookie and makes no request to a third-party host
- [x] 5.5 Add axe checks for the landing and not-found pages, keyboard operation, declared page language and a readable layout at 200 percent text size; verify all pass with no violations
- [x] 5.6 Add the performance budget check (largest content 2.5 s, layout shift 0.1, blocking time 200 ms, 170 KB compressed first-load script, mobile profile); verify it passes, and verify it fails when a threshold is temporarily lowered
- [x] 5.7 Write `apps/site/README.md` covering how to run, test and check the budget, and verify each documented command runs as written

## 6. Member web measurement

- [x] 6.1 Measure the member web export under the mobile test profile (compressed first-load script, largest content time, blocking time) and record the numbers, the method and the date in the Review section of `design.md`
- [x] 6.2 Report the result against the budget to the user; if it is over budget, present both the single-codebase and separate-member-site positions and record the user's decision in `design.md`

## 7. Continuous integration and repository documentation

- [x] 7.1 Add the GitHub Actions workflow running install, lint, typecheck, tests with a Postgres service, the contract check, Playwright with accessibility checks and the site budget; verify a run on the branch completes with every job green
- [x] 7.2 Add the dependency licence check allowing permissive licences and failing on GPL or AGPL; verify it passes on the current dependencies and fails for a disallowed licence in a test fixture
- [x] 7.3 Add the secret scan; verify it passes on the repository and flags a planted fake credential in a test run that is not committed
- [x] 7.4 Mobile: add a CI job that builds the Android debug package and reports its size; verify the job succeeds on the branch
- [x] 7.5 Add a root `dev` command that starts the API, the member web app and the site together; verify all three respond locally
- [x] 7.6 Update `CLAUDE.md` (current state, stack, commands) and `README.md`; verify every documented command runs as written from a clean clone

## 8. Integration checks

- [x] 8.1 With the API, member web app and site running locally against a real Postgres, verify in a browser test that the member web app reaches the home screen through the real API, and shows cannot-connect with a working retry when the API is stopped and restarted
- [x] 8.2 Verify against the running API that a request identified as an outdated Android version receives 426 while `/v1/config` still returns 200
- [x] 8.3 Run `openspec validate --all --strict` and the full CI command set locally, and verify everything passes

## 10. Preview of the public site on GitHub Pages

- [x] 10.1 Web: make the site buildable as plain files under a configurable path prefix; verify the preview build writes `out/index.html` and `out/404.html` with asset addresses under the prefix
- [x] 10.2 Web: mark preview builds so that no page is indexable; verify by browser test that the preview's landing page tells search engines not to index it, and that the existing test of the normal build still finds the landing page indexable
- [x] 10.3 Web: add browser tests that serve the export as plain files under a prefix and check that every asset loads, the not-found page returns 404 and links back to the landing page, and the description is readable with scripts disabled; verify all pass and add them to CI
- [x] 10.4 Document the preview in `apps/site/README.md`, `README.md` and `CLAUDE.md`, and verify the documented commands run as written
- [x] 10.5 Add the workflow that publishes the preview to GitHub Pages from `main`; verify a run deploys and the published address shows the landing page with its styles and a not-indexable instruction. Needs a repository administrator to set Pages to "GitHub Actions" and the work to be on `main`

## Carried forward

The user decided on 2026-11-29 to carry these checks forward, since the pilot
is on the web only, and asked that they cover an iPhone as well as an Android
phone. They are recorded in `CLAUDE.md` and are owed before any Android or iOS
release. They were tasks 9.1 to 9.3 and were not done in this change.

- On a real Android phone and a real iPhone, at the largest system text size, confirm the home, cannot-connect and update-required screens are fully readable and operable.
- With TalkBack on Android and VoiceOver on iPhone, confirm each screen change is announced and each control has a spoken name and role.
- On an Android phone in the INR 10,000 to 12,000 range on mobile data, record cold-start time for the app and load time for the member web app.

## Workflow follow-up

- iOS is not built or verified in this change; do that when an Apple developer account and macOS are available.
- Archive the change once the Review section's unresolved items are settled or explicitly accepted by the user.
