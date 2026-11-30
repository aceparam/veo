import type { CompanyId } from './deployment-facts.ts';
import type { PeriodRef } from './periods.ts';

/**
 * The inventory: every kind of record that holds something about a person,
 * in the database and outside it. The privacy notice's "what we keep"
 * section is rendered from this list, and the API's tests fail when the
 * database holds a column that no item here accounts for.
 *
 * NOTHING HERE IS WORDING. Each name below (an item, something it holds, a
 * purpose, a place, a period's name) is an identifier. The sentence a person
 * reads is a catalogue entry written against these names, and each period's
 * name is the placeholder that entry uses for its number: an entry for
 * `sessions` may say `{idleDays}`, `{maxDays}` and `{endedDays}`, and gets
 * them from `periods` below. No number is written here either: a period is a
 * reference to a constant of `@app/contract` or to a deployment fact.
 *
 * TO STORE SOMETHING NEW, add it here first: a new name under the `holds` of
 * the item it belongs to, or a new item. That changes what the notice says,
 * so the notice's version is raised in the same change and members are told
 * before it reaches their data. The README says the rest.
 */

/** Why something is kept. */
export const purposes = [
  'sendSignInCodes',
  'essentialAccountMessages',
  'keepYouSignedIn',
  'keepAccountSafe',
  'showWhatYouAgreedTo',
  'inviteOnlyJoining',
  'stopMisuse',
  /** A rule for online services that may require registration details to be kept; not yet certain it applies. */
  'ruleThatMayApply',
  'deliverEmails',
  'avoidSendingToFailedAddresses',
  'recoverFromFailure',
  'findFaults',
  'hostsOwnOperation',
  'answerYou',
] as const;
export type Purpose = (typeof purposes)[number];

/** Whose details an item can hold. */
export const subjects = [
  'members',
  /** A person who started to join with an invitation, whether or not they finished. */
  'peopleJoining',
  /** Anyone whose email address is typed into sign-in, member or not, and whoever typed it. */
  'anyoneWhoseAddressIsTyped',
  /** Anyone whose phone or computer connects to the service. */
  'anyoneWhoConnects',
  'peopleWhoWriteToUs',
] as const;
export type Subject = (typeof subjects)[number];

/** Where an item is kept. */
export const storagePlaces = [
  'database',
  'databaseBackups',
  /** The database's own log and statistics, which the host keeps. */
  'databaseLog',
  /** The server's journal: the API's lines, the web server's and the system's. */
  'serverLogs',
  /** The host's own records of connections to the server. */
  'hostNetworkRecords',
  /** The email company's record of what it sent for us. */
  'emailCompany',
  'contactMailbox',
  'memberBrowser',
] as const;
export type StoragePlace = (typeof storagePlaces)[number];

/** What becomes of an item when the person deletes their account. */
export const deletionOutcomes = [
  'removedAtOnce',
  /** Removed, except the one record that the account was deleted, which stays for the item's period. */
  'removedExceptTheRecordOfDeletion',
  /** Written at that moment, and kept for its period. */
  'createdAndKeptForItsPeriod',
  /** Stays for its period, no longer linked to the account. */
  'staysUnlinkedForItsPeriod',
  /** Stays for its period: deleting an account cannot reach it. */
  'staysForItsPeriod',
  /** Stays where it is, and no longer signs anyone in. */
  'stopsWorkingAtOnce',
  /** Holds nothing that identifies a person. */
  'holdsNothingAboutYou',
] as const;
export type DeletionOutcome = (typeof deletionOutcomes)[number];

/** One kind of record. */
export interface InventoryItem {
  /** What it holds, one name for each thing the notice lists. */
  readonly holds: readonly [string, ...string[]];
  /** Whose details those can be. Empty when nothing in it identifies a person. */
  readonly about: readonly Subject[];
  /** Why it is kept. Where the order matters to the notice, it is the order here. */
  readonly purposes: readonly [Purpose, ...Purpose[]];
  /** Whether it is kept for as long as the account exists. */
  readonly keptWhileAccountExists: boolean;
  /**
   * Its lengths of time, each by reference and under the name the item's
   * catalogue entry uses as a placeholder.
   */
  readonly periods: Readonly<Record<string, PeriodRef>>;
  readonly where: StoragePlace;
  /** The companies whose systems it is in. Empty for what stays on the person's own device. */
  readonly companies: readonly CompanyId[];
  readonly whenAccountDeleted: DeletionOutcome;
}

const contract = (constant: Extract<PeriodRef, { from: 'contract' }>['constant']): PeriodRef => ({
  from: 'contract',
  constant,
});
const fact = (name: Extract<PeriodRef, { from: 'fact' }>['fact']): PeriodRef => ({
  from: 'fact',
  fact: name,
});

export const inventory = {
  // ── In the database ──────────────────────────────────────────────────────

  /** The account itself (`member`). */
  account: {
    holds: ['emailAddress', 'accountIdentifier', 'whetherSuspended', 'dateJoined'],
    about: ['members'],
    purposes: ['sendSignInCodes', 'essentialAccountMessages', 'keepAccountSafe'],
    keptWhileAccountExists: true,
    periods: {},
    where: 'database',
    companies: ['host'],
    whenAccountDeleted: 'removedAtOnce',
  },
  /** The three agreements given at sign-up (`agreement`). */
  agreements: {
    holds: ['whichAgreement', 'versionShown', 'timeAgreed'],
    about: ['members'],
    purposes: ['showWhatYouAgreedTo'],
    keptWhileAccountExists: true,
    periods: {},
    where: 'database',
    companies: ['host'],
    whenAccountDeleted: 'removedAtOnce',
  },
  /** Each signed-in phone or browser (`session`). No location and no device identifier. */
  sessions: {
    holds: ['hashOfSessionSecret', 'kindOfClient', 'timeStarted', 'timeLastUsed', 'timeItEnds'],
    about: ['members'],
    purposes: ['keepYouSignedIn', 'keepAccountSafe'],
    keptWhileAccountExists: false,
    periods: {
      idleDays: contract('SESSION_IDLE_DAYS'),
      maxDays: contract('SESSION_MAX_DAYS'),
      endedDays: contract('ENDED_SESSION_RETENTION_DAYS'),
    },
    where: 'database',
    companies: ['host'],
    whenAccountDeleted: 'removedAtOnce',
  },
  /**
   * A code that was sent and not used yet (`sign_in_code`). For someone who
   * is joining it also holds the invitation and what they ticked, until the
   * address is proved.
   */
  pendingCodes: {
    holds: [
      'emailAddress',
      'keyedHashOfCode',
      'whatTheCodeIsFor',
      'invitationBeingUsed',
      'versionsAgreedTo',
      'timeRequested',
      'timeItStopsWorking',
      'numberOfTries',
    ],
    about: ['members', 'peopleJoining'],
    purposes: ['sendSignInCodes'],
    keptWhileAccountExists: false,
    periods: {
      codeMinutes: contract('SIGN_IN_CODE_LIFETIME_MINUTES'),
      codeHours: contract('PENDING_CODE_RETENTION_HOURS'),
    },
    where: 'database',
    companies: ['host'],
    whenAccountDeleted: 'removedAtOnce',
  },
  /**
   * Invitations (`invitation`). Nothing about the invited person, until one
   * is used: then it is linked to the account it created. The label is the
   * operator's own and cannot hold a name or an address.
   */
  invitations: {
    holds: ['hashOfInvitationCode', 'label', 'itsDates', 'accountItCreated'],
    about: ['members'],
    purposes: ['inviteOnlyJoining'],
    keptWhileAccountExists: false,
    periods: {
      usableDays: contract('INVITATION_LIFETIME_DAYS'),
      keptDays: contract('INVITATION_RETENTION_DAYS'),
    },
    where: 'database',
    companies: ['host'],
    whenAccountDeleted: 'staysUnlinkedForItsPeriod',
  },
  /**
   * The counts that limit requests (`rate_limit`): a keyed, one-way form of
   * an email address or a network address, under a key that changes every
   * day. Never the address itself; never to be called anonymous.
   */
  limitCounts: {
    holds: ['keyedHashOfEmailAddressOrNetworkAddress', 'hourTheCountBegan', 'count'],
    about: ['members', 'peopleJoining', 'anyoneWhoseAddressIsTyped'],
    purposes: ['stopMisuse'],
    keptWhileAccountExists: false,
    periods: { limitHours: contract('LIMIT_COUNT_RETENTION_HOURS') },
    where: 'database',
    companies: ['host'],
    whenAccountDeleted: 'staysUnlinkedForItsPeriod',
  },
  /** What happened to an account, and when (`account_event`). No network address, no client, no detail. */
  accountEvents: {
    holds: ['accountIdentifier', 'kindOfEvent', 'timeOfEvent'],
    about: ['members'],
    purposes: ['keepAccountSafe'],
    keptWhileAccountExists: false,
    periods: { eventDays: contract('ACCOUNT_EVENT_RETENTION_DAYS') },
    where: 'database',
    companies: ['host'],
    whenAccountDeleted: 'removedExceptTheRecordOfDeletion',
  },
  /**
   * What is kept after an account is deleted (`closed_account`). The reasons
   * are in the order the notice gives them: the evidence first, the rule
   * that may apply second.
   */
  closedAccountRecord: {
    holds: [
      'emailAddress',
      'dateJoined',
      'dateDeleted',
      'versionsAndTimesAgreed',
      'dateTheRecordIsDeleted',
    ],
    about: ['members'],
    purposes: ['showWhatYouAgreedTo', 'ruleThatMayApply'],
    keptWhileAccountExists: false,
    periods: { closedDays: contract('CLOSED_ACCOUNT_RETENTION_DAYS') },
    where: 'database',
    companies: ['host'],
    whenAccountDeleted: 'createdAndKeptForItsPeriod',
  },

  // ── Outside the database ─────────────────────────────────────────────────

  /**
   * The email company's own record of each email it sent for us. It also
   * receives the name the email is sent under, the contact address and our
   * server's address, which say nothing about the person.
   */
  sentEmails: {
    holds: ['emailAddress', 'subject', 'textIncludingTheCode', 'timeSent'],
    about: ['members', 'peopleJoining'],
    purposes: ['deliverEmails'],
    keptWhileAccountExists: false,
    periods: { emailDays: fact('emailCompany.messageRetention') },
    where: 'emailCompany',
    companies: ['emailCompany'],
    whenAccountDeleted: 'staysForItsPeriod',
  },
  /** The email company's list of addresses it will not send to again, after a bounce or a spam report. */
  doNotSendList: {
    holds: ['emailAddress'],
    about: ['members', 'peopleJoining'],
    purposes: ['avoidSendingToFailedAddresses'],
    keptWhileAccountExists: false,
    periods: { listed: fact('emailCompany.doNotSendList') },
    where: 'emailCompany',
    companies: ['emailCompany'],
    whenAccountDeleted: 'staysForItsPeriod',
  },
  /** The host's daily copies of the whole database, and the recovery logs between them. */
  databaseBackups: {
    holds: ['everythingInTheDatabase'],
    about: ['members', 'peopleJoining', 'anyoneWhoseAddressIsTyped'],
    purposes: ['recoverFromFailure'],
    keptWhileAccountExists: false,
    periods: {
      everyDays: fact('backups.frequency'),
      backupDays: fact('backups.retention'),
    },
    where: 'databaseBackups',
    companies: ['host'],
    whenAccountDeleted: 'staysForItsPeriod',
  },
  /**
   * The server's journal. The API's lines say when a request came, for which
   * route and how it ended: no address, no code, no secret, and nothing that
   * says who asked. The system's lines hold the addresses of whoever logs in
   * to the server or tries to, which are never members.
   */
  serverLogs: {
    holds: ['timeRouteAndResultOfEachRequest', 'namesAndCodesOfFailures'],
    about: [],
    purposes: ['findFaults'],
    keptWhileAccountExists: false,
    periods: { logDays: fact('logs.retention') },
    where: 'serverLogs',
    companies: ['host'],
    whenAccountDeleted: 'holdsNothingAboutYou',
  },
  /**
   * The database's own log, kept by the host. A line about an error can
   * print a stored value, such as an address. How long it is kept is not
   * known yet.
   */
  databaseLog: {
    holds: ['errorLinesThatCanShowAStoredValue', 'statementsAndHowLongTheyTook'],
    about: ['members', 'peopleJoining'],
    purposes: ['hostsOwnOperation'],
    keptWhileAccountExists: false,
    periods: { databaseLogKept: fact('databaseLog.retention') },
    where: 'databaseLog',
    companies: ['host'],
    whenAccountDeleted: 'staysForItsPeriod',
  },
  /**
   * The host's own record of connections to the server, which includes the
   * network address each came from. The service itself never stores or logs
   * that address. How long the host keeps it is not known yet.
   */
  hostNetworkRecords: {
    holds: ['networkAddressOfEachConnection'],
    about: ['members', 'anyoneWhoConnects'],
    purposes: ['hostsOwnOperation'],
    keptWhileAccountExists: false,
    periods: { networkRecordsKept: fact('host.networkLogRetention') },
    where: 'hostNetworkRecords',
    companies: ['host'],
    whenAccountDeleted: 'staysForItsPeriod',
  },
  /**
   * What people write to the contact address. When a member names someone
   * to act for them, that person's name and email address are kept here.
   */
  contactMessages: {
    holds: ['emailAddress', 'name', 'whatYouWrote', 'nameAndEmailAddressOfSomeoneYouName'],
    about: ['members', 'peopleWhoWriteToUs'],
    purposes: ['answerYou'],
    keptWhileAccountExists: false,
    periods: { threadDays: fact('contactMailbox.threadRetention') },
    where: 'contactMailbox',
    companies: ['contactMailboxProvider'],
    whenAccountDeleted: 'staysForItsPeriod',
  },
  /** The one cookie: the session's secret, in the member's own browser. */
  sessionCookie: {
    holds: ['sessionSecret'],
    about: ['members'],
    purposes: ['keepYouSignedIn'],
    keptWhileAccountExists: false,
    periods: {
      idleDays: contract('SESSION_IDLE_DAYS'),
      maxDays: contract('SESSION_MAX_DAYS'),
    },
    where: 'memberBrowser',
    companies: [],
    whenAccountDeleted: 'stopsWorkingAtOnce',
  },
} as const satisfies Record<string, InventoryItem>;

/** The name of one inventory item. */
export type InventoryItemId = keyof typeof inventory;

/** The names of what one item holds. */
export type HeldBy<Item extends InventoryItemId> = (typeof inventory)[Item]['holds'][number];

/** One thing one item holds: what a database column is mapped to. */
export type Held = {
  [Item in InventoryItemId]: { readonly item: Item; readonly holds: HeldBy<Item> };
}[InventoryItemId];
