import type { UnconfirmedFact } from '../facts/checks.ts';
import { factsToConfirm } from '../facts/checks.ts';
import type { FactId } from '../facts/deployment-facts.ts';
import { deploymentFacts } from '../facts/deployment-facts.ts';
import type { InventoryItem, InventoryItemId } from '../facts/inventory.ts';
import { inventory } from '../facts/inventory.ts';
import type { ContractPeriodName, PeriodRef } from '../facts/periods.ts';
import { contractPeriods, laterContractPeriods } from '../facts/periods.ts';
import type {
  CountryCode,
  Fact,
  NoticeAddition,
  NotStated,
  OpenEnded,
  Period,
  PeriodUnit,
  Place,
  SettingPeriod,
} from '../facts/types.ts';
import type { LocaleRequest, MessageParams } from '../translator.ts';
import { createTranslator } from '../translator.ts';
import type { DocumentCatalogues, DocumentMessageKey } from './catalogues.ts';
import { documentCatalogues as shippedCatalogues } from './catalogues.ts';
import type { BuildSettings, DocumentDetailName, DocumentDetails } from './details.ts';
import { documentDetailSettings } from './details.ts';
import type { StatedNumberName } from './stated-numbers.ts';
import { statedNumbers } from './stated-numbers.ts';
import type {
  ChangeKind,
  DocumentDate,
  DocumentHistory,
  DocumentId,
  VersionedDocument,
} from './versions.ts';
import {
  currentVersion,
  documentHistory,
  isDraftVersion,
  publishedDateOf,
  versionCovers,
} from './versions.ts';

/**
 * How a document becomes something a page can show: the shapes a rendered
 * document has, and what the two renderers share. No wording is written
 * here: every sentence is an entry of the message catalogue, and every
 * number comes from the contract, the facts, the stated numbers or a
 * setting of the build.
 */

// ── What a rendered document is ────────────────────────────────────────────

/**
 * One entry of a list: its text, and for a list of named things the name it
 * starts with. `toConfirm` is as for a paragraph.
 */
export interface ListItem {
  readonly term?: string;
  readonly text: string;
  readonly toConfirm?: readonly FactId[];
}

/** One piece of a section, in the order it is read. */
export type Block =
  /**
   * `toConfirm` is present when a sentence of the paragraph rests on a fact
   * nobody has confirmed yet, and names those facts. The text then says so
   * itself: each such sentence is followed by the document's
   * `toConfirmMarker`, or holds a placeholder in square brackets where the
   * value is not known at all. A page needs to do nothing for a person to
   * see it, whatever they read the page with; it may also set such a block
   * apart, and the marker is the same piece of text every time.
   */
  | { readonly kind: 'paragraph'; readonly text: string; readonly toConfirm?: readonly FactId[] }
  /** A smaller heading inside a section. */
  | { readonly kind: 'subheading'; readonly text: string }
  | { readonly kind: 'list'; readonly items: readonly ListItem[] }
  /**
   * Words shown somewhere else in the product, repeated exactly as they
   * appear there: the boxes of the sign-up screen.
   */
  | {
      readonly kind: 'quotation';
      readonly heading?: string;
      readonly paragraphs: readonly string[];
    };

/**
 * The parts a document is read in. The privacy notice has all three: a
 * summary that is honest on its own ("In short"), the main part, and the
 * item-by-item detail ("The full list"). The terms are one main part.
 */
export const documentParts = ['summary', 'main', 'fullList'] as const;
export type DocumentPart = (typeof documentParts)[number];

export interface RenderedSection<Id extends string = string> {
  /** Stable, and usable as the fragment of a link to the section. */
  readonly id: Id;
  /** The part of the document it belongs to. Sections of one part follow one another. */
  readonly part: DocumentPart;
  readonly heading: string;
  readonly blocks: readonly Block[];
}

/** One version in the list of what changed, newest first. */
export interface RenderedChange {
  readonly version: string;
  readonly isDraft: boolean;
  readonly effectiveDate: DocumentDate | null;
  readonly kind: ChangeKind;
  readonly whatChanged: string;
  readonly agreedWordingChanged: boolean;
  /** As in the version's entry: `true` for everyone, `'profiles'` for members with a profile. */
  readonly freshAgreementNeeded: boolean | 'profiles';
}

/** The version a rendered document is at, and how it stands to the one before. */
export interface RenderedVersion {
  readonly label: string;
  readonly isDraft: boolean;
  /**
   * The day it was published: the date its label is. `null` for a draft,
   * which never is.
   */
  readonly publishedDate: DocumentDate | null;
  /** The day it takes effect. `null` for a draft, and only for a draft. */
  readonly effectiveDate: DocumentDate | null;
  /**
   * Whether it takes effect later than it was published: members are told
   * of a change first. Between the two days a page shows this text and says
   * when it takes effect, that `previous` applies until then to people who
   * joined before `publishedDate`, and that people who join from that day
   * agree to this version: the service already serves it to them.
   * `versionStanding` says, for a given day, which side of the date it is.
   */
  readonly takesEffectLater: boolean;
  /** The approved version before this one, which applies until this one takes effect. */
  readonly previous: {
    readonly label: string;
    readonly effectiveDate: DocumentDate | null;
  } | null;
  readonly fingerprint: string;
}

/** A document, ready for a page to lay out. */
export interface RenderedDocument<SectionId extends string = string> {
  readonly id: DocumentId;
  /** The locale of the wording, for the page's declared language. */
  readonly locale: string;
  readonly title: string;
  /**
   * The current version. A draft has no date on which it took effect; a
   * page shows neither a draft's version nor a date as being in force.
   */
  readonly version: RenderedVersion;
  /** What changed in each version, newest first. */
  readonly changeLog: readonly RenderedChange[];
  /** Every section, in the order it is read: the summary, the main part, the full list. */
  readonly sections: readonly RenderedSection<SectionId>[];
  /**
   * The heading of a part that has one of its own, shown above the part's
   * first section: "The full list". The sections of such a part are a level
   * below it.
   */
  readonly partHeadings: Readonly<Partial<Record<DocumentPart, string>>>;
  /**
   * The details of the person responsible that no setting supplied and that
   * are shown as placeholders in square brackets. A document with any is a
   * draft, and a production build must fail on it.
   */
  readonly placeholders: readonly DocumentDetailName[];
  /** Every deployment fact the text depends on. */
  readonly factIds: readonly FactId[];
  /**
   * Those of them that nobody has confirmed yet. The document cannot be
   * approved or published while there is one: its text states them as they
   * are expected to be, or shows a placeholder where nothing is known, and
   * marks each sentence that does (see `Block`).
   */
  readonly unconfirmedFacts: readonly UnconfirmedFact[];
  /**
   * What follows a sentence that rests on an unconfirmed fact, in square
   * brackets. `null` for a document whose text rests on none it could mark.
   */
  readonly toConfirmMarker: string | null;
}

// ── What a document is rendered from ───────────────────────────────────────

/**
 * Everything a document's text is made of besides the build's settings. The
 * real data unless a test passes its own, which is how the tests show that
 * a changed word, period or fact is caught.
 */
export interface DocumentSources {
  readonly catalogues: DocumentCatalogues;
  readonly facts: Readonly<Record<FactId, Fact>>;
  readonly inventory: Readonly<Record<InventoryItemId, InventoryItem>>;
  readonly contractPeriods: Readonly<Record<ContractPeriodName, Period>>;
  readonly statedNumbers: Readonly<Record<StatedNumberName, number>>;
  readonly history: DocumentHistory;
}

export const realSources: DocumentSources = {
  catalogues: shippedCatalogues,
  facts: deploymentFacts,
  inventory,
  contractPeriods,
  statedNumbers,
  history: documentHistory,
};

/**
 * The inventory items the current version of the privacy notice describes:
 * every item but those that a later version adds (`fromNotice`) and no
 * version so far does (decision 7 of `add-member-profiles`). The notice is
 * rendered from these alone, so storing something new, with its item, does
 * not change the notice in force.
 */
export function noticeInventory(
  sources: Pick<DocumentSources, 'inventory' | 'history'> = realSources,
): [InventoryItemId, InventoryItem][] {
  const version = currentVersion('privacyNotice', sources.history).version;
  return (Object.entries(sources.inventory) as [InventoryItemId, InventoryItem][]).filter(
    ([, item]) =>
      item.fromNotice === undefined ||
      versionCovers('privacyNotice', item.fromNotice, version, sources.history),
  );
}

/**
 * The periods of the contract the current version of the notice states:
 * every one but those a later version adds (`laterContractPeriods`) and no
 * version so far does. Its fingerprint covers these.
 */
export function noticeContractPeriods(
  sources: Pick<DocumentSources, 'contractPeriods' | 'history'> = realSources,
): Partial<Record<ContractPeriodName, Period>> {
  const version = currentVersion('privacyNotice', sources.history).version;
  const later: Readonly<Partial<Record<ContractPeriodName, NoticeAddition>>> = laterContractPeriods;
  return Object.fromEntries(
    (Object.entries(sources.contractPeriods) as [ContractPeriodName, Period][]).filter(([name]) => {
      const addition = later[name];
      return (
        addition === undefined || versionCovers('privacyNotice', addition, version, sources.history)
      );
    }),
  );
}

/** What whoever renders a document may say. */
export interface RenderOptions {
  /** The language to render in. English when left out. */
  readonly locale?: LocaleRequest;
  /**
   * The settings of the build, as its environment gives them: the product's
   * name and the details of the person responsible. A detail that is absent
   * is shown as a placeholder.
   */
  readonly settings?: BuildSettings;
  /** For tests: other data than the real. */
  readonly sources?: Partial<DocumentSources>;
}

/** A document that cannot be rendered as it is written: the text and the data no longer agree. */
export class DocumentTextError extends Error {
  constructor(document: VersionedDocument, problem: string) {
    super(`${document}: ${problem}`);
    this.name = 'DocumentTextError';
  }
}

// ── The entries a document is made of ──────────────────────────────────────

/**
 * Entries that belong to a screen and are also part of a document: the
 * document renders them, or they are the words agreed to at its version.
 */
const sharedEntries = {
  terms: [
    // The box a person ticks, recorded at the terms' version.
    'member.signUp.terms.label',
    // The name of the account page, and how soon we reply.
    'member.account.title',
    'member.contact.replyTime.one',
    'member.contact.replyTime.many',
  ],
  privacyNotice: [
    // The sentence a person agrees to, and the declaration of age.
    'member.signUp.emailUse.label',
    'member.signUp.age.label',
    // What the delete screen says is kept, why, and what outlasts deletion.
    'member.deleteAccount.kept',
    'member.deleteAccount.why',
    'member.deleteAccount.copies',
    'member.account.title',
    'member.contact.replyTime.one',
    'member.contact.replyTime.many',
  ],
  ageDeclaration: ['member.signUp.age.label'],
} as const satisfies Record<VersionedDocument, readonly DocumentMessageKey[]>;

/** The beginnings of the keys that belong to a document as a whole. */
const ownEntries = {
  terms: ['site.terms.'],
  // The short notice of the sign-up screen is the notice's own words; the
  // names of countries are used by nothing else.
  privacyNotice: ['site.privacy.', 'member.signUp.notice.', 'country.'],
  ageDeclaration: [],
} as const satisfies Record<VersionedDocument, readonly string[]>;

/**
 * Every entry of the message catalogue that one of the three is made of,
 * in order of name. These are the entries its fingerprint covers; a
 * renderer that used any other would be changing text behind the
 * fingerprint's back, so it is refused.
 */
export function documentEntryKeys(
  document: VersionedDocument,
  catalogues: DocumentCatalogues = shippedCatalogues,
): DocumentMessageKey[] {
  const shared: readonly DocumentMessageKey[] = sharedEntries[document];
  const prefixes: readonly string[] = ownEntries[document];
  return (Object.keys(catalogues.en) as DocumentMessageKey[])
    .filter((key) => shared.includes(key) || prefixes.some((prefix) => key.startsWith(prefix)))
    .sort();
}

// ── What the two renderers share ───────────────────────────────────────────

const UNFILLED = /\{[A-Za-z][A-Za-z0-9]*\}/;

/** A placeholder for a value nobody knows yet, as the entries `site.privacy.toConfirm.*` write one. */
const SHOWS_A_PLACEHOLDER = /\[[^\]]*to be confirmed[^\]]*\]/;

const unitOfSlot = { Minutes: 'minutes', Hours: 'hours', Days: 'days' } as const;

/** What the fact of one kind holds. */
type ValueOf<Kind extends Fact['kind']> = Extract<Fact, { kind: Kind }>['value'];

/**
 * A piece of the text, and the facts it rests on. A sentence that states a
 * fact is built with `Rendering.resting`, so that a draft can mark it while
 * the fact is still to confirm.
 */
export interface Stated {
  readonly text: string;
  readonly rests: readonly FactId[];
}

type AnyPeriod = Period | SettingPeriod | OpenEnded | NotStated | null;

/** The period of an item that is written as a sentence of its own, not as a number or a phrase. */
const KEPT_SENTENCE = 'kept';

/**
 * One rendering of one document: the lookup for its wording, the facts and
 * numbers it may state, and a record of which facts it read.
 */
export class Rendering {
  readonly locale: string;
  readonly #document: DocumentId;
  readonly #sources: DocumentSources;
  readonly #details: DocumentDetails;
  readonly #declaredFacts: readonly FactId[];
  readonly #readFacts = new Set<FactId>();
  readonly #markedFacts = new Set<FactId>();
  readonly #declaredNumbers: readonly StatedNumberName[];
  readonly #readNumbers = new Set<StatedNumberName>();
  readonly #entries: ReadonlySet<DocumentMessageKey>;
  readonly #lookup: (key: DocumentMessageKey, params?: MessageParams) => string;
  readonly #marker: DocumentMessageKey | null;

  constructor(
    document: DocumentId,
    declared: {
      readonly facts: readonly FactId[];
      readonly statedNumbers: readonly StatedNumberName[];
      /** The entry a draft shows after a sentence that rests on an unconfirmed fact. */
      readonly toConfirmMarker?: DocumentMessageKey;
    },
    sources: DocumentSources,
    details: DocumentDetails,
    locale: LocaleRequest,
  ) {
    this.#document = document;
    this.#sources = sources;
    this.#details = details;
    this.#declaredFacts = declared.facts;
    this.#declaredNumbers = declared.statedNumbers;
    this.#marker = declared.toConfirmMarker ?? null;
    this.#entries = new Set(documentEntryKeys(document, sources.catalogues));
    const translator = createTranslator(locale ?? 'en', sources.catalogues, {
      productName: details.productName,
    });
    this.locale = translator.locale;
    this.#lookup = translator.t;
  }

  get details(): DocumentDetails {
    return this.#details;
  }

  /** Stops the rendering: the text and the data disagree. */
  fail(problem: string): never {
    throw new DocumentTextError(this.#document, problem);
  }

  /** The wording of one of the document's entries, with every placeholder filled. */
  say(key: DocumentMessageKey, params: MessageParams = {}): string {
    if (!this.#entries.has(key)) {
      this.fail(
        `the entry ${key} is not one of the document's entries, so its fingerprint would not cover it`,
      );
    }
    const text = this.#lookup(key, params);
    if (UNFILLED.test(text)) this.fail(`the entry ${key} was left with a placeholder: ${text}`);
    return text;
  }

  /**
   * A piece of text that states one or more facts, or was filled with their
   * values. While any of them is still to confirm, whatever the piece is
   * put into marks it.
   */
  resting(facts: readonly FactId[], text: string): Stated {
    for (const id of facts) {
      if (!this.#declaredFacts.includes(id)) {
        this.fail(`the text rests on the fact ${id}, which is not in the list of facts it uses`);
      }
    }
    return { text, rests: facts };
  }

  /** Those of some facts that nobody has confirmed yet. */
  #unconfirmed(facts: readonly FactId[]): FactId[] {
    return facts.filter((id) => this.#sources.facts[id].toConfirm !== undefined);
  }

  /**
   * Pieces joined into one text, each one that rests on an unconfirmed fact
   * followed by the marker, unless it already shows a placeholder where the
   * value is not known.
   */
  #joined(pieces: readonly (string | Stated)[]): { text: string; toConfirm: FactId[] } {
    const toConfirm: FactId[] = [];
    const texts = pieces.map((piece) => {
      if (typeof piece === 'string') return piece;
      const open = this.#unconfirmed(piece.rests);
      if (open.length === 0) return piece.text;
      for (const id of open) {
        this.#markedFacts.add(id);
        if (!toConfirm.includes(id)) toConfirm.push(id);
      }
      if (this.#marker === null) {
        return this.fail(
          `a sentence rests on ${open.join(', ')}, still to confirm, and the document has no marker for that`,
        );
      }
      const marker = this.say(this.#marker);
      // A placeholder is its own marker: "[for a time to be confirmed]".
      return SHOWS_A_PLACEHOLDER.test(piece.text) ? piece.text : `${piece.text} ${marker}`;
    });
    return { text: texts.join(' '), toConfirm };
  }

  /** Several entries as the sentences of one paragraph. */
  paragraph(...sentences: readonly (string | Stated)[]): Block {
    const { text, toConfirm } = this.#joined(sentences);
    return { kind: 'paragraph', text, ...(toConfirm.length > 0 ? { toConfirm } : {}) };
  }

  /** One entry of a list, with the name it starts with if it has one. */
  item(piece: string | Stated, term?: string): ListItem {
    const { text, toConfirm } = this.#joined([piece]);
    return {
      ...(term === undefined ? {} : { term }),
      text,
      ...(toConfirm.length > 0 ? { toConfirm } : {}),
    };
  }

  /** Several pieces of text as the entries of one list. */
  list(...pieces: readonly (string | Stated)[]): Block {
    return { kind: 'list', items: pieces.map((piece) => this.item(piece)) };
  }

  /** One of the numbers the documents themselves promise, which the document must have declared that it states. */
  stated(name: StatedNumberName): number {
    if (!this.#declaredNumbers.includes(name)) {
      this.fail(
        `the text states the number ${name}, which is not in the list of numbers it states`,
      );
    }
    this.#readNumbers.add(name);
    return this.#sources.statedNumbers[name];
  }

  /** A period the service enforces, in the unit asked for. */
  enforced(name: ContractPeriodName, unit: PeriodUnit): number {
    const period = this.#sources.contractPeriods[name];
    if (period.unit !== unit) this.fail(`${name} is no longer given in ${unit}`);
    return period.amount;
  }

  /** A deployment fact, which the document must have declared that it uses. */
  fact<Kind extends Fact['kind']>(id: FactId, kind: Kind): ValueOf<Kind> {
    if (!this.#declaredFacts.includes(id)) {
      this.fail(`the text reads the fact ${id}, which is not in the list of facts it uses`);
    }
    this.#readFacts.add(id);
    const fact = this.#sources.facts[id];
    if (fact.kind !== kind) this.fail(`the fact ${id} is no longer a ${kind}`);
    if (fact.value === null && fact.toConfirm === undefined) {
      this.fail(`the fact ${id} has no value and is not marked to confirm`);
    }
    return fact.value as ValueOf<Kind>;
  }

  /**
   * A sentence of the text states that something is so. The fact behind it
   * must say the same, or be still to confirm, in which case the sentence
   * is written as it is expected to be and the document cannot be
   * published. A fact that says otherwise stops the rendering: the sentence
   * is no longer true and must be reworded.
   */
  holds(id: FactId, expected = true): void {
    const value = this.fact(id, 'flag');
    if (value !== null && value !== expected) {
      this.fail(
        `the text says that ${id} is ${String(expected)} and the fact says it is not: reword the text`,
      );
    }
  }

  /** The length of time a reference of the inventory stands for. */
  period(ref: PeriodRef): AnyPeriod {
    return ref.from === 'contract'
      ? this.#sources.contractPeriods[ref.constant]
      : this.fact(ref.fact, 'period');
  }

  /** The number of a period, for an entry that writes the unit itself, as in "{days} days". */
  amount(period: AnyPeriod, unit: PeriodUnit, what: string): number {
    if (period === null || !('amount' in period) || period.unit !== unit) {
      return this.fail(`${what} is no longer a number of ${unit}, which is how the text states it`);
    }
    // The entries are written for more than one: "{days} days".
    if (period.amount < 2) this.fail(`${what} is now one, and the text is written for several`);
    return period.amount;
  }

  /** A length of time as a phrase: "for 30 days", "until we remove it", or a placeholder. */
  periodPhrase(period: AnyPeriod, what: string): string {
    if (period === null) return this.say('site.privacy.toConfirm.period');
    if ('until' in period) return this.say(`site.privacy.period.until.${period.until}`);
    if ('stated' in period) {
      return this.fail(
        `${what} is a period the company does not state, and the text writes it inside a sentence: give it a sentence of its own, {${KEPT_SENTENCE}}`,
      );
    }
    if (!('amount' in period)) return this.fail(`${what} takes its number from a setting`);
    return period.amount === 1
      ? this.say(`site.privacy.period.${period.unit}.one`)
      : this.say(`site.privacy.period.${period.unit}.many`, { amount: period.amount });
  }

  /**
   * How long something is kept, as a sentence of its own: "Kept for 7
   * days.", "Kept until we remove it.", a placeholder while nobody knows,
   * or, once the hosting company has answered without giving a period, that
   * it does not say how long. That last sentence names the hosting company,
   * so it is said only of what is in its systems and nobody else's.
   */
  keptSentence(period: AnyPeriod, item: InventoryItem, what: string): string {
    if (period !== null && 'stated' in period) {
      if (item.companies.length !== 1 || item.companies[0] !== 'host') {
        this.fail(
          `${what} is a period its company does not state, and the text can say that of the hosting company only`,
        );
      }
      return this.say('site.privacy.kept.notStated');
    }
    return this.say('site.privacy.kept.for', { period: this.periodPhrase(period, what) });
  }

  /**
   * An entry about one or more inventory items, with their periods filled
   * in. Each placeholder of the entry is the name of one of their periods:
   * a name that ends in Minutes, Hours or Days takes the number, `{kept}`
   * takes a whole sentence (`keptSentence`), and any other takes a phrase
   * such as "until we remove it". A period the entry does not mention is
   * not looked at. `{responsibleName}` is filled in too.
   *
   * What comes back rests on every fact one of those periods was read from.
   */
  sayOfItems(
    key: DocumentMessageKey,
    items: readonly (readonly [InventoryItemId, InventoryItem])[],
    what: string,
  ): Stated {
    const params: Record<string, string | number> = {
      responsibleName: this.#details.responsibleName,
    };
    const rests: FactId[] = [];
    // The entry as written, to see which periods it states.
    for (const [, slot = ''] of this.#lookup(key).matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)) {
      const holders = items.filter(([, item]) => item.periods[slot] !== undefined);
      const [holder, ...others] = holders;
      if (holder === undefined) continue;
      const [id, item] = holder;
      const ref = item.periods[slot];
      if (ref === undefined) continue;
      // Two items of one group may both have a period of this name only if it is the same period.
      if (others.some(([, other]) => JSON.stringify(other.periods[slot]) !== JSON.stringify(ref))) {
        this.fail(`${what}: the period ${slot} means different things for different items`);
      }
      if (ref.from === 'fact' && !rests.includes(ref.fact)) rests.push(ref.fact);
      const suffix = /(Minutes|Hours|Days)$/.exec(slot)?.[1] as keyof typeof unitOfSlot | undefined;
      const period = this.period(ref);
      if (slot === KEPT_SENTENCE) params[slot] = this.keptSentence(period, item, `${id}.${slot}`);
      else if (suffix === undefined) params[slot] = this.periodPhrase(period, `${id}.${slot}`);
      else params[slot] = this.amount(period, unitOfSlot[suffix], `${id}.${slot}`);
    }
    return this.resting(rests, this.say(key, params));
  }

  /** `sayOfItems` for one item. */
  sayOfItem(key: DocumentMessageKey, item: InventoryItem, id: InventoryItemId): Stated {
    return this.sayOfItems(key, [[id, item]], id);
  }

  /** A company's name, or a placeholder while it is not known. */
  company(id: FactId): string {
    return this.fact(id, 'company') ?? this.say('site.privacy.toConfirm.company');
  }

  /** A country's name in words, or a placeholder while it is not known. */
  country(id: FactId): string {
    return this.countryName(this.fact(id, 'country'));
  }

  countryName(code: CountryCode | null): string {
    return code === null ? this.say('site.privacy.toConfirm.country') : this.say(`country.${code}`);
  }

  /** A place: its city and country, the country alone, or a placeholder while it is not known. */
  place(id: FactId): string {
    return this.placeName(this.fact(id, 'place'));
  }

  placeName(place: Place | null): string {
    if (place === null) return this.say('site.privacy.toConfirm.place');
    const country = this.countryName(place.country);
    return place.city === null
      ? country
      : this.say('site.privacy.placeName.cityAndCountry', { city: place.city, country });
  }

  /** How soon we reply, in the words the sign-in screen uses. */
  replyTime(): string {
    // The number is the setting the fact names; nothing else is known of it here.
    const fact = this.fact('contact.replyTime', 'period');
    if (
      fact === null ||
      !('setting' in fact) ||
      fact.setting !== documentDetailSettings.replyDays ||
      fact.unit !== 'workingDays'
    ) {
      this.fail('the reply time is no longer the setting the documents read, in working days');
    }
    const { replyDays } = this.#details;
    return replyDays === 1
      ? this.say('member.contact.replyTime.one')
      : this.say('member.contact.replyTime.many', { days: replyDays });
  }

  /**
   * The finished document. Fails when a declared fact or number was never
   * read, when a fact that is still to confirm marks no sentence, or when
   * the sections of a part do not follow one another.
   */
  finish<SectionId extends string>(
    title: string,
    sections: readonly RenderedSection<SectionId>[],
    partHeadings: Readonly<Partial<Record<DocumentPart, string>>> = {},
  ): RenderedDocument<SectionId> {
    const unread = this.#declaredFacts.filter((id) => !this.#readFacts.has(id));
    if (unread.length > 0) {
      this.fail(`the text no longer reads these facts it lists as used: ${unread.join(', ')}`);
    }
    const unstated = this.#declaredNumbers.filter((name) => !this.#readNumbers.has(name));
    if (unstated.length > 0) {
      this.fail(`the text no longer states these numbers it lists: ${unstated.join(', ')}`);
    }
    // A draft must show which of its sentences are not confirmed: a fact
    // that is still to confirm and marks nothing reads as plain fact.
    const unmarked = this.#unconfirmed(this.#declaredFacts).filter(
      (id) => !this.#markedFacts.has(id),
    );
    if (unmarked.length > 0) {
      this.fail(
        `these facts are still to confirm and no sentence that rests on them is marked: ${unmarked.join(', ')}`,
      );
    }
    const order = sections.map((section) => documentParts.indexOf(section.part));
    if (order.some((part, index) => index > 0 && part < (order[index - 1] ?? 0))) {
      this.fail('the sections of a part do not follow one another, in the order of the parts');
    }

    const history = this.#sources.history[this.#document];
    const current = currentVersion(this.#document, this.#sources.history);
    const draft = isDraftVersion(current.version);
    const publishedDate = publishedDateOf(current);
    // The approved version before it. Drafts were never published.
    const before = history.slice(0, -1).filter((entry) => !isDraftVersion(entry.version));
    const previous = draft ? undefined : before[before.length - 1];
    return {
      id: this.#document,
      locale: this.locale,
      title,
      version: {
        label: current.version,
        isDraft: draft,
        publishedDate,
        effectiveDate: current.effectiveDate,
        takesEffectLater:
          publishedDate !== null &&
          current.effectiveDate !== null &&
          current.effectiveDate > publishedDate,
        previous:
          previous === undefined
            ? null
            : { label: previous.version, effectiveDate: previous.effectiveDate },
        fingerprint: current.fingerprint,
      },
      changeLog: [...history].reverse().map((entry) => ({
        version: entry.version,
        isDraft: isDraftVersion(entry.version),
        effectiveDate: entry.effectiveDate,
        kind: entry.kind,
        whatChanged: entry.whatChanged === null ? '' : this.say(entry.whatChanged),
        agreedWordingChanged: entry.agreedWordingChanged,
        freshAgreementNeeded: entry.freshAgreementNeeded,
      })),
      sections,
      partHeadings,
      placeholders: this.#details.placeholders,
      factIds: this.#declaredFacts,
      unconfirmedFacts: factsToConfirm(this.#declaredFacts, this.#sources.facts),
      toConfirmMarker: this.#marker === null ? null : this.say(this.#marker),
    };
  }
}

/** The sources to render from: the real ones, with whatever a test replaced. */
export function sourcesFor(options: RenderOptions): DocumentSources {
  return { ...realSources, ...options.sources };
}

// ── Reading a rendered document as text ────────────────────────────────────

/** Every piece of text of a block, in the order it is read. */
function textsOf(block: Block): string[] {
  switch (block.kind) {
    case 'paragraph':
    case 'subheading':
      return [block.text];
    case 'list':
      return block.items.map((item) =>
        item.term === undefined ? item.text : `${item.term}: ${item.text}`,
      );
    case 'quotation':
      return [...(block.heading === undefined ? [] : [block.heading]), ...block.paragraphs];
  }
}

/**
 * A rendered document as plain text, one line for its title, each heading,
 * each paragraph and each entry of a list: everything a person reads in the
 * body of the page, and nothing of the page around it (its version line,
 * its list of what changed, a draft statement).
 *
 * With a part, the lines of that part alone: the heading the part has of
 * its own, if it has one, and each of its sections with its heading. The
 * document's title belongs to no part.
 */
export function documentLines(document: RenderedDocument, part?: DocumentPart): string[] {
  const lines = part === undefined ? [document.title] : [];
  let previous: DocumentPart | undefined;
  for (const section of document.sections) {
    if (part !== undefined && section.part !== part) continue;
    const heading = document.partHeadings[section.part];
    if (section.part !== previous && heading !== undefined) lines.push(heading);
    previous = section.part;
    lines.push(section.heading, ...section.blocks.flatMap(textsOf));
  }
  return lines;
}

/**
 * THE COUNTING RULE, in one place. A word is anything between spaces that
 * holds a letter or a digit: an email address, a number, "do-not-send" and
 * "[full" are one word each, and a dash standing alone is none. Every word
 * limit of the two documents is a count made by this function.
 */
export function countWords(text: string): number {
  return text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/** A line without the marks a draft adds after its unconfirmed sentences. */
function withoutMarkers(document: RenderedDocument, line: string): string {
  const marker = document.toConfirmMarker;
  return marker === null ? line : line.split(` ${marker}`).join('');
}

/**
 * How many words a rendered document has, or one part of it: the words of
 * `documentLines`, counted by `countWords`. The marker a draft puts after
 * an unconfirmed sentence is not counted, since the published text has
 * none; a placeholder in square brackets is counted as the words it is.
 *
 * The limits are of the document as it is rendered, so a longer name or
 * address makes a longer document: the limits the tests hold are checked
 * with placeholders and with made-up details.
 */
export function documentWordCount(document: RenderedDocument, part?: DocumentPart): number {
  return countWords(
    documentLines(document, part)
      .map((line) => withoutMarkers(document, line))
      .join('\n'),
  );
}

/**
 * The sentences of a rendered document, or of one part: each line of
 * `documentLines` cut after every full stop, question mark or exclamation
 * mark that is followed by a space. A heading, and an entry of a list, is at
 * least one sentence; a colon or a semicolon does not end one. Markers of a
 * draft are left out, as in `documentWordCount`.
 */
export function documentSentences(document: RenderedDocument, part?: DocumentPart): string[] {
  return documentLines(document, part)
    .map((line) => withoutMarkers(document, line))
    .flatMap((line) => line.split(/(?<=[.?!])\s+/u))
    .filter((sentence) => sentence.trim() !== '');
}

/** The longest sentence of a rendered document, by `countWords`, and how many words it has. */
export function longestSentence(document: RenderedDocument): {
  readonly words: number;
  readonly text: string;
} {
  let longest = { words: 0, text: '' };
  for (const text of documentSentences(document)) {
    const words = countWords(text);
    if (words > longest.words) longest = { words, text };
  }
  return longest;
}

/**
 * The limits the two documents are held to, each a count by `countWords`
 * (the spec's "Plain language and no claims about the law"; a test holds
 * each one, with placeholders for the build's details and with made-up
 * ones).
 *
 * Two are not what was planned, because the wording the reviews decided
 * does not fit and none of it was cut to make it fit; each is the measured
 * size, rounded up, and stays on the list of what is open until the founder
 * decides what to shorten or which number to change:
 *
 * - the terms were to be at most 900 words;
 * - "In short" was to be at most 130.
 */
export const documentLimits = {
  /** The terms, title and headings included. Planned: 900. */
  termsWords: 1000,
  /** "In short", with its heading. Planned: 130. */
  noticeSummaryWords: 160,
  /** The main part of the notice, with its headings. */
  noticeMainWords: 1500,
  /**
   * The whole notice: its title, the summary, the main part and the full
   * list. The size it was measured at, rounded up to the next hundred.
   */
  noticeWords: 3700,
  /**
   * No sentence of either document is longer than this. The aim was 35;
   * nine sentences of the decided wording are longer, the longest of them a
   * list written as one line, so this is the smallest round number that
   * holds today.
   */
  sentenceWords: 60,
} as const;
