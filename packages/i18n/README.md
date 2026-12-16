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

A second entry point, `@app/i18n/facts`, holds what the privacy notice
states as fact: how long each thing is kept, where, and which companies are
involved. It is data, not wording; see [The privacy notice's
facts](#the-privacy-notices-facts). A third, `@app/i18n/documents`, renders
the terms and the privacy notice from the catalogue and those facts, and
holds their versions; see [The terms and the privacy
notice](#the-terms-and-the-privacy-notice). A fourth, `@app/i18n/notices`,
holds the wording of the emails the API's `members:notify` sends to every
member; see [The notices to every member](#the-notices-to-every-member). A
fifth, `@app/i18n/demo`, holds the wording of the clickable demo of the
member app that the Pages preview serves (`apps/member/demo`), and only the
demo imports it, so the member app's normal export carries none of it.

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

## The person responsible

The terms and the privacy notice name the person who runs the service and
the city in India where that person is based, and the member app's sign-up
screen says the name (`member.signUp.notice.who`), because the sentence a
person agrees to there names only a product. Both are **settings of the
build, written nowhere in this repository**: `RESPONSIBLE_PERSON_NAME` and
`RESPONSIBLE_PERSON_CITY`.

`src/responsible-person.ts` decides what a supplied one may be, once, for
the tool that builds a deployment (`deploy/tools/settings.mjs`), for the
code that renders the documents and for the sign-up screen: letters in any
script with full stops, apostrophes and hyphens, in words joined by single
spaces, at most 100 characters. `responsiblePersonNameOrPlaceholder` gives
the name a build supplied, or `[full name]`: a developer's machine, the
tests and the Pages preview show the placeholder, and a deployment's build
refuses to go on without the two settings, so the placeholder reaches
nobody who is asked to agree to anything. The member app reads the name as
it reads the product's: `apps/member/app.config.ts` puts the build's
setting into the configuration Expo compiles into the app, and
`apps/member/src/i18n.ts` reads it there. The API is told neither.

## Entry points

### `@app/i18n`

| Export                                                                                                                                                                                                   | What it is                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createTranslator(requested?, catalogues?, settings?)`                                                                                                                                                   | Returns `{ locale, t }`. `t(key, params?)` gives the wording for a key with `{name}` placeholders filled in. `locale` is the supported locale that was matched, for the declared page language. `settings.productName` is the name a build supplies; see above. |
| `productNameProblem`, `isCatalogueProductName`, `PRODUCT_NAME_SETTING`, `PRODUCT_NAME_MAX_LENGTH`, `PRODUCT_NAME_RULE`                                                                                   | What a supplied product name may be, and the name of the setting it is read from.                                                                                                                                                                               |
| `responsiblePersonDetailProblem`, `responsiblePersonNameOrPlaceholder`, `RESPONSIBLE_PERSON_NAME_SETTING`, `RESPONSIBLE_PERSON_CITY_SETTING`, the two `…_PLACEHOLDER`s, `RESPONSIBLE_PERSON_DETAIL_RULE` | The name and city of the person who runs the service, as settings of a build: what a supplied one may be, and what is shown without one. See [The person responsible](#the-person-responsible).                                                                 |
| `resolveLocale(requested, catalogues?)`                                                                                                                                                                  | Matches a language tag, or a list of them in order of preference, to a supported locale. `hi-IN` matches `hi`. No match gives `en`.                                                                                                                             |
| `en`, `catalogues`, `fallbackLocale`                                                                                                                                                                     | The English catalogue, all shipped catalogues, and `'en'`.                                                                                                                                                                                                      |
| `MessageKey`, `Catalogue`, `Catalogues`, `Locale`, `MessageParams`, `Translator`, `TranslatorSettings`, `LocaleRequest`, `ProductNameProblem`                                                            | Types. `MessageKey` is the union of every key, so a mistyped key is a compile error.                                                                                                                                                                            |

### `@app/i18n/facts`

See [The privacy notice's facts](#the-privacy-notices-facts). It is separate
from `@app/i18n` so that an app which only shows wording does not carry it.
It and `@app/i18n/documents` are the only parts of this package that import
`@app/contract`.

### `@app/i18n/documents`

See [The terms and the privacy notice](#the-terms-and-the-privacy-notice).
It imports the facts and holds the whole text of both documents, so it is
for the site that renders the pages and for tools, **not for the member
app**: see [What the member app does not
carry](#what-the-member-app-does-not-carry).

### `@app/i18n/notices`

`noticesEn` and `NoticeMessageKey`: the wording of each email sent to every
member. Only the API imports it. See [The notices to every
member](#the-notices-to-every-member).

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

| Keys                      | Used for                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `product.name`            | The product's display name where a build supplies no other: a codename.                                                                                                                                                                                                                                                                                        |
| `member.home.*`           | Member app home screen: the product name, a statement that the service is being prepared, the address the person is signed in with (`signedInAs`) and the way to their account (`account`).                                                                                                                                                                    |
| `member.loading.*`        | Member app start-up, announced to screen readers.                                                                                                                                                                                                                                                                                                              |
| `member.cannotConnect.*`  | Member app when the service cannot be reached: title, explanation, retry button. A form that cannot reach the service says `member.cannotConnect.body` too.                                                                                                                                                                                                    |
| `member.updateRequired.*` | Member app on Android and iOS when the installed version is no longer supported: title, explanation, and one store button label per platform.                                                                                                                                                                                                                  |
| `member.email.*`          | The email address field wherever it appears: `label`, the `advice` to use a personal address and why, and `invalid` for text that is not an address.                                                                                                                                                                                                           |
| `member.contact.*`        | How to reach us, on the sign-in screen: `address`, and `replyTime.one` or `replyTime.many`.                                                                                                                                                                                                                                                                    |
| `member.documents.*`      | Link labels for the terms and the full privacy notice, on the sign-up, sign-in and account screens, and `cannotOpen`, on sign-up: what to do if a document does not open. The addresses come from `/v1/config`.                                                                                                                                                |
| `member.form.sending`     | Announced while a form is being sent.                                                                                                                                                                                                                                                                                                                          |
| `member.error.*`          | Answers that can follow any form: `tooManyRequests.one`, `.many` and `.later` (no wait known), and `unexpected`.                                                                                                                                                                                                                                               |
| `member.invitation.*`     | The invitation screen: title, explanation, the code field and its error, the continue button, the checking announcement, the one "no longer valid" message (`notValid.title`, `notValid.body`) and the sign-in link.                                                                                                                                           |
| `member.signUp.*`         | The sign-up screen: title, introduction, the short notice (`notice.title`, `.collected`, `.use`, `.delivery`, `.withdraw`, `.contact`, `.complain`), the three boxes (`age`, `emailUse`, `terms`, each with `label` and `missing`), the button, `outOfDate` when the documents changed, `unavailable` when sign-up cannot be offered, and the link to sign-in. |
| `member.signIn.*`         | The sign-in screen: title, introduction, the button, `again` for a session that ended during use, and the note and link for a person with an invitation.                                                                                                                                                                                                       |
| `member.code.*`           | Entering a code: title, explanation, `validity`, the field and its error, the button, the one `notAccepted` message, `expired` for the app's own timer, `sendAgain`, `sentAgain`, `noEmail` and `changeEmail`.                                                                                                                                                 |
| `member.account.*`        | The account screen: title, the address and joining date, the three agreements (`agreements.age18OrOver`, `.emailUse`, `.terms`) with `agreements.when` (or `agreements.whenDraft` for a draft version), `contact` (how to reach us and ask for a copy of what we hold), sign out, delete, and the way back.                                                    |
| `member.deleteAccount.*`  | Deleting the account: what is `removed`, what is `kept` and `why`, the `copies` that outlast deletion elsewhere (backups and the email service's records), `cannotUndo`, the `confirmation` sentence and buttons, the code screen (`code.title`, `.body`, `.sentAgain`, `.submit`) and the final screen (`done.title`, `.body`, `.action`).                    |
| `email.signIn.*`          | The email carrying a code to sign in or to finish creating an account: `subject`, then `opening`, `validity`, `neverShare`, `code` and `notRequested`, one per paragraph, sent in that order.                                                                                                                                                                  |
| `email.deleteAccount.*`   | The email carrying a code to confirm deleting an account, with the same six entries in its own wording.                                                                                                                                                                                                                                                        |
| `email.contact.*`         | The end of every email: `address`, and `replyTime.one` or `replyTime.many`.                                                                                                                                                                                                                                                                                    |
| `country.*`               | The name of a country in words, by its two-letter code (`country.US` is "the United States"), written so that "a company in {country}" reads properly.                                                                                                                                                                                                         |
| `site.privacy.*`          | The privacy notice, in sections; see [The terms and the privacy notice](#the-terms-and-the-privacy-notice). Rendered by `@app/i18n/documents`, never looked up by a page.                                                                                                                                                                                      |
| `site.terms.*`            | The terms, in sections, rendered the same way.                                                                                                                                                                                                                                                                                                                 |
| `site.landing.*`          | Public site landing page: document title, meta description, heading, what the product is, who it is for, its current status, and the labels of its links to the two documents (`documents.terms`, `documents.privacyNotice`).                                                                                                                                  |
| `site.document.*`         | The page around the terms and the privacy notice, which no version covers: the draft statement (`draft.title`, `draft.body`), the version line (`version.inForce`, `version.takesEffect`, `version.untilThen`), `contents`, the list of what changed (`changeLog.*`) and the link home.                                                                        |
| `site.notFound.*`         | Public site not-found page: document title, heading, explanation, and the link back to the landing page.                                                                                                                                                                                                                                                       |

### Values a message needs

`{productName}` is filled in by the lookup, with the name it was created
with or the catalogue's. Every other placeholder is a value the screen or the
email passes to `t`. A test fails if a message uses a
placeholder that is not listed for it in `test/placeholders.ts`. The entries
of the two documents (`site.privacy.*`, `site.terms.*`) are filled in by
their renderer and are listed there too, not in the table below.

| Placeholder        | In                                                                                                                  | What to pass                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `{email}`          | `member.home.signedInAs`, `member.code.body`, `member.deleteAccount.confirmation`, `member.deleteAccount.code.body` | The email address, as the person typed it or as the account gives it.                                                 |
| `{contactAddress}` | `member.contact.address`, `member.signUp.notice.contact`, `member.account.contact`, `email.contact.address`         | The contact email address, from configuration.                                                                        |
| `{days}`           | `member.contact.replyTime.many`, `email.contact.replyTime.many`                                                     | The number of working days within which we reply, from configuration. Use `replyTime.one` for 1.                      |
| `{days}`           | `member.signUp.notice.withdraw`, `member.deleteAccount.kept`, `member.deleteAccount.done.body`                      | `CLOSED_ACCOUNT_RETENTION_DAYS` from `@app/contract`.                                                                 |
| `{emailDays}`      | `member.signUp.notice.delivery`, `member.deleteAccount.copies`                                                      | `EMAIL_SERVICE_RETENTION_DAYS` from `@app/contract`.                                                                  |
| `{emailCountry}`   | `member.signUp.notice.delivery`                                                                                     | The country's name from the catalogue: ``t(`country.${EMAIL_SERVICE_COUNTRY}`)``, with the code from `@app/contract`. |
| `{minutes}`        | `member.code.validity`, `email.signIn.validity`, `email.deleteAccount.validity`                                     | `SIGN_IN_CODE_LIFETIME_MINUTES` from `@app/contract`.                                                                 |
| `{minutes}`        | `member.error.tooManyRequests.many`                                                                                 | The wait in whole minutes, rounded up from `retryAfterSeconds`. Use `.one` for 1 and `.later` when no wait was given. |
| `{date}`           | `member.account.joined`, `member.account.agreements.when`, `.whenDraft`                                             | The date, written out for the person's locale.                                                                        |
| `{version}`        | `member.account.agreements.when`, `.whenDraft`                                                                      | The version of what was agreed to, from the account.                                                                  |
| `{code}`           | `email.signIn.code`, `email.deleteAccount.code`                                                                     | The eight-digit code. It appears in no other entry, and in no subject.                                                |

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
  record stays for a time after an account is deleted. It says which
  country the company that delivers the emails is in and how long that
  company keeps each one. The delete screen gives both reasons for that
  record, straight after saying what it holds: first what the record is
  evidence of, then the rule that may apply, and that it is not yet certain
  that it does. Only after the reasons does it say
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
changes, raise the version in `src/documents/versions.ts` (the privacy
notice's for the short notice and the consent to the use of the email
address, the age declaration's, the terms' for the terms box) and then
update the pinned text. A deployment's API is told those versions
(`DOCUMENT_PRIVACY_NOTICE_VERSION`, `DOCUMENT_AGE_DECLARATION_VERSION`,
`DOCUMENT_TERMS_VERSION`) by `deploy/tools/settings.mjs`, which reads them
from `src/documents/versions.ts` in the same build that renders the pages, so
nobody types them; the build stops if one is given that differs, or if a
page does not say, in its `document-version` meta element
(`documentPageMeta`), the version the API is told. Only a developer's
`apps/api/.env.example` still holds them, and is changed by hand.

## The terms and the privacy notice

Both documents are entries of a catalogue of their own, in sections:
`site.terms.*` and `site.privacy.*`, in `src/documents/en.ts`.
`src/documents/` arranges them and fills in every number, company and
place, so a page lays out what it is given and holds no wording and no
number of its own. The pages are `/terms` and `/privacy` of the public
site (`apps/site/README.md`, "The terms and the privacy notice"): the words
around the text, such as the draft statement and the version line, are the
product catalogue's `site.document.*`, which no version covers.

**The privacy notice is one page in three parts**, and a rendered section
says which it belongs to (`section.part`):

| Part       | What it is                                                                                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `summary`  | "In short": eight lines that are honest on their own.                                                                                                                                                                          |
| `main`     | Who is responsible, what is kept (one paragraph, a sentence for each group of the inventory), and so on to what a person agrees to when they join. Held to 1,500 words, so it says what a person most needs of each matter.    |
| `fullList` | "The full list" (`partHeadings.fullList`): every record item by item with why it is kept, and under headings of their own the detail the main part leaves to it. Nothing was left out of the notice to make the main part fit. |

The terms are one `main` part.

```ts
// examples/documents.ts
// The terms and the privacy notice are rendered for a page to lay out. The
// page gives the settings of its build; whatever is missing is shown as a
// placeholder in square brackets and named, and the page is then a draft.
import type { RenderedDocument } from '@app/i18n/documents';
import {
  documentParts,
  documentVersionVariables,
  documentWordCount,
  publicationProblems,
  renderPrivacyNotice,
  renderTerms,
  versionStanding,
} from '@app/i18n/documents';
import { factsToConfirm } from '@app/i18n/facts';

/** The settings of the build that renders the pages, such as its environment. */
export function documentsFor(settings: Readonly<Record<string, string | undefined>>) {
  const privacyNotice = renderPrivacyNotice({ settings });
  const terms = renderTerms({ settings });

  return {
    privacyNotice,
    terms,
    /**
     * What a build that publishes the documents refuses to go on with, one
     * sentence each and never a value: a detail of the person responsible
     * that no setting supplied, a fact the text uses that nobody has
     * confirmed, a version that is still a draft, or a reply time that
     * could be longer than the full answer to a complaint.
     */
    notPublishable: publicationProblems(settings),
    /** The facts that keep the privacy notice a draft. */
    toConfirm: factsToConfirm(privacyNotice.factIds).map(({ fact }) => fact),
  };
}

/**
 * The parts of a document, for a page to set apart: the notice's summary
 * ("In short"), its main part, and "The full list", which has a heading of
 * its own. The terms are one main part. Each section has an `id` for a
 * link, a heading, and blocks in the order they are read.
 */
export function partsOf(document: RenderedDocument) {
  return documentParts
    .map((part) => ({
      part,
      heading: document.partHeadings[part] ?? null,
      sections: document.sections.filter((section) => section.part === part),
      words: documentWordCount(document, part),
    }))
    .filter(({ sections }) => sections.length > 0);
}

/**
 * The paragraphs and list entries of a draft that rest on a fact nobody has
 * confirmed yet. Each already says so in its own text, with "[to be
 * confirmed]" after the sentence or a placeholder in square brackets; a
 * page may set them apart as well.
 */
export function unconfirmedTextOf(document: RenderedDocument): string[] {
  return document.sections
    .flatMap((section) => section.blocks)
    .flatMap((block) =>
      block.kind === 'paragraph' ? [block] : block.kind === 'list' ? block.items : [],
    )
    .filter((entry) => entry.toConfirm !== undefined)
    .map((entry) => entry.text);
}

/**
 * How a page words the line under the title: nothing in force for a draft;
 * "in force since" a date; or, for a version that was approved and
 * published and takes effect later, when it takes effect and which version
 * applies until then.
 */
export function standingOf(document: RenderedDocument, today: `${number}-${number}-${number}`) {
  const { version } = document;
  return {
    standing: versionStanding(version, today),
    version: version.label,
    takesEffectOn: version.effectiveDate,
    publishedOn: version.publishedDate,
    untilThen: version.previous?.label ?? null,
  };
}

/** `{ DOCUMENT_TERMS_VERSION: 'draft-3', … }`: what a deployment's API is told (deploy/tools/settings.mjs). */
export const versionsForADeployment = documentVersionVariables();
```

| Export                                                                                                                                                    | What it is                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `renderPrivacyNotice(options?)`, `renderTerms(options?)`                                                                                                  | A `RenderedDocument`: `title`, `version`, `changeLog`, `sections` (each an `id`, a `part`, a `heading` and `blocks`), `partHeadings`, `placeholders`, `factIds`, `unconfirmedFacts` and `toConfirmMarker`. `options.settings` is the build's environment.                    |
| `documentParts`, `DocumentPart`                                                                                                                           | `summary`, `main`, `fullList`: the parts a document is read in.                                                                                                                                                                                                              |
| `Block`                                                                                                                                                   | A `paragraph`, a `subheading`, a `list` (items with `text` and sometimes a `term`), or a `quotation` (words shown elsewhere in the product, repeated exactly). A paragraph and a list item carry `toConfirm` while a sentence in them rests on an unconfirmed fact.          |
| `RenderedVersion`, `versionStanding(version, today)`, `publishedDateOf`                                                                                   | The version a document is at: its label, whether it is a draft, the day it was published and the day it takes effect, whether that is later, and the approved version before it. `versionStanding` says whether it is a draft, in force, or not yet in force on a given day. |
| `countWords(text)`, `documentWordCount(document, part?)`, `documentLines(document, part?)`                                                                | The counting rule, the count of a document or of one part, and the lines that are counted. See below.                                                                                                                                                                        |
| `documentSentences(document, part?)`, `longestSentence(document)`, `documentLimits`                                                                       | The sentences of a document, the longest one, and the limits the tests hold.                                                                                                                                                                                                 |
| `readDocumentDetails(settings)`, `documentDetailSettings`, `documentDetailPlaceholders`                                                                   | The details of the person responsible, the setting each is read from, and what is shown in place of a missing one.                                                                                                                                                           |
| `privacyNoticeFactIds`, `termsFactIds`                                                                                                                    | The deployment facts each text depends on: exactly these. Pass them to `factsToConfirm`.                                                                                                                                                                                     |
| `documentHistory`, `documentVersions()`, `documentVersionVariables()`, `documentPageMeta`, `currentVersion`, `isDraftVersion`, `versionHistoryProblems()` | The versions, held with the text, the settings a deployment's API is given, the meta elements a page names its version in, and what is wrong with the lists of versions.                                                                                                     |
| `PROFILES_ON`, `versionCovers`, `profilesSwitchProblems`, `profileAgreementNeedsRenewal`, `dateInIndia`, `noticeInventory`                                | The profiles switch, whether a version describes an addition, what stops profiles being switched on, whether a profile agreement must be given again, today's date in India, and the inventory items the current notice describes.                                           |
| `documentFingerprintInput(document)`, `versionProblem(document, fingerprint)`                                                                             | What a fingerprint is taken of, and whether a fingerprint is the current version's.                                                                                                                                                                                          |
| `publicationProblems(settings, sources?)`, `longestDaysToReply(workingDays)`                                                                              | What stops a build of the public site that publishes the documents, one sentence each, naming a setting, a fact or a version and never a value (`src/documents/publication.ts`); and the most days a reply within some working days can take, seven for every five.          |
| `deploymentProblems(settings, sources?)`, `detailProblems(settings, sources?)`, `anyDraftVersion(history?)`                                               | How a deployment's build presents the documents: as drafts with the real details while any version is a draft (held to `detailProblems` only), published once none is (held to `publicationProblems`). The founder's decision of 2026-12-01.                                 |
| `statedNumbers`                                                                                                                                           | The numbers the documents promise that are neither a period of the contract nor a fact: the age, the days of notice, the days within which a request is answered.                                                                                                            |
| `forbiddenClaims`, `claimsIn(text)`                                                                                                                       | The claims neither document may make, and which of them a text contains.                                                                                                                                                                                                     |
| `documentsEn`, `documentCatalogues`, `DocumentMessageKey`                                                                                                 | The documents' own entries; the catalogues the documents are rendered from, which are the product's and those together; and the union of every key of both.                                                                                                                  |

**The details of the person responsible** (full name, city, contact address,
working days to reply) and the product's name are settings of the build that
renders the pages: `RESPONSIBLE_PERSON_NAME`, `RESPONSIBLE_PERSON_CITY`,
`CONTACT_EMAIL`, `CONTACT_REPLY_DAYS` and `PRODUCT_NAME`. None is written in
this repository. A build without one shows `[full name]`, `[city]`,
`[contact address]` or `[number]` in its place and lists it in
`placeholders`.

**What the text may not do**, each held by a test:

- write a digit: every number is a constant of `@app/contract`, a fact, one
  of `statedNumbers` or a setting;
- say again what a screen says: the consent sentence, the age declaration
  and the delete screen's paragraphs are rendered from the entries those
  screens show. (The short notice of the sign-up screen is no longer
  repeated in the notice; a copy of that screen is kept with each version.);
- state a fact except through `@app/i18n/facts`: a sentence that says
  something is so is tied to its fact (`holds` and `resting` in
  `rendering.ts`), is written as expected while the fact is to confirm, and
  stops the rendering once the fact says otherwise;
- make one of the claims in `claims.ts`.

The summary of what is kept, the item-by-item list and what becomes of each
record when an account is deleted are rendered from the inventory. A new
place, outcome or group there needs its entry under `.place.*`, `.outcome.*`
or `.group.*`, or the package does not compile. A new item or purpose needs
its entries under `site.privacy.item.*` and `.purpose.*` in the version
that describes it: the renderer refuses to render a version that is
missing one, and `test/documents.test.ts` holds every item and purpose the
notice in force describes to having them. (They are not checked by the
compiler, because an item a later version adds has no entry until that
version is written; see below.)

**Something stored before the notice describes it** (decision 7 of
`add-member-profiles`). An inventory item may name, as `fromNotice`, an
addition of `noticeAdditions` in `@app/i18n/facts` (today `profiles`), and
an item may list in `laterHolds` what it holds only from such an addition
(a new kind of agreement in a column it already holds). A period of the
contract may be named in `laterContractPeriods`. None of these is in any
version of the notice, its fingerprint or its word count until a version
entry in `versions.ts` says it `adds` that addition; every later version
covers it too. `noticeInventory()` and `noticeContractPeriods()` are what
the current version describes. So code that stores something new can be
merged while the notice in force stays exactly as it is, and the version
that describes it is written later. An item may also say who besides the
person responsible and the person it is about can see it (`shownTo`):
today only the profile, shown to signed-in members.

### How a draft shows what is not confirmed

A sentence that rests on a fact nobody has confirmed yet must not read as
plain fact. So while a fact is to confirm:

- **the text says so itself.** Each sentence that rests on the fact is
  followed by `[to be confirmed]` (the document's `toConfirmMarker`, the
  entry `site.privacy.toConfirm.sentence`). Where the value is not known at
  all, the sentence holds a placeholder instead, such as `[for a time to be
confirmed]`, and gets no second mark. It is ordinary text in square
  brackets, so a person sees it whatever they read the page with, and a
  page has to do nothing for that;
- **the block names the facts**: a paragraph, and a list item, has
  `toConfirm`, the names of those facts, so that a page can set the block
  apart as well;
- **the rendering refuses** a fact that is to confirm and marks no
  sentence: whoever writes a sentence that reads a fact wraps it in
  `rendering.resting([...facts], text)`.

`unconfirmedFacts` lists what stands between a document and publication,
as before. A document that can be published has no mark, no placeholder
and an empty list. The markers are not counted as words.

A period that a company may never state can be **confirmed as not stated**:
the value `{ stated: false }`. The notice then says "The hosting company
does not say how long." in place of "Kept for 7 days.", and the fact no
longer holds publication up. That sentence names the hosting company, so it
is allowed only for a record that is in its systems, and only where the
entry gives the period a sentence of its own (`{kept}`).

### How the words are counted

One rule, in one function, `countWords`: **a word is anything between
spaces that holds a letter or a digit.** An email address, a number,
"do-not-send" and "[full" are one word each; a dash standing alone is none.

`documentWordCount(document, part?)` counts the lines of
`documentLines(document, part?)`:

- of a whole document: its title, the heading a part has of its own ("The
  full list"), each section's heading, each sub-heading, paragraph, list
  entry (with the name it starts with) and quotation;
- of one part: the same without the title, which belongs to no part;
- never the version line, the list of what changed or a draft statement,
  which belong to the page;
- never the `[to be confirmed]` after a sentence of a draft; a placeholder
  such as `[full name]` is counted as the words it is.

A longer name makes a longer document, so the tests hold each limit twice:
with placeholders, and with made-up details of a three-word name and a
two-word product name. `documentLimits` are the limits:

| Limit                | Words |                                                                                                                                                             |
| -------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `noticeMainWords`    | 1,500 | The main part of the notice.                                                                                                                                |
| `noticeSummaryWords` | 160   | "In short". **Planned: 130.** Its eight decided lines come to 154.                                                                                          |
| `noticeWords`        | 3,700 | The whole notice: the size it was measured at, rounded up to the next hundred. **4,175 from the version that adds profiles** (see below).                   |
| `termsWords`         | 1,000 | The terms. **Planned: 900.** The wording the reviews decided comes to 961.                                                                                  |
| `sentenceWords`      | 60    | The longest sentence of either. **Aimed at: 35.** Nine sentences of the notice are longer; the longest is a list written as one line. The terms keep to 35. |

The two planned numbers that are not met are listed as to do in
`test/documents.test.ts`: none of the decided wording was cut to meet them.

Three limits rise with the versions that describe profiles, rather than
cutting the wording the reviews of `add-member-profiles` gave (decided
under the founder's standing instruction on 2026-12-02): the main part of
the notice to 1,700, the whole notice to 4,175 and the terms to 1,325. They
rise when that text is published, not before: the test also holds the
notice to within a hundred words of its cap, which the notice in force
(3,677 words, draft-9) is not of 4,175. Until then they are `limits` of the pending
text.

### Versions

`src/documents/versions.ts` holds each version with a fingerprint of its
text: the entries, the periods, the facts and the text as rendered, without
the product's name or the details above. `test/document-versions.test.ts`
fails with "raise the version" when the text changes and the version does
not. To change a text: change it; add an entry at the end of the document's
list with a new version and `fingerprint: ''`; run the tests, which then
give the fingerprint to store. A version whose label begins with `draft` is
a draft, and all three are drafts until the founder approves the text.

**`PROFILES_ON`**, beside the versions, is whether profiles are on (decision
6 of `add-member-profiles`), `false` until a reviewed commit switches it.
`profilesSwitchProblems(today)` says what stops it, one sentence each: the
terms or the privacy notice in force is a draft, has not taken effect on
`today` (a date in India, `dateInIndia(now)`), or does not describe profiles
(`versionCovers(document, 'profiles')`). The API refuses to start with it on
while there is any, and `test/profiles-addition.test.ts` fails, so CI does.
A version's `freshAgreementNeeded` may be `'profiles'`: members with a
profile agree again in the app before their next save
(`profileAgreementNeedsRenewal`), and `members:notify` still emails everyone.

When a text is approved, the order matters, because the label is part of
what is fingerprinted: give the entry its dated label; store the
fingerprint the test then gives; have the founder read that build; and only
then record the approval, naming that version and that fingerprint.

**The date in a label is the day the version is published**, which is the
day members are told of a change. So an approved version of the kind
`change` must take effect at least 14 days later (`changeNoticeDays`):
`versionHistoryProblems()` refuses one that would not. The first version, a
`correction` of spelling or layout and an `urgentChange` are not held to
that. Between the two days the rendered `version` has `takesEffectLater:
true`, with `publishedDate`, `effectiveDate` and `previous`, the approved
version that applies until then: a page shows the new text and says when it
takes effect, which version applies until then to people who joined before
it was published, and that people who join from that day agree to the new
one, which is what the service already serves them.

### Text written before it is published

A version is published by being the last entry of its list, so a draft
that must not reach a deployment yet cannot be written into `src/en.ts` and
`versions.ts`: every deployment would show it, and its API would record it
with every new member's agreement. The versions that describe profiles are
such drafts, because profiles stay off until they are approved and in
force. They are written in **`src/documents/pending/profiles.ts`**, which
nothing served imports (`test/pending-profiles.test.ts` searches the
repository and fails on any import outside this package's tests); the
package's entry points do not export it either. It holds:

| Export                                             | What it is                                                                                                                          |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `documentEntries`                                  | Entries of `src/documents/en.ts` the new versions reword, under the key they replace, and the entries they add.                     |
| `versions`                                         | The entries `privacyNotice` `draft-10` and `terms` `draft-4` will have at the end of their lists, with fingerprints.                |
| `noticeEntries`                                    | Entries of `src/notices/en.ts` that change with them: both breach emails' lists of what is held, and the restore email's last line. |
| `screenEntries`                                    | Entries of `src/en.ts` that change with them: the delete screen says the profile goes too.                                          |
| `limits`                                           | The limits the published documents are held to where they differ from `documentLimits`: main part 1,700, notice 4,175, terms 1,325. |
| `pendingHistory`, `pendingSources`                 | The history with the two versions appended, and the sources the documents are rendered from once published.                         |
| `renderPendingPrivacyNotice`, `renderPendingTerms` | The two documents as they will read once published, for the tests and for reviewers.                                                |

The renderers already know the sections and sentences a later version adds:
a section listed in their `laterSections` (the notice's "Your profile", the
terms' "Profiles"), an item's `shownTo` sentence, and the hours within which
a complaint about a profile is acknowledged and the days within which it is
decided (`statedNumbers.grievanceAcknowledgeHours` and
`grievanceDecisionDays`, stated only by terms that describe profiles). Each appears only in a version
that covers its addition, so the documents in force render, fingerprint and
count exactly as before. `privacyNoticeSectionIdsAt(history)`,
`termsSectionIdsAt(history)` and `termsStatedNumbersAt(history)` give the
sections and numbers of the current version of a history.

`test/pending-profiles.test.ts` holds the pending text to the rules the
published text is held to: no digit, no product name, none of the claims,
"In short" within its words, every sentence within its limit, personal data
only in the terms' "Your data", the profile item shown to signed-in members
and the removed copy to nobody, the stored fingerprints, and the documents
in force unchanged. It writes out the limits the pending text is still
over; the list must be empty before it is published. The limits were raised
a second time (whole notice 4,175, terms 1,325) after the fixes of the
review of task 4.2, rather than cutting reviewed wording; the notice's
leaves room for quoting the profile box (step 5).

**Publishing it is one commit**, made when the founder approves the text:

1. Move each entry of `documentEntries` into `src/documents/en.ts`,
   replacing the entry of the same key where there is one, each with the
   comment above it.
2. Append `versions.terms` and `versions.privacyNotice` to the lists in
   `src/documents/versions.ts`, as the approval names them (a dated label
   changes the fingerprint: store the new one the test gives).
3. Set `documentLimits` to `limits` (`noticeMainWords`, `noticeWords`,
   `termsWords`), with the floors and expectations of
   `test/documents.test.ts` (its limits, the long sentences and the
   section lists now include profiles).
4. Move `noticeEntries` into `src/notices/en.ts` and `screenEntries` into
   `src/en.ts`.
5. Quote the box a member ticks to show a profile,
   `member.profile.agreement.label`, in the notice's "What you agree to"
   (a shared entry of the notice, like `member.signUp.emailUse.label`), and
   pin its words in `test/agreed-wording.test.ts` at the notice's version.
   Its words, as decided in the review of task 4.2: "I agree to the rules
   for profiles in the terms, and that {productName} may store my profile
   and show it to every signed-in member, as the privacy notice says." The
   fingerprint then changes, and the notice grows by those words: store the
   fingerprint the test gives, and count the words against the limits.
6. Move the tests of `test/pending-profiles.test.ts` that still apply into
   `test/documents.test.ts` and `test/profiles-addition.test.ts` (the notice
   in force is then draft-10), and delete the pending file and its test.
7. Run `pnpm --filter @app/i18n test`: apart from step 5, the fingerprints
   of the moved text are the stored ones, since the label, the entries and
   the rendering are the same.

### What the member app does not carry

The member app imports `@app/i18n` and nothing else of this package. The
text of the two documents is longer than everything else the product says,
and the member web app is already heavier than its budget, so:

- the documents' entries are not in `src/en.ts` but in
  `src/documents/en.ts`, which only `@app/i18n/documents` imports;
- `createTranslator` is typed by the catalogues it is given, so the
  documents are rendered from `documentCatalogues` (the product's entries
  and the documents' together) with keys of their own, `DocumentMessageKey`;
- `apps/member/e2e/bundle.spec.ts` fails if a sentence of either document
  is in the member web export, and the web image's build refuses such an
  export (`requireNoDocumentWording` in `deploy/tools/check-export.mjs`).

**Never import `@app/i18n/documents` or `@app/i18n/facts` in the member
app.** A screen that must say what a document says takes the entry both
show from `src/en.ts`, as the sign-up and delete screens do.

## The privacy notice's facts

The privacy notice must say what the service really does, and go on saying
it. So what it states as fact is held as data, in `src/facts/`, and tests
fail when the code or the deployment stops agreeing with that data. The
notice's numbers, companies and places are rendered from here and none is
typed into its text.

| File                  | What it holds                                                                                                                                                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deployment-facts.ts` | `deploymentFacts`: everything known about the deployment that no code enforces, such as how long backups are kept and where the email company is. `companies`: each company the service depends on. `emailSenderCompanies`: the company behind each sender. |
| `inventory.ts`        | `inventory`: every kind of record that holds something about a person, in the database and outside it: what it holds, whose it is, why, for how long, where, at which companies, and what becomes of it when an account is deleted.                         |
| `periods.ts`          | `contractPeriods`: the periods the service enforces itself, which are constants of `@app/contract`. `resolvePeriod` turns a reference into a length of time; `settingPeriod` reads one whose number is a build setting.                                     |
| `checks.ts`           | `factsToConfirm`, and the checks the tests run: `factProblems`, `companyProblems`, `inventoryProblems`, `emailSendersWithoutCompany`.                                                                                                                       |

```ts
// examples/facts.ts
// The privacy notice's facts are data. A period is looked up, never written
// a second time, and a fact that nobody has confirmed yet says who must.
import { deploymentFacts, factsToConfirm, inventory, resolvePeriod } from '@app/i18n/facts';

/** `{ amount: 90, unit: 'days' }`, from the contract's `SESSION_IDLE_DAYS`. */
export const idleLimit = resolvePeriod(inventory.sessions.periods.idleDays);

/** The page it was read on and the day, for the email company's 30 days. */
export const { source, checked } = deploymentFacts['emailCompany.messageRetention'];

/**
 * What stands between the notice and publication: one line for each fact
 * that is still to confirm, such as
 * "backups.region: founder, task 1.7 of deploy-invite-only-pilot".
 */
export const stillToConfirm = factsToConfirm().map(
  ({ fact, toConfirm }) =>
    `${fact}: ${toConfirm.by}, task ${toConfirm.tasks.join(' and ')} of ${toConfirm.change}`,
);
```

### A fact

Every entry of `deploymentFacts` has four things:

- **a value**, typed by its kind: a length of time, a company's name, a
  country, a place, whether something is so, or what a company's terms say
  it does with what we give it. `null` means it is not known. A length of
  time can also be `{ stated: false }`: the company was asked, or its pages
  were read, and it gives no period. That is an answer, so such a fact is
  not also marked to confirm;
- **a source**: what was read. A file of this repository, a company's page
  named in words (never as an address), a decision in a change's
  `design.md`, or, where nothing better exists, the record of where data
  lives itself;
- **the date it was checked**;
- **`toConfirm`**, while nobody has confirmed it: the change and the task
  that settle it, who does that task, and what must be found out.

The facts come from the record of where data lives in the design of
`deploy-invite-only-pilot`, and carry its source tags. Nothing in them has
been observed on a running service.

`factsToConfirm()` lists the facts that are still to confirm. **The notice
cannot be approved or published while a fact it depends on is one of them.**
A draft marks every sentence that rests on one (see [How a draft shows what
is not confirmed](#how-a-draft-shows-what-is-not-confirmed)). Nothing stops
a build yet: no page is built from these facts today. With no
argument the function looks at every fact, which is the safe answer; it also
takes the names of the facts a text really uses, which for the notice is
`privacyNoticeFactIds` of `@app/i18n/documents`.

A number is written once. A length of time that a build setting supplies,
such as the days within which people are answered, names its setting and
holds no number. Where a number has to exist a second time because code
needs it, a test holds the two together: the journal's limit in
`deploy/server/start-up.sh` and `logs.retention`; the contract's
`EMAIL_SERVICE_RETENTION_DAYS` and `emailCompany.messageRetention`; "within
about a week" on the delete screen and `backups.retention`.

**To change a fact:** read its source again; change the value and the date
together; remove `toConfirm` only when the person it names has confirmed it,
and take its line out of the list in `test/facts.test.ts` in the same
change. A fact taken from the provisioning checklist, and not from a real
account, stays to confirm until the founder has read it on that account
(`host.region`, `dnsCompany.receivesMemberData`). **At every new version of
the notice**, read again what a company's pages say and what is known of
the Data Protection Board (`dataProtectionBoard.knownToTakeComplaints`),
and change the date with it. **To add one:** write what is known, with its source and date. If
it is not known, write `value: null` with a `toConfirm`. Never guess, and
never write the real domain, the server's address, the contact address, the
founder's name or the name a deployment runs under.

### The inventory

Each item of `inventory` is one kind of record. Nothing in it is wording and
nothing in it is a number:

- every name (the item, each thing it `holds`, a purpose, a place, the
  group of the summary it belongs to) is an identifier. The sentence a
  person reads is a catalogue entry written against those names;
- every length of time is a reference, to a constant of `@app/contract` or
  to a fact, under the name the item's catalogue entry will use as its
  placeholder: the entry for `sessions` can say `{idleDays}`.

An item says where it is kept. Two places are in no company's systems, and
an item kept there names no company: the person's own browser, and the
founder's own notes (`ownNotes`: the list of requests, on paper or in a
file of the founder's own, never in a service).

**To store something new, change the inventory first.** Add a name to the
`holds` of the item it belongs to, or add an item. The API's test
`test/stored-data.test.ts` walks every table and column of the database and
fails until each is mapped, in `apps/api/test/support/stored-data.ts`, to
something an item holds, or is recorded there as not personal data with the
reason. Storing something new changes what the notice says, so it goes
through a change to the specs.

**To use another email service,** give it an entry in `companies`, with its
facts, and list its sender in `emailSenderCompanies`. The API's test
`test/email-companies.test.ts` fails while the API knows a sender that has
no company here.

### Where the tests are

| Test                                    | What it holds                                                                                                                                                                                                                                                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/facts.test.ts`                    | Every fact has a source and a date; every "to confirm" says who; the companies and the inventory fit together; a number stated in two places is the same in both.                                                                                                                                               |
| `test/documents.test.ts`                | The two documents as rendered: the notice's three parts, what each must say, the words shared with the screens, the facts the notice uses and how a draft marks the unconfirmed ones, the terms and personal data, how words are counted and the limits.                                                        |
| `test/responsible-person.test.ts`       | What a supplied name or city of the person responsible may be, and that the documents refuse exactly what the build tool refuses.                                                                                                                                                                               |
| `apps/member/e2e/bundle.spec.ts`        | The member web export holds no sentence of either document.                                                                                                                                                                                                                                                     |
| `test/document-versions.test.ts`        | The versions and their fingerprints: a changed word, period or fact asks for a new version; the product's name does not. A version that changes something takes effect 14 days or more after it is published.                                                                                                   |
| `test/publication.test.ts`              | What a build that publishes the documents refuses: each detail that no setting gave, by its setting; each fact to confirm; a draft version; a reply time longer than the full answer to a complaint. No value is ever repeated. How a deployment's build presents drafts, and that one draft makes both drafts. |
| `test/document-claims.test.ts`          | Neither document makes one of the claims in `src/documents/claims.ts`.                                                                                                                                                                                                                                          |
| `test/pending-profiles.test.ts`         | The pending versions that describe profiles: read by nothing served, held to the documents' rules, fingerprinted, and the limits they are still over; the documents in force unchanged.                                                                                                                         |
| `scripts/notice-facts.test.mjs`         | The log period is the journal's own limit; the reply time is the deployment's setting; a source that names a file names one that exists; a "to confirm" names a task that exists.                                                                                                                               |
| `apps/api/test/stored-data.test.ts`     | Every column of the database is in the inventory or is recorded as not personal data.                                                                                                                                                                                                                           |
| `apps/api/test/email-companies.test.ts` | Every email sender but the development one has a company.                                                                                                                                                                                                                                                       |
| `apps/api/test/stated-periods.test.ts`  | Each period of `contractPeriods` is the one the API expires and purges by.                                                                                                                                                                                                                                      |

## The notices to every member

`src/notices/en.ts` (`@app/i18n/notices`) is the wording of the emails the
API's operator command `members:notify` sends to every member, one for each
thing the terms and the privacy notice promise to tell members by email: a
document changing (a new email service or a period included, whose
version's change-log line says what is changing), the name changing, a
company taking over, the pilot ending, a restore after which a deletion
could not be repeated, and details having been exposed (task 5.1 of
`add-terms-and-privacy-notice`). Each opens with a neutral line, like the
sign-in emails, and ends with why the member is sent it and the contact
address. The notice of exposed details is also sent to former members whose
closed-account record is kept, with paragraphs of their own
(`notice.formerMember.*`, `notice.breach.formerMember.*`). The periods it
states come from `@app/contract` and the documents' stated numbers, as
placeholders. The API assembles them (`apps/api/src/modules/member-notices`)
and its tests hold every kind to that shape.

It is not part of either document and no fingerprint covers it. When a
document's promise of an email changes, change the notice with it.

## Adding wording

Add the key and its English text to `src/en.ts`. Keys are grouped by surface
and screen. An entry of the terms or the privacy notice goes in
`src/documents/en.ts`, never in `src/en.ts`, and is a change to what people
are told: see [The terms and the privacy
notice](#the-terms-and-the-privacy-notice) first; its placeholders are
listed in `documentMessagePlaceholders` of `test/placeholders.ts`. Use `{productName}` instead of writing a product name, the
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
