import * as contract from '@app/contract';
import {
  CLOSED_ACCOUNT_RETENTION_DAYS,
  EMAIL_SERVICE_COUNTRY,
  EMAIL_SERVICE_RETENTION_DAYS,
} from '@app/contract';
import { describe, expect, it } from 'vitest';

import type { Company, Fact, InventoryItem, StoragePlace } from '../src/facts/index.ts';
import {
  companies,
  companyProblems,
  contractPeriods,
  countryCodes,
  deploymentFacts,
  emailSenderCompanies,
  emailSendersWithoutCompany,
  factProblems,
  factsOfNoCompany,
  factsToConfirm,
  inventory,
  inventoryProblems,
  itemsHeldBy,
  placesWithoutACompany,
  resolvePeriod,
  settingPeriod,
  storagePlaces,
  summaryGroups,
} from '../src/facts/index.ts';
import { en } from '../src/index.ts';

// The privacy notice's facts as data (design decision 3 of
// add-terms-and-privacy-notice). These tests hold the data to its own rules
// and to the places that restate one of its numbers. What needs other files
// of the repository (the server's start-up script, the deployment's
// settings, the tasks a "to confirm" names) is in
// scripts/notice-facts.test.mjs; what needs the database is in the API's
// tests.

const facts: Readonly<Record<string, Fact>> = deploymentFacts;
const confirmed = deploymentFacts['backups.retention'] satisfies Fact;

/**
 * One fact by itself, in place of the real ones: what the checks say of it
 * does not then depend on anything else being right.
 */
const withFact = (name: string, fact: unknown): Record<string, Fact> => ({ [name]: fact as Fact });

describe('every deployment fact', () => {
  it('has a source and the date it was checked, and nothing else is wrong with any', () => {
    expect(factProblems()).toEqual([]);
    for (const [name, fact] of Object.entries(facts)) {
      expect(fact.source.read, name).toMatch(/^(repository|vendor|decision|record)$/);
      expect(fact.checked, name).toMatch(/^2026-\d{2}-\d{2}$/);
    }
  });

  it.each([
    [
      'a repository source that names no file',
      { ...confirmed, source: { read: 'repository', tag: 'config', files: [] } },
    ],
    [
      'a page without a name',
      { ...confirmed, source: { read: 'vendor', vendor: 'Example', page: ' ', opened: true } },
    ],
    ['no source at all', { ...confirmed, source: undefined }],
  ])('is refused with %s', (_what, broken) => {
    expect(factProblems(withFact('backups.retention', broken))).toEqual([
      'backups.retention has no source: say what was read',
    ]);
  });

  it.each([
    'https://example.com/pricing',
    'pricing page (www.example.com)',
    'pricing page?utm_source=newsletter',
  ])('is refused when its source is an address or carries a tracking parameter: %s', (page) => {
    const broken = {
      ...confirmed,
      source: { read: 'vendor', vendor: 'Example', page, opened: true },
    };
    expect(factProblems(withFact('backups.retention', broken))).toEqual([
      'backups.retention gives its source as an address: name the page in words',
    ]);
  });

  it.each([undefined, '', 'yesterday', '2026-13-01', '2026-02-30', '29-11-2026'])(
    'is refused without a real date: %s',
    (checked) => {
      expect(factProblems(withFact('backups.retention', { ...confirmed, checked }))).toEqual([
        'backups.retention has no date on which it was checked, as 2026-11-29',
      ]);
    },
  );

  it('is refused when its value is not known and it is not marked to confirm', () => {
    expect(factProblems(withFact('backups.retention', { ...confirmed, value: null }))).toEqual([
      'backups.retention has no value and is not marked to confirm',
    ]);
  });

  it('is refused when its page was not opened, or the record gives no source, and it is not marked to confirm', () => {
    const notOpened = {
      ...confirmed,
      source: { read: 'vendor', vendor: 'Example', page: 'pricing page', opened: false },
    };
    expect(factProblems(withFact('backups.retention', notOpened))).toEqual([
      'backups.retention rests on a page that was not opened and is not marked to confirm',
    ]);
    const unsourced = {
      ...confirmed,
      source: { read: 'record', change: 'deploy-invite-only-pilot', says: 'seven days' },
    };
    expect(factProblems(withFact('backups.retention', unsourced))).toEqual([
      'backups.retention has no source but the record itself and is not marked to confirm',
    ]);
  });

  it('is refused when a length of time is not a whole number above zero', () => {
    for (const amount of [0, -7, 7.5, Number.NaN]) {
      const broken = { ...confirmed, value: { amount, unit: 'days' } };
      expect(factProblems(withFact('backups.retention', broken))).toEqual([
        'backups.retention is a length of time that is not a whole number above zero',
      ]);
    }
  });

  it('can say that a company states no period, which is an answer and so is not also to confirm', () => {
    const answered = {
      ...confirmed,
      value: { stated: false },
    };
    expect(factProblems(withFact('backups.retention', answered))).toEqual([]);
    const both = { ...deploymentFacts['databaseLog.retention'], value: { stated: false } };
    expect(factProblems(withFact('databaseLog.retention', both))).toEqual([
      'databaseLog.retention says the company states no period and is still marked to confirm: it is one or the other',
    ]);
    // Until somebody has an answer, the value is nothing at all.
    for (const name of [
      'databaseLog.retention',
      'host.networkLogRetention',
      'hostConsole.recording',
    ] as const) {
      expect(deploymentFacts[name].value, name).toBeNull();
      expect(deploymentFacts[name].toConfirm.what, name).toContain('{ stated: false }');
    }
  });

  it('holds no address of a person, a site or a machine', () => {
    const text = JSON.stringify({ deploymentFacts, companies, inventory });
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
    expect(text).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b/);
    expect(text).not.toMatch(/:\/\//);
  });
});

describe('a fact that is still to confirm', () => {
  const unconfirmed = factsToConfirm();

  it('names who must confirm it, in which task of which change, and what must be found out', () => {
    expect(unconfirmed.length).toBeGreaterThan(0);
    for (const { fact, toConfirm } of unconfirmed) {
      expect(toConfirm.by, fact).toMatch(/^(founder|whoever does the task)$/);
      expect(toConfirm.change, fact).toMatch(
        /^(deploy-invite-only-pilot|add-terms-and-privacy-notice)$/,
      );
      expect(toConfirm.tasks.length, fact).toBeGreaterThan(0);
      for (const task of toConfirm.tasks) expect(task, fact).toMatch(/^\d+\.\d+$/);
      expect(toConfirm.what.trim().length, fact).toBeGreaterThan(20);
      // The founder's tasks are those of the deployment change; a page that
      // only needs opening is task 1.4 of the notice's own change.
      expect(toConfirm.by === 'founder', fact).toBe(
        toConfirm.change === 'deploy-invite-only-pilot',
      );
    }
  });

  it.each([
    ['no task', { tasks: [] }, 'does not name the change and task that settle it'],
    ['a task that is not a number', { tasks: ['soon'] }, 'does not name the change and task'],
    ['an unknown change', { change: 'some-other-change' }, 'does not name the change and task'],
    ['nobody to confirm it', { by: '' }, 'does not say who confirms it'],
    ['nothing to find out', { what: '  ' }, 'does not say what must be found out'],
  ])('is refused with %s', (_what, change, problem) => {
    const real = deploymentFacts['backups.region'];
    const broken = { ...real, toConfirm: { ...real.toConfirm, ...change } };
    const problems = factProblems(withFact('backups.region', broken));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`backups.region is to confirm, and ${problem}`);
  });

  // The list is written out, so that a marker cannot be dropped without
  // anyone noticing: remove a line here only when the person named has
  // confirmed the fact, and its value, source and date were changed with it.
  it('is one of these, and no other fact is', () => {
    expect(
      unconfirmed.map(
        ({ fact, toConfirm }) => `${fact}: ${toConfirm.by}, ${toConfirm.tasks.join(' and ')}`,
      ),
    ).toEqual([
      // What the checklist plans, until the founder has read it on the real account.
      'host.region: founder, 5.2',
      'host.dataStaysInRegion: founder, 1.7',
      'host.networkLogRetention: founder, 1.7 and 1.9',
      'hostConsole.recording: founder, 1.7',
      'backups.region: founder, 1.7',
      'databaseLog.retention: founder, 1.7 and 5.2',
      'emailCompany.sendingRegion: founder, 1.5',
      'emailCompany.doNotSendList: founder, 1.5',
      'emailCompany.deletesSentEmailsOnRequest: founder, 1.9',
      'emailCompany.useOfData: founder, 1.9',
      'emailCompany.trackingOff: founder, 1.5',
      'emailCompany.oneUserWithTwoStepSignIn: founder, 1.5',
      'emailCompany.sendOnlyCredential: founder, 1.5',
      'dnsCompany.country: whoever does the task, 1.4',
      // As planned in the checklist, like the host's region.
      'dnsCompany.receivesMemberData: founder, 5.2',
      'codeHost.country: whoever does the task, 1.4',
      'certificateAuthority.country: whoever does the task, 1.4',
      'certificateAuthority.publicLogs: whoever does the task, 1.4',
      'contactMailbox.provider: founder, 1.8',
      'contactMailbox.providerCountry: founder, 1.8',
      'contactMailbox.region: founder, 1.8',
    ]);
  });

  it('is found among the facts a text uses, and only among those', () => {
    expect(factsToConfirm(['backups.retention', 'logs.retention'])).toEqual([]);
    expect(
      factsToConfirm(['backups.retention', 'backups.region', 'backups.region']).map(
        ({ fact }) => fact,
      ),
    ).toEqual(['backups.region']);
  });

  it('never says that data stays in India, or what the email company does with it, as a confirmed fact', () => {
    expect(deploymentFacts['host.dataStaysInRegion'].value).toBeNull();
    expect(deploymentFacts['host.dataStaysInRegion'].toConfirm.by).toBe('founder');
    // What the email company's terms say is not a yes or a no: it handles
    // our emails to deliver them, and keeps and uses records of its own.
    // That is a reading through a summary, so it waits for the founder.
    const use = deploymentFacts['emailCompany.useOfData'];
    expect(use.value).toEqual({
      handlesItToDoOurWork: true,
      keepsAndUsesItsOwnUsageRecords: true,
    });
    expect(use.source).toMatchObject({ read: 'vendor', opened: false });
    expect(use.toConfirm).toMatchObject({ by: 'founder', tasks: ['1.9'] });
    expect(Object.keys(deploymentFacts)).not.toContain('emailCompany.usesDataOnlyToDeliver');
  });

  it('is every fact that was taken from the checklist and not from a real account', () => {
    for (const name of ['host.region', 'dnsCompany.receivesMemberData'] as const) {
      const fact = deploymentFacts[name];
      expect(fact.source, name).toMatchObject({
        read: 'repository',
        files: ['deploy/PROVISIONING.md'],
      });
      expect(fact.toConfirm, name).toMatchObject({ by: 'founder', tasks: ['5.2'] });
    }
    // The values are what is planned, so that the text reads as it will.
    expect(deploymentFacts['host.region'].value).toEqual({ city: 'Bangalore', country: 'IN' });
    expect(deploymentFacts['dnsCompany.receivesMemberData'].value).toBe(false);
    // The region of the sending domain is chosen when the domain is added.
    expect(deploymentFacts['emailCompany.sendingRegion']).toMatchObject({
      value: null,
      toConfirm: { by: 'founder', tasks: ['1.5'] },
    });
  });
});

describe('the companies', () => {
  it("are the six the service depends on, each with a name, a country and whether members' data reaches it", () => {
    expect(Object.keys(companies)).toEqual([
      'host',
      'emailCompany',
      'dnsCompany',
      'codeHost',
      'certificateAuthority',
      'contactMailboxProvider',
    ]);
    expect(companyProblems()).toEqual([]);
  });

  it("receive what the inventory says: members' data reaches the host, the email company and the contact mailbox only", () => {
    const receiving = Object.entries(companies)
      .filter(([, company]) => deploymentFacts[company.receivesMemberData].value === true)
      .map(([name]) => name);
    expect(receiving).toEqual(['host', 'emailCompany', 'contactMailboxProvider']);
    expect(itemsHeldBy('emailCompany')).toEqual(['sentEmails', 'doNotSendList']);
    expect(itemsHeldBy('contactMailboxProvider')).toEqual(['contactMessages']);
    for (const none of ['dnsCompany', 'codeHost', 'certificateAuthority'] as const) {
      expect(itemsHeldBy(none), none).toEqual([]);
    }
  });

  it('are refused when an entry points at a fact that does not exist or is of the wrong kind', () => {
    const all: Record<string, Company> = companies;
    const wrongKind = { ...all, host: { ...companies.host, country: 'host.name' } };
    expect(companyProblems(wrongKind)).toEqual([
      'host: its country is the fact host.name, which is not a country',
      'the fact host.country belongs to no company and is not listed apart',
    ]);
    const missing = { ...all, host: { ...companies.host, dataLocation: 'host.nowhere' } };
    expect(companyProblems(missing)).toContain(
      'host: its place is the fact host.nowhere, which does not exist',
    );
  });

  it('leave no fact belonging to nothing', () => {
    expect(factsOfNoCompany).toEqual([
      'contact.replyTime',
      'complaints.fullAnswerTime',
      'requestList.addressRetention',
      'requestList.lineRetention',
      'dataProtectionBoard.knownToTakeComplaints',
    ]);
    const orphan = { ...facts, ...withFact('somewhere.else', confirmed) };
    expect(companyProblems(companies, orphan)).toEqual([
      'the fact somewhere.else belongs to no company and is not listed apart',
    ]);
  });

  it('include the company behind every way of sending email but the development one', () => {
    expect(emailSenderCompanies).toEqual({ resend: 'emailCompany' });
    expect(emailSendersWithoutCompany(['development', 'resend'])).toEqual([]);
    expect(emailSendersWithoutCompany(['development', 'resend', 'another'])).toEqual(['another']);
    // A sender whose company has no entry is no better than one with none.
    expect(emailSendersWithoutCompany(['resend'], 'development', { resend: 'nobody' })).toEqual([
      'resend',
    ]);
    // A name that every object has is not a sender with a company.
    expect(emailSendersWithoutCompany(['constructor', 'toString'])).toEqual([
      'constructor',
      'toString',
    ]);
  });
});

describe('the inventory', () => {
  it('lists every kind of record, in the database and outside it', () => {
    expect(Object.keys(inventory)).toEqual([
      'account',
      'agreements',
      'sessions',
      'pendingCodes',
      'invitations',
      'limitCounts',
      'accountEvents',
      'closedAccountRecord',
      'sentEmails',
      'doNotSendList',
      'databaseBackups',
      'serverLogs',
      'databaseLog',
      'hostNetworkRecords',
      'hostConsole',
      'contactMessages',
      'requestList',
      'sessionCookie',
    ]);
    expect(inventoryProblems()).toEqual([]);
  });

  it('puts every item in a place and in one group of the summary, and names a company unless the place is nobody’s systems', () => {
    expect([...placesWithoutACompany]).toEqual(['ownNotes', 'memberBrowser']);
    const places = new Set<StoragePlace>();
    for (const [name, item] of Object.entries(inventory) as [string, InventoryItem][]) {
      places.add(item.where);
      expect(summaryGroups, name).toContain(item.group);
      const nobodys = (placesWithoutACompany as readonly string[]).includes(item.where);
      expect(item.companies.length === 0, name).toBe(nobodys);
    }
    // Every place holds something, and every group sums something up.
    expect([...places].sort()).toEqual([...storagePlaces].sort());
    expect(
      [...new Set((Object.values(inventory) as InventoryItem[]).map((item) => item.group))].sort(),
    ).toEqual([...summaryGroups].sort());
    // The founder's notes are on paper or in a file of the founder's own: a
    // company named for them would be refused, as would none for a mailbox.
    const all: Record<string, InventoryItem> = inventory;
    expect(
      inventoryProblems({
        ...all,
        requestList: { ...inventory.requestList, companies: ['host'] },
      }),
    ).toEqual(["requestList is kept where no company's systems are, and names a company"]);
  });

  it('holds what the reviews of the text found missing, and no longer what was taken out', () => {
    // The founder's list of requests, with its two periods.
    expect(inventory.requestList).toMatchObject({
      holds: [
        'dateOfTheRequest',
        'whatWasAskedAndDone',
        'emailAddressOfADeletedOrSuspendedAccount',
      ],
      where: 'ownNotes',
      whenAccountDeleted: 'staysForItsPeriod',
    });
    // The host's console, with a fact of its own.
    expect(inventory.hostConsole).toMatchObject({
      holds: ['emailAddressTypedToActOnOneAccount'],
      where: 'hostConsole',
      companies: ['host'],
    });
    // The server's log: whose addresses its system lines hold, and why it is kept.
    expect(inventory.serverLogs.about).toEqual(['whoeverLogsInToTheServer']);
    expect(inventory.serverLogs.purposes).toEqual([
      'findFaults',
      'keepServerSafe',
      'ruleThatMayApply',
    ]);
    // The counts are personal data that deleting an account does not reach.
    expect(inventory.limitCounts.whenAccountDeleted).toBe('staysForItsPeriod');
    expect(inventory.invitations.whenAccountDeleted).toBe('staysUnlinkedForItsPeriod');
    // Naming someone to act is not offered, so nothing is kept for it.
    expect(JSON.stringify(inventory)).not.toMatch(/SomeoneYouName|nominat/i);
  });

  it('says of every item how long it is kept, by reference and never by a number of its own', () => {
    for (const [name, item] of Object.entries(inventory) as [string, InventoryItem][]) {
      for (const [slot, ref] of Object.entries(item.periods)) {
        expect(Object.keys(ref).sort(), `${name}.${slot}`).toEqual(
          ref.from === 'contract' ? ['constant', 'from'] : ['fact', 'from'],
        );
      }
      // Nothing in an item is a number: every length of time is elsewhere.
      expect(JSON.stringify(item), name).not.toMatch(/\d/);
    }
  });

  it('is refused when an item says nothing about how long, or names a company that receives nothing', () => {
    const all: Record<string, InventoryItem> = inventory;
    expect(
      inventoryProblems({
        ...all,
        agreements: { ...inventory.agreements, keptWhileAccountExists: false },
      }),
    ).toEqual(['agreements does not say how long it is kept']);
    expect(
      inventoryProblems({
        ...all,
        sentEmails: { ...inventory.sentEmails, companies: ['codeHost'] },
      }),
    ).toEqual([
      "sentEmails is kept by codeHost, whose entry does not say it receives members' data",
    ]);
    expect(
      inventoryProblems({
        ...all,
        contactMessages: { ...inventory.contactMessages, companies: [] },
      }),
    ).toEqual([
      "contactMessages is kept in somebody's systems and names no company",
      "contactMailboxProvider receives members' data, and no inventory item says what",
    ]);
  });

  it('gives the periods the specs give', () => {
    const period = (item: keyof typeof inventory, slot: string) => {
      const ref = (inventory[item] as InventoryItem).periods[slot];
      if (!ref) throw new Error(`${item} has no period called ${slot}`);
      return resolvePeriod(ref);
    };
    expect(period('sessions', 'idleDays')).toEqual({ amount: 90, unit: 'days' });
    expect(period('sessions', 'maxDays')).toEqual({ amount: 180, unit: 'days' });
    expect(period('sessions', 'endedDays')).toEqual({ amount: 30, unit: 'days' });
    expect(period('sessionCookie', 'maxDays')).toEqual({ amount: 180, unit: 'days' });
    expect(period('pendingCodes', 'codeMinutes')).toEqual({ amount: 10, unit: 'minutes' });
    expect(period('pendingCodes', 'codeHours')).toEqual({ amount: 24, unit: 'hours' });
    expect(period('invitations', 'usableDays')).toEqual({ amount: 14, unit: 'days' });
    expect(period('invitations', 'keptDays')).toEqual({ amount: 30, unit: 'days' });
    expect(period('limitCounts', 'limitHours')).toEqual({ amount: 24, unit: 'hours' });
    expect(period('accountEvents', 'eventDays')).toEqual({ amount: 90, unit: 'days' });
    expect(period('closedAccountRecord', 'closedDays')).toEqual({ amount: 180, unit: 'days' });
    expect(period('sentEmails', 'emailDays')).toEqual({ amount: 30, unit: 'days' });
    expect(period('doNotSendList', 'listed')).toEqual({ until: 'weRemoveIt' });
    expect(period('databaseBackups', 'backupDays')).toEqual({ amount: 7, unit: 'days' });
    expect(period('serverLogs', 'logDays')).toEqual({ amount: 180, unit: 'days' });
    expect(period('contactMessages', 'threadDays')).toEqual({ amount: 90, unit: 'days' });
    // The founder's decision of 2026-11-30: the address 14 days, the line 180.
    expect(period('requestList', 'addressDays')).toEqual({ amount: 14, unit: 'days' });
    expect(period('requestList', 'lineDays')).toEqual({ amount: 180, unit: 'days' });
    // Not known yet, and so not stated.
    expect(period('databaseLog', 'kept')).toBeNull();
    expect(period('hostNetworkRecords', 'kept')).toBeNull();
    expect(period('hostConsole', 'kept')).toBeNull();
  });
});

describe('a number that is stated in two places', () => {
  it("is the contract's own, for every period the service enforces", () => {
    const exported: Readonly<Record<string, unknown>> = contract;
    const suffix = { minutes: '_MINUTES', hours: '_HOURS', days: '_DAYS' } as const;
    for (const [name, period] of Object.entries(contractPeriods)) {
      expect(period.amount, name).toBe(exported[name]);
      expect(name.endsWith(suffix[period.unit]), name).toBe(true);
    }
    // Every period the contract has is here, except the email company's own,
    // which is a deployment fact (next test).
    const contractsPeriods = Object.keys(exported).filter((name) =>
      /_(MINUTES|HOURS|DAYS)$/.test(name),
    );
    expect(contractsPeriods.sort()).toEqual(
      [...Object.keys(contractPeriods), 'EMAIL_SERVICE_RETENTION_DAYS'].sort(),
    );
  });

  it("is the same for the email company's days: the fact, and the constant the delete screen states", () => {
    const fact = deploymentFacts['emailCompany.messageRetention'];
    expect(fact.value).toEqual({ amount: EMAIL_SERVICE_RETENTION_DAYS, unit: 'days' });
    expect(fact.source).toMatchObject({ read: 'vendor', vendor: 'Resend', opened: true });
    // The wording itself holds no number: the screen fills it in.
    expect(en['member.deleteAccount.copies']).toContain('for up to {emailDays} days');
    expect(en['member.deleteAccount.copies']).not.toMatch(/\d/);
  });

  it("is the same for the email company's country: the fact, and the code the sign-up screen takes from the contract", () => {
    expect(deploymentFacts['emailCompany.country'].value).toBe(EMAIL_SERVICE_COUNTRY);
    expect(deploymentFacts['emailCompany.country'].source).toMatchObject({
      read: 'vendor',
      vendor: 'Resend',
      opened: true,
    });
    // The sentence itself names no country and holds no number: the screen fills both in.
    expect(en['member.signUp.notice.delivery']).toContain('A company in {emailCountry}');
    expect(en['member.signUp.notice.delivery']).toContain('for up to {emailDays} days');
    expect(en['member.signUp.notice.delivery']).not.toMatch(/\d/);
    // Every country a fact can name has its name in words.
    for (const code of countryCodes) expect(en[`country.${code}`].trim(), code).not.toBe('');
  });

  it('is the same for the closed-account record: 180 days in the contract, in the inventory, and nowhere in the wording', () => {
    expect(CLOSED_ACCOUNT_RETENTION_DAYS).toBe(180);
    expect(resolvePeriod(inventory.closedAccountRecord.periods.closedDays)).toEqual({
      amount: CLOSED_ACCOUNT_RETENTION_DAYS,
      unit: 'days',
    });
    for (const key of [
      'member.signUp.notice.withdraw',
      'member.deleteAccount.kept',
      'member.deleteAccount.done.body',
    ] as const) {
      expect(en[key], key).toContain('{days} days');
      expect(en[key], key).not.toMatch(/\d/);
    }
  });

  it('is the same for backups: "within about a week" is said only while the copies are kept seven days', () => {
    const saysAboutAWeek = en['member.deleteAccount.copies'].includes(
      'Backup copies of our database are overwritten within about a week',
    );
    expect(saysAboutAWeek).toBe(true);
    expect(deploymentFacts['backups.retention'].value).toEqual({ amount: 7, unit: 'days' });
    expect(deploymentFacts['backups.frequency'].value).toEqual({ amount: 1, unit: 'days' });
  });

  it("is never written for the reply time, which each build's settings give", () => {
    const replyTime = deploymentFacts['contact.replyTime'].value;
    expect(replyTime).toEqual({ setting: 'CONTACT_REPLY_DAYS', unit: 'workingDays' });
    expect(settingPeriod(replyTime, { CONTACT_REPLY_DAYS: '3' })).toEqual({
      amount: 3,
      unit: 'workingDays',
    });
    for (const missing of [
      {},
      { CONTACT_REPLY_DAYS: '' },
      { CONTACT_REPLY_DAYS: 'soon' },
      { CONTACT_REPLY_DAYS: '0' },
    ]) {
      expect(settingPeriod(replyTime, missing)).toBeNull();
    }
    expect(
      settingPeriod({ ...replyTime, setting: 'ANOTHER_SETTING' }, { CONTACT_REPLY_DAYS: '3' }),
    ).toBeNull();
    // A full answer to a complaint is promised in days that no setting changes.
    expect(deploymentFacts['complaints.fullAnswerTime'].value).toEqual({
      amount: 30,
      unit: 'days',
    });
  });
});
