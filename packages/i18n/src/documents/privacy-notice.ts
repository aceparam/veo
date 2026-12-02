import type { FactId } from '../facts/deployment-facts.ts';
import type { InventoryItem, InventoryItemId, StoragePlace } from '../facts/inventory.ts';
import { deletionOutcomes, summaryGroups } from '../facts/inventory.ts';
import type { NoticeAddition } from '../facts/types.ts';
import type { DocumentMessageKey } from './catalogues.ts';
import { readDocumentDetails } from './details.ts';
import type {
  Block,
  DocumentPart,
  ListItem,
  RenderedDocument,
  RenderedSection,
  RenderOptions,
  Stated,
} from './rendering.ts';
import { noticeInventory, Rendering, sourcesFor } from './rendering.ts';
import type { StatedNumberName } from './stated-numbers.ts';
import type { DocumentHistory } from './versions.ts';
import { currentVersion, documentHistory, versionCovers } from './versions.ts';

/**
 * The privacy notice: which sections it has, in which order, and what each
 * is made of. The words are entries of the documents' catalogue under
 * `site.privacy.*`; this file only arranges them and hands each its
 * numbers, companies and places from the facts.
 *
 * It is one page in three parts (decision 6 of
 * `add-terms-and-privacy-notice`, as the founder decided on 2026-11-30):
 *
 * - "In short": eight lines that are honest on their own.
 * - The main part, following the outline of decision 13: who is
 *   responsible, what is kept in summary, and so on to what a person
 *   agrees to when they join. It is held to a word limit, so it says what
 *   a person most needs of each matter and leaves the rest to the list.
 * - "The full list": every record item by item, and under headings of
 *   their own what the main part leaves out: what an essential message is,
 *   how the coded form works, what is held of someone who never joined,
 *   what becomes of each record when an account is deleted, more about the
 *   companies, the outside body a person can complain to, and what happens
 *   if the name changes or a company takes over.
 *
 * Four things are not written for the notice at all:
 *
 * - The summary of what is kept is rendered from the inventory: one
 *   sentence for each of its groups, with the periods of the group's items.
 * - The item-by-item list is rendered from the inventory: one entry for
 *   each of its items, under the place it is kept in, with its purposes.
 * - What becomes of each item when an account is deleted is rendered from
 *   the inventory too, one line for each outcome it names.
 * - What the sign-up screen and the delete screen say is rendered from the
 *   entries those screens show, with the same values, so the words are the
 *   same because they are the same entries.
 */

/** The sections, in the order they are read, each with the part it belongs to. */
const sectionParts = {
  inShort: 'summary',
  whoIsResponsible: 'main',
  whatWeKeep: 'main',
  notAMember: 'main',
  whereItIsKept: 'main',
  whoCanSee: 'main',
  yourProfile: 'main',
  noTracking: 'main',
  deleting: 'main',
  yourChoices: 'main',
  complaints: 'main',
  age: 'main',
  ifSomethingGoesWrong: 'main',
  changes: 'main',
  whatYouAgreeTo: 'main',
  everyRecord: 'fullList',
  essentialMessages: 'fullList',
  codedForm: 'fullList',
  ifYouDidNotJoin: 'fullList',
  afterDeletion: 'fullList',
  companies: 'fullList',
  outsideBody: 'fullList',
  takeover: 'fullList',
} as const satisfies Record<string, DocumentPart>;

export type PrivacyNoticeSectionId = keyof typeof sectionParts;

/**
 * The sections a later version adds, by what it adds: none is in the notice
 * until a version says it adds that (decision 7 of `add-member-profiles`).
 */
const laterSections: Readonly<Partial<Record<PrivacyNoticeSectionId, NoticeAddition>>> = {
  yourProfile: 'profiles',
};

/** Whether the current version of the notice in a history covers an addition. */
function noticeCovers(addition: NoticeAddition, history: DocumentHistory): boolean {
  return versionCovers(
    'privacyNotice',
    addition,
    currentVersion('privacyNotice', history).version,
    history,
  );
}

/** The sections of the current version of the notice in a history, in the order they are read. */
export function privacyNoticeSectionIdsAt(
  history: DocumentHistory = documentHistory,
): PrivacyNoticeSectionId[] {
  return (Object.keys(sectionParts) as PrivacyNoticeSectionId[]).filter((id) => {
    const addition = laterSections[id];
    return addition === undefined || noticeCovers(addition, history);
  });
}

/** The sections of the notice in force, in the order they are read. The notice opens with "In short". */
export const privacyNoticeSectionIds: readonly PrivacyNoticeSectionId[] =
  privacyNoticeSectionIdsAt();

/**
 * Every deployment fact the notice's text depends on: exactly these, which
 * the renderer holds itself to. `factsToConfirm(privacyNoticeFactIds)` is
 * what stands between the notice and publication.
 *
 * A fact is listed only where the notice needs it. Two were taken out with
 * the sentences that needed them, when the text was reviewed: whether the
 * host's copies stay in its region (the notice now says what the host's
 * pages leave unsaid, which is true whatever the answer) and the region of
 * the contact mailbox (the notice names the provider's country alone). The
 * country of the domain company, of the code host and of the certificate
 * authority were never in: the notice does not state where they are.
 */
export const privacyNoticeFactIds = [
  // The host: who it is, where it is, where the database and the server
  // are, what its pages leave unsaid, and what it keeps of its own.
  'host.name',
  'host.country',
  'host.region',
  'host.pagesSayWhereBackupsAreKept',
  'host.networkLogRetention',
  'hostConsole.recording',
  'backups.frequency',
  'backups.retention',
  'logs.retention',
  'databaseLog.retention',
  // The company that delivers our emails.
  'emailCompany.name',
  'emailCompany.country',
  'emailCompany.dataLocation',
  'emailCompany.sendingRegion',
  'emailCompany.subProcessors',
  'emailCompany.messageRetention',
  'emailCompany.doNotSendList',
  'emailCompany.deletesSentEmailsOnRequest',
  'emailCompany.useOfData',
  'emailCompany.trackingOff',
  'emailCompany.oneUserWithTwoStepSignIn',
  // The two companies that are named because they are given no email address.
  'dnsCompany.name',
  'dnsCompany.receivesMemberData',
  'dnsCompany.queryRecordRetention',
  'codeHost.name',
  'codeHost.receivesMemberData',
  // The contact mailbox, and the founder's own list of requests.
  'contactMailbox.provider',
  'contactMailbox.providerCountry',
  'contactMailbox.threadRetention',
  'requestList.addressRetention',
  'requestList.lineRetention',
  // How soon people are answered, and the outside body they can go to.
  'contact.replyTime',
  'complaints.fullAnswerTime',
  'dataProtectionBoard.knownToTakeComplaints',
] as const satisfies readonly FactId[];

/** The numbers of `stated-numbers.ts` the notice states. It says nothing of the pilot ending by a number of days. */
export const privacyNoticeStatedNumbers = [
  'minimumAge',
  'changeNoticeDays',
  'handoverNoticeDays',
  'requestAnswerDays',
] as const satisfies readonly StatedNumberName[];

// "Within a day" and "for up to a day" are said of what is gone within this
// many hours, and "about a week" of copies made every day and kept this many
// days. With other numbers the words would be wrong, so the notice is not
// rendered until they are rewritten.
const A_DAY_IN_HOURS = 24;
const ABOUT_A_WEEK_IN_DAYS = 7;
const EVERY_DAY_IN_DAYS = 1;

/** Checks the numbers behind "within a day" and "about a week". */
function holdApproximations(rendering: Rendering): void {
  for (const name of ['PENDING_CODE_RETENTION_HOURS', 'LIMIT_COUNT_RETENTION_HOURS'] as const) {
    if (rendering.enforced(name, 'hours') !== A_DAY_IN_HOURS) {
      rendering.fail(`the text says "within a day" and ${name} is no longer 24 hours`);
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
  const name = rendering.say(itemEntry.key(id, 'name'));
  const holds = rendering.sayOfItem(itemEntry.key(id, 'holds'), item, id);
  const sentences = [
    holds.text,
    // Who besides us and the person can see it, when anyone can: a profile.
    ...(item.shownTo ?? []).map((audience) =>
      rendering.say(`site.privacy.shownTo.${audience}` as DocumentMessageKey),
    ),
    ...(item.keptWhileAccountExists
      ? [rendering.say('site.privacy.everyRecord.whileAccountExists')]
      : []),
    ...(withWhy
      ? [
          rendering.say('site.privacy.everyRecord.why', {
            purposes: item.purposes
              .map((purpose) =>
                rendering.say(`site.privacy.purpose.${purpose}` as DocumentMessageKey),
              )
              .join(rendering.say('site.privacy.listSeparator')),
          }),
        ]
      : []),
  ];
  return rendering.item(
    rendering.resting(holds.rests, sentences.join(' ')),
    startOfSentence(name, rendering.locale),
  );
}

/**
 * The entry of an item's name or of what it holds. An item a later version
 * adds has no entry until that version is written, so the key is not one
 * the compiler can check; `Rendering.say` refuses a key that is not one of
 * the document's entries, and a test holds every item the notice renders
 * to having both.
 */
itemEntry.key = (id: InventoryItemId, part: 'name' | 'holds'): DocumentMessageKey =>
  `site.privacy.item.${id}.${part}` as DocumentMessageKey;

/** A name written to stand inside a sentence, as it reads when it begins a line. */
function startOfSentence(text: string, locale: string): string {
  const [first = ''] = text;
  return first.toLocaleUpperCase(locale) + text.slice(first.length);
}

type Items = readonly (readonly [InventoryItemId, InventoryItem])[];

/**
 * What is kept, summed up: one sentence for each group of the inventory, in
 * the groups' order, filled with the periods of the group's items. Every
 * item is in a group, so nothing of the full list is missing here.
 */
function summaryOfWhatIsKept(rendering: Rendering, items: Items): Stated[] {
  return summaryGroups.map((group) => {
    const members = items.filter(([, item]) => item.group === group);
    if (members.length === 0) {
      rendering.fail(`the text sums up the group ${group}, and no item of the inventory is in it`);
    }
    return rendering.sayOfItems(`site.privacy.group.${group}`, members, group);
  });
}

/** Every record, under the place it is kept in. */
function everyRecord(rendering: Rendering, items: Items): Block[] {
  const places: StoragePlace[] = [];
  for (const [, item] of items) if (!places.includes(item.where)) places.push(item.where);
  const blocks: Block[] = [
    rendering.paragraph(
      rendering.say('site.privacy.everyRecord.intro'),
      rendering.say('site.privacy.everyRecord.personal', {
        responsibleName: rendering.details.responsibleName,
      }),
    ),
  ];
  for (const place of places) {
    const kept = items.filter(([, item]) => item.where === place);
    if (kept.length === 0) continue;
    const entries = kept.map(([id, item]) => itemEntry(rendering, id, item));
    const [only] = entries;
    blocks.push(
      {
        kind: 'subheading',
        text: rendering.say(`site.privacy.place.${place}`, {
          responsibleName: rendering.details.responsibleName,
        }),
      },
      // A place that holds one thing is named by its heading alone.
      only !== undefined && entries.length === 1
        ? {
            kind: 'paragraph',
            text: only.text,
            ...(only.toConfirm === undefined ? {} : { toConfirm: only.toConfirm }),
          }
        : { kind: 'list', items: entries },
    );
  }
  blocks.push(
    rendering.paragraph(rendering.say('site.privacy.everyRecord.workingMemory')),
    rendering.paragraph(
      rendering.say('site.privacy.everyRecord.noDevice'),
      rendering.say('site.privacy.everyRecord.internetAddress'),
      rendering.resting(
        ['host.networkLogRetention'],
        rendering.say('site.privacy.everyRecord.hostSeesAddress'),
      ),
      rendering.say('site.privacy.everyRecord.emailsToUs'),
    ),
    rendering.paragraph(rendering.say('site.privacy.everyRecord.rules')),
  );
  return blocks;
}

/** What becomes of each item when an account is deleted: one line for each outcome. */
function outcomes(rendering: Rendering, items: Items): Block {
  const lines: ListItem[] = [];
  for (const outcome of deletionOutcomes) {
    const names = items
      .filter(([, item]) => item.whenAccountDeleted === outcome)
      .map(([id]) => rendering.say(itemEntry.key(id, 'name')));
    if (names.length === 0) continue;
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
    {
      facts: privacyNoticeFactIds,
      statedNumbers: privacyNoticeStatedNumbers,
      toConfirmMarker: 'site.privacy.toConfirm.sentence',
    },
    sources,
    details,
    options.locale,
  );
  const say = (key: DocumentMessageKey, params?: Parameters<Rendering['say']>[1]) =>
    r.say(key, params);
  // An entry that only a later version has, written with that version
  // (`pending/` until it is published): not a key the compiler knows.
  // `Rendering.say` refuses it while the catalogue does not have it.
  const later = (key: string, params?: Parameters<Rendering['say']>[1]) =>
    r.say(key as DocumentMessageKey, params);
  const profiles = noticeCovers('profiles', sources.history);
  const { responsibleName, responsibleCity, contactAddress } = details;
  // Only what this version describes: an item a later version adds is left
  // out until one does (decision 7 of add-member-profiles).
  const items = noticeInventory(sources);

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
  const lookupDays = r.amount(
    r.fact('dnsCompany.queryRecordRetention', 'period'),
    'days',
    'dnsCompany.queryRecordRetention',
  );
  const listed = r.periodPhrase(
    r.fact('emailCompany.doNotSendList', 'period'),
    'emailCompany.doNotSendList',
  );
  const accountPage = say('member.account.title');
  const minimumAge = r.stated('minimumAge');

  // Sentences that state a fact as so. Each fact must agree or be still to confirm.
  r.holds('emailCompany.deletesSentEmailsOnRequest');
  r.holds('emailCompany.trackingOff');
  r.holds('emailCompany.oneUserWithTwoStepSignIn');
  r.holds('host.pagesSayWhereBackupsAreKept', false);
  r.holds('dnsCompany.receivesMemberData', false);
  r.holds('codeHost.receivesMemberData', false);
  r.holds('dataProtectionBoard.knownToTakeComplaints', false);

  // What the email company's terms say it does: it handles what we give it
  // to deliver our emails, and also keeps and uses records of its own. The
  // text says both; if the terms turn out to say otherwise, it is reworded.
  const use = r.fact('emailCompany.useOfData', 'useOfData');
  if (use !== null && !(use.handlesItToDoOurWork && use.keepsAndUsesItsOwnUsageRecords)) {
    r.fail(
      'the text says the email company handles our emails to deliver them and also keeps and uses its own records, and the fact emailCompany.useOfData no longer says both: reword the text',
    );
  }

  // "Two companies in {country}", and "at its site in {city}": only while
  // the host and the email company are in one country, and the host's site
  // has a city to name.
  const hostCountry = r.fact('host.country', 'country');
  const hostSite = r.fact('host.region', 'place');
  if (hostCountry === null || hostCountry !== r.fact('emailCompany.country', 'country')) {
    return r.fail(
      'the summary says the host and the email company are two companies in one country, and the facts no longer say so',
    );
  }
  const hostCity = hostSite?.city ?? null;
  if (hostCity === null) {
    return r.fail(
      "the summary names the city of the host's site, and the fact host.region has none",
    );
  }

  // "It ... uses other companies there": only while every one of them is in
  // the country its own records are kept in, and the sending domain's
  // region, once it is known, is in that country too.
  const emailPlace = r.fact('emailCompany.dataLocation', 'place');
  const others = r.fact('emailCompany.subProcessors', 'subProcessors');
  const sendingRegion = r.fact('emailCompany.sendingRegion', 'place');
  if (
    emailPlace === null ||
    others === null ||
    others.countries.some((country) => country !== emailPlace.country)
  ) {
    return r.fail(
      'the text says the email company uses other companies in the country it keeps its records in, and the facts no longer say so',
    );
  }
  if (sendingRegion !== null && sendingRegion.country !== emailPlace.country) {
    return r.fail(
      'the text says where the email company keeps our emails, and the region of the sending domain is in another country: reword the text',
    );
  }

  // Said in the main part, and again in the full list before what follows it.
  const takeoverNotice = say('site.privacy.whoIsResponsible.company', {
    handoverNoticeDays: r.stated('handoverNoticeDays'),
  });
  // The delete screen's sentence on what deletion cannot reach at once. Said
  // once, in the main part: the full list no longer repeats it (the second
  // review of the text, 2026-12-01).
  const copies = say('member.deleteAccount.copies', { emailDays });

  const section = (
    id: PrivacyNoticeSectionId,
    blocks: readonly Block[],
  ): RenderedSection<PrivacyNoticeSectionId> => ({
    id,
    part: sectionParts[id],
    heading: later(`site.privacy.${id}.heading`),
    blocks,
  });

  const sections = [
    // ── In short ──
    section('inShort', [
      r.list(
        say('site.privacy.inShort.who', { responsibleName }),
        say('site.privacy.inShort.kept'),
        say('site.privacy.inShort.use'),
        r.resting(
          ['host.region'],
          say('site.privacy.inShort.companies', {
            country: r.countryName(hostCountry),
            hostCity,
            emailDays,
          }),
        ),
        say('site.privacy.inShort.whoCanSee', { responsibleName }),
        say('site.privacy.inShort.delete', { closedDays }),
        say('site.privacy.inShort.age', { minimumAge }),
        say('site.privacy.inShort.contact', { contactAddress }),
      ),
    ]),

    // ── The main part ──
    section('whoIsResponsible', [
      r.paragraph(say('site.privacy.whoIsResponsible.who', { responsibleName, responsibleCity })),
      r.paragraph(
        say('site.privacy.whoIsResponsible.contact', { contactAddress }),
        r.replyTime(),
        say('site.privacy.whoIsResponsible.postal'),
      ),
      r.paragraph(takeoverNotice),
    ]),

    section('whatWeKeep', [
      r.paragraph(...summaryOfWhatIsKept(r, items), say('site.privacy.whatWeKeep.fullList')),
      r.paragraph(say('site.privacy.whatWeKeep.notKept')),
    ]),

    section('notAMember', [r.paragraph(say('site.privacy.notAMember.counts'))]),

    section('whereItIsKept', [
      r.paragraph(
        r.resting(
          ['host.region'],
          say('site.privacy.whereItIsKept.host', {
            hostName: r.company('host.name'),
            hostCountry: r.countryName(hostCountry),
            hostPlace: r.placeName(hostSite),
          }),
        ),
        say('site.privacy.whereItIsKept.hostBackups'),
      ),
      r.paragraph(
        say('site.privacy.whereItIsKept.email', {
          emailCompany: r.company('emailCompany.name'),
          emailCountry,
        }),
        r.resting(
          ['emailCompany.sendingRegion'],
          say('site.privacy.whereItIsKept.emailKeeps', {
            emailDays,
            emailPlace: r.placeName(emailPlace),
          }),
        ),
        say('site.privacy.whereItIsKept.emailPurpose'),
        r.resting(['emailCompany.useOfData'], say('site.privacy.whereItIsKept.emailOwnUse')),
      ),
      r.paragraph(
        r.resting(
          ['contactMailbox.provider', 'contactMailbox.providerCountry'],
          say('site.privacy.whereItIsKept.mailbox', {
            contactAddress,
            mailboxProvider: r.company('contactMailbox.provider'),
            mailboxCountry: r.country('contactMailbox.providerCountry'),
          }),
        ),
        r.resting(['dnsCompany.receivesMemberData'], say('site.privacy.whereItIsKept.others')),
      ),
    ]),

    section('whoCanSee', [
      r.paragraph(say('site.privacy.whoCanSee.who', { responsibleName })),
      r.paragraph(
        say('site.privacy.whoCanSee.what', { emailDays }),
        say('site.privacy.whoCanSee.staff'),
      ),
      r.paragraph(say('site.privacy.whoCanSee.sharing')),
    ]),

    // From the version that adds profiles (decision 12 of add-member-profiles).
    ...(profiles
      ? [
          section('yourProfile', [
            r.paragraph(later('site.privacy.yourProfile.what')),
            r.paragraph(later('site.privacy.yourProfile.who')),
            r.paragraph(later('site.privacy.yourProfile.choices')),
          ]),
        ]
      : []),

    section('noTracking', [
      r.paragraph(say('site.privacy.noTracking.none'), say('site.privacy.noTracking.cookie')),
    ]),

    section('deleting', [
      // The delete screen's own words: what is kept, and why.
      r.paragraph(say('member.deleteAccount.kept', { days: closedDays })),
      r.paragraph(say('member.deleteAccount.why')),
      r.paragraph(say('site.privacy.deleting.record', { responsibleName })),
      // The delete screen's own words again: what deletion cannot reach at once.
      r.paragraph(copies),
    ]),

    section('yourChoices', [
      r.list(
        say('site.privacy.yourChoices.copy'),
        say('site.privacy.yourChoices.wrongAddress'),
        say('site.privacy.yourChoices.delete', { accountPage }),
        say('site.privacy.yourChoices.withdraw'),
      ),
      r.paragraph(
        say('site.privacy.yourChoices.how'),
        say('site.privacy.yourChoices.when', {
          requestAnswerDays: r.stated('requestAnswerDays'),
        }),
      ),
    ]),

    section('complaints', [
      r.paragraph(
        say('site.privacy.complaints.toUs', { contactAddress, responsibleName, complaintDays }),
        say('site.privacy.complaints.outside'),
        say('site.privacy.complaints.courts'),
      ),
    ]),

    section('age', [r.paragraph(say('site.privacy.age.rule', { minimumAge }))]),

    section('ifSomethingGoesWrong', [r.paragraph(say('site.privacy.ifSomethingGoesWrong.tell'))]),

    section('changes', [
      r.paragraph(
        say('site.privacy.changes.notice', { changeNoticeDays: r.stated('changeNoticeDays') }),
      ),
      r.paragraph(say('site.privacy.changes.newUses'), say('site.privacy.changes.earlier')),
    ]),

    // The sentence a person agrees to and the declaration of age, word for
    // word. The short notice of the sign-up screen is not repeated.
    section('whatYouAgreeTo', [
      r.paragraph(say('site.privacy.whatYouAgreeTo.consent')),
      { kind: 'quotation', paragraphs: [say('member.signUp.emailUse.label')] },
      r.paragraph(say('site.privacy.whatYouAgreeTo.age')),
      { kind: 'quotation', paragraphs: [say('member.signUp.age.label')] },
    ]),

    // ── The full list ──
    section('everyRecord', everyRecord(r, items)),

    section('essentialMessages', [r.paragraph(say('site.privacy.essentialMessages.what'))]),

    section('codedForm', [r.paragraph(say('site.privacy.codedForm.how'))]),

    section('ifYouDidNotJoin', [
      r.paragraph(say('site.privacy.ifYouDidNotJoin.joining', { emailDays })),
      r.paragraph(say('site.privacy.ifYouDidNotJoin.writing', { contactAddress, threadDays })),
    ]),

    section('afterDeletion', [
      outcomes(r, items),
      r.paragraph(say('site.privacy.afterDeletion.recordPeriod')),
      r.paragraph(say('site.privacy.afterDeletion.backups')),
      r.paragraph(
        r.resting(['emailCompany.doNotSendList'], say('site.privacy.afterDeletion.doNotSend')),
      ),
      r.paragraph(say('site.privacy.afterDeletion.pilotEnds')),
    ]),

    section('companies', [
      r.paragraph(
        r.resting(
          ['emailCompany.deletesSentEmailsOnRequest'],
          say('site.privacy.companies.emailDelete'),
        ),
        r.resting(['emailCompany.trackingOff'], say('site.privacy.companies.emailTracking')),
        r.resting(
          ['emailCompany.doNotSendList'],
          say('site.privacy.companies.emailDoNotSend', { listed }),
        ),
        say('site.privacy.companies.emailMove'),
      ),
      r.paragraph(
        say('site.privacy.companies.opening'),
        r.resting(
          ['emailCompany.oneUserWithTwoStepSignIn'],
          say('site.privacy.companies.protected', { responsibleName }),
        ),
      ),
      r.paragraph(say('site.privacy.companies.yourProvider')),
      r.paragraph(
        say('site.privacy.companies.dns', {
          dnsCompany: r.company('dnsCompany.name'),
          lookupDays,
        }),
        r.resting(['dnsCompany.receivesMemberData'], say('site.privacy.companies.dnsNotCarried')),
      ),
      r.paragraph(
        say('site.privacy.companies.codeHost', { codeHost: r.company('codeHost.name') }),
        say('site.privacy.companies.aiTool', { responsibleName }),
      ),
    ]),

    section('outsideBody', [
      r.paragraph(say('site.privacy.outsideBody.law'), say('site.privacy.outsideBody.board')),
    ]),

    section('takeover', [
      r.paragraph(say('site.privacy.takeover.name')),
      // The main part's sentence again, so that what follows it reads whole.
      r.paragraph(takeoverNotice, say('site.privacy.takeover.after', { closedDays })),
    ]),
  ];

  return r.finish(say('site.privacy.title'), sections, {
    fullList: say('site.privacy.fullList.heading'),
  });
}
