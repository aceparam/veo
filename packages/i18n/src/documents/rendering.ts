import type { Catalogues, MessageKey } from '../catalogues.ts';
import { catalogues as shippedCatalogues } from '../catalogues.ts';
import type { UnconfirmedFact } from '../facts/checks.ts';
import { factsToConfirm } from '../facts/checks.ts';
import type { FactId } from '../facts/deployment-facts.ts';
import { deploymentFacts } from '../facts/deployment-facts.ts';
import type { InventoryItem, InventoryItemId } from '../facts/inventory.ts';
import { inventory } from '../facts/inventory.ts';
import type { ContractPeriodName, PeriodRef } from '../facts/periods.ts';
import { contractPeriods } from '../facts/periods.ts';
import type {
  CountryCode,
  Fact,
  OpenEnded,
  Period,
  PeriodUnit,
  Place,
  SettingPeriod,
} from '../facts/types.ts';
import type { LocaleRequest, MessageParams } from '../translator.ts';
import { createTranslator } from '../translator.ts';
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
import { currentVersion, documentHistory, isDraftVersion } from './versions.ts';

/**
 * How a document becomes something a page can show: the shapes a rendered
 * document has, and what the two renderers share. No wording is written
 * here: every sentence is an entry of the message catalogue, and every
 * number comes from the contract, the facts, the stated numbers or a
 * setting of the build.
 */

// ── What a rendered document is ────────────────────────────────────────────

/** One entry of a list: its text, and for a list of named things the name it starts with. */
export interface ListItem {
  readonly term?: string;
  readonly text: string;
}

/** One piece of a section, in the order it is read. */
export type Block =
  | { readonly kind: 'paragraph'; readonly text: string }
  /** A smaller heading inside a section. */
  | { readonly kind: 'subheading'; readonly text: string }
  | { readonly kind: 'list'; readonly items: readonly ListItem[] }
  /**
   * Words shown somewhere else in the product, repeated exactly as they
   * appear there: the short notice and the boxes of the sign-up screen.
   */
  | {
      readonly kind: 'quotation';
      readonly heading?: string;
      readonly paragraphs: readonly string[];
    };

export interface RenderedSection<Id extends string = string> {
  /** Stable, and usable as the fragment of a link to the section. */
  readonly id: Id;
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
  readonly freshAgreementNeeded: boolean;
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
  readonly version: {
    readonly label: string;
    readonly isDraft: boolean;
    readonly effectiveDate: DocumentDate | null;
    readonly fingerprint: string;
  };
  /** What changed in each version, newest first. */
  readonly changeLog: readonly RenderedChange[];
  readonly sections: readonly RenderedSection<SectionId>[];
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
   * are expected to be, or shows a placeholder where nothing is known.
   */
  readonly unconfirmedFacts: readonly UnconfirmedFact[];
}

// ── What a document is rendered from ───────────────────────────────────────

/**
 * Everything a document's text is made of besides the build's settings. The
 * real data unless a test passes its own, which is how the tests show that
 * a changed word, period or fact is caught.
 */
export interface DocumentSources {
  readonly catalogues: Catalogues;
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
} as const satisfies Record<VersionedDocument, readonly MessageKey[]>;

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
  catalogues: Catalogues = shippedCatalogues,
): MessageKey[] {
  const shared: readonly MessageKey[] = sharedEntries[document];
  const prefixes: readonly string[] = ownEntries[document];
  return (Object.keys(catalogues.en) as MessageKey[])
    .filter((key) => shared.includes(key) || prefixes.some((prefix) => key.startsWith(prefix)))
    .sort();
}

// ── What the two renderers share ───────────────────────────────────────────

const UNFILLED = /\{[A-Za-z][A-Za-z0-9]*\}/;

const unitOfSlot = { Minutes: 'minutes', Hours: 'hours', Days: 'days' } as const;

/** What the fact of one kind holds. */
type ValueOf<Kind extends Fact['kind']> = Extract<Fact, { kind: Kind }>['value'];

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
  readonly #declaredNumbers: readonly StatedNumberName[];
  readonly #readNumbers = new Set<StatedNumberName>();
  readonly #entries: ReadonlySet<MessageKey>;
  readonly #lookup: (key: MessageKey, params?: MessageParams) => string;

  constructor(
    document: DocumentId,
    declared: {
      readonly facts: readonly FactId[];
      readonly statedNumbers: readonly StatedNumberName[];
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
  say(key: MessageKey, params: MessageParams = {}): string {
    if (!this.#entries.has(key)) {
      this.fail(
        `the entry ${key} is not one of the document's entries, so its fingerprint would not cover it`,
      );
    }
    const text = this.#lookup(key, params);
    if (UNFILLED.test(text)) this.fail(`the entry ${key} was left with a placeholder: ${text}`);
    return text;
  }

  /** Several entries as the sentences of one paragraph. */
  paragraph(...sentences: readonly string[]): Block {
    return { kind: 'paragraph', text: sentences.join(' ') };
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
  period(ref: PeriodRef): Period | SettingPeriod | OpenEnded | null {
    return ref.from === 'contract'
      ? this.#sources.contractPeriods[ref.constant]
      : this.fact(ref.fact, 'period');
  }

  /** The number of a period, for an entry that writes the unit itself, as in "{days} days". */
  amount(
    period: Period | SettingPeriod | OpenEnded | null,
    unit: PeriodUnit,
    what: string,
  ): number {
    if (period === null || !('amount' in period) || period.unit !== unit) {
      return this.fail(`${what} is no longer a number of ${unit}, which is how the text states it`);
    }
    // The entries are written for more than one: "{days} days".
    if (period.amount < 2) this.fail(`${what} is now one, and the text is written for several`);
    return period.amount;
  }

  /** A length of time as a phrase: "for 30 days", "until we remove it", or a placeholder. */
  periodPhrase(period: Period | SettingPeriod | OpenEnded | null, what: string): string {
    if (period === null) return this.say('site.privacy.toConfirm.period');
    if ('until' in period) return this.say(`site.privacy.period.until.${period.until}`);
    if (!('amount' in period)) return this.fail(`${what} takes its number from a setting`);
    return period.amount === 1
      ? this.say(`site.privacy.period.${period.unit}.one`)
      : this.say(`site.privacy.period.${period.unit}.many`, { amount: period.amount });
  }

  /**
   * An entry about an inventory item, with the item's periods filled in.
   * Each placeholder of the entry is the name of one of the item's periods:
   * a name that ends in Minutes, Hours or Days takes the number, and any
   * other takes a phrase such as "until we remove it". A period the entry
   * does not mention is not looked at.
   */
  sayOfItem(key: MessageKey, item: InventoryItem, what: string): string {
    const params: Record<string, string | number> = {};
    // The entry as written, to see which periods it states.
    for (const [, slot = ''] of this.#lookup(key).matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)) {
      const ref = item.periods[slot];
      if (ref === undefined) continue;
      const suffix = /(Minutes|Hours|Days)$/.exec(slot)?.[1] as keyof typeof unitOfSlot | undefined;
      const period = this.period(ref);
      params[slot] =
        suffix === undefined
          ? this.periodPhrase(period, `${what}.${slot}`)
          : this.amount(period, unitOfSlot[suffix], `${what}.${slot}`);
    }
    return this.say(key, params);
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

  /** The finished document. Fails when a declared fact or number was never read. */
  finish<SectionId extends string>(
    title: string,
    sections: readonly RenderedSection<SectionId>[],
  ): RenderedDocument<SectionId> {
    const unread = this.#declaredFacts.filter((id) => !this.#readFacts.has(id));
    if (unread.length > 0) {
      this.fail(`the text no longer reads these facts it lists as used: ${unread.join(', ')}`);
    }
    const unstated = this.#declaredNumbers.filter((name) => !this.#readNumbers.has(name));
    if (unstated.length > 0) {
      this.fail(`the text no longer states these numbers it lists: ${unstated.join(', ')}`);
    }
    const history = this.#sources.history[this.#document];
    const current = currentVersion(this.#document, this.#sources.history);
    return {
      id: this.#document,
      locale: this.locale,
      title,
      version: {
        label: current.version,
        isDraft: isDraftVersion(current.version),
        effectiveDate: current.effectiveDate,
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
      placeholders: this.#details.placeholders,
      factIds: this.#declaredFacts,
      unconfirmedFacts: factsToConfirm(this.#declaredFacts, this.#sources.facts),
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
 */
export function documentLines(document: RenderedDocument): string[] {
  return [
    document.title,
    ...document.sections.flatMap((section) => [
      section.heading,
      ...section.blocks.flatMap(textsOf),
    ]),
  ];
}

/**
 * How many words a rendered document has: the words of `documentLines`. A
 * word is anything between spaces that holds a letter or a digit, so an
 * email address, a number and "do-not-send" are one word each and a dash
 * standing alone is none.
 */
export function documentWordCount(document: RenderedDocument): number {
  return documentLines(document)
    .join('\n')
    .split(/\s+/u)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}
