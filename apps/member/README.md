# @app/member

The member app: one [Expo](https://docs.expo.dev) codebase that runs on
Android, iOS and the web. At this stage it is the shell only, the frame every
later feature sits in.

## What the shell does

On launch the app asks the API for its configuration (`GET /v1/config`) and
shows one of four screens:

| Screen          | When                                                                                                                                                    | Surface         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Loading         | Until the configuration arrives or the request is given up after 10 seconds.                                                                            | all             |
| Home            | The configuration was read. Shows the product name and a note that the service is being prepared.                                                       | all             |
| Cannot connect  | The configuration could not be read: no network, a timeout, or a failure on the server. One plain message and a retry button, the same for every cause. | all             |
| Update required | The configuration names a minimum version newer than the installed one, or any later API call is answered `update_required`. Replaces everything else.  | Android and iOS |

The web build is always the current version, so it never shows the
update-required screen, whatever the configuration says.

Configuration fields and feature flags the app does not know are ignored, so a
newer server never breaks an older app. Every request carries the platform and
the installed version (`X-Client-Platform`, `X-Client-Version`); that comes
from `@app/api-client`.

## Layout

```
src/app/          Routes (Expo Router). +html.tsx is the web document; _layout.tsx wraps every route in the shell.
src/shell/        AppShell (start-up and the four states), the build-time configuration, useApi and useFeatureFlag.
src/screens/      The four screens.
src/components/   Screen, AppText, AppButton and the screen announcer.
src/theme/        Colour, spacing and text tokens.
src/i18n.ts       Wording for the device or browser language, from @app/i18n.
src/__tests__/    Component tests (Jest).
e2e/              Browser tests of the web build (Playwright), with the API answered by the tests.
integration/      Browser test of the web build against the real API (Playwright).
scripts/          The export, API and server used by the integration test and the weight measurement.
```

## Configuration

Configuration is public and fixed when the app is built. Copy the example file
and adjust it:

```bash
cp apps/member/.env.example apps/member/.env
```

| Variable                        | Required | Meaning                                                                                    |
| ------------------------------- | -------- | ------------------------------------------------------------------------------------------ |
| `EXPO_PUBLIC_API_BASE_URL`      | yes      | Origin of the API, without `/v1`. `http://localhost:3001` matches the API's local default. |
| `EXPO_PUBLIC_ANDROID_STORE_URL` | no       | Where the update button sends people on Android. Empty: the Google Play front page.        |
| `EXPO_PUBLIC_IOS_STORE_URL`     | no       | Where the update button sends people on iOS. Empty: the App Store front page.              |

A missing or invalid value stops the web export with a message naming the
variable. On Android and iOS it stops the app when it is opened.

Everything in a variable whose name starts with `EXPO_PUBLIC_` is compiled
into the app and can be read by anyone who has it. Never put a secret there.

The app has no store listing yet, which is why the store addresses default to
each store's front page. Set them when the listings exist.

## Commands

Run from the repository root, after `pnpm install` and after creating `.env`.

| Command                                         | What it does                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `pnpm --filter @app/member web`                 | Starts the web app with live reload at http://localhost:8081.                              |
| `pnpm --filter @app/member android`             | Starts the development server and opens the app on a connected Android device or emulator. |
| `pnpm --filter @app/member export:web`          | Builds the static web export into `apps/member/dist`.                                      |
| `pnpm --filter @app/member serve:web`           | Serves the export in `dist` at http://localhost:8091.                                      |
| `pnpm --filter @app/member test`                | Runs the component tests, once as the Android app and once as the iOS app.                 |
| `pnpm --filter @app/member test:e2e`            | Builds the web export, then runs the browser tests against it.                             |
| `pnpm --filter @app/member test:integration`    | Builds the web export, then runs it in a browser against the real API and Postgres.        |
| `pnpm --filter @app/member measure:web`         | Measures the web export against the web performance budget. Reports; never fails on size.  |
| `pnpm --filter @app/member typecheck`           | Type-checks the app and its tests.                                                         |
| `pnpm exec eslint apps/member --max-warnings 0` | Lints the app.                                                                             |
| `pnpm exec prettier --check apps/member`        | Checks formatting.                                                                         |

### Running on the web

Start the API (see `apps/api/README.md`), then `pnpm --filter @app/member web`.
The API only answers browsers on origins it has been told about. Its example
configuration allows both `http://localhost:8081` and the export served by
`serve:web` on `http://localhost:8091`.

`pnpm dev` in the repository root starts the API, this app and the public site
together.

### Running on Android

`pnpm --filter @app/member android` needs the Android SDK and either an
emulator or a phone with USB debugging on.

`localhost` on the phone or emulator is the device itself. Point
`EXPO_PUBLIC_API_BASE_URL` at `http://10.0.2.2:3001` for the emulator, or at
your computer's address on the local network for a phone, and restart the
development server.

The environment this shell was built in had no Android SDK, so this command
has not been run. The same goes for iOS, which needs macOS.

## Tests

### Component tests (Jest)

`jest.config.js` defines two projects, Android and iOS, using the Expo presets.
Every test file runs in both, so `Platform.OS` and platform-specific files
resolve as they do in each app. The tests render the real shell and the real
API client, and stand in for the API at the `fetch` boundary
(`src/test-support/stubApi.ts`).

Jest has no layout engine. The large-text tests therefore prove that nothing in
the rendered tree can cut text off (no line limits, no fixed heights, font
scaling never off or capped, everything inside a scrolling area) and that
buttons are given at least 48 by 48. Whether a screen looks right at the
largest system text size, and what TalkBack actually says, still has to be
checked on a phone.

### Browser tests (Playwright)

The tests in `e2e/` run in Chromium against the static export, with the API
answered by the tests. They cover start-up, the loading and cannot-connect
states, retry, the rule that update-required never appears on the web, the
search engine instruction on every page, automated accessibility checks
(axe), keyboard-only use with a visible focus outline, and text at 200
percent.

On a machine that has never run Playwright, install its browser first:

```bash
pnpm --filter @app/member exec playwright install chromium
```

To use a browser that is already installed, set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to its executable.

### Integration test (Playwright, real API)

`pnpm --filter @app/member test:integration` runs the test in `integration/`.
Nothing is stubbed: it builds the export, starts the real API as its own
process against the real Postgres, and opens the export in Chromium. It checks
that the app reaches the home screen through the API (which includes the
browser's real cross-origin preflight for the identification headers), that
stopping the API brings up the cannot-connect screen, that the retry button
reaches the home screen once the API is back, and that the same page served
from an origin the API was not told about is refused.

It needs the test database described in `apps/api/README.md`, and reads its
address from `TEST_DATABASE_URL` in the environment or in `apps/api/.env`. It
uses its own ports and its own export, so it can run while `pnpm dev` or the
other tests are running:

| Port | Used by                                                |
| ---- | ------------------------------------------------------ |
| 3002 | the API the test starts and stops                      |
| 8092 | the export, built into `build/web-real-api`, as served |

The address of that API is compiled into that export, which is why it is a
separate build from `dist`. The ports are set in
`scripts/lib/real-api-stack.mts`.

## Web weight measurement

The performance budget for the web (170 kB of compressed script on first
load, largest content within 2.5 seconds, blocking time within 200 ms) is
enforced on the public site. For this app it is measured, to inform the
decision recorded in the change's `design.md` (decision 10):

```bash
pnpm --filter @app/member measure:web
```

The command builds the export, starts the real API, serves the export
gzip-compressed, loads the home page five times with Lighthouse under the same
mobile profile the site's budget check uses, and prints the median of each
measurement next to its budget. It exits with an error only if the measurement
could not be made, never because a number is over budget. It uses the same
ports and export as the integration test, so run one at a time. The Lighthouse
reports are kept in `.lighthouseci/`.

`expo serve` does not compress what it serves, so do not read transfer sizes
from `serve:web`.

## Search engines

Member areas must never appear in search results. Every page of the web export
carries `<meta name="robots" content="noindex, nofollow">`, set in
`src/app/+html.tsx`, and a browser test checks every exported page.

The deployment should send the same instruction as a response header on every
path, `X-Robots-Tag: noindex, nofollow`, so that it also covers responses that
are not HTML pages. No host is chosen yet, so that header is not configured
anywhere.

## Adding a screen

- Wrap it in `Screen` and pass the `announcement` a screen reader should speak
  when it appears, usually the heading.
- Use `AppText` for all text and `AppButton` for buttons. They carry the roles
  and names screen readers need, follow the person's text size, and keep
  buttons at least 48 by 48. Do not use `Text` directly; a test fails if a
  screen does.
- Take wording from `t` in `src/i18n.ts`. Add new messages to `@app/i18n`. The
  product name is never written in this app; a test fails if it is.
- Take colours from `src/theme/tokens.ts`. When two tokens are combined in a
  new way, add the pair to `contrastPairs`, where a test holds it to 4.5 to 1.
- Call the API through `useApi()`, so that an `update_required` answer brings
  up the update screen.
- Do not fix heights or limit lines of text. Content that outgrows the display
  scrolls.

## Known limits

- Only English ships. The web pages are built in English; when a second
  language is added, the built page and the browser's language can differ,
  and the web document's `lang` and first paint need handling then.
- The colours are a light scheme only, and `app.json` sets
  `userInterfaceStyle` to `light` to match.
