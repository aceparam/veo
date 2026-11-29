# @app/member

The member app: one [Expo](https://docs.expo.dev) codebase that runs on
Android, iOS and the web. It holds the shell, the frame every feature sits in,
and the first feature: joining with an invitation, signing in with a code sent
by email, the account screen, and deleting the account.

The pilot runs on the web, and members mostly open it on a phone. Every screen
is built for a phone browser first and is tested at 360 CSS pixels wide.

## What the shell does

On launch the app asks the API for its configuration (`GET /v1/config`) and,
at the same time, for the person's account (`GET /v1/account`), which is how
it learns whether they are signed in. Then it shows one of:

| Screen          | When                                                                                                                                                    | Surface         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Loading         | Until both answers arrive or the requests are given up after 10 seconds.                                                                                | all             |
| The app         | The configuration was read. A signed-in person sees the home screen; anyone else sees sign-in. See the screens below.                                   | all             |
| Cannot connect  | Start-up failed: no network, a timeout, or a failure on the server, for either request. One plain message and a retry button, the same for every cause. | all             |
| Update required | The configuration names a minimum version newer than the installed one, or any later API call is answered `update_required`. Replaces everything else.  | Android and iOS |

`sign_in_required` in answer to the account request at start-up just means
signed out, and nothing is said about it. The same answer to any later call
means the session ended during use: the person is taken to the sign-in screen,
which says "You have been signed out. Please sign in again."

The web build is always the current version, so it never shows the
update-required screen, whatever the configuration says.

Configuration fields and feature flags the app does not know are ignored, so a
newer server never breaks an older app. Every request carries the platform and
the installed version (`X-Client-Platform`, `X-Client-Version`); that comes
from `@app/api-client`.

## Screens and addresses

| Address           | Screen               | What it is for                                                                                                                                   |
| ----------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`               | Home                 | Signed in: the product name, the address the person is signed in with, and the way to their account.                                             |
| `/`               | Sign-in              | Signed out: the email address, advice to use a personal one, the contact address and reply time, and the way in for someone with an invitation.  |
| `/`               | Code entry           | After asking for a code: six digits, a new code on request, and the way back to change the address.                                              |
| `/invitation`     | Invitation           | Where an invitation link leads. On web the code after `#` is checked at once; without one, and on Android and iOS, the person pastes the code.   |
| `/invitation`     | Invitation not valid | One message for an invitation that is used, expired, revoked or unknown, with the way to sign in.                                                |
| `/invitation`     | Sign-up              | The email address, the short notice, three unticked boxes, and links to the terms and the privacy notice. Then code entry, as above.             |
| `/invitation`     | Sign-up unavailable  | Shown instead when the configuration has no `documents`: nobody can agree to documents the app cannot show.                                      |
| `/account`        | Account              | The email address, the date of joining, the three agreements with dates and versions, sign out, and the way to delete the account.               |
| `/delete-account` | Delete account       | What is removed, what is kept, for how long and why, before any code is asked for. Then code entry for the deletion code, then the confirmation. |

`/account` and `/delete-account` take a person who is not signed in to `/`.
`/invitation` takes a signed-in person to `/`. Any other address leads to `/`.

The invitation link is `<member app address>/invitation#<code>`. The code is
in the fragment, which a browser never sends to a server, so the page is the
same static file for every invitation. Nothing opens an invitation link in the
installed Android or iOS app yet: there the code is pasted.

A step that follows another on the same address (the code after the email
address, sign-up after the invitation) is held in memory, not in the address,
so that neither an email address nor a code ever appears in one. Reloading the
page in the middle of such a step starts it again.

### Rules the screens follow

- Every rule is enforced by the API. The app checks the shape of an email
  address, the six digits of a code and the three boxes only to answer faster.
- A message about what is wrong appears directly under its field, is
  announced to screen readers, and never costs the person what they typed or
  ticked. The first thing that needs attention is brought into view.
- The answer to a request for a code is the same whatever the address, so no
  screen says whether an address has an account, and the code screen never
  says outright that an email was sent.
- Every code that does not work gets the same message, which does not say why.
  The code screen keeps its own time and says by itself when the ten minutes
  (`SIGN_IN_CODE_LIFETIME_MINUTES` in `@app/contract`) have passed.
- Sign-up sends back the versions of what it showed: the age declaration at
  its own version, consent to email use at the privacy notice's version, and
  the terms at theirs. If the API answers that they are out of date, the app
  reads the configuration again, clears the boxes and says so.

## The session

How the session is carried depends on the platform, and `@app/api-client`
takes care of sending it.

- **Web.** The browser holds the session in a cookie that page scripts cannot
  read. The app never sees a token and stores nothing. If signing out cannot
  reach the service, the account screen says so, because the browser is then
  still signed in.
- **Android and iOS.** The answer to a correct code carries a token, once. It
  goes into the device's protected storage (the Android Keystore, the iOS
  Keychain) through `expo-secure-store`, readable only while the device is
  unlocked and never copied to another device, and is sent as
  `Authorization: Bearer`. It is removed on sign-out, whatever the answer;
  after the account is deleted; and whenever a call is answered
  `sign_in_required`. It is never written anywhere else.

`src/shell/sessionTokenStore.ts` is the only file that imports
`expo-secure-store`. The web build uses `sessionTokenStore.web.ts` instead,
which stores nothing, so that module is not in the web bundle. A browser test
checks that.

## Layout

```
src/app/          Routes (Expo Router): index, invitation, account, delete-account. +html.tsx is the web document; _layout.tsx wraps every route in the shell.
src/shell/        AppShell (start-up, the session, the shell states), the build-time configuration, the session token store, useApi, useSession and useFeatureFlag.
src/flows/        The steps that share an address: SignInFlow, InvitationFlow, DeleteAccountFlow.
src/screens/      One file per screen.
src/components/   Screen, AppText, AppButton, AppLink, TextField, Checkbox, FormMessage and the screen announcer.
src/forms/        What forms share: the messages for failures, and sending one thing at a time.
src/theme/        Colour, spacing and text tokens.
src/i18n.ts       Wording for the device or browser language, from @app/i18n, and dates written out.
src/__tests__/    Component tests (Jest).
src/test-support/ What the component tests share: the stubbed API, the device storage double, the list of every screen.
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

| Variable                         | Required | Meaning                                                                                          |
| -------------------------------- | -------- | ------------------------------------------------------------------------------------------------ |
| `EXPO_PUBLIC_API_BASE_URL`       | yes      | Origin of the API, without `/v1`. `http://localhost:3001` matches the API's local default.       |
| `EXPO_PUBLIC_CONTACT_EMAIL`      | yes      | The address people write to for help, shown on the sign-in screen and in the notice at sign-up.  |
| `EXPO_PUBLIC_CONTACT_REPLY_DAYS` | yes      | Within how many working days a message to that address is answered: a whole number from 1 to 99. |
| `EXPO_PUBLIC_ANDROID_STORE_URL`  | no       | Where the update button sends people on Android. Empty: the Google Play front page.              |
| `EXPO_PUBLIC_IOS_STORE_URL`      | no       | Where the update button sends people on iOS. Empty: the App Store front page.                    |

The contact address and the reply time are also in the API's configuration
(`CONTACT_EMAIL`, `CONTACT_REPLY_DAYS`), which puts them in its emails. Set
both to the same values in both places. The example file holds a placeholder
address under example.com.

A missing or invalid value stops the web export with a message naming the
variable. On Android and iOS it stops the app when it is opened.

Everything in a variable whose name starts with `EXPO_PUBLIC_` is compiled
into the app and can be read by anyone who has it. Never put a secret there.

The app has no store listing yet, which is why the store addresses default to
each store's front page. Set them when the listings exist.

## Commands

Run from the repository root, after `pnpm install` and after creating `.env`.

| Command                                              | What it does                                                                               |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `pnpm --filter @app/member web`                      | Starts the web app with live reload at http://localhost:8081.                              |
| `pnpm --filter @app/member android`                  | Starts the development server and opens the app on a connected Android device or emulator. |
| `pnpm --filter @app/member export:web`               | Builds the static web export into `apps/member/dist`.                                      |
| `pnpm --filter @app/member serve:web`                | Serves the export in `dist` at http://localhost:8091.                                      |
| `pnpm --filter @app/member test`                     | Runs the component tests, once as the Android app and once as the iOS app.                 |
| `pnpm --filter @app/member test:e2e`                 | Builds the web export, then runs the browser tests against it, at desktop and phone size.  |
| `pnpm --filter @app/member test:e2e --project phone` | The same, at phone size only. `--project chromium` is desktop size only.                   |
| `pnpm --filter @app/member test:integration`         | Builds the web export, then runs it in a browser against the real API and Postgres.        |
| `pnpm --filter @app/member measure:web`              | Measures the web export against the web performance budget. Reports; never fails on size.  |
| `pnpm --filter @app/member typecheck`                | Type-checks the app and its tests.                                                         |
| `pnpm exec eslint apps/member --max-warnings 0`      | Lints the app.                                                                             |
| `pnpm exec prettier --check apps/member`             | Checks formatting.                                                                         |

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
resolve as they do in each app. The tests render the real shell around the
real routes, through Expo Router's test renderer, with the real API client,
and stand in for the API at the `fetch` boundary
(`src/test-support/stubApi.ts`). The stub behaves as the contract says the API
does: a correct code starts a session, a route that needs one refuses a
request without its bearer token, and signing out or deleting the account
ends it. The device's protected storage is held in memory
(`src/test-support/secureStore.ts`).

The router's test renderer switches Jest to fake timers. Tests press and type
with `user()` from `src/test-support/user.ts`, which moves those timers along,
and move time themselves to test the ten minutes of a code.

`src/test-support/screenCases.tsx` lists every screen, and each state of one
that shows a message, with the steps that bring it up.
`sign-in-accessibility.test.tsx` runs over that list: every control has a role
and a spoken name, messages about what is wrong are announced, touch targets
are at least 48 by 48, and all text is shown in full at the largest font scale.

Jest has no layout engine. The large-text tests therefore prove that nothing in
the rendered tree can cut text off (no line limits, no fixed heights, font
scaling never off or capped, everything inside a scrolling area) and that
controls are given at least 48 by 48. Whether a screen looks right at the
largest system text size, what TalkBack and VoiceOver actually say, and how
the keyboard sits against a field still have to be checked on a phone. Nothing
in this app has run on an Android or iOS device.

### Browser tests (Playwright)

The tests in `e2e/` run against the static export, with the API answered by
the tests (`e2e/support/api.ts`). `playwright.config.ts` defines the projects
they run in:

| Project         | Browser and size                                                                       | When it runs                            |
| --------------- | -------------------------------------------------------------------------------------- | --------------------------------------- |
| `chromium`      | Chromium, a desktop window of 1280 by 720.                                             | Always.                                 |
| `phone`         | Chromium as a phone: 360 by 740 CSS pixels, a touch screen, a phone's user agent.      | Always.                                 |
| `webkit-iphone` | WebKit at iPhone size. iPhone browsers all use that engine, whichever name they carry. | Only when `PLAYWRIGHT_WEBKIT=1` is set. |

Every test runs in every project. `e2e/support/screens.ts` lists every state
of every screen with the steps that bring it up, and the tests that must hold
for all of them run over that list:

- `phone-width.spec.ts`: no sideways scrolling, nothing cut off, and every
  control in reach, at least 48 by 48 and not covered by anything.
- `accessibility.spec.ts`: the automated accessibility check (axe), contrast
  included, with the whole of a long screen in view; a role and a name on
  every control; the announcement to screen readers.
- `text-size.spec.ts`: the browser's text size at 200 percent on a 320 pixel
  wide phone, and page zoom at 200 percent.

The others follow what a person does: `journeys.spec.ts` (signing up from the
invitation link, signing in and out, deleting the account, each with axe on
every screen, and again using only the keyboard), `forms.spec.ts` (messages
beside fields, nothing typed lost, document links, the invitation address),
`code-field.spec.ts` (the numeric keypad; the field and the main button
staying in view when the keyboard opens; expiry by the screen's own clock),
and the shell's own `start-up`, `cannot-connect`, `update-required` and
`robots` tests.

The session lives in the stub, not in a cookie, so these tests do not depend
on how a browser treats cookies. That is checked against the real API by the
integration test.

On a machine that has never run Playwright, install its browser first:

```bash
pnpm --filter @app/member exec playwright install chromium
```

To use a Chromium that is already installed, set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to its executable.

To run the tests in WebKit at iPhone size, as the CI job
`member-web-webkit` does:

```bash
pnpm --filter @app/member exec playwright install webkit
PLAYWRIGHT_WEBKIT=1 pnpm --filter @app/member test:e2e --project webkit-iphone
```

No browser test can open a real on-screen keyboard. The code-field tests make
the window shorter, which is what the keyboard does in Chrome on Android now
that the page asks for it (`interactive-widget=resizes-content` in
`src/app/+html.tsx`). Safari on an iPhone ignores that setting and lays the
keyboard over the page; how the code screen behaves there has to be seen on
an iPhone.

To take a picture of every screen at phone size, from the same stubbed states:

```bash
SCREENSHOT_DIR=/tmp/member-screens pnpm --filter @app/member test:e2e screenshots --project phone
```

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
  when it appears, usually the heading. Give it `layout="form"` when it is
  read at length or typed into: content then starts at the top and reads from
  the leading edge, and buttons are as wide as the column.
- Use `AppText` for all text, `AppButton` for actions and `AppLink` for
  anything that leads to another screen or to a document. One `primary`
  button per screen; anything else is `secondary` or a link. They carry the
  roles and names screen readers need, follow the person's text size, and
  are at least 48 by 48. Do not use `Text` directly; a test fails if a
  screen does.
- Use `TextField` for anything typed and `Checkbox` for anything ticked. Give
  the field its `label`, and pass what is wrong as `error`: it is shown
  directly under the field and tied to it. Also announce it with
  `useAnnounce()`, and never clear what the person typed. Send a form through
  `useSubmission()`, so it cannot be sent twice, and show `problemMessage()`
  for a failure that is not about a field.
- Take wording from `t` in `src/i18n.ts`. Add new messages to `@app/i18n`. The
  product name is never written in this app; a test fails if it is.
- Take colours from `src/theme/tokens.ts`. When two tokens are combined in a
  new way, add the pair to `contrastPairs`, where a test holds it to 4.5 to 1.
- Call the API through `useApi()`, so that an `update_required` answer brings
  up the update screen and a `sign_in_required` answer returns the person to
  sign-in.
- Do not fix heights or limit lines of text. Content that outgrows the display
  scrolls.
- Add the screen, and each state of it that shows a message, to
  `src/test-support/screenCases.tsx` and to `e2e/support/screens.ts`. The
  tests that must hold for every screen then cover it on Android, iOS and the
  web at both sizes.

## Known limits

- Nothing here has run on an Android or iOS device, and iOS has never been
  built. The screens are covered there by component tests only.
- The WebKit project cannot run on a machine without WebKit; it runs in CI.
- Safari on an iPhone lays its keyboard over the page. Whether the main
  button of the code screen stays visible above it there has not been seen.
- Safari does not keep a `Secure` cookie from `http://localhost`, so signing
  in against a local development server does not work in Safari. The deployed
  site uses HTTPS.
- On Android and iOS a message about a missing box at sign-up appears directly
  above the button that was pressed, but the screen is not scrolled to it.
- Only English ships. The web pages are built in English; when a second
  language is added, the built page and the browser's language can differ,
  and the web document's `lang` and first paint need handling then.
- The colours are a light scheme only, and `app.json` sets
  `userInterfaceStyle` to `light` to match.
