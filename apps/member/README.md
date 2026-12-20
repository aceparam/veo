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

| Address           | Screen               | What it is for                                                                                                                                                                             |
| ----------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`               | Home                 | Signed in: the product name, the address the person is signed in with, and the way to their account.                                                                                       |
| `/`               | Sign-in              | Signed out: the email address, advice to use a personal one, the contact address and reply time, the way in for someone with an invitation, and links to the terms and the privacy notice. |
| `/`               | Code entry           | After asking for a code: six digits, a new code on request, and the way back to change the address.                                                                                        |
| `/invitation`     | Invitation           | Where an invitation link leads. On web the code after `#` is checked at once; without one, and on Android and iOS, the person pastes the code.                                             |
| `/invitation`     | Invitation not valid | One message for an invitation that is used, expired, revoked or unknown, with the way to sign in.                                                                                          |
| `/invitation`     | Sign-up              | The email address, the short notice, three unticked boxes, links to the terms and the privacy notice, and what to do if one does not open. Then code entry, as above.                      |
| `/invitation`     | Sign-up unavailable  | Shown instead when the configuration has no `documents`: nobody can agree to documents the app cannot show.                                                                                |
| `/account`        | Account              | The email address, the date of joining, the three agreements with dates and versions, links to the terms and the privacy notice, the address to write to, sign out, and the way to delete. |
| `/delete-account` | Delete account       | What is removed, what is kept, for how long and why, before any code is asked for. Then code entry for the deletion code, then the confirmation.                                           |
| `/profile`        | Your profile         | Profiles on only. Who sees a profile, the four fields (all but the name optional, empty and marked so), the unticked agreement box before the first save, save, and delete after asking.   |
| `/members`        | Members              | Profiles on only. The members with a profile, as the API orders them, each saying it is not checked. A virtualized list in its own frame, held by `members/_layout`.                       |
| `/members/<id>`   | One profile          | Profiles on only. Each field as plain text, "not checked", and "Report this profile" (a `mailto:` holding only the profile's address). One message for a profile that cannot be shown.     |

`/account` and `/delete-account` take a person who is not signed in to `/`.
`/profile` and everything under `/members` take anyone to `/` who is not
signed in, and everyone while `featureFlags.profiles` is off. Home and the
account screen link to them only while it is on, and make no request for
them. When the API answers a profile request `not_available` (profiles were
switched off while the app was open), the shell turns the flag off for the
rest of the run (`featureSwitchedOff`), so every profile control goes and the
person is back home. The list stays drawn, hidden, while a profile opened
from it is shown, so going back neither loads it again nor loses the place;
it is loaded only once it is shown, so a profile opened at its own address
(a shared link) does not load the whole list.
No profile route imports anything another route needs, so their code stays
out of the script every page loads; nothing of a profile is stored on the
device. A profile's own address (`/members/<id>`) is served only once the
web server rewrites it to that route's page (task 3.6 of
`add-member-profiles`); `expo serve` answers it "Not Found".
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
  ticked. The first thing that needs attention is brought into view: see
  "Bringing a control into view" below.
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
- **The terms and the privacy notice can be opened from the sign-up, sign-in
  and account screens** (spec `legal-documents`, "The documents can be
  reached at any time"), at the addresses the configuration gives
  (`documents.terms.url` and `documents.privacyNotice.url`), which are pages
  of the public site. On web each opens in a new tab, so a half-filled form
  stays as it is and nothing is written to the browser's storage; on Android
  and iOS, in the device's browser (`src/components/AppLink.tsx`). When the
  configuration has no documents, or an address that is not a web address,
  no link is shown, and sign-up is unavailable. The sign-up screen also says
  what to do if a document does not open: wait until it can be read, and
  write to the contact address for a copy (`member.documents.cannotOpen`).

### Bringing a control into view

On web, when a form is refused, the field to correct takes focus and the
whole of it is scrolled into view; a box that still has to be ticked is
scrolled into view without taking focus. The browser is not left to do that
scrolling. Asked to focus a field, Chromium shows the whole field, and
WebKit, which every browser on an iPhone uses, shows the place where the
typing will go and no more, which can leave the top of the field and its
label cut off at the edge of the display. So `src/forms/bringIntoView.ts`
moves focus with `preventScroll` and then scrolls the control itself, the one
the screen holds a reference to, once at once and once more on the next
frame. The code screen uses the same helper to keep its field and button in
view while the keyboard is open. Use it for any new form; do not call
`focus()` or `scrollIntoView` on a control directly.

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

On Android, "never copied to another device" rests on expo-secure-store's
backup rules: `app.json` asks for them (`configureAndroidBackup: true`), and
they leave its store out of the cloud backup (`fullBackupContent` up to
Android 11, `dataExtractionRules` from 12) and out of a transfer from one
device to another. `android:allowBackup="false"` alone would not do: from
Android 12 it stops the cloud backup but not that transfer.
`src/__tests__/android-backup.test.ts` runs the plugin on a manifest and
fails if the rules are no longer applied or no longer leave the store out.
A generated native project was looked at once (2026-12-11); no device has
run it.

## The favicon

The web app's favicon is `assets/favicon.png`, which `app.json` names
(`web.favicon`) and the image build is allowed to read (`.dockerignore`).
It is drawn from the public site's icon, `apps/site/src/app/icon.svg`: two
overlapping circles, no letters and no name. After changing the SVG, run
`node scripts/render-favicon.mjs` in this directory and commit both.

## Layout

```
src/app/          Routes (Expo Router): index, invitation, account, delete-account. +html.tsx is the web document; _layout.tsx wraps every route in the shell.
src/shell/        AppShell (start-up, the session, the shell states), the build-time configuration, the session token store, useApi, useSession and useFeatureFlag.
src/flows/        The steps that share an address: SignInFlow, InvitationFlow, DeleteAccountFlow.
src/screens/      One file per screen.
src/profiles/     What only the profile routes use: the profile form's checks and wording, and the members list held by members/_layout.
src/components/   Screen, AppText, AppButton, AppLink, TextField, Checkbox, FormMessage and the screen announcer.
src/forms/        What forms share: the messages for failures, sending one thing at a time, and counting characters as people see them (countGraphemes: the .ts file loads an Intl.Segmenter polyfill for Hermes, the .web.ts file loads nothing and, in a browser without Intl.Segmenter, counts nothing, leaving the length in characters to the API).
src/theme/        Colour, spacing and text tokens.
src/i18n.ts       Wording for the device or browser language, from @app/i18n, and dates written out.
src/__tests__/    Component tests (Jest).
src/test-support/ What the component tests share: the stubbed API, the device storage double, the list of every screen.
e2e/              Browser tests of the web build (Playwright), with the API answered by the tests.
integration/      Browser test of the web build against the real API (Playwright).
scripts/          The export, API and server used by the integration test and the weight measurement; the demo's build and server.
demo/             The clickable demo for the Pages preview: its routes, its stand-in for the API, its band and its tests. See below.
```

## Configuration

Configuration is public and fixed when the app is built. Copy the example file
and adjust it:

```bash
cp apps/member/.env.example apps/member/.env
```

| Variable                         | Required | Meaning                                                                                                                         |
| -------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_API_BASE_URL`       | yes      | Origin of the API, without `/v1`. `http://localhost:3001` matches the API's local default. See below for when it may be `http`. |
| `EXPO_PUBLIC_CONTACT_EMAIL`      | yes      | The address people write to, shown on the sign-in screen, in the notice at sign-up and on the account screen.                   |
| `EXPO_PUBLIC_CONTACT_REPLY_DAYS` | yes      | Within how many working days a message to that address is answered: a whole number from 1 to 99.                                |
| `EXPO_PUBLIC_ANDROID_STORE_URL`  | no       | Where the update button sends people on Android. Empty: the Google Play front page.                                             |
| `EXPO_PUBLIC_IOS_STORE_URL`      | no       | Where the update button sends people on iOS. Empty: the App Store front page.                                                   |

The contact address and the reply time are also in the API's configuration
(`CONTACT_EMAIL`, `CONTACT_REPLY_DAYS`), which puts them in its emails. Set
both to the same values in both places. The example file holds a placeholder
address under example.com.

A missing or invalid value stops the web export with a message naming the
variable. On Android and iOS it stops the app when it is opened.

**The API address must be `https` in the Android and iOS apps.** There the
session token travels in a header of every signed-in request, and over
`http` anyone on the same network could read it. The one exception is a
development server on the machine itself: `http://localhost`, anything in
`127.x.x.x`, `[::1]`, and `10.0.2.2`, which is what the Android emulator calls
the development machine. Any other `http` address stops the app like any
other bad value. The web build keeps the looser rule, `http` or `https`: a
browser already refuses to call an `http` API from a page served over
`https`.

Everything in a variable whose name starts with `EXPO_PUBLIC_` is compiled
into the app and can be read by anyone who has it. Never put a secret there.

### The name the product runs under

The screens say the product's name from the message catalogue, which is a
codename, unless the build was given another: the setting `PRODUCT_NAME`. It
is not an `EXPO_PUBLIC_` variable and is not in `.env.example`: a developer,
the tests and the Android debug build never set it. A deployment does, and
its real name is written nowhere in the repository
(`deploy/README.md`, "The name the product runs under").

`app.config.ts` reads `PRODUCT_NAME` from the environment of the build. With
one, it becomes the app's display name and travels in the configuration's
`extra.productName`, which Expo compiles into the app; `src/i18n.ts` reads it
there (`expo-constants`) and creates the wording with it. Without one,
nothing is added and the wording uses the catalogue's name. The app holds no
rule for what a name may be: the tool that builds a deployment checks it
before the export starts.

Two things to know before building with it:

- **The bundler does not notice that the name changed.** It keeps what it
  compiled, and the configuration is not part of what it compares. A second
  export on the same machine under another name, or under none, shows the
  earlier name. `deploy/tools/export-member.mjs` gives each export an empty
  store of its own for that reason and then checks which name the pages
  show. An export made any other way needs `expo export --clear`, before it
  and again before the next ordinary export.
- **Android and iOS.** A native build made today shows the catalogue's name,
  as its label and on its screens. The same two files would carry
  `PRODUCT_NAME` into a native build if it were in the environment of that
  build, but nobody has made such a build or run one on a device, and
  nothing refuses a native build without it. That has to be built and
  checked before any native build is distributed.

The browser tests of the one-origin run (`pnpm test:one-origin`) create
their own wording with the made-up name the web image under test is built
with: `scripts/one-origin.mts` passes it to them as `TEST_PRODUCT_NAME`
(`e2e/support/wording.ts`). Every other test run tests an export without a
name.

### The person who runs the service

The short notice of the sign-up screen opens with who runs the service:
"… is run by one person, …". The sentence a person agrees to further down
names only a product, so the person is named before it. The name is the
full legal name of the person responsible, and like the product's name it
is **a setting of the build, written nowhere in the repository**:
`RESPONSIBLE_PERSON_NAME`. It is not an `EXPO_PUBLIC_` variable and is not
in `.env.example`.

It travels exactly as the product's name does. `app.config.ts` reads it
from the environment of the build and puts it into the configuration's
`extra.responsibleName`; `src/i18n.ts` reads it there and exports
`responsibleName`. The API is not told it: no email says it.

- **A build that was given none shows the placeholder `[full name]`**, the
  one the terms and the privacy notice show: a developer's machine, the
  component and browser tests, the Android debug build. So does a build
  given something that could not be a name (`packages/i18n`,
  `src/responsible-person.ts`, holds the rule).
- **A deployment cannot show the placeholder.** The tool that builds the web
  image refuses to start without the setting, or with an unusable one, and
  refuses an export that does not hold the name it was given
  (`deploy/tools/settings.mjs`, `export-member.mjs`).
- The bundler keeps what it compiled, as for the product's name: an export
  made by hand after another needs `expo export --clear`.
- A native build made today shows the placeholder. Like the product's name,
  that has to be built and checked before any native build is distributed.

The one-origin run passes the made-up name its web image was built with to
the browser tests as `TEST_RESPONSIBLE_PERSON_NAME`, and the journey looks
for it on the sign-up screen.

The app has no store listing yet, which is why the store addresses default to
each store's front page. Set them when the listings exist.

## Commands

Run from the repository root, after `pnpm install` and after creating `.env`.

| Command                                              | What it does                                                                                                            |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @app/member web`                      | Starts the web app with live reload at http://localhost:8081.                                                           |
| `pnpm --filter @app/member android`                  | Starts the development server and opens the app on a connected Android device or emulator.                              |
| `pnpm --filter @app/member export:web`               | Builds the static web export into `apps/member/dist`.                                                                   |
| `pnpm --filter @app/member serve:web`                | Serves the export in `dist` at http://localhost:8091.                                                                   |
| `pnpm --filter @app/member test`                     | Runs the component tests, once as the Android app and once as the iOS app.                                              |
| `pnpm --filter @app/member test:e2e`                 | Builds the web export, then runs the browser tests against it, at desktop and phone size.                               |
| `pnpm --filter @app/member test:e2e --project phone` | The same, at phone size only. `--project chromium` is desktop size only.                                                |
| `pnpm --filter @app/member test:integration`         | Builds the web export, then runs it in a browser against the real API and Postgres.                                     |
| `pnpm --filter @app/member test:one-origin`          | Runs the same journey in a browser through the production arrangement: both container images, on one origin over HTTPS. |
| `pnpm --filter @app/member measure:web`              | Measures the web export against the web performance budget. Reports; never fails on size.                               |
| `pnpm --filter @app/member build:demo`               | Builds the clickable demo for the Pages preview into `build/demo-pages`. See "The demo on the Pages preview".           |
| `pnpm --filter @app/member test:demo`                | Builds the demo, then taps through it in a browser at phone, iPhone 13 and desktop size.                                |
| `pnpm --filter @app/member typecheck`                | Type-checks the app and its tests.                                                                                      |
| `pnpm exec eslint apps/member --max-warnings 0`      | Lints the app.                                                                                                          |
| `pnpm exec prettier --check apps/member`             | Checks formatting.                                                                                                      |

What a command needs beyond `pnpm install` and the two `.env` files:

| Command                               | Needs                                                                                                                                                                                        |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web`                                 | Port 8081 free. The API running, for anything past the cannot-connect screen.                                                                                                                |
| `android`                             | The Android SDK and an emulator or a phone. See below: it has not been run.                                                                                                                  |
| `serve:web`                           | An export in `dist` (`export:web` or `test:e2e` builds it) and port 8091 free.                                                                                                               |
| `test:e2e`                            | Playwright's Chromium, and port 8091 free or already serving this export.                                                                                                                    |
| `test:e2e --project webkit-iphone`    | Playwright's WebKit and `PLAYWRIGHT_WEBKIT=1`. A machine with only Chromium cannot run it; CI has a job for it.                                                                              |
| `test:integration`                    | Playwright's Chromium, the Postgres test database of `apps/api/README.md`, `pnpm` on the `PATH`, and ports 3002, 8092, 8093 and 8094 free.                                                   |
| `test:one-origin`                     | A container daemon and the two container images, root or `sudo`, `psql`, `openssl` and `script`, Playwright's Chromium, and ports 80, 443 and 5010 free. `deploy/README.md` has the details. |
| `test:demo`                           | Playwright's Chromium and port 8095 free (`MEMBER_DEMO_PORT` changes it).                                                                                                                    |
| `measure:web`                         | Playwright's Chromium, or the browser `CHROME_PATH` names. The same test database, and ports 3002 and 8092 free.                                                                             |
| `test`, `typecheck`, eslint, prettier | Nothing more.                                                                                                                                                                                |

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

`localhost` on the phone or emulator is the device itself. For the emulator,
point `EXPO_PUBLIC_API_BASE_URL` at `http://10.0.2.2:3001` and restart the
development server. For a phone, the app refuses an `http` address on the
local network (see Configuration), so keep `http://localhost:3001` and let
the phone reach your computer through the USB cable, with
`adb reverse tcp:3001 tcp:3001`, or serve the API over `https`. Neither has
been tried: nothing has run on a device.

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
`document-links.test.tsx` shows that each link to the terms and the privacy
notice, on the sign-up, sign-in and account screens, opens the address the
API served in the device's browser, and that none is shown when there are no
documents. `sign-in-accessibility.test.tsx` runs over that list: every control has a role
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
`documents.spec.ts` (each document opening in a new tab from the sign-up,
sign-in and account screens, the form as it was left on return, nothing in
the browser's storage, what the sign-up screen says when a document does not
open, and no link when the service serves no documents),
`code-field.spec.ts` (the numeric keypad; the field and the main button
staying in view when the keyboard opens; expiry by the screen's own clock),
and the shell's own `start-up`, `cannot-connect`, `update-required` and
`robots` tests.

The journeys and the start-up tests fail on anything a page writes to the
console as an error (`e2e/support/problems.ts`). One sentence is left out, in
the `webkit-iphone` project only: WebKit says, on every page, that it does
not know the `interactive-widget` key of the viewport setting. The setting is
wanted for Chrome on Android, and WebKit ignores it. `problems.spec.ts`
checks that only that exact sentence is left out, and only there.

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

Both commands need WebKit, which the first one downloads. They have not been
run on the development machine, which has only Chromium and may not download
browsers; the same goes for the `playwright install chromium` command above,
since Chromium was already there.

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

### One-origin test (Playwright, the production arrangement)

`pnpm --filter @app/member test:one-origin` runs `integration/one-origin.spec.mts`
against the arrangement the server runs (`deploy/compose.yaml`): the two
container images as they are deployed, started by the server's own deploy
script, with the web server in front serving the app and the API on **one
origin over HTTPS**, a database that accepts encrypted connections only, and
the real email sender, whose requests arrive at a stand-in inside the
containers' network. `scripts/one-origin.mts` brings the arrangement up,
runs Playwright and takes it down again; `ONE_ORIGIN_KEEP=1` leaves it
running to look at.

The journey is the one the integration test below takes on two ports, built
from the same steps (`integration/journey.mts`), at phone size only. What
only this arrangement can show is tested around it: no preflight and no
request to another origin, the account read with the cookie and no `Origin`
header, the security headers in force without breaking the app, the session
surviving a restart of the API, an email in flight still handed over when
the API is stopped, and the app refusing to be framed. And the documents:
each link of the sign-up screen opens the page at the version the API serves
(its `document-version` meta element), which is the version held with the
text in this checkout, nobody having typed it; the privacy notice names the
company of the email sender the API runs with; and the tool that writes the
API's settings in the web image build refuses a version that differs.

It needs the two images, named by `API_IMAGE` and `WEB_IMAGE` (by default
`app-api:ci` and `app-web:ci`), with the web image built for the domain
`localhost`; `deploy/README.md` says how to build them and what else the
machine needs. In CI it runs in the `arrangement` job, and in WebKit at
iPhone size in `arrangement-webkit` (`PLAYWRIGHT_WEBKIT=1` and
`--project webkit-iphone`).

### Integration test (Playwright, real API)

`pnpm --filter @app/member test:integration` runs the test in `integration/`.
Nothing is stubbed. It builds the export, brings the test database up to date
with the API's own migrate command, starts the real API as its own process
against the real Postgres, and opens the export in Chromium, once at desktop
size and once at phone size (the `chromium` and `phone` projects above). It
takes about half a minute.

It checks three things.

**The shell.** A visitor who is not signed in reaches the sign-in screen
through the API, which includes the browser's real cross-origin preflight for
the identification headers. Stopping the API brings up the cannot-connect
screen, and the retry button reaches sign-in once the API is back. The same
page served from an origin the API was not told about is refused.

**One person's whole journey.** The test creates an invitation with the
operator's command (`pnpm --filter @app/api invite:create --count 1`), opens
the link it prints, signs up, and types the code from the email. It then
reloads and opens a second tab, and is still signed in; signs out; signs in
again with a new code; and deletes the account with the code from the
deletion email, after a wrong code that deletes nothing. Afterwards the
invitation is refused as used, the old sessions are refused by the API, and
asking for a code for the deleted address shows the same screen as for an
address never seen before and sends no email.

**The session, in a real browser.** While signed in, the test checks that:

- the session is in a cookie named `__Host-session` that is `HttpOnly`,
  `Secure` and `SameSite=Strict`, and that nothing a script can read holds
  it: `document.cookie`, the cookie store, local and session storage,
  IndexedDB, the page itself, and every answer the API sent the page;
- a second tab on another origin of the same host name, either one the API
  answers (standing in for the public site) or one it has never heard of,
  cannot use the session. A call that identifies the client is stopped by the
  browser at the preflight, and the cookie never leaves the browser. A call
  the browser sends without asking does carry the cookie, and the API refuses
  it with status 400 before it looks at the session;
- when the test answers the preflight itself, in the API's place, the browser
  does send the identified call with the cookie from the other origin, and
  the API answers 401 (`sign_in_required`) and changes nothing;
- from another site altogether (`127.0.0.1` instead of `localhost`) the
  browser does not send the cookie at all.

What the browser really sent and received is read through Chromium's
debugging protocol, because a page is told nothing about an answer it may not
read.

#### What it does not show

It runs in Chromium only, over `http://localhost`. It says nothing about
Safari or Firefox, about HTTPS, or about the two host names of a deployment.
The other origins are other ports of `localhost`, which a browser treats like
sibling subdomains: the same site, but different origins. No browser sends
the request that the API's own rule about origins refuses unless something
has gone wrong first, which is why the test has to answer the preflight
itself to see that rule at work.

#### How it reads the emails

The API it starts uses the development email sender, which prints each email
on standard output as one line of JSON instead of sending it. The test reads
the code from there: the only six-digit number in the text. The API only
allows that sender while it listens on this machine alone.

#### The settings it uses

The test gives the API, the export and the operator's command every setting
itself, in `scripts/lib/real-api-stack.mts`. It takes nothing from
`apps/member/.env`, and from `apps/api/.env` only the addresses of the two
databases: the test database, to use it, and the development database, to
refuse it.

| Setting                                                      | Value in the test                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_API_BASE_URL`                                   | `http://localhost:3002`, the API the test starts.                                 |
| `MEMBER_APP_ORIGIN`, `MEMBER_APP_URL`                        | `http://localhost:8092`, where the export is served.                              |
| `CORS_ALLOWED_ORIGINS`                                       | `http://localhost:8092` and `http://localhost:8093`, the stand-in public site.    |
| `EMAIL_SENDER`                                               | `development`.                                                                    |
| `SIGN_IN_CODE_KEY`                                           | Random text made for each run. It is in no file.                                  |
| `CONTACT_EMAIL`, `EXPO_PUBLIC_CONTACT_EMAIL`                 | `help@example.com`, a placeholder, the same for the API and the export.           |
| `CONTACT_REPLY_DAYS`, `EXPO_PUBLIC_CONTACT_REPLY_DAYS`       | `2`.                                                                              |
| The five `DOCUMENT_` settings                                | Placeholder versions and addresses under example.com, so that sign-up is offered. |
| `TRUSTED_PROXY_HEADER`, `FEATURE_FLAGS`, the store addresses | Not set.                                                                          |
| `HOST`, `PORT`                                               | `127.0.0.1` and `3002`.                                                           |

The page and the API are both reached as `localhost`, on different ports. A
browser keeps a cookie for a host name whatever the port, and does not send
the cookie of `localhost` to `127.0.0.1`, so with two names nobody could stay
signed in. One consequence on a development machine: the browser sends the
session cookie to anything served on `localhost`, on any port.

The server secret is new for each run because the hourly limits are counted
under a key derived from it. Every run therefore starts with its counts at
nothing, however many runs the database has seen in the last hour, and
without deleting anything.

#### The database it uses, and what it leaves there

It uses the test database: `TEST_DATABASE_URL` from the environment or from
`apps/api/.env`, in its `public` schema. That is the database the API's tests
use; each of their files works in a schema of its own, so the two can run at
the same time. It never uses the development database, and refuses to run if
`TEST_DATABASE_URL` and `DATABASE_URL` name the same one. Keep nothing in the
test database.

Every address is made up for the run (`integration-<random>@example.com`), so
runs cannot collide with each other or with anything else. The account is
deleted as part of the journey. What the API keeps after a deletion stays
behind, for the time the API keeps it for anyone: per journey, and there are
two per run, one closed-account record holding the made-up address (180
days), one used invitation (30 days), one account event, the record of the
deletion (90 days), and a few limit counts (24 hours). The API removes them itself when their time is up,
whenever a code is next requested, which every run does. A run that fails
half-way can also leave an account, a session, a pending code or an unused
invitation; none of them affects a later run.

#### Ports

It uses its own ports and its own export, so it can run while `pnpm dev` or
the other tests are running:

| Port | Used by                                                              |
| ---- | -------------------------------------------------------------------- |
| 3002 | the API the test starts and stops                                    |
| 8092 | the export, built into `build/web-real-api`, as served               |
| 8093 | an empty page standing in for the public site, during the journey    |
| 8094 | an empty page on an origin the API has not heard of, during the same |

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
gzip-compressed, loads the first page five times with Lighthouse under the
same mobile profile the site's budget check uses, and prints the median of
each measurement next to its budget. Nobody is signed in, so the page it
measures is the sign-in screen, which is what a person's first visit loads. It
exits with an error only if the measurement could not be made, never because
a number is over budget. It uses the same ports, export and database as the
integration test, so run one at a time. The Lighthouse reports are kept in
`.lighthouseci/`.

`expo serve` does not compress what it serves, so do not read transfer sizes
from `serve:web`.

**The app does not carry the terms or the privacy notice.** It links to the
two documents, which are pages of the public site. Their wording is in a
catalogue of its own that this app must never import: `@app/i18n/documents`
and `@app/i18n/facts` are for the site and for tools. Importing either here
would add the whole text of both documents to the first download, which is
already well over its budget (it did, once: about 22 kB of script, 6 kB
compressed). `e2e/bundle.spec.ts` looks through the files of the export and
fails if a sentence of either document is in one, and the web image's build
refuses such an export. Wording a screen needs comes from `@app/i18n`.

## Search engines

Member areas must never appear in search results. Every page of the web export
carries `<meta name="robots" content="noindex, nofollow">`, set in
`src/app/+html.tsx`, and a browser test checks every exported page.

The deployment also sends the same instruction as a response header,
`X-Robots-Tag: noindex, nofollow`, on every answer from every name it serves,
the member app's included, so that it covers responses that are not HTML
pages and the errors the web server makes up itself (`deploy/Caddyfile`,
`headers_everywhere`; `scripts/caddyfile.test.mjs` checks it). Where no
such web server stands in front, as on a developer's machine, only the tag
in the page is there.

## The demo on the Pages preview

The founder asked to tap through the sign-in experience on a phone before
anything is deployed. The Pages preview of the public site
(`.github/workflows/pages.yml`) therefore also publishes a clickable demo of
this app at `<prefix>/demo/`: on GitHub Pages,
`https://<owner>.github.io/<repository>/demo/`. It is the app's own screens,
with every call answered inside the page. No server, no database and no
email are involved.

| Address                 | What it is                                                                                                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<prefix>/demo/`        | A plain start page, with no script: what the demo is, "Start the demo" (an invitation link), the screen index, and the public site's landing, terms and privacy pages. |
| `<prefix>/demo/app/...` | The app, at its usual addresses under that prefix: `invitation#demo-invitation`, `account`, `delete-account` and the rest.                                             |

What it does:

- **Every screen has a band above it**: "Demo with sample data — nothing is
  sent or kept, and no email is sent". While the profiles preview is on it
  adds "Preview: profiles are switched off in the pilot". Where the real
  service emails a code, the band says it instead, "Demo code: 12345678", and screen readers are told. For a sign-in from an
  address that has no account, the band says that no code would arrive, as
  none would.
- **The stand-in for the API** (`demo/fakeApi.ts`) behaves as the contract
  says the API does, as the browser tests' stub does: the invitation works
  while the demo holds no account; sign-up records the three agreements at
  the versions it served; 12345678 is the one code that works, and every other
  gets the app's one refusal; sign-out, sign-in again and account deletion
  work; profiles are off, except in the preview below. Requests are checked against the contract's own
  schemas.
- **The screen index** on the start page links to every screen and state
  the app has on web (`demo/states.ts`), each with a line saying what it
  shows, under four headings: joining and signing in (sign-up from a valid
  invitation, typing an invitation code, an invitation no longer valid,
  sign-up unavailable, the code after sign-up, sign-in, the code after
  sign-in); signed in with the sample account (home, account, deleting the
  account and its code, account deleted); when the app cannot carry on
  (cannot connect, update required); and "Preview — switched off in the
  pilot" (below). A link carries `?state=<id>`. `demo/demoApi.ts` reads it
  once, only when the page was opened from a link (not on a reload or on
  coming back), and the stand-in starts from it, replacing what the tab
  kept: the sample account `sample.member@example.com` signed in or not, a
  code waiting, the configuration refused once (cannot connect, and Try
  again works) or naming no documents (sign-up unavailable). Screens the
  app reaches only by a step inside a flow (the two code screens, the
  deletion code, account deleted) or never on web (update required, shown
  as Android's) are shown first by `demo/DemoStepScreen.tsx`, the app's own
  screens wired as their flows wire them; going back or finishing hands
  over to the routes. One member's profile has no page of its own on a
  static host, so those states open the members list and go on to the
  profile inside the app (`open` in `states.ts`). Directory addresses end
  in `/`, since a static host's redirect would drop the query.
- **The profiles preview.** Profiles stay switched off in the pilot
  (`PROFILES_ON`); nothing here changes that or the guards on it. Only in
  the demo, a state of the preview makes the stand-in's configuration say
  `profiles: true` and answers every profile route from sample data held in
  the tab (`demo/sampleData.ts`): four invented members marked "Sample", at
  "Example" companies, and an own profile; saving with the contract's text
  rules and the agreement at the demo's versions, deleting, the members
  list and one profile, and an agreement given to earlier versions so that
  Save asks for it again. The app has no rule of its own tying profiles to
  published documents, so nothing in `src/` changed for this. Reporting is
  the app's own `mailto:` link to the placeholder `help@example.com`; the
  demo sends nothing.
- **Nothing leaves the page.** The stand-in never calls `fetch`, and refuses
  any address but the demo's API, which is under `.invalid` and never
  resolves. Each page also carries a content security policy, made from the
  export as the deployment's is (`deploy/tools/content-security-policy.mjs`),
  that allows no connection at all and no script but the demo's own files
  and Expo's one known inline script. GitHub, as the host, sees each
  visitor's IP address, as for the rest of the preview.
- **Nothing outlives the tab.** The account and whether it is signed in are
  kept in the tab's session storage, so that a reload or a document opened
  from the app does not lose them; never a code. No cookie, no local
  storage. A new tab starts afresh.
- **No page is indexable**: each carries `noindex, nofollow`, and the build
  stops on a page that does not. A static host cannot send the
  `X-Robots-Tag` header, and a `robots.txt` only counts at the root of the
  host, which the repository's Pages site is not.
- The links to the terms and the privacy notice open the preview's own
  draft pages. The demo shows the catalogue's codename and the `[full name]`
  placeholder: its build removes `PRODUCT_NAME` and
  `RESPONSIBLE_PERSON_NAME` from its environment, so a real name cannot reach
  it.

How it is kept out of everything else:

- `demo/app` holds the router's routes for the demo: each re-exports the
  app's own route from `src/app`, around a layout (`demo/app/_layout.tsx`)
  that adds the band and hands the shell the stand-in's `fetch`. A test
  fails when a route is added to `src/app` and not to `demo/app`.
- Only `scripts/build-demo.mjs` sets the build setting `MEMBER_DEMO=1`,
  which makes `demo/app` the router's root and serves the app under
  `<prefix>/demo/app` (`app.config.ts`). It builds with a bundler store of
  its own, so nothing compiled for the demo reaches another export's store.
- Nothing under `src/` imports anything under `demo/`, and the demo's wording
  is in `@app/i18n/demo`, which the app does not import. `e2e/bundle.spec.ts`
  fails if the normal export holds a sentence of the demo's wording, its API
  address, its invitations or its storage key. The container image's export
  is built from the same routes as the normal one. Of `demo/`, only
  `settings.ts` enters the image build (`.dockerignore`), because
  `app.config.ts` reads it; the demo's screens and stand-in API do not, and
  `deploy/tools/export-member.mjs` refuses to run with `MEMBER_DEMO` or
  `MEMBER_DEMO_SITE_BASE_PATH` set.

`pnpm --filter @app/member test:demo` builds the demo for the prefix in
`SITE_BASE_PATH` (`/preview` when unset, as the site's `build:preview`),
serves `build/demo-pages` the way GitHub Pages does (`scripts/serve-demo.mjs`)
and runs `demo/e2e/demo.spec.ts` at phone size, at an iPhone 13's size (390
by 664, in Chromium: WebKit is not run here) and at desktop size: the start
page and its index (every link, its line, tap targets of 44 pixels, no
sideways scroll, no text under 16 pixels); every state of the index opening
its screen, with the preview label exactly on the preview's; journeys on
from the step screens, cannot-connect's Try again, creating a profile and
the agreement asked again;
the whole journey from the invitation link through sign-up, a wrong code,
home, the account, a reload, sign-out, an address with no account, sign-in
again and deletion, with the automated accessibility check and the width of
the display on every screen and nothing written to the console as an error;
an invitation that is not valid; a second tab starting afresh; `noindex` and
the policy on every page; and that the policy refuses a connection. Every
request the page makes is recorded, and any that is not for the demo's own
files fails the test. `demo/__tests__/demo.test.ts` checks the stand-in's
answers one at a time. The workflow runs the same before it publishes, and
copies `build/demo-pages` into the preview as `demo/`.

A `security-engineer` review on 2026-12-05 of the demo and the two workflow
changes found one blocker, fixed: `demo/settings.ts` was outside the image
build, so the web image would not have built. Accepted as they are: anyone
may frame the demo (a policy in the page cannot forbid it, and the demo holds
nothing to steal); `'self'` is the whole Pages origin of the repository's
owner; and the typed address stays in the tab's session storage, which other
Pages sites of the same owner could read in the same tab, so the start page's
example is a made-up address.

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
- Take wording from `t` in `src/i18n.ts`. Add new messages to `@app/i18n`. No
  product name is ever written in this app, the catalogue's or a
  deployment's; a test fails if the catalogue's is.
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
- A new route file under `src/app` needs its re-export under `demo/app` (see
  "The demo on the Pages preview"); a test says so.

## Known limits

- Nothing here has run on an Android or iOS device, and iOS has never been
  built. The screens are covered there by component tests only.
- The WebKit project cannot run on a machine without WebKit; it runs in CI.
- The integration test runs in Chromium only. How Safari treats the session
  cookie has not been tested anywhere.
- Safari on an iPhone lays its keyboard over the page. Whether the main
  button of the code screen stays visible above it there has not been seen.
- Safari does not keep a `Secure` cookie from `http://localhost`, so signing
  in against a local development server does not work in Safari. The
  deployment serves HTTPS only; nothing is deployed yet.
- On Android and iOS a message about a missing box at sign-up appears directly
  above the button that was pressed, but the screen is not scrolled to it.
- Bringing a refused field into view was changed after the WebKit job showed
  the top of the field cut off at iPhone size. The change has run in Chromium
  only on the development machine; whether it holds in WebKit is known from
  CI alone, and on a real iPhone from nobody yet.
- Only English ships. The web pages are built in English; when a second
  language is added, the built page and the browser's language can differ,
  and the web document's `lang` and first paint need handling then.
- The colours are a light scheme only, and `app.json` sets
  `userInterfaceStyle` to `light` to match.
