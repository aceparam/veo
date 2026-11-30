import type { MessageKey } from '../catalogues.ts';
import type { FactId } from '../facts/deployment-facts.ts';
import type {
  DeletionOutcome,
  InventoryItem,
  InventoryItemId,
  StoragePlace,
} from '../facts/inventory.ts';
import { deletionOutcomes } from '../facts/inventory.ts';
import { readDocumentDetails } from './details.ts';
import type {
  Block,
  ListItem,
  RenderedDocument,
  RenderedSection,
  RenderOptions,
} from './rendering.ts';
import { Rendering, sourcesFor } from './rendering.ts';
import type { StatedNumberName } from './stated-numbers.ts';

/**
 * The privacy notice: which sections it has, in which order, and what each
 * is made of. The words are entries of the message catalogue under
 * `site.privacy.*`; this file only arranges them and hands each its
 * numbers, companies and places from the facts.
 *
 * The outline is decision 13 of `add-terms-and-privacy-notice`. Three parts
 * are not written for the notice at all:
 *
 * - "What we keep" is rendered from the inventory: one entry for each of
 *   its items, under the place it is kept in, with its purposes.
 * - What becomes of each item when an account is deleted is rendered from
 *   the inventory too, one line for each outcome it names.
 * - What the sign-up screen and the delete screen say is rendered from the
 *   entries those screens show, with the same values, so the words are the
 *   same because they are the same entries.
 */

/** The sections, in the order they are read. The notice opens with "In short". */
export const privacyNoticeSectionIds = [
  'inShort',
  'whoIsResponsible',
  'whatWeKeep',
  'notAMember',
  'whereItIsKept',
  'whoCanSee',
  'noTracking',
  'deleting',
  'yourChoices',
  'complaints',
  'age',
  'ifSomethingGoesWrong',
  'changes',
  'shownWhenYouJoin',
] as const;
export type PrivacyNoticeSectionId = (typeof privacyNoticeSectionIds)[number];

/**
 * Every deployment fact the notice's text depends on: exactly these, which
 * the renderer holds itself to. `factsToConfirm(privacyNoticeFactIds)` is
 * what stands between the notice and publication.
 *
 * A fact is listed only where the notice needs it. The country of the
 * domain company, of the code host and of the certificate authority are
 * not: nothing about members reaches those companies, so the notice does
 * not state where they are.
 */
export const privacyNoticeFactIds = [
  // The host: who it is, where it is, where the database and the server
  // are, and whether everything stays there.
  'host.name',
  'host.country',
  'host.region',
  'host.dataStaysInRegion',
  'host.networkLogRetention',
  'backups.frequency',
  'backups.retention',
  'logs.retention',
  'databaseLog.retention',
  // The company that delivers our emails.
  'emailCompany.name',
  'emailCompany.country',
  'emailCompany.dataLocation',
  'emailCompany.subProcessors',
  'emailCompany.messageRetention',
  'emailCompany.doNotSendList',
  'emailCompany.deletesSentEmailsOnRequest',
  'emailCompany.usesDataOnlyToDeliver',
  'emailCompany.trackingOff',
  'emailCompany.oneUserWithTwoStepSignIn',
  // The two companies that are named because nothing about members reaches them.
  'dnsCompany.name',
  'dnsCompany.receivesMemberData',
  'codeHost.name',
  'codeHost.receivesMemberData',
  // The contact mailbox.
  'contactMailbox.provider',
  'contactMailbox.providerCountry',
  'contactMailbox.region',
  'contactMailbox.threadRetention',
  // How soon people are answered.
  'contact.replyTime',
  'complaints.fullAnswerTime',
] as const satisfies readonly FactId[];

/** The numbers of `stated-numbers.ts` the notice states. It says nothing of the pilot ending. */
export const privacyNoticeStatedNumbers = [
  'minimumAge',
  'changeNoticeDays',
  'handoverNoticeDays',
] as const satisfies readonly StatedNumberName[];

// "About a day" is said of what is kept this many hours, and "about a week"
// of copies made every day and kept this many days. With other numbers the
// words would be wrong, so the notice is not rendered until they are rewritten.
const ABOUT_A_DAY_IN_HOURS = 24;
const ABOUT_A_WEEK_IN_DAYS = 7;
const EVERY_DAY_IN_DAYS = 1;

/** The item that is described where the notice speaks of cookies, not in the list of what we keep. */
const COOKIE: InventoryItemId = 'sessionCookie';

function sectionHeading(rendering: Rendering, id: PrivacyNoticeSectionId): string {
  return rendering.say(`site.privacy.${id}.heading`);
}

/** Checks the numbers behind "about a day" and "about a week". */
function holdApproximations(rendering: Rendering): void {
  for (const name of ['PENDING_CODE_RETENTION_HOURS', 'LIMIT_COUNT_RETENTION_HOURS'] as const) {
    if (rendering.enforced(name, 'hours') !== ABOUT_A_DAY_IN_HOURS) {
      rendering.fail(`the text says "about a day" and ${name} is no longer 24 hours`);
    }
  }
  const made = rendering.fact('backups.frequency', 'period');
  const kept = rendering.fact('backups.retention', 'period');
  const days = (period: typeof made) =>
    period !== null && 'amount' in period && period.unit === 'days' ? period.amount : null;
  if (days(made) !== EVERY_DAY_IN_DAYS || days(kept) !== ABOUT_A_WEEK_IN_DAYS) {
    rendering.fail(
      'the text says backup copies are made every day and overwritten within about a week, and the facts no longer say one day and seven',
    );
  }
}

/** One inventory item as an entry of a list: its name, what it holds and for how long, and why. */
function itemEntry(
  rendering: Rendering,
  id: InventoryItemId,
  item: InventoryItem,
  withWhy = true,
): ListItem {
  const name = rendering.say(`site.privacy.item.${id}.name`);
  const sentences = [
    rendering.sayOfItem(`site.privacy.item.${id}.holds`, item, id),
    ...(item.keptWhileAccountExists
      ? [rendering.say('site.privacy.whatWeKeep.whileAccountExists')]
      : []),
    ...(withWhy
      ? [
          rendering.say('site.privacy.whatWeKeep.why', {
            purposes: item.purposes
              .map((purpose) => rendering.say(`site.privacy.purpose.${purpose}`))
              .join(rendering.say('site.privacy.listSeparator')),
          }),
        ]
      : []),
  ];
  return { term: startOfSentence(name, rendering.locale), text: sentences.join(' ') };
}

/** A name written to stand inside a sentence, as it reads when it begins a line. */
function startOfSentence(text: string, locale: string): string {
  const [first = ''] = text;
  return first.toLocaleUpperCase(locale) + text.slice(first.length);
}

type Items = readonly (readonly [InventoryItemId, InventoryItem])[];

/** "What we keep": every item but the cookie, under the place it is kept in. */
function whatWeKeep(rendering: Rendering, items: Items): Block[] {
  const places: StoragePlace[] = [];
  for (const [, item] of items) if (!places.includes(item.where)) places.push(item.where);
  const blocks: Block[] = [rendering.paragraph(rendering.say('site.privacy.whatWeKeep.intro'))];
  for (const place of places) {
    const kept = items.filter(([id, item]) => item.where === place && id !== COOKIE);
    if (kept.length === 0) continue;
    const entries = kept.map(([id, item]) => itemEntry(rendering, id, item));
    const [only] = entries;
    blocks.push(
      { kind: 'subheading', text: rendering.say(`site.privacy.place.${place}`) },
      // A place that holds one thing is named by its heading alone.
      only !== undefined && entries.length === 1
        ? rendering.paragraph(only.text)
        : { kind: 'list', items: entries },
    );
  }
  blocks.push(rendering.paragraph(rendering.say('site.privacy.whatWeKeep.notKept')));
  return blocks;
}

/** What becomes of each item when an account is deleted: one line for each outcome. */
function outcomes(rendering: Rendering, items: Items): Block {
  // The record written at deletion is what the section's own paragraphs are about.
  const described: DeletionOutcome = 'createdAndKeptForItsPeriod';
  const lines: ListItem[] = [];
  for (const outcome of deletionOutcomes) {
    const names = items
      .filter(([, item]) => item.whenAccountDeleted === outcome)
      .map(([id]) => rendering.say(`site.privacy.item.${id}.name`));
    if (names.length === 0 || outcome === described) continue;
    lines.push({
      text: rendering.say(`site.privacy.outcome.${outcome}`, {
        items: names.join(rendering.say('site.privacy.listSeparator')),
      }),
    });
  }
  return { kind: 'list', items: lines };
}

/**
 * The privacy notice, for a page to lay out.
 *
 * `settings` are the settings of the build: the product's name and the
 * details of the person responsible. Whatever is missing is shown as a
 * placeholder and named in `placeholders`. Throws `DocumentTextError` when
 * the text and the data it states no longer agree.
 */
export function renderPrivacyNotice(
  options: RenderOptions = {},
): RenderedDocument<PrivacyNoticeSectionId> {
  return buildPrivacyNotice(options, readDocumentDetails(options.settings));
}

/** The notice with the details given: `renderPrivacyNotice`, and the fingerprint with its stand-ins. */
export function buildPrivacyNotice(
  options: RenderOptions,
  details: ReturnType<typeof readDocumentDetails>,
): RenderedDocument<PrivacyNoticeSectionId> {
  const sources = sourcesFor(options);
  const r = new Rendering(
    'privacyNotice',
    { facts: privacyNoticeFactIds, statedNumbers: privacyNoticeStatedNumbers },
    sources,
    details,
    options.locale,
  );
  const say = (key: MessageKey, params?: Parameters<Rendering['say']>[1]) => r.say(key, params);
  const { responsibleName, responsibleCity, contactAddress } = details;
  const items = Object.entries(sources.inventory) as [InventoryItemId, InventoryItem][];

  holdApproximations(r);

  // What the screens say, with the values the screens give them.
  const closedDays = r.enforced('CLOSED_ACCOUNT_RETENTION_DAYS', 'days');
  const emailDays = r.amount(
    r.fact('emailCompany.messageRetention', 'period'),
    'days',
    'emailCompany.messageRetention',
  );
  const emailCountry = r.country('emailCompany.country');
  const threadDays = r.amount(
    r.fact('contactMailbox.threadRetention', 'period'),
    'days',
    'contactMailbox.threadRetention',
  );
  const complaintDays = r.amount(
    r.fact('complaints.fullAnswerTime', 'period'),
    'days',
    'complaints.fullAnswerTime',
  );
  const listed = r.periodPhrase(
    r.fact('emailCompany.doNotSendList', 'period'),
    'emailCompany.doNotSendList',
  );
  const accountPage = say('member.account.title');

  // Sentences that state a fact as so. Each fact must agree or be still to confirm.
  r.holds('emailCompany.deletesSentEmailsOnRequest');
  r.holds('emailCompany.usesDataOnlyToDeliver');
  r.holds('emailCompany.trackingOff');
  r.holds('emailCompany.oneUserWithTwoStepSignIn');
  r.holds('dnsCompany.receivesMemberData', false);
  r.holds('codeHost.receivesMemberData', false);

  // "It ... uses other companies there": only while every one of them is
  // in the country its own records are kept in.
  const emailPlace = r.fact('emailCompany.dataLocation', 'place');
  const others = r.fact('emailCompany.subProcessors', 'subProcessors');
  if (
    emailPlace === null ||
    others === null ||
    others.countries.some((country) => country !== emailPlace.country)
  ) {
    r.fail(
      'the text says the email company uses other companies in the country it keeps its records in, and the facts no longer say so',
    );
  }

  const cookie = sources.inventory[COOKIE];
  const section = (
    id: PrivacyNoticeSectionId,
    blocks: readonly Block[],
  ): RenderedSection<PrivacyNoticeSectionId> => ({
    id,
    heading: sectionHeading(r, id),
    blocks,
  });
  const list = (...texts: readonly string[]): Block => ({
    kind: 'list',
    items: texts.map((text) => ({ text })),
  });

  const sections = [
    section('inShort', [
      list(
        say('site.privacy.inShort.who', { responsibleName }),
        say('site.privacy.inShort.email'),
        say('site.privacy.inShort.delivery', { emailCountry }),
        say('site.privacy.inShort.delete'),
        say('site.privacy.inShort.contact', { contactAddress }),
      ),
    ]),

    section('whoIsResponsible', [
      r.paragraph(say('site.privacy.whoIsResponsible.who', { responsibleName, responsibleCity })),
      r.paragraph(
        say('site.privacy.whoIsResponsible.contact', { contactAddress }),
        r.replyTime(),
        say('site.privacy.whoIsResponsible.postal'),
      ),
      r.paragraph(
        say('site.privacy.whoIsResponsible.company', {
          handoverNoticeDays: r.stated('handoverNoticeDays'),
        }),
      ),
    ]),

    section('whatWeKeep', whatWeKeep(r, items)),

    section('notAMember', [
      r.paragraph(say('site.privacy.notAMember.counts')),
      r.paragraph(say('site.privacy.notAMember.joining', { emailDays })),
      r.paragraph(say('site.privacy.notAMember.writing', { contactAddress, threadDays })),
    ]),

    section('whereItIsKept', [
      r.paragraph(
        say('site.privacy.whereItIsKept.host', {
          hostName: r.company('host.name'),
          hostCountry: r.country('host.country'),
          hostPlace: r.place('host.region'),
        }),
        // Said only once the host has confirmed it in writing.
        r.fact('host.dataStaysInRegion', 'flag') === true
          ? say('site.privacy.whereItIsKept.hostAllStaysThere')
          : say('site.privacy.whereItIsKept.hostMayKeepElsewhere'),
      ),
      r.paragraph(
        say('site.privacy.whereItIsKept.email', {
          emailCompany: r.company('emailCompany.name'),
          emailCountry,
          emailDays,
          emailPlace: r.placeName(emailPlace),
        }),
        say('site.privacy.whereItIsKept.emailUse'),
        say('site.privacy.whereItIsKept.emailTracking'),
        say('site.privacy.whereItIsKept.emailDoNotSend', { listed }),
        say('site.privacy.whereItIsKept.emailMove'),
      ),
      r.paragraph(
        say('site.privacy.whereItIsKept.dns', { dnsCompany: r.company('dnsCompany.name') }),
        say('site.privacy.whereItIsKept.codeHost', { codeHost: r.company('codeHost.name') }),
      ),
      r.paragraph(
        say('site.privacy.whereItIsKept.mailbox', {
          contactAddress,
          mailboxProvider: r.company('contactMailbox.provider'),
          mailboxCountry: r.country('contactMailbox.providerCountry'),
          mailboxPlace: r.place('contactMailbox.region'),
        }),
        say('site.privacy.whereItIsKept.yourProvider'),
      ),
    ]),

    section('whoCanSee', [
      r.paragraph(say('site.privacy.whoCanSee.who', { responsibleName })),
      r.paragraph(
        say('site.privacy.whoCanSee.what', { emailDays }),
        say('site.privacy.whoCanSee.protected'),
      ),
      r.paragraph(say('site.privacy.whoCanSee.sharing')),
    ]),

    section('noTracking', [
      r.paragraph(say('site.privacy.noTracking.none')),
      r.paragraph(say('site.privacy.noTracking.cookie'), itemEntry(r, COOKIE, cookie, false).text),
    ]),

    section('deleting', [
      // The delete screen's own words: what is kept, and why.
      r.paragraph(say('member.deleteAccount.kept', { days: closedDays })),
      r.paragraph(say('member.deleteAccount.why')),
      r.paragraph(say('site.privacy.deleting.record', { responsibleName })),
      r.paragraph(say('site.privacy.deleting.others')),
      outcomes(r, items),
      // The delete screen's own words again: what deletion cannot reach at once.
      r.paragraph(
        say('member.deleteAccount.copies', { emailDays }),
        say('site.privacy.deleting.backups'),
      ),
      r.paragraph(say('site.privacy.deleting.doNotSend')),
    ]),

    section('yourChoices', [
      list(
        say('site.privacy.yourChoices.copy'),
        say('site.privacy.yourChoices.wrongAddress'),
        say('site.privacy.yourChoices.delete', { accountPage }),
        say('site.privacy.yourChoices.withdraw'),
        say('site.privacy.yourChoices.nominate'),
      ),
      r.paragraph(say('site.privacy.yourChoices.how')),
    ]),

    section('complaints', [
      r.paragraph(
        say('site.privacy.complaints.toUs', { contactAddress, responsibleName, complaintDays }),
      ),
      r.paragraph(say('site.privacy.complaints.board')),
    ]),

    section('age', [
      r.paragraph(say('site.privacy.age.rule', { minimumAge: r.stated('minimumAge') })),
    ]),

    section('ifSomethingGoesWrong', [r.paragraph(say('site.privacy.ifSomethingGoesWrong.tell'))]),

    section('changes', [
      r.paragraph(
        say('site.privacy.changes.notice', { changeNoticeDays: r.stated('changeNoticeDays') }),
      ),
      r.paragraph(say('site.privacy.changes.newUses')),
      r.paragraph(say('site.privacy.changes.rules')),
      r.paragraph(say('site.privacy.changes.earlier')),
    ]),

    section('shownWhenYouJoin', [
      r.paragraph(say('site.privacy.shownWhenYouJoin.notice')),
      {
        kind: 'quotation',
        heading: say('member.signUp.notice.title'),
        paragraphs: [
          say('member.signUp.notice.collected'),
          say('member.signUp.notice.use'),
          say('member.signUp.notice.delivery', { emailCountry, emailDays }),
          say('member.signUp.notice.withdraw', { days: closedDays }),
          say('member.signUp.notice.contact', { contactAddress }),
          say('member.signUp.notice.complain'),
        ],
      },
      r.paragraph(say('site.privacy.shownWhenYouJoin.consent')),
      { kind: 'quotation', paragraphs: [say('member.signUp.emailUse.label')] },
      r.paragraph(say('site.privacy.shownWhenYouJoin.age')),
      { kind: 'quotation', paragraphs: [say('member.signUp.age.label')] },
    ]),
  ];

  return r.finish(say('site.privacy.title'), sections);
}
