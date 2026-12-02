/**
 * The shapes of the privacy notice's facts: what is known about the
 * deployment and the companies it uses, and the inventory of everything
 * stored about people.
 *
 * Nothing here is wording. Every name is an identifier that the notice's
 * text, in the message catalogue, is later written against; a sentence shown
 * to a person never comes from this folder.
 */

/** A calendar date, such as `2026-11-29`. */
export type IsoDate = `${number}-${number}-${number}`;

/** The OpenSpec changes whose tasks and decisions a fact can point at. */
export const changeNames = ['deploy-invite-only-pilot', 'add-terms-and-privacy-notice'] as const;
export type ChangeName = (typeof changeNames)[number];

/**
 * What was read to learn a fact. A page is named in words; an address is
 * never written, so nothing that tracks a visit can be carried along.
 */
export type FactSource =
  /** Read in this repository. `tag` is the record's own: `[code]` or `[config]`. */
  | {
      readonly read: 'repository';
      readonly tag: 'code' | 'config';
      /** Paths from the repository's root. A test fails when one does not exist. */
      readonly files: readonly [string, ...string[]];
    }
  /**
   * A company's own page. `opened: true` is the record's `[vendor ✓]`, the
   * page opened on the day given by `checked`. `opened: false` is its
   * `[vendor –]`: not opened that day, so the fact must be marked to confirm.
   */
  | {
      readonly read: 'vendor';
      readonly vendor: string;
      readonly page: string;
      readonly opened: boolean;
    }
  /** A decision written down in a change's `design.md`. */
  | { readonly read: 'decision'; readonly change: ChangeName; readonly decision: string }
  /**
   * The record of where data lives, where it states something without
   * saying what was read, or says only that the answer is not known yet.
   * Such a fact must be marked to confirm.
   */
  | { readonly read: 'record'; readonly change: ChangeName; readonly says: string };

/** The marker on a fact that nobody has confirmed yet, and who must. */
export interface ToConfirm {
  /** The change whose task settles it. */
  readonly change: ChangeName;
  /** The numbers of those tasks in that change's `tasks.md`, such as `1.7`. */
  readonly tasks: readonly [string, ...string[]];
  /**
   * Who does them: the founder, where only the founder's own hands can (an
   * account, a question to a company in writing); otherwise whoever carries
   * out the task, by opening the company's page.
   */
  readonly by: 'founder' | 'whoever does the task';
  /** What has to be found out, for the person doing it. Never shown to members. */
  readonly what: string;
}

export const periodUnits = ['minutes', 'hours', 'days', 'workingDays'] as const;
export type PeriodUnit = (typeof periodUnits)[number];

/** A length of time. */
export interface Period {
  readonly amount: number;
  readonly unit: PeriodUnit;
}

/**
 * A length of time whose number a build setting supplies. No number is
 * written here: `settingPeriod` reads it from the build's settings.
 */
export interface SettingPeriod {
  /** The setting's name in the deployment's settings file (`deploy/settings.example.env`). */
  readonly setting: string;
  readonly unit: PeriodUnit;
}

/** Something kept with no fixed length of time. */
export interface OpenEnded {
  readonly until: 'weRemoveIt' | 'never';
}

/**
 * A length of time that the company keeping the thing does not state: it
 * was asked, or its own pages were read, and no period is given. This is an
 * answer, not a gap: a fact with this value can be confirmed, and the notice
 * then says that the company does not say how long. A fact nobody has an
 * answer for yet has the value `null` and is marked to confirm.
 */
export interface NotStated {
  readonly stated: false;
}

/**
 * What a company's own terms say it does with what we hand it. Both can be
 * so at once, and for the email company both are: it handles our emails to
 * deliver them, and keeps records of its own about how its service is used.
 */
export interface UseOfData {
  /** It handles what we give it in order to do the work for us. */
  readonly handlesItToDoOurWork: boolean;
  /** Its terms also let it keep and use its own records of how its service is used. */
  readonly keepsAndUsesItsOwnUsageRecords: boolean;
}

/** The countries a fact can name. Their names in words come from the catalogue. */
export const countryCodes = ['IN', 'US'] as const;
export type CountryCode = (typeof countryCodes)[number];

/** Where something sits: the country, and the city when it is known. */
export interface Place {
  readonly city: string | null;
  readonly country: CountryCode;
}

interface FactBase {
  /** What was read. */
  readonly source: FactSource;
  /** The day it was read. */
  readonly checked: IsoDate;
  /** Present while the fact is unconfirmed. The notice cannot be published while a fact it uses has one. */
  readonly toConfirm?: ToConfirm;
  /** For whoever maintains this file. Never shown to members. */
  readonly note?: string;
}

/**
 * One fact about the deployment. `value` is `null` when it is not known
 * yet; such a fact is always marked to confirm.
 */
export type Fact = FactBase &
  (
    | {
        readonly kind: 'period';
        readonly value: Period | SettingPeriod | OpenEnded | NotStated | null;
      }
    /** A company's name, as it calls itself. */
    | { readonly kind: 'company'; readonly value: string | null }
    | { readonly kind: 'country'; readonly value: CountryCode | null }
    | { readonly kind: 'place'; readonly value: Place | null }
    /** Something that is so, or is not. */
    | { readonly kind: 'flag'; readonly value: boolean | null }
    /** What a company's terms say it does with what we hand it. */
    | { readonly kind: 'useOfData'; readonly value: UseOfData | null }
    /** The other companies a company uses: how many it lists, and where. */
    | {
        readonly kind: 'subProcessors';
        readonly value: {
          readonly count: number;
          readonly countries: readonly CountryCode[];
        } | null;
      }
  );

/**
 * A company the service depends on, as the facts that describe it. What it
 * receives, and for how long, is every inventory item that names it.
 */
export interface Company<FactId extends string = string> {
  /** The fact that names it. */
  readonly name: FactId;
  /** The fact that gives the country the company is in. */
  readonly country: FactId;
  /** The fact that says whether anything about members reaches it. */
  readonly receivesMemberData: FactId;
  /** The fact that gives where what it holds for us sits; `null` where it holds nothing about members. */
  readonly dataLocation: FactId | null;
  /** Everything else recorded about it. */
  readonly otherFacts: readonly FactId[];
}

/**
 * What a later version of the privacy notice adds to it, by name, before
 * that version exists (decision 7 of `add-member-profiles`). An inventory
 * item, a thing an item holds or a period that names an addition is in no
 * version of the notice until a version entry in
 * `../documents/versions.ts` says it adds it (`adds`); every version after
 * that one covers it too. So code that stores something new can be merged
 * while the notice in force, its fingerprint and its word count stay as
 * they are, and the version that describes it is written later.
 */
export const noticeAdditions = [
  /** Members' profiles, the agreement to show one, and what is kept when one is removed. */
  'profiles',
] as const;
export type NoticeAddition = (typeof noticeAdditions)[number];

/**
 * Who can see an item besides the person responsible for the service and
 * the person it is about. An item that names nobody is seen by those two
 * alone, which is what the notice says of every record that has no
 * audience.
 */
export const audiences = [
  /** Every member who is signed in and not suspended. */
  'signedInMembers',
] as const;
export type Audience = (typeof audiences)[number];
