import type { Company, Fact, IsoDate, ToConfirm } from './types.ts';

/**
 * What is known about the deployment and the companies it uses, for the
 * privacy notice: the one place these facts are written.
 *
 * They are taken from the record of where data lives in
 * `openspec/changes/deploy-invite-only-pilot/design.md` ("Where data lives",
 * under Review), and carry its source tags: `[code]` and `[config]` are a
 * `repository` source, `[vendor ✓]` a `vendor` page that was opened,
 * `[vendor –]` one that was not, and `[founder n]` a `toConfirm` naming the
 * founder's task n in that change. Nothing here has been observed on a
 * running service: no server and no database exist yet.
 *
 * To change a fact, read its source again, change the value and the date
 * together, and remove `toConfirm` only when the person it names has
 * confirmed it. A fact that is new, or not known, is written with `value:
 * null` and a `toConfirm`: it is never guessed. The README says the rest.
 *
 * The real domain, the server's address, the contact address, the founder's
 * name and the name the deployment runs under are never written here.
 */

/** The day the record was drawn up, and the companies' pages were opened. */
const RECORD_DATE: IsoDate = '2026-11-29';

/** The day the founder settled the log period and approved the notice's plan, and the settings were read for this file. */
const DECISIONS_DATE: IsoDate = '2026-11-30';

/** To be confirmed by the founder, in a task of `deploy-invite-only-pilot`. */
const founder = (tasks: ToConfirm['tasks'], what: string): ToConfirm => ({
  change: 'deploy-invite-only-pilot',
  tasks,
  by: 'founder',
  what,
});

/**
 * To be confirmed by opening the company's page, in task 1.4 of
 * `add-terms-and-privacy-notice`: the record names no founder's task for it.
 */
const pageToOpen = (what: string): ToConfirm => ({
  change: 'add-terms-and-privacy-notice',
  tasks: ['1.4'],
  by: 'whoever does the task',
  what,
});

const PROVISIONING = 'deploy/PROVISIONING.md';
const RECORD = 'deploy-invite-only-pilot';

export const deploymentFacts = {
  // ── The host: the database, the server, the backups and their logs ──────

  'host.name': {
    kind: 'company',
    value: 'DigitalOcean',
    source: { read: 'repository', tag: 'config', files: [PROVISIONING] },
    checked: RECORD_DATE,
  },
  'host.country': {
    kind: 'country',
    value: 'US',
    source: {
      read: 'decision',
      change: 'add-terms-and-privacy-notice',
      decision: "decision 13: the host is a United States company (the privacy review's outline)",
    },
    checked: RECORD_DATE,
    note: 'The record of where data lives does not say which page this was read on.',
  },
  'host.receivesMemberData': {
    kind: 'flag',
    value: true,
    source: { read: 'repository', tag: 'config', files: [PROVISIONING] },
    checked: RECORD_DATE,
    note: "The database, its backups and the server are all the host's.",
  },
  'host.region': {
    kind: 'place',
    value: { city: 'Bangalore', country: 'IN' },
    source: { read: 'repository', tag: 'config', files: [PROVISIONING] },
    checked: RECORD_DATE,
    note: 'The region the checklist has the founder choose for the database (A) and the server (B). It says nothing about where copies are kept: see host.dataStaysInRegion.',
  },
  'host.dataStaysInRegion': {
    kind: 'flag',
    value: null,
    source: {
      read: 'record',
      change: RECORD,
      says: 'physical location, and who at the host can reach the data, are to be confirmed',
    },
    checked: RECORD_DATE,
    toConfirm: founder(
      ['1.7'],
      "The host's written answer on where a Bangalore database's data, daily backups and recovery logs are physically stored, and which of its sub-processors can reach them.",
    ),
    note: 'Until this is true in writing, the notice does not say that data is stored only in India (decision 9 of add-terms-and-privacy-notice).',
  },
  'host.networkLogRetention': {
    kind: 'period',
    value: null,
    source: {
      read: 'vendor',
      vendor: 'DigitalOcean',
      page: 'its console page, which is silent on recording; no period is stated',
      opened: true,
    },
    checked: RECORD_DATE,
    toConfirm: founder(
      ['1.7', '1.9'],
      'How long the host keeps network logs of connections to the server, and whether sessions of its browser console are logged or recorded and for how long.',
    ),
  },

  'backups.frequency': {
    kind: 'period',
    value: { amount: 1, unit: 'days' },
    source: {
      read: 'vendor',
      vendor: 'DigitalOcean',
      page: 'managed databases: restore and features pages',
      opened: true,
    },
    checked: RECORD_DATE,
    note: 'A full copy of the database every day, and write-ahead logs between copies.',
  },
  'backups.retention': {
    kind: 'period',
    value: { amount: 7, unit: 'days' },
    source: {
      read: 'vendor',
      vendor: 'DigitalOcean',
      page: 'managed databases: restore and features pages',
      opened: true,
    },
    checked: RECORD_DATE,
    note: 'What was deleted leaves the copies within about eight days. The catalogue says "within about a week"; a test holds that wording to this number.',
  },
  'backups.destroyedWithDatabase': {
    kind: 'flag',
    value: true,
    source: {
      read: 'vendor',
      vendor: 'DigitalOcean',
      page: 'managed databases: restore and features pages',
      opened: true,
    },
    checked: RECORD_DATE,
  },
  'backups.encryptedAtRest': {
    kind: 'flag',
    value: true,
    source: {
      read: 'vendor',
      vendor: 'DigitalOcean',
      page: 'managed databases: restore and features pages',
      opened: true,
    },
    checked: RECORD_DATE,
  },
  'backups.region': {
    kind: 'place',
    value: null,
    source: {
      read: 'vendor',
      vendor: 'DigitalOcean',
      page: 'managed databases pages, which do not state the region of backups',
      opened: true,
    },
    checked: RECORD_DATE,
    toConfirm: founder(['1.7'], 'Where the daily backups and recovery logs physically sit.'),
  },

  'logs.retention': {
    kind: 'period',
    value: { amount: 180, unit: 'days' },
    source: { read: 'repository', tag: 'config', files: ['deploy/server/start-up.sh'] },
    checked: DECISIONS_DATE,
    note: "The API's, the web server's and the system's lines in the server's journal: no line older than this while the server runs. Decided by the founder on 2026-11-30. The journal's limit is one day less, because whole daily files go; a test holds the two together. Never observed on a server: the limits were watched at a scale of seconds on a developer's machine. A flood of lines can delete some earlier.",
  },
  'databaseLog.retention': {
    kind: 'period',
    value: null,
    source: {
      read: 'vendor',
      vendor: 'DigitalOcean',
      page: "managed databases pages, which do not state how long the database's own log and query statistics are kept",
      opened: true,
    },
    checked: RECORD_DATE,
    toConfirm: founder(
      ['1.7', '5.2'],
      "How long the database's own server log and query statistics are kept, where, and who can read them (1.7); and the three logging settings that pilot-prepare-database prints, which decide whether a stored value can appear in a line (5.2).",
    ),
  },

  // ── The company that delivers our emails ─────────────────────────────────

  'emailCompany.name': {
    kind: 'company',
    value: 'Resend',
    source: {
      read: 'repository',
      tag: 'code',
      files: ['apps/api/src/modules/sign-in/resend.ts'],
    },
    checked: RECORD_DATE,
  },
  'emailCompany.country': {
    kind: 'country',
    value: 'US',
    source: { read: 'vendor', vendor: 'Resend', page: 'its own pages', opened: true },
    checked: RECORD_DATE,
  },
  'emailCompany.receivesMemberData': {
    kind: 'flag',
    value: true,
    source: {
      read: 'repository',
      tag: 'code',
      files: ['apps/api/src/modules/sign-in/resend.ts'],
    },
    checked: RECORD_DATE,
    note: "Each email: the address it goes to, the sender's name, the subject, the full text with the code, the contact address; and our server's address and the time.",
  },
  'emailCompany.dataLocation': {
    kind: 'place',
    value: { city: null, country: 'US' },
    source: { read: 'vendor', vendor: 'Resend', page: 'its own pages', opened: true },
    checked: RECORD_DATE,
  },
  'emailCompany.subProcessors': {
    kind: 'subProcessors',
    value: { count: 22, countries: ['US'] },
    source: {
      read: 'vendor',
      vendor: 'Resend',
      page: 'list of sub-processors, dated 2026-11-05',
      opened: true,
    },
    checked: RECORD_DATE,
    note: 'Which of them see the text of a message is not stated.',
  },
  'emailCompany.messageRetention': {
    kind: 'period',
    value: { amount: 30, unit: 'days' },
    source: { read: 'vendor', vendor: 'Resend', page: 'pricing page', opened: true },
    checked: RECORD_DATE,
    note: "On its Free, Pro and Scale plans. The contract's EMAIL_SERVICE_RETENTION_DAYS, which the delete screen states, restates this; a test holds the two together. Switching off the storing of message text needs a paid plan held a month, 3,000 emails sent and a paid add-on.",
  },
  'emailCompany.doNotSendList': {
    kind: 'period',
    value: { until: 'weRemoveIt' },
    source: {
      read: 'vendor',
      vendor: 'Resend',
      page: 'its pages on bounced and reported addresses',
      opened: false,
    },
    checked: RECORD_DATE,
    toConfirm: founder(
      ['1.5'],
      'That an address whose email bounced or was reported as spam stays on the do-not-send list until we remove it, and that an entry can be removed in the dashboard.',
    ),
  },
  'emailCompany.deletesSentEmailsOnRequest': {
    kind: 'flag',
    value: true,
    source: {
      read: 'vendor',
      vendor: 'Resend',
      page: 'its pages on deleting sent emails',
      opened: false,
    },
    checked: RECORD_DATE,
    toConfirm: founder(
      ['1.9'],
      "That we cannot delete one person's sent emails ourselves, and that the company does so when its support is asked.",
    ),
  },
  'emailCompany.usesDataOnlyToDeliver': {
    kind: 'flag',
    value: null,
    source: {
      read: 'record',
      change: RECORD,
      says: "the email company's terms on its own use of data are to be confirmed",
    },
    checked: RECORD_DATE,
    toConfirm: founder(
      ['1.9'],
      "What the email company's data processing terms let it do with addresses and message text for its own purposes, and how it gives notice of a breach.",
    ),
    note: 'The legal review of 2026-11-29 read that the email service treats usage data as its own. The notice says nothing on this until the terms have been read.',
  },
  'emailCompany.trackingOff': {
    kind: 'flag',
    value: null,
    source: {
      read: 'decision',
      change: RECORD,
      decision:
        'decision 9: at the email service, one user, tracking off, and no contacts, webhooks or inbound mail',
    },
    checked: RECORD_DATE,
    toConfirm: founder(
      ['1.5'],
      "On the email company's account: open and click tracking are off, and no contacts, webhooks or inbound mail are set up.",
    ),
  },
  'emailCompany.oneUserWithTwoStepSignIn': {
    kind: 'flag',
    value: null,
    source: {
      read: 'decision',
      change: RECORD,
      decision:
        'decision 9: at the email service, two-step sign-in, one user, and not signed in to through another account',
    },
    checked: DECISIONS_DATE,
    toConfirm: founder(
      ['1.5'],
      "The email company's account has two-step sign-in turned on and lists one user, the founder.",
    ),
    note: "The notice says that the company's list of sent emails is protected by a second sign-in step and that nobody else has access. Like tracking, it is the rule of decision 9 and not yet a fact: the account does not exist. Added when the notice was drafted, so that the sentence rests on a fact that must be confirmed.",
  },
  'emailCompany.sendOnlyCredential': {
    kind: 'flag',
    value: null,
    source: { read: 'repository', tag: 'config', files: [PROVISIONING] },
    checked: RECORD_DATE,
    toConfirm: founder(
      ['1.5'],
      "The service's credential at the email company can only send from our domain, and no full-access credential exists.",
    ),
    note: 'The checklist (F) has the founder create it so. Like tracking, it is the rule of decision 9 and not yet a fact: the account does not exist.',
  },

  // ── The domain and DNS company ───────────────────────────────────────────

  'dnsCompany.name': {
    kind: 'company',
    value: 'Cloudflare',
    source: { read: 'repository', tag: 'config', files: [PROVISIONING] },
    checked: RECORD_DATE,
  },
  'dnsCompany.country': {
    kind: 'country',
    value: null,
    source: {
      read: 'record',
      change: RECORD,
      says: 'the company operates globally; the country it is in is not stated',
    },
    checked: RECORD_DATE,
    toConfirm: pageToOpen('The country the domain and DNS company is in.'),
  },
  'dnsCompany.receivesMemberData': {
    kind: 'flag',
    value: false,
    source: { read: 'repository', tag: 'config', files: [PROVISIONING] },
    checked: RECORD_DATE,
    note: 'Every record is "DNS only" (E), so no connection to the service passes through it. It sees which of our names was asked for and by which resolver, and holds the founder\'s details as the domain\'s owner.',
  },
  'dnsCompany.queryRecordRetention': {
    kind: 'period',
    value: { amount: 31, unit: 'days' },
    source: {
      read: 'vendor',
      vendor: 'Cloudflare',
      page: 'its pages on DNS analytics, free plan',
      opened: true,
    },
    checked: RECORD_DATE,
    note: "The name asked for and the address that asked, which is normally a resolver's and not a person's.",
  },

  // ── The code host ────────────────────────────────────────────────────────

  'codeHost.name': {
    kind: 'company',
    value: 'GitHub',
    source: {
      read: 'repository',
      tag: 'config',
      files: ['.github/workflows/deploy.yml', 'deploy/web.Dockerfile'],
    },
    checked: RECORD_DATE,
  },
  'codeHost.country': {
    kind: 'country',
    value: 'US',
    source: {
      read: 'record',
      change: RECORD,
      says: 'United States, with no source given and the region not checked',
    },
    checked: RECORD_DATE,
    toConfirm: pageToOpen('The country the code host is in.'),
  },
  'codeHost.receivesMemberData': {
    kind: 'flag',
    value: false,
    source: {
      read: 'repository',
      tag: 'config',
      files: [
        '.github/workflows/deploy.yml',
        '.github/workflows/monitor.yml',
        'deploy/web.Dockerfile',
        'deploy/monitor/check.mjs',
      ],
    },
    checked: RECORD_DATE,
    note: "It holds the two images of each deploy, workflow logs, monitoring issues and the deployment's settings as environment secrets. None of that is about a member, and no secret of the running service is there.",
  },

  // ── The certificate authority ────────────────────────────────────────────

  'certificateAuthority.name': {
    kind: 'company',
    value: "Let's Encrypt",
    source: { read: 'repository', tag: 'config', files: [PROVISIONING] },
    checked: RECORD_DATE,
    note: 'The only issuer the CAA record (E) allows.',
  },
  'certificateAuthority.country': {
    kind: 'country',
    value: null,
    source: {
      read: 'record',
      change: RECORD,
      says: 'the country the certificate authority is in is not stated',
    },
    checked: RECORD_DATE,
    toConfirm: pageToOpen('The country the certificate authority is in.'),
  },
  'certificateAuthority.receivesMemberData': {
    kind: 'flag',
    value: false,
    source: {
      read: 'repository',
      tag: 'config',
      files: [PROVISIONING, 'deploy/Caddyfile'],
    },
    checked: RECORD_DATE,
    note: "It is given our three host names and the server's address, and no contact email.",
  },
  'certificateAuthority.publicLogs': {
    kind: 'period',
    value: { until: 'never' },
    source: {
      read: 'vendor',
      vendor: "Let's Encrypt",
      page: 'its pages on certificate transparency logs',
      opened: false,
    },
    checked: RECORD_DATE,
    toConfirm: pageToOpen(
      'That certificates, which name our host names, are published in public logs and stay there for good.',
    ),
  },

  // ── The contact mailbox ──────────────────────────────────────────────────

  'contactMailbox.provider': {
    kind: 'company',
    value: null,
    source: { read: 'record', change: RECORD, says: 'the provider is not chosen' },
    checked: RECORD_DATE,
    toConfirm: founder(['1.8'], 'Which company provides the contact mailbox.'),
  },
  'contactMailbox.providerCountry': {
    kind: 'country',
    value: null,
    source: { read: 'record', change: RECORD, says: 'the provider is not chosen' },
    checked: RECORD_DATE,
    toConfirm: founder(['1.8'], "The country the contact mailbox's provider is in."),
  },
  'contactMailbox.receivesMemberData': {
    kind: 'flag',
    value: true,
    source: {
      read: 'decision',
      change: RECORD,
      decision: 'decision 9: members write to a contact mailbox that is used for nothing else',
    },
    checked: RECORD_DATE,
    note: 'Whatever a person writes: their address, their name, free text, requests for a copy or for deletion.',
  },
  'contactMailbox.region': {
    kind: 'place',
    value: null,
    source: { read: 'record', change: RECORD, says: 'the region is not chosen' },
    checked: RECORD_DATE,
    toConfirm: founder(['1.8'], "The region the contact mailbox's messages are stored in."),
  },
  'contactMailbox.threadRetention': {
    kind: 'period',
    value: { amount: 90, unit: 'days' },
    source: {
      read: 'decision',
      change: RECORD,
      decision: 'decision 9: a thread is deleted 90 days after the matter is closed',
    },
    checked: RECORD_DATE,
    note: 'Counted from the day the matter is closed. A rule the founder follows by hand; nothing built enforces it.',
  },

  // ── Answering people ─────────────────────────────────────────────────────

  'contact.replyTime': {
    kind: 'period',
    value: { setting: 'CONTACT_REPLY_DAYS', unit: 'workingDays' },
    source: {
      read: 'repository',
      tag: 'config',
      files: ['deploy/tools/settings.mjs', 'deploy/settings.example.env'],
    },
    checked: DECISIONS_DATE,
    note: 'The number is a setting of each build, from 1 to 99, which the member app and every email already state. It is not written here.',
  },
  'complaints.fullAnswerTime': {
    kind: 'period',
    value: { amount: 30, unit: 'days' },
    source: {
      read: 'decision',
      change: 'add-terms-and-privacy-notice',
      decision: 'decision 7: a full answer to a complaint within 30 days',
    },
    checked: DECISIONS_DATE,
    note: 'Approved by the founder with the plan on 2026-11-30.',
  },
} as const satisfies Record<string, Fact>;

/** The name of one fact. */
export type FactId = keyof typeof deploymentFacts;

/** The facts of one kind. */
export type FactIdOfKind<Kind extends Fact['kind']> = {
  [Id in FactId]: (typeof deploymentFacts)[Id]['kind'] extends Kind ? Id : never;
}[FactId];

/**
 * Each company the service depends on. The notice names every one of them
 * with its country; what a company receives, and for how long, is every
 * inventory item that lists it.
 */
export const companies = {
  host: {
    name: 'host.name',
    country: 'host.country',
    receivesMemberData: 'host.receivesMemberData',
    dataLocation: 'host.region',
    otherFacts: [
      'host.dataStaysInRegion',
      'host.networkLogRetention',
      'backups.frequency',
      'backups.retention',
      'backups.destroyedWithDatabase',
      'backups.encryptedAtRest',
      'backups.region',
      'logs.retention',
      'databaseLog.retention',
    ],
  },
  emailCompany: {
    name: 'emailCompany.name',
    country: 'emailCompany.country',
    receivesMemberData: 'emailCompany.receivesMemberData',
    dataLocation: 'emailCompany.dataLocation',
    otherFacts: [
      'emailCompany.subProcessors',
      'emailCompany.messageRetention',
      'emailCompany.doNotSendList',
      'emailCompany.deletesSentEmailsOnRequest',
      'emailCompany.usesDataOnlyToDeliver',
      'emailCompany.trackingOff',
      'emailCompany.oneUserWithTwoStepSignIn',
      'emailCompany.sendOnlyCredential',
    ],
  },
  dnsCompany: {
    name: 'dnsCompany.name',
    country: 'dnsCompany.country',
    receivesMemberData: 'dnsCompany.receivesMemberData',
    dataLocation: null,
    otherFacts: ['dnsCompany.queryRecordRetention'],
  },
  codeHost: {
    name: 'codeHost.name',
    country: 'codeHost.country',
    receivesMemberData: 'codeHost.receivesMemberData',
    dataLocation: null,
    otherFacts: [],
  },
  certificateAuthority: {
    name: 'certificateAuthority.name',
    country: 'certificateAuthority.country',
    receivesMemberData: 'certificateAuthority.receivesMemberData',
    dataLocation: null,
    otherFacts: ['certificateAuthority.publicLogs'],
  },
  contactMailboxProvider: {
    name: 'contactMailbox.provider',
    country: 'contactMailbox.providerCountry',
    receivesMemberData: 'contactMailbox.receivesMemberData',
    dataLocation: 'contactMailbox.region',
    otherFacts: ['contactMailbox.threadRetention'],
  },
} as const satisfies Record<string, Company<FactId>>;

/** The name of one company's entry. */
export type CompanyId = keyof typeof companies;

/**
 * The company behind each way the API can send email, by the name the API's
 * `EMAIL_SENDER` setting gives it. The development sender prints to its own
 * output and sends nothing, so it has no company. An API test fails when the
 * API knows a sender that is not listed here: a new email service is a new
 * company in the notice.
 */
export const emailSenderCompanies = {
  resend: 'emailCompany',
} as const satisfies Record<string, CompanyId>;
