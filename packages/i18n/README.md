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

The catalogue's `product.name` entry, in `src/en.ts`, is the product's
display name where nothing else is said. It is a **codename**. Every other
message refers to the name with the `{productName}` placeholder, which the
lookup fills in. A unit test fails if the name is written into any other
entry, and a tool test (`scripts/product-name.test.mjs`) if it is written
anywhere else in the repository's code.

A deployment runs under **another name, which is written nowhere in this
repository**. It is a setting of the build, `PRODUCT_NAME`, and it reaches
the wording in one way only: the lookup is created with it, as
`createTranslator(languages, undefined, { productName })` (the first example
below shows it).

With a product name, `t('product.name')` returns that name and `{productName}`
is filled with it in every message. With none (or only spaces), the
catalogue's entry is used. Nothing replaces text after a message has been
looked up, and no screen or email holds a name of its own. Each surface
creates its one lookup this way:

| Surface     | Where the lookup is created             | Where the name comes from                                                                                        |
| ----------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Public site | `apps/site/src/wording.ts`              | `PRODUCT_NAME` in the environment of the build that renders the pages.                                           |
| Member app  | `apps/member/src/i18n.ts`               | The configuration Expo compiles into the app, where `apps/member/app.config.ts` puts the build's `PRODUCT_NAME`. |
| API         | `apps/api/src/modules/sign-in/email.ts` | `PRODUCT_NAME` in the service's configuration, which a deployment's web image hands it.                          |

A developer's machine, the tests, the Pages preview and the Android debug
build are given no name and show the catalogue's. `deploy/README.md` says
how a deployment is given one, and what refuses a deployment without.

**What a supplied name may be** is decided here, in `src/product-name.ts`,
for the tool that builds a deployment and for the API alike:

- `productNameProblem(name)`: `null` for unaccented letters and digits in
  words joined by single spaces or single hyphens, of at most
  `PRODUCT_NAME_MAX_LENGTH` (30) characters; otherwise `'characters'` or
  `'too_long'`. The name is also the name emails are sent under, written
  before the sending address without quoting, and none of these characters
  needs quoting there. `PRODUCT_NAME_RULE` is the rule as a sentence.
- `isCatalogueProductName(name)`: whether a name is the catalogue's own, in
  any letter case, alone or as one of the words. A deployment's build and
  its API refuse such a name: a deployment never runs under the codename.

The catalogue's own name is held to the same form: the API's tests fail
when it would not pass, since it is what a developer's service sends under.

## Entry points

### `@app/i18n`

| Export                                                                                                                                        | What it is                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createTranslator(requested?, catalogues?, settings?)`                                                                                        | Returns `{ locale, t }`. `t(key, params?)` gives the wording for a key with `{name}` placeholders filled in. `locale` is the supported locale that was matched, for the declared page language. `settings.productName` is the name a build supplies; see above. |
| `productNameProblem`, `isCatalogueProductName`, `PRODUCT_NAME_SETTING`, `PRODUCT_NAME_MAX_LENGTH`, `PRODUCT_NAME_RULE`                        | What a supplied product name may be, and the name of the setting it is read from.                                                                                                                                                                               |
| `resolveLocale(requested, catalogues?)`                                                                                                       | Matches a language tag, or a list of them in order of preference, to a supported locale. `hi-IN` matches `hi`. No match gives `en`.                                                                                                                             |
| `en`, `catalogues`, `fallbackLocale`                                                                                                          | The English catalogue, all shipped catalogues, and `'en'`.                                                                                                                                                                                                      |
| `MessageKey`, `Catalogue`, `Catalogues`, `Locale`, `MessageParams`, `Translator`, `TranslatorSettings`, `LocaleRequest`, `ProductNameProblem` | Types. `MessageKey` is the union of every key, so a mistyped key is a compile error.                                                                                                                                                                            |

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

/** The product name is filled in: the catalogue's, when the lookup was created with no other. */
export const body = t('member.cannotConnect.body');

/**
 * A build that was given a name of its own creates the lookup with it. The
 * name comes from the build's setting, never from a line of code: this one
 * is an example.
 */
export function wordingFor(productName: string | undefined) {
  return createTranslator('en', undefined, { productName });
}
```

Values the screen or the email supplies:

```ts
// examples/values.ts
// Messages that need a value from the screen or the email take it by name.
import { createTranslator } from '@app/i18n';

const { t } = createTranslator('en');

/** "The code works for 10 minutes." */
export const validity = t('member.code.validity', { minutes: 10 });

/**
 * A message with a number has one entry for 1 and one for any other number,
 * so the sentence reads properly either way.
 */
export function waitMessage(minutes: number | undefined): string {
  if (minutes === undefined) return t('member.error.tooManyRequests.later');
  return minutes === 1
    ? t('member.error.tooManyRequests.one')
    : t('member.error.tooManyRequests.many', { minutes });
}

/**
 * The email carrying a sign-in code: a neutral subject, and one entry per
 * paragraph of the body. Three neutral paragraphs come before the code, so
 * that a locked phone, which shows how a message starts, shows neither the
 * code nor the product name.
 */
export function signInEmail(code: string, contactAddress: string, replyDays: number) {
  return {
    subject: t('email.signIn.subject'),
    text: [
      t('email.signIn.opening'),
      t('email.signIn.validity', { minutes: 10 }),
      t('email.signIn.neverShare'),
      t('email.signIn.code', { code }),
      t('email.signIn.notRequested'),
      t('email.contact.address', { contactAddress }),
      replyDays === 1
        ? t('email.contact.replyTime.one')
        : t('email.contact.replyTime.many', { days: replyDays }),
    ].join('\n\n'),
  };
}
```

## What the catalogue covers

| Keys                      | Used for                                                                                                                                                                                                                                                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `product.name`            | The product's display name where a build supplies no other: a codename.                                                                                                                                                                                                                                                                           |
| `member.home.*`           | Member app home screen: the product name, a statement that the service is being prepared, the address the person is signed in with (`signedInAs`) and the way to their account (`account`).                                                                                                                                                       |
| `member.loading.*`        | Member app start-up, announced to screen readers.                                                                                                                                                                                                                                                                                                 |
| `member.cannotConnect.*`  | Member app when the service cannot be reached: title, explanation, retry button. A form that cannot reach the service says `member.cannotConnect.body` too.                                                                                                                                                                                       |
| `member.updateRequired.*` | Member app on Android and iOS when the installed version is no longer supported: title, explanation, and one store button label per platform.                                                                                                                                                                                                     |
| `member.email.*`          | The email address field wherever it appears: `label`, the `advice` to use a personal address and why, and `invalid` for text that is not an address.                                                                                                                                                                                              |
| `member.contact.*`        | How to reach us, on the sign-in screen: `address`, and `replyTime.one` or `replyTime.many`.                                                                                                                                                                                                                                                       |
| `member.documents.*`      | Link labels for the terms and the full privacy notice. The addresses come from `/v1/config`.                                                                                                                                                                                                                                                      |
| `member.form.sending`     | Announced while a form is being sent.                                                                                                                                                                                                                                                                                                             |
| `member.error.*`          | Answers that can follow any form: `tooManyRequests.one`, `.many` and `.later` (no wait known), and `unexpected`.                                                                                                                                                                                                                                  |
| `member.invitation.*`     | The invitation screen: title, explanation, the code field and its error, the continue button, the checking announcement, the one "no longer valid" message (`notValid.title`, `notValid.body`) and the sign-in link.                                                                                                                              |
| `member.signUp.*`         | The sign-up screen: title, introduction, the short notice (`notice.title`, `.collected`, `.use`, `.withdraw`, `.contact`, `.complain`), the three boxes (`age`, `emailUse`, `terms`, each with `label` and `missing`), the button, `outOfDate` when the documents changed, `unavailable` when sign-up cannot be offered, and the link to sign-in. |
| `member.signIn.*`         | The sign-in screen: title, introduction, the button, `again` for a session that ended during use, and the note and link for a person with an invitation.                                                                                                                                                                                          |
| `member.code.*`           | Entering a code: title, explanation, `validity`, the field and its error, the button, the one `notAccepted` message, `expired` for the app's own timer, `sendAgain`, `sentAgain`, `noEmail` and `changeEmail`.                                                                                                                                    |
| `member.account.*`        | The account screen: title, the address and joining date, the three agreements (`agreements.age18OrOver`, `.emailUse`, `.terms`) with `agreements.when`, `contact` (how to reach us and ask for a copy of what we hold), sign out, delete, and the way back.                                                                                       |
| `member.deleteAccount.*`  | Deleting the account: what is `removed`, what is `kept` and `why`, the `copies` that outlast deletion elsewhere (backups and the email service's records), `cannotUndo`, the `confirmation` sentence and buttons, the code screen (`code.title`, `.body`, `.sentAgain`, `.submit`) and the final screen (`done.title`, `.body`, `.action`).       |
| `email.signIn.*`          | The email carrying a code to sign in or to finish creating an account: `subject`, then `opening`, `validity`, `neverShare`, `code` and `notRequested`, one per paragraph, sent in that order.                                                                                                                                                     |
| `email.deleteAccount.*`   | The email carrying a code to confirm deleting an account, with the same six entries in its own wording.                                                                                                                                                                                                                                           |
| `email.contact.*`         | The end of every email: `address`, and `replyTime.one` or `replyTime.many`.                                                                                                                                                                                                                                                                       |
| `site.landing.*`          | Public site landing page: document title, meta description, heading, what the product is, who it is for, and its current status.                                                                                                                                                                                                                  |
| `site.notFound.*`         | Public site not-found page: document title, heading, explanation, and the link back to the landing page.                                                                                                                                                                                                                                          |

### Values a message needs

`{productName}` is filled in by the lookup, with the name it was created
with or the catalogue's. Every other placeholder is a value the screen or the
email passes to `t`. A test fails if a message uses a
placeholder that is not listed for it in `test/placeholders.ts`.

| Placeholder        | In                                                                                                                  | What to pass                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `{email}`          | `member.home.signedInAs`, `member.code.body`, `member.deleteAccount.confirmation`, `member.deleteAccount.code.body` | The email address, as the person typed it or as the account gives it.                                                 |
| `{contactAddress}` | `member.contact.address`, `member.signUp.notice.contact`, `member.account.contact`, `email.contact.address`         | The contact email address, from configuration.                                                                        |
| `{days}`           | `member.contact.replyTime.many`, `email.contact.replyTime.many`                                                     | The number of working days within which we reply, from configuration. Use `replyTime.one` for 1.                      |
| `{days}`           | `member.signUp.notice.withdraw`, `member.deleteAccount.kept`, `member.deleteAccount.done.body`                      | `CLOSED_ACCOUNT_RETENTION_DAYS` from `@app/contract`.                                                                 |
| `{minutes}`        | `member.code.validity`, `email.signIn.validity`, `email.deleteAccount.validity`                                     | `SIGN_IN_CODE_LIFETIME_MINUTES` from `@app/contract`.                                                                 |
| `{minutes}`        | `member.error.tooManyRequests.many`                                                                                 | The wait in whole minutes, rounded up from `retryAfterSeconds`. Use `.one` for 1 and `.later` when no wait was given. |
| `{date}`           | `member.account.joined`, `member.account.agreements.when`                                                           | The date, written out for the person's locale.                                                                        |
| `{version}`        | `member.account.agreements.when`                                                                                    | The version of what was agreed to, from the account.                                                                  |
| `{code}`           | `email.signIn.code`, `email.deleteAccount.code`                                                                     | The six-digit code. It appears in no other entry, and in no subject.                                                  |

### Rules the sign-in wording follows

- One message for a code that did not work (`member.code.notAccepted`) and one
  for an invitation that cannot be used (`member.invitation.notValid.*`).
  Neither says why.
- The code screen never says outright that an email was sent, because the
  screen is the same for an address that cannot sign in.
- Email subjects contain no code, no placeholder and no product name, and do
  not say what the product is for: a subject can be read on a locked phone.
- The body of an email with a code says three things before the line with
  the code: a neutral first line (`opening`), how long the code works
  (`validity`) and that it must be given to nobody, us included
  (`neverShare`). A locked phone and the email service's own list of sent
  emails both show how a message starts, about 50 to 140 characters of it.
  So those three entries are neutral in the same way as a subject, never use
  `{productName}`, and together are at least 150 characters long. The
  product is first named on the line with the code (`code`), which ends with
  the code.
- The short notice on the sign-up screen is information. The person is not
  asked to accept it; the three boxes are separate.
- The notice says everything that is kept, not only the address, and that a
  record stays for a time after an account is deleted. The delete screen
  gives both reasons for that record, straight after saying what it holds,
  and says the first is not yet settled. Only after the reasons does it say
  what deletion cannot reach at once: backup copies, and the email service's
  own record of the emails it delivered. In the other order the reasons read
  as if they were about the backups.
  A coded form of an address is never called anonymous.

### The wording people agree to

The short notice (`member.signUp.notice.*`) and the labels of the three boxes
(`member.signUp.age.label`, `member.signUp.emailUse.label`,
`member.signUp.terms.label`) are what a person is shown and agrees to. The
service records each agreement with a version, and that version stands for
these exact words. `test/agreed-wording.test.ts` holds the words and fails
when any of them changes: this wording is what people agree to, so when it
changes, raise the document versions in the API's settings
(`DOCUMENT_PRIVACY_NOTICE_VERSION`, `DOCUMENT_AGE_DECLARATION_VERSION`,
`DOCUMENT_TERMS_VERSION`) and then update the pinned text.

## Adding wording

Add the key and its English text to `src/en.ts`. Keys are grouped by surface
and screen. Use `{productName}` instead of writing a product name, the
catalogue's or any other, and a
`{name}` placeholder for any value the screen supplies; list that placeholder
in `test/placeholders.ts` and in the table above. For a sentence with a
number, write one entry for 1 and one for any other number (`.one`, `.many`).
Write plain English, in full sentences, for readers aged 40 to 65.

## Adding a language

1. Create `src/<code>.ts` exporting an object typed as `Partial<Catalogue>`.
   It may cover only some keys; the rest fall back to English.
2. Add it to `catalogues` in `src/catalogues.ts` under its language code.

No screen changes.

## Commands

Run from the repository root.

| Command                             | What it does                                                |
| ----------------------------------- | ----------------------------------------------------------- |
| `pnpm --filter @app/i18n test`      | Runs the unit tests.                                        |
| `pnpm --filter @app/i18n typecheck` | Type-checks the package, its tests and the README examples. |
