# Public site

The pages anyone can read without signing in: a landing page, which says
what the product is and who it is for and links to the two documents; the
terms (`/terms`) and the privacy notice (`/privacy`), which a person agrees
to when they join; and a not-found page. Editorial content will be added here
by later changes.

The site is a [Next.js](https://nextjs.org) application (App Router). Its pages
are rendered once, when the site is built, so they can be read before any
script has loaded and without scripts at all.

## Commands

Install the workspace's dependencies first (see the README in the repository
root). Run these from the repository root.

| Command                                 | What it does                                                                                          |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `pnpm --filter @app/site dev`           | Starts the development server on <http://localhost:3100>, reloading as files change.                  |
| `pnpm --filter @app/site build`         | Builds the production site into `.next/`.                                                             |
| `pnpm --filter @app/site start`         | Serves the production build on <http://localhost:3100>. Build first.                                  |
| `pnpm --filter @app/site typecheck`     | Generates the route types and type-checks the site, its tests and its tool configuration.             |
| `pnpm --filter @app/site test`          | Builds the site, then runs every test against the build.                                              |
| `pnpm --filter @app/site test:e2e`      | Runs the tests against the build that is already in `.next/`. Quicker when only a test changed.       |
| `pnpm --filter @app/site budget`        | Builds the site, then measures the landing page and the two documents against the performance budget. |
| `pnpm --filter @app/site build:preview` | Builds the site as plain files in `out/`, as a preview under a path prefix (see below).               |
| `pnpm --filter @app/site test:preview`  | Builds that preview, then tests it in a browser, served as plain files.                               |
| `pnpm exec eslint apps/site`            | Lints the site.                                                                                       |
| `pnpm exec prettier --check apps/site`  | Checks formatting.                                                                                    |

To run one test file, pass it to `test:e2e`:

```bash
pnpm --filter @app/site test:e2e tests/landing.spec.ts
```

The scripts set an environment variable in front of the command, which needs a
POSIX shell (Linux, macOS, or WSL on Windows).

### Ports

| Port | Used by                                 | Change it with      |
| ---- | --------------------------------------- | ------------------- |
| 3100 | `dev` and `start`                       | not configurable    |
| 3101 | the build served for the tests          | `SITE_TEST_PORT`    |
| 3102 | the build served for the budget check   | `SITE_BUDGET_PORT`  |
| 3103 | the static preview served for its tests | `SITE_PREVIEW_PORT` |

The tests and the budget check start and stop their own server, so they can run
while `dev` is running.

## Where things are

| Path                                 | What it holds                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `src/app/layout.tsx`                 | The frame around every page: page language, the "do not index" default, styles. |
| `src/app/page.tsx`                   | The landing page, served at `/`.                                                |
| `src/app/not-found.tsx`              | The page for any address the site does not serve, sent with status 404.         |
| `src/app/icon.svg`                   | The icon every page links to: two overlapping circles, no letters.              |
| `src/app/terms/`, `src/app/privacy/` | The terms and the privacy notice, each one line that renders the document.      |
| `src/components/DocumentPage.tsx`    | The reading layout both documents share.                                        |
| `src/documents.ts`                   | How this build presents the documents: published, or as drafts.                 |
| `src/app/globals.css`                | Styles and colour tokens.                                                       |
| `src/indexing.ts`                    | The rule for which pages search engines may index.                              |
| `src/wording.ts`                     | The lookup for wording from `@app/i18n`.                                        |
| `tests/`                             | Playwright tests. Each file names the spec requirement it covers.               |
| `lighthouserc.cjs`                   | The performance budget and how it is measured.                                  |
| `scripts/`                           | The script that prints the budget measurements.                                 |

## Wording

Pages contain no wording of their own. Every string comes from the shared
catalogue in `@app/i18n` (`site.landing.*`, `site.document.*` and
`site.notFound.*`) through `src/wording.ts`, and the text of the two
documents from `@app/i18n/documents` (below), and the tests read the same catalogue through the same
file, so changing a sentence is a change to the catalogue only.

The product's name in the catalogue is a codename. A build that is given
the setting `PRODUCT_NAME` in its environment says that name instead:
`src/wording.ts` creates the lookup with it while the pages are rendered,
which is on the machine that builds and never in a browser. A deployment is
built that way, by `deploy/tools/export-site.mjs`, which checks the name
first and the pages afterwards; its real name is written nowhere in the
repository (`deploy/README.md`, "The name the product runs under"). Every
other build, the Pages preview included, is given no name and shows the
catalogue's.

The pages are built in the catalogue's default language, English, and
`<html lang>` declares it. Because pages are rendered at build time they cannot
follow each visitor's browser language; offering a second language needs a
decision about addresses (for example `/hi/`) in a later change.

`@app/i18n` is TypeScript source with no build step. Next.js compiles workspace
packages by itself, so no `transpilePackages` setting is needed.

## The terms and the privacy notice

`/terms` and `/privacy` render the two documents from `@app/i18n/documents`
when the site is built (`packages/i18n/README.md`, "The terms and the
privacy notice", says what the text is made of, how it is versioned and how
to change it). A page lays out what it is given: it holds no wording and no
number of its own. `src/components/DocumentPage.tsx` is the layout both
share (design decision 6 of `add-terms-and-privacy-notice`): one column; the
draft statement, in a draft; the title; the version and its date; a list of
the sections with a link to each; the sections, with headings in order; what
changed in each version; and a link home. The privacy notice's summary ("In
short") is in a box of its own, and "The full list" follows a rule under a
heading of its own, with its sections a level below it.

**Everything on the page is text.** The name and city of the person
responsible come from settings of the build, so they, like every other word,
are given to React as strings, which writes them out as text: never HTML,
never Markdown. A lint rule refuses `dangerouslySetInnerHTML` anywhere in the
site.

**Words in square brackets**, a placeholder such as `[full name]` or the
`[to be confirmed]` after a sentence that rests on an unconfirmed fact, stay
ordinary text that every reader sees and a screen reader says; they are also
given a background and an underline, and a paragraph that rests on such a
fact a bar beside it.

**A deployment's, or a draft.** The setting `SITE_DOCUMENTS` says how a
build presents the documents (`src/documents.ts`):

| `SITE_DOCUMENTS`    | Used by                                                                                                                         | What the pages show                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deployment`        | A deployment's web image only (`deploy/tools/export-site.mjs`, for an image whose purpose is a deployment: `deploy/README.md`). | The real details. While **any** version (terms, privacy notice, age declaration) is a draft: both documents as drafts, as below. When **none** is: both as in force, "Version …, in force since …", or, for a version that takes effect later, when it does and which applies until then. The build **stops** while anything stands in the way (below). |
| `draft`, or not set | Every other build: a developer's, the tests, CI's container images, the Pages preview.                                          | "Draft, not the published document" above the title, no version, and the change list without labels. The details a build was given, and placeholders for the rest.                                                                                                                                                                                      |
| anything else       | Nothing.                                                                                                                        | The build stops, so a typing mistake is never taken for either.                                                                                                                                                                                                                                                                                         |

A deployment's build stops, listing every reason and repeating no value
(`deploymentProblems` in `@app/i18n/documents`), while:

- a detail of the person responsible has no usable setting:
  `RESPONSIBLE_PERSON_NAME`, `RESPONSIBLE_PERSON_CITY`, `CONTACT_EMAIL` or
  `CONTACT_REPLY_DAYS`;
- `CONTACT_REPLY_DAYS` could be longer than the time for a full answer to a
  complaint: a reply within working days can take seven days for every
  five, so more than 21 working days against 30 days is refused;

and, only when no version is a draft and the documents are published
(`publicationProblems`), while:

- a fact the text uses is still marked to confirm in
  `packages/i18n/src/facts/deployment-facts.ts`.

So a version that is not a draft is never shown while a fact it uses is
unconfirmed. One draft beside an approved version shows both as drafts:
the documents point to each other, and sign-up records all three versions
together. This is the founder's decision of 2026-12-01: a deployment may
show drafts so that the founder can try the service, and invitations are
what is held back while the documents are drafts (`invite:create` in
`apps/api/README.md`).

Today every version is a draft, so a deployment's build shows both as
drafts. To see one:

```bash
SITE_DOCUMENTS=deployment RESPONSIBLE_PERSON_NAME="Asha Example Person" \
  RESPONSIBLE_PERSON_CITY="Example City" CONTACT_EMAIL=help@example.com \
  CONTACT_REPLY_DAYS=2 pnpm --filter @app/site build
```

`tests/documents.spec.ts` checks both pages at desktop and phone size: every
section under its own heading in order, the list of sections and its links,
the draft statement and no version, placeholders shown as text, no sideways
scrolling at 360 pixels at 100 and 200 percent text size, and the link home
by keyboard; that the landing page links to both; and, without a build, how
a deployment's build presents drafts, what it refuses, that it publishes
with no draft version and every fact confirmed (from a fixture of facts),
and how a published version is worded. The
accessibility, privacy and indexing tests cover both pages as they cover the
others.

## Which pages search engines may index

Nothing is indexable unless it says so.

- The root layout gives every route `<meta name="robots" content="noindex, nofollow">`.
  A new page inherits it without its author doing anything.
- A page becomes indexable only by building its metadata with `publicContent`
  from `src/indexing.ts`:

  ```tsx
  import { publicContent } from '../indexing';

  export const metadata = publicContent({ title, description });
  ```

- `tests/indexing.spec.ts` lists the routes that are meant to be public and
  checks every route in the build against that list. A page marked public but
  not listed there fails the test, so opening a page to search engines is a
  deliberate change in two places.
- A lint rule rejects a hand-written `robots` value in any page.

Today only the landing page is public. The terms and the privacy notice are
not marked, so they are not indexable; `tests/indexing.spec.ts` checks both by
name.

Because the pages are static files, the instruction is in the page itself.
The deployment also sends the header `X-Robots-Tag: noindex, nofollow`, so
that responses that are not HTML pages carry the instruction too: the web
server in front of the site sets it on **every** answer, public content
included, for as long as the pilot runs under a holding name
(`deploy/Caddyfile`), and the site is built there as a preview, so that no
page is indexable either. Nothing in this workspace sets the header. Nothing
is deployed yet except the preview below, whose host cannot send it.

## No personal data

The site sets no cookie, stores nothing in the browser, loads no script, font
or other file from another host, and has no form. `tests/privacy.spec.ts`
checks this for every page in `tests/support/pages.ts`, the two documents
included. Fonts are the device's own. Next.js usage telemetry
is switched off in every script.

A later change that adds analytics, a form, or anything from a third party must
say in its spec what is collected and why, and will have to change that test on
purpose.

## Accessibility

The site is built to WCAG 2.2 level AA. `tests/accessibility.spec.ts` checks,
for every page in `tests/support/pages.ts` (the landing page, the not-found
page and the two documents):

- the axe automated check, with no violations (the full results are attached to
  the HTML report in `playwright-report/`);
- the declared page language;
- one top-level heading and no skipped heading levels;
- text contrast of at least 4.5 to 1;
- that every control is reached with the Tab key and shows a visible focus
  outline, and that the link on the not-found page works with Enter;
- that at 200 percent text size, at 1280, 360 and 320 pixels wide, all text is
  twice as large, nothing is cut off, and the page does not scroll sideways.

The 200 percent check doubles the root font size, which is what a browser's
text-size setting does. It holds only while styles use `rem` and `em`, so do not
set sizes in `px`.

Automated checks do not prove that a page is comfortable with a screen reader.
That needs a person.

## Performance budget

The landing page must stay within these limits under Lighthouse's standard
mobile profile (a mid-range phone on slow 4G). The terms and the privacy
notice, which a person opens from the sign-up screen on a phone, are held to
the same limits:

| Measurement                     | Budget                        |
| ------------------------------- | ----------------------------- |
| Largest content visible         | 2.5 seconds                   |
| Layout shift                    | 0.1                           |
| Blocking time                   | 200 milliseconds              |
| Compressed script on first load | 170 kilobytes (170,000 bytes) |

```bash
pnpm --filter @app/site budget
```

The check builds the site, serves it, loads each of the three pages five
times with [Lighthouse CI](https://github.com/GoogleChrome/lighthouse-ci),
prints each measurement next to its budget, with the weight of the page and
of everything it loaded, and fails if the median of any measurement is over
on any page. Script size is the number of bytes transferred, gzip-compressed, for every
script the page requests while it loads. The reports are kept in
`.lighthouseci/`.

To measure again without rebuilding:

```bash
pnpm --filter @app/site budget:measure
```

The budgets are in `lighthouserc.cjs`. They come from the spec; do not raise
one to make a change pass. `tests/budget.spec.ts` checks that the limits are the
spec's and that the check fails, reporting the measured value, when one is
exceeded.

Blocking time is the measurement with the least room. The scripts Next.js
itself ships take most of the budget before the page adds anything, and the
result varies from run to run and with the speed of the machine. Keep
client-side script off public pages.

## Browsers for the tests and the budget

The tests use the Chromium that Playwright installs for the pinned
`@playwright/test` version. The budget check uses the same browser unless the
`CHROME_PATH` environment variable names another one.

## Preview on a static host

`.github/workflows/pages.yml` publishes a preview of the site to GitHub Pages
whenever `main` changes. It is for looking at the site, not its production
hosting. A repository administrator has to switch it on once: in the
repository's Settings, under Pages, set "Source" to "GitHub Actions".

The preview differs from a normal build in three ways, each set by an
environment variable when the site is built:

| Variable               | Effect                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| `SITE_STATIC_EXPORT=1` | Writes the site to `out/` as plain files, with no server.                                     |
| `SITE_BASE_PATH`       | The path prefix the site is served under, such as `/name`. Empty means the root of the host.  |
| `SITE_PREVIEW=1`       | Marks the build as a preview: no page is indexable, including pages marked as public content. |

`build:preview` sets all three, with `/preview` as the prefix unless
`SITE_BASE_PATH` is already set; the workflow sets it to the prefix GitHub
Pages reports. `test:preview` then serves `out/` as plain files under that
prefix (`scripts/serve-export.ts`) and checks in a browser that every asset
loads, that the not-found page works and links back to the landing page, and
that nothing is indexable.

Things to know:

- `build:preview` writes to `.next/` as well as `out/`, replacing the normal
  build. Run `build` again before `start` or `test:e2e`.
- A static host cannot send the `X-Robots-Tag` header, so on the preview the
  instruction to search engines is only the tag in each page.
- The preview is public: anyone with the address can read it. GitHub, as the
  host, sees each visitor's IP address. The site itself still sets no cookie
  and collects nothing.
- The workflow also publishes a clickable demo of the member app at
  `<prefix>/demo/`, built and tested by `pnpm --filter @app/member test:demo`
  and copied into `out/demo/` after this site's own tests. Nothing in this
  site links to it or changes for it; see "The demo on the Pages preview" in
  `apps/member/README.md`.

## Configuration

The site reads no configuration when it is served, and nothing in it is
secret. Besides the three build settings above, a build reads the settings
of the two documents: see "The terms and the privacy notice" below.
`.env.example` also lists the optional variables that adjust the test and
budget tools:

| Variable                              | Purpose                                                            |
| ------------------------------------- | ------------------------------------------------------------------ |
| `SITE_TEST_PORT`                      | Port for the build served during tests. Default 3101.              |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | Chromium for the tests, if not the one Playwright installed.       |
| `SITE_BUDGET_PORT`                    | Port for the build served during the budget check. Default 3102.   |
| `CHROME_PATH`                         | Chrome or Chromium for the budget check.                           |
| `SITE_BUDGET_CHROME_FLAGS`            | Flags for that browser. Default `--headless=new --no-sandbox`.     |
| `SITE_PREVIEW_PORT`                   | Port for the static preview served during its tests. Default 3103. |

When the site first needs a real setting, validate it at start-up with a
schema, as the other applications do, and add it to `.env.example`.
