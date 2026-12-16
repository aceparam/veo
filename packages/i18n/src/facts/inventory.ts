import type { CompanyId } from './deployment-facts.ts';
import type { PeriodRef } from './periods.ts';
import type { Audience, NoticeAddition } from './types.ts';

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
  /** Which notices a member was emailed (a change, a breach, any the documents promise): the record of which were sent. */
  'showWhichNoticesWeSent',
  'inviteOnlyJoining',
  'stopMisuse',
  /** A rule for online services that may require registration details to be kept; not yet certain it applies. */
  'ruleThatMayApply',
  'deliverEmails',
  'avoidSendingToFailedAddresses',
  'recoverFromFailure',
  'findFaults',
  /** The server's own safety: who logged in to it as its administrator, or tried to. */
  'keepServerSafe',
  'hostsOwnOperation',
  'answerYou',
  /** So that other members can recognise you: a profile. From the notice that adds `profiles`. */
  'recogniseEachOther',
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
  /**
   * Whoever logs in to the server as its administrator, or tries to: the
   * founder, the tool that installs new versions, and strangers' programs.
   * Using the product is not such a login, so this is never a member as a
   * member.
   */
  'whoeverLogsInToTheServer',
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
  /** The host's browser console, in which the founder acts on one account by hand. */
  'hostConsole',
  'contactMailbox',
  /** The founder's private list of requests and of things that went wrong: on paper or in a local file. */
  'ownNotes',
  'memberBrowser',
] as const;
export type StoragePlace = (typeof storagePlaces)[number];

/**
 * The places that are in no company's systems: the person's own browser,
 * and the founder's own notes, which are kept on paper or in a local file.
 * An item kept there names no company. (Notes kept in a service, such as a
 * password manager's, would be another company to name: do not keep them
 * there.)
 */
export const placesWithoutACompany = [
  'ownNotes',
  'memberBrowser',
] as const satisfies readonly StoragePlace[];

/**
 * The groups the notice's main part sums the inventory up in: one sentence
 * for each, saying what is kept and for how long, in this order. Every item
 * belongs to one, so nothing in the item-by-item list is missing from the
 * summary above it.
 */
export const summaryGroups = [
  /** Kept for as long as the account exists. */
  'whileYouHaveAnAccount',
  /** Each sign-in, and what happened to the account. */
  'signingIn',
  /** Gone within a day: unused codes and the counts that limit requests. */
  'withinADay',
  'invitation',
  /** The record written when an account is deleted. */
  'afterDeletion',
  /** What the email company keeps. */
  'emailService',
  /** What the hosting company keeps, and the server's own log. */
  'hosting',
  /** What a person writes to us, and the founder's list of requests. */
  'writingToUs',
] as const;
export type SummaryGroup = (typeof summaryGroups)[number];

/** What becomes of an item when the person deletes their account. */
export const deletionOutcomes = [
  'removedAtOnce',
  /** Removed, except the one record that the account was deleted, which stays for the item's period. */
  'removedExceptTheRecordOfDeletion',
  /** Written at that moment, and kept for its period. */
  'createdAndKeptForItsPeriod',
  /** Stays for its period, no longer tied to an account. It names nobody. */
  'staysUnlinkedForItsPeriod',
  /** Stays for its period: deleting an account cannot reach it. */
  'staysForItsPeriod',
  /** Stays where it is, and no longer signs anyone in. */
  'stopsWorkingAtOnce',
  /** Holds nothing about a member as a member. */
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
  /** The sentence of the notice's main part that sums it up. */
  readonly group: SummaryGroup;
  /**
   * The companies whose systems it is in. Empty for what is in nobody's:
   * the person's own device, the founder's own notes.
   */
  readonly companies: readonly CompanyId[];
  readonly whenAccountDeleted: DeletionOutcome;
  /**
   * The addition of a later notice version that this item first appears
   * in. Left out for an item every version describes. Such an item is not
   * rendered, and the notice says nothing of it, until a version adds it.
   */
  readonly fromNotice?: NoticeAddition;
  /** Who besides the person responsible and the person it is about can see it. Nobody when left out. */
  readonly shownTo?: readonly Audience[];
  /**
   * What the item holds only from a later notice version, by the addition
   * that brings it: a new value in a column the item already holds, such as
   * a new kind of agreement. Not in `holds`, so no column is mapped to it.
   */
  readonly laterHolds?: Readonly<Partial<Record<NoticeAddition, readonly [string, ...string[]]>>>;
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

  /**
   * The account itself (`member`), and which notices were emailed to the
   * member (`member_notice`): each notice sent to every member by the
   * operator's `members:notify`, and whether the email to this member was
   * handed to the email company. Kept so that a notice reaches each member
   * once, and again only those it did not reach, and to show that a member
   * was told (task 5.1 of add-terms-and-privacy-notice).
   */
  account: {
    holds: [
      'emailAddress',
      'accountIdentifier',
      'whetherSuspended',
      'dateJoined',
      'whichNoticesWeEmailedYou',
    ],
    about: ['members'],
    purposes: [
      'sendSignInCodes',
      'essentialAccountMessages',
      'keepAccountSafe',
      'showWhichNoticesWeSent',
    ],
    keptWhileAccountExists: true,
    periods: {},
    where: 'database',
    group: 'whileYouHaveAnAccount',
    companies: ['host'],
    whenAccountDeleted: 'removedAtOnce',
  },
  /**
   * The three agreements given at sign-up (`agreement`). From the notice
   * that adds profiles, also the agreement that a profile may be shown to
   * every signed-in member: a fourth kind in the same table, recorded with
   * the versions of the terms and the notice shown and the time, and
   * deleted with the profile.
   */
  agreements: {
    holds: ['whichAgreement', 'versionShown', 'timeAgreed'],
    laterHolds: { profiles: ['agreementToShowYourProfile'] },
    about: ['members'],
    purposes: ['showWhatYouAgreedTo'],
    keptWhileAccountExists: true,
    periods: {},
    where: 'database',
    group: 'whileYouHaveAnAccount',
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
    group: 'signingIn',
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
    group: 'withinADay',
    companies: ['host'],
    whenAccountDeleted: 'removedAtOnce',
  },
  /**
   * Invitations (`invitation`). Nothing about the invited person, until one
   * is used: then it is linked to the account it created. The label is the
   * operator's own: up to 24 lower-case letters, digits and hyphens. Nothing
   * built stops it spelling a name; the runbook's rule is that it never
   * names a person.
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
    group: 'invitation',
    companies: ['host'],
    whenAccountDeleted: 'staysUnlinkedForItsPeriod',
  },
  /**
   * The counts that limit requests (`rate_limit`) and the counts of wrong
   * codes behind the growing waits (`code_failure`, decision 2 of
   * `harden-sign-in`): a keyed, one-way form of an email address or a
   * network address, under a key that changes every day. Never the address
   * itself; never to be called anonymous. A count of wrong codes also holds
   * the time it began and when the next try is allowed.
   */
  limitCounts: {
    holds: [
      'keyedHashOfEmailAddressOrNetworkAddress',
      'hourTheCountBegan',
      'count',
      'timeTheCountBegan',
      'whenTheNextTryIsAllowed',
    ],
    // How often one member saves and reads profiles, counted under a keyed
    // hash of the account identifier (decision 8 of add-member-profiles).
    laterHolds: { profiles: ['keyedHashOfAccountIdentifier'] },
    about: ['members', 'peopleJoining', 'anyoneWhoseAddressIsTyped'],
    purposes: ['stopMisuse'],
    keptWhileAccountExists: false,
    periods: { limitHours: contract('LIMIT_COUNT_RETENTION_HOURS') },
    where: 'database',
    group: 'withinADay',
    companies: ['host'],
    whenAccountDeleted: 'staysForItsPeriod',
  },
  /** What happened to an account, and when (`account_event`). No network address, no client, no detail. */
  accountEvents: {
    holds: ['accountIdentifier', 'kindOfEvent', 'timeOfEvent'],
    about: ['members'],
    purposes: ['keepAccountSafe'],
    keptWhileAccountExists: false,
    periods: { eventDays: contract('ACCOUNT_EVENT_RETENTION_DAYS') },
    where: 'database',
    group: 'signingIn',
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
      'whichNoticesWeEmailedYou',
    ],
    about: ['members'],
    purposes: ['showWhatYouAgreedTo', 'ruleThatMayApply', 'showWhichNoticesWeSent'],
    keptWhileAccountExists: false,
    periods: { closedDays: contract('CLOSED_ACCOUNT_RETENTION_DAYS') },
    where: 'database',
    group: 'afterDeletion',
    companies: ['host'],
    whenAccountDeleted: 'createdAndKeptForItsPeriod',
  },

  /**
   * A member's profile (`profile`): what other signed-in members see, to
   * recognise them. Created only by the member, with their agreement; kept
   * while it and the account exist; no earlier values, and no record of
   * who viewed it. Hidden, not deleted, while the operator looks into a
   * complaint or the account is suspended.
   */
  profile: {
    holds: [
      'profileIdentifier',
      'displayName',
      'formerEmployer',
      'role',
      'yearLeft',
      'whetherHidden',
      'timeCreatedAndChanged',
    ],
    about: ['members'],
    purposes: ['recogniseEachOther'],
    keptWhileAccountExists: true,
    periods: {},
    where: 'database',
    group: 'whileYouHaveAnAccount',
    companies: ['host'],
    whenAccountDeleted: 'removedAtOnce',
    fromNotice: 'profiles',
    shownTo: ['signedInMembers'],
  },
  /**
   * A profile the operator removed (`removed_profile`), for breaking a rule
   * of the terms' "Profiles" section or on a court's or an authority's
   * order, and for nothing else: the four fields, the reason from the fixed
   * list (one per rule, and the order) and when, not linked to the account,
   * read by the operator alone, deleted after its period unless a court or
   * an authority lawfully asks for it to be kept longer. A profile the
   * member deletes, or asks us to delete, is not kept; a profile hidden
   * while a report is looked into stays in `profile`.
   */
  removedProfile: {
    holds: [
      'displayName',
      'formerEmployer',
      'role',
      'yearLeft',
      'reasonRemoved',
      'timeRemoved',
      'dateTheCopyIsDeleted',
    ],
    about: ['members'],
    purposes: ['answerYou', 'ruleThatMayApply'],
    keptWhileAccountExists: false,
    periods: { removedDays: contract('REMOVED_PROFILE_RETENTION_DAYS') },
    where: 'database',
    group: 'afterDeletion',
    companies: ['host'],
    whenAccountDeleted: 'staysUnlinkedForItsPeriod',
    fromNotice: 'profiles',
  },
  /**
   * A hold on a member's profile (`profile_hold`): set when the operator
   * hides the profile, with the reason (a rule of the terms, an order, or a
   * report still being looked into) and when. It is on the account, not the
   * profile, so that a profile the member makes after deleting the hidden
   * one is hidden too (the security review of task 2.7 of
   * add-member-profiles). Deleted when the operator shows, removes or
   * deletes the profile, and with the account. Read by the operator alone.
   */
  profileHold: {
    holds: ['reasonHidden', 'timeHidden'],
    about: ['members'],
    purposes: ['stopMisuse'],
    // At most: like the profile itself, it usually goes sooner.
    keptWhileAccountExists: true,
    periods: {},
    where: 'database',
    group: 'whileYouHaveAnAccount',
    companies: ['host'],
    whenAccountDeleted: 'removedAtOnce',
    fromNotice: 'profiles',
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
    group: 'emailService',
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
    group: 'emailService',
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
    group: 'hosting',
    companies: ['host'],
    whenAccountDeleted: 'staysForItsPeriod',
  },
  /**
   * The server's journal. The API's lines say when a request came, for which
   * route and how it ended: no address, no code, no secret, and nothing that
   * says who asked. The system's lines hold the address of whoever logs in
   * to the server as its administrator or tries to: the founder, the tool
   * that installs new versions and strangers' programs, never a member as a
   * member. The period was set at 180 days because a rule may ask for it.
   */
  serverLogs: {
    holds: [
      'timeRouteAndResultOfEachRequest',
      'namesAndCodesOfFailures',
      'networkAddressOfEachAdministrationLogin',
    ],
    about: ['whoeverLogsInToTheServer'],
    purposes: ['findFaults', 'keepServerSafe', 'ruleThatMayApply'],
    keptWhileAccountExists: false,
    periods: { logDays: fact('logs.retention') },
    where: 'serverLogs',
    group: 'hosting',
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
    periods: { kept: fact('databaseLog.retention') },
    where: 'databaseLog',
    group: 'hosting',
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
    periods: { kept: fact('host.networkLogRetention') },
    where: 'hostNetworkRecords',
    group: 'hosting',
    companies: ['host'],
    whenAccountDeleted: 'staysForItsPeriod',
  },
  /**
   * What is typed in the host's browser console when the founder acts on
   * one account by hand, for example to delete it on request: the member's
   * email address. Whether the host records such a session, and for how
   * long, is not known yet.
   */
  hostConsole: {
    holds: ['emailAddressTypedToActOnOneAccount'],
    about: ['members'],
    purposes: ['answerYou', 'hostsOwnOperation'],
    keptWhileAccountExists: false,
    periods: { kept: fact('hostConsole.recording') },
    where: 'hostConsole',
    group: 'hosting',
    companies: ['host'],
    whenAccountDeleted: 'staysForItsPeriod',
  },
  /** What people write to the contact address. */
  contactMessages: {
    holds: ['emailAddress', 'name', 'whatYouWrote'],
    about: ['members', 'peopleWhoWriteToUs'],
    purposes: ['answerYou'],
    keptWhileAccountExists: false,
    periods: { threadDays: fact('contactMailbox.threadRetention') },
    where: 'contactMailbox',
    group: 'writingToUs',
    companies: ['contactMailboxProvider'],
    whenAccountDeleted: 'staysForItsPeriod',
  },
  /**
   * The founder's private list of requests and of things that went wrong:
   * the date, what was asked and what was done, with no content. One
   * exception: when an account is deleted or suspended, whether on request
   * or by the founder without being asked (ending a membership, an account
   * of someone under 18, the pilot ending, a suspension), the line holds the
   * email address, so that it can be done again if a backup copy is
   * restored; the address is then struck out, and the line is kept longer.
   * Both periods are the founder's decision of 2026-11-30; that they apply
   * to an account closed or suspended without being asked, of 2026-12-01.
   */
  requestList: {
    holds: ['dateOfTheRequest', 'whatWasAskedAndDone', 'emailAddressOfADeletedOrSuspendedAccount'],
    about: ['members', 'peopleWhoWriteToUs'],
    purposes: ['answerYou', 'recoverFromFailure'],
    keptWhileAccountExists: false,
    periods: {
      addressDays: fact('requestList.addressRetention'),
      lineDays: fact('requestList.lineRetention'),
    },
    where: 'ownNotes',
    group: 'writingToUs',
    companies: [],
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
    group: 'signingIn',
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
