# Public site

The pages anyone can read without signing in. Today that is a landing page,
which says what the product is and who it is for, and a not-found page. Legal
documents and editorial content will be added here by later changes.

The site is a [Next.js](https://nextjs.org) application (App Router). Its pages
are rendered once, when the site is built, so they can be read before any
script has loaded and without scripts at all.

## Commands

Install the workspace's dependencies first (see the README in the repository
root). Run these from the repository root.

| Command                                | What it does                                                                                    |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm --filter @app/site dev`          | Starts the development server on <http://localhost:3100>, reloading as files change.            |
| `pnpm --filter @app/site build`        | Builds the production site into `.next/`.                                                       |
| `pnpm --filter @app/site start`        | Serves the production build on <http://localhost:3100>. Build first.                            |
| `pnpm --filter @app/site typecheck`    | Generates the route types and type-checks the site, its tests and its tool configuration.       |
| `pnpm --filter @app/site test`         | Builds the site, then runs every test against the build.                                        |
| `pnpm --filter @app/site test:e2e`     | Runs the tests against the build that is already in `.next/`. Quicker when only a test changed. |
| `pnpm --filter @app/site budget`       | Builds the site, then measures the landing page against the performance budget.                 |
| `pnpm exec eslint apps/site`           | Lints the site.                                                                                 |
| `pnpm exec prettier --check apps/site` | Checks formatting.                                                                              |

To run one test file, pass it to `test:e2e`:

```bash
pnpm --filter @app/site test:e2e tests/landing.spec.ts
```

The scripts set an environment variable in front of the command, which needs a
POSIX shell (Linux, macOS, or WSL on Windows).

### Ports

| Port | Used by                               | Change it with     |
| ---- | ------------------------------------- | ------------------ |
| 3100 | `dev` and `start`                     | not configurable   |
| 3101 | the build served for the tests        | `SITE_TEST_PORT`   |
| 3102 | the build served for the budget check | `SITE_BUDGET_PORT` |

The tests and the budget check start and stop their own server, so they can run
while `dev` is running.

## Where things are

| Path                    | What it holds                                                                   |
| ----------------------- | ------------------------------------------------------------------------------- |
| `src/app/layout.tsx`    | The frame around every page: page language, the "do not index" default, styles. |
| `src/app/page.tsx`      | The landing page, served at `/`.                                                |
| `src/app/not-found.tsx` | The page for any address the site does not serve, sent with status 404.         |
| `src/app/globals.css`   | Styles and colour tokens.                                                       |
| `src/indexing.ts`       | The rule for which pages search engines may index.                              |
| `src/wording.ts`        | The lookup for wording from `@app/i18n`.                                        |
| `tests/`                | Playwright tests. Each file names the spec requirement it covers.               |
| `lighthouserc.cjs`      | The performance budget and how it is measured.                                  |
| `scripts/`              | The script that prints the budget measurements.                                 |

## Wording

Pages contain no wording of their own. Every string comes from the shared
catalogue in `@app/i18n` (`site.landing.*` and `site.notFound.*`) through
`src/wording.ts`, and the tests read the same catalogue, so changing a sentence
or the product's name is a change to the catalogue only.

The pages are built in the catalogue's default language, English, and
`<html lang>` declares it. Because pages are rendered at build time they cannot
follow each visitor's browser language; offering a second language needs a
decision about addresses (for example `/hi/`) in a later change.

`@app/i18n` is TypeScript source with no build step. Next.js compiles workspace
packages by itself, so no `transpilePackages` setting is needed.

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

Today only the landing page is public.

Because the pages are static files, the instruction is in the page itself.
**The deployment should also send the header `X-Robots-Tag: noindex, nofollow`
for every address that is not public content**, so that responses that are not
HTML pages carry the instruction too. That belongs to the deployment change;
nothing here sets it.

## No personal data

The site sets no cookie, stores nothing in the browser, loads no script, font
or other file from another host, and has no form. `tests/privacy.spec.ts`
checks this for both pages. Fonts are the device's own. Next.js usage telemetry
is switched off in every script.

A later change that adds analytics, a form, or anything from a third party must
say in its spec what is collected and why, and will have to change that test on
purpose.

## Accessibility

The site is built to WCAG 2.2 level AA. `tests/accessibility.spec.ts` checks,
for both pages:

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
mobile profile (a mid-range phone on slow 4G):

| Measurement                     | Budget                        |
| ------------------------------- | ----------------------------- |
| Largest content visible         | 2.5 seconds                   |
| Layout shift                    | 0.1                           |
| Blocking time                   | 200 milliseconds              |
| Compressed script on first load | 170 kilobytes (170,000 bytes) |

```bash
pnpm --filter @app/site budget
```

The check builds the site, serves it, loads the landing page five times with
[Lighthouse CI](https://github.com/GoogleChrome/lighthouse-ci), prints each
measurement next to its budget, and fails if the median of any measurement is
over. Script size is the number of bytes transferred, gzip-compressed, for every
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

## Configuration

The site reads no configuration when it is built or served, and nothing in it
is secret. `.env.example` lists the optional variables that adjust the test and
budget tools:

| Variable                              | Purpose                                                          |
| ------------------------------------- | ---------------------------------------------------------------- |
| `SITE_TEST_PORT`                      | Port for the build served during tests. Default 3101.            |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | Chromium for the tests, if not the one Playwright installed.     |
| `SITE_BUDGET_PORT`                    | Port for the build served during the budget check. Default 3102. |
| `CHROME_PATH`                         | Chrome or Chromium for the budget check.                         |
| `SITE_BUDGET_CHROME_FLAGS`            | Flags for that browser. Default `--headless=new --no-sandbox`.   |

When the site first needs a real setting, validate it at start-up with a
schema, as the other applications do, and add it to `.env.example`.
