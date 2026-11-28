# @app/i18n

The message catalogues and the lookup that every surface uses for wording
shown to people. Screens never contain wording of their own: they ask this
package for a message by key, so a language can be added without touching a
screen.

English is the first locale and the fallback. A message missing from another
locale is taken from English, and a device or browser language with no
catalogue uses English throughout.

The package is plain TypeScript with no dependency on Node or the browser, and
is consumed as source: there is no build step.

## The product name

The product's display name is written once, in the `product.name` entry of
`src/en.ts`. Every other message refers to it with the `{productName}`
placeholder, which the lookup fills in. The current name is a codename;
renaming the product is a change to that one line. A unit test fails if the
name is written into any other entry.

## Entry points

### `@app/i18n`

| Export                                                                                            | What it is                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createTranslator(requested?, catalogues?)`                                                       | Returns `{ locale, t }`. `t(key, params?)` gives the wording for a key with `{name}` placeholders filled in. `locale` is the supported locale that was matched, for the declared page language. |
| `resolveLocale(requested, catalogues?)`                                                           | Matches a language tag, or a list of them in order of preference, to a supported locale. `hi-IN` matches `hi`. No match gives `en`.                                                             |
| `en`, `catalogues`, `fallbackLocale`                                                              | The English catalogue, all shipped catalogues, and `'en'`.                                                                                                                                      |
| `MessageKey`, `Catalogue`, `Catalogues`, `Locale`, `MessageParams`, `Translator`, `LocaleRequest` | Types. `MessageKey` is the union of every key, so a mistyped key is a compile error.                                                                                                            |

## Example

```ts
// examples/usage.ts
import { createTranslator } from '@app/i18n';

// Pass the language of the device or browser: one tag, or a list in order of
// preference. Anything the product has no catalogue for gives English.
const { locale, t } = createTranslator(['hi-IN', 'en-IN']);

/** The locale actually used, for the declared page language. */
export const pageLanguage = locale;

/** "Cannot connect" */
export const title = t('member.cannotConnect.title');

/** The product name is filled in from the catalogue. */
export const body = t('member.cannotConnect.body');
```

## What the catalogue covers

| Keys                      | Used for                                                                                                                                      |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `product.name`            | The product's display name.                                                                                                                   |
| `member.home.*`           | Member app home screen: the product name and a statement that the service is being prepared.                                                  |
| `member.loading.*`        | Member app start-up, announced to screen readers.                                                                                             |
| `member.cannotConnect.*`  | Member app when the service cannot be reached: title, explanation, retry button.                                                              |
| `member.updateRequired.*` | Member app on Android and iOS when the installed version is no longer supported: title, explanation, and one store button label per platform. |
| `site.landing.*`          | Public site landing page: document title, meta description, heading, what the product is, who it is for, and its current status.              |
| `site.notFound.*`         | Public site not-found page: document title, heading, explanation, and the link back to the landing page.                                      |

## Adding wording

Add the key and its English text to `src/en.ts`. Keys are grouped by surface
and screen. Use `{productName}` instead of writing the product name, and a
`{name}` placeholder for any value the screen supplies.

## Adding a language

1. Create `src/<code>.ts` exporting an object typed as `Partial<Catalogue>`.
   It may cover only some keys; the rest fall back to English.
2. Add it to `catalogues` in `src/catalogues.ts` under its language code.

No screen changes.

## Commands

Run from the repository root.

| Command                             | What it does                                               |
| ----------------------------------- | ---------------------------------------------------------- |
| `pnpm --filter @app/i18n test`      | Runs the unit tests.                                       |
| `pnpm --filter @app/i18n typecheck` | Type-checks the package, its tests and the README example. |
