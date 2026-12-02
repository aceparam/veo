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

/**
 * The day the founder settled the log period and approved the notice's
 * plan, the settings were read for this file, the drafted text was reviewed
 * and the founder decided what the reviews had left open.
 */
const DECISIONS_DATE: IsoDate = '2026-11-30';

/**
 * The day the four facts that task 1.4 of `add-terms-and-privacy-notice`
 * covered, and no founder's task did, were read on the companies' own
 * pages, in the second review of the text.
 */
const VENDOR_PAGES_DATE: IsoDate = '2026-12-01';

/** To be confirmed by the founder, in a task of `deploy-invite-only-pilot`. */
const founder = (tasks: ToConfirm['tasks'], what: string): ToConfirm => ({
  change: 'deploy-invite-only-pilot',
  tasks,
  by: 'founder',
  what,
});

const PROVISIONING = 'deploy/PROVISIONING.md';
const RECORD = 'deploy-invite-only-pilot';
const NOTICE = 'add-terms-and-privacy-notice';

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
    toConfirm: founder(
      ['5.2'],
      "That the database and the server were created in the Bangalore region, as the checklist says: read each one's region on its own page at the host.",
    ),
    note: 'The region the checklist has the founder choose for the database (A) and the server (B): what is planned, not what a real account shows, so it is confirmed when the founder has provisioned both. It says nothing about where copies are kept: see host.pagesSayWhereBackupsAreKept.',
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
    note: "Until this is true in writing, the notice does not say that data is stored only in India (decision 9 of add-terms-and-privacy-notice). The notice's text does not read this fact: it says what the host's pages leave unsaid (host.pagesSayWhereBackupsAreKept), which is true whatever the answer. When the host answers, reword that sentence.",
  },
  'host.pagesSayWhereBackupsAreKept': {
    kind: 'flag',
    value: false,
    source: {
      read: 'vendor',
      vendor: 'DigitalOcean',
      page: 'managed databases pages, which do not state the region of backups',
      opened: true,
    },
    checked: RECORD_DATE,
    note: 'What the notice says of backup copies: the pages do not say whether they stay in the region of the database, so they may be kept in another country. Read the pages again at every version; if they say, or the host answers in writing (host.dataStaysInRegion), the sentence is reworded.',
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
      'Whether the host keeps network logs of connections to the server, and for how long. If it answers and gives no period, the value is { stated: false }.',
    ),
  },
  'hostConsole.recording': {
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
      ['1.7'],
      "Whether sessions of the host's browser console, in which a member's address is typed to act on one account, are logged or recorded, and for how long. If it answers and gives no period, the value is { stated: false }; if it says nothing is recorded, reword the item's entry.",
    ),
    note: 'A fact of its own since the text was reviewed on 2026-11-30: before, it was folded into the wording of host.networkLogRetention.',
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
      "How long the database's own server log and query statistics are kept, where, and who can read them (1.7); and the three logging settings that pilot-prepare-database prints, which decide whether a stored value can appear in a line (5.2). If the host answers and gives no period, the value is { stated: false }.",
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
  'emailCompany.sendingRegion': {
    kind: 'place',
    value: null,
    source: {
      read: 'record',
      change: RECORD,
      says: 'the region of the sending domain is chosen when the domain is added at the email company; the checklist names none',
    },
    checked: DECISIONS_DATE,
    toConfirm: founder(
      ['1.5'],
      'The region chosen for the sending domain at the email company, and that it is in the country the notice names for where the company keeps our emails.',
    ),
    note: 'The notice says the company keeps each email "in" the country of emailCompany.dataLocation. The sender chooses a region for its domain, so that sentence is confirmed only when the domain exists. Raised by the privacy review of the text on 2026-11-30.',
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
  'emailCompany.useOfData': {
    kind: 'useOfData',
    value: { handlesItToDoOurWork: true, keepsAndUsesItsOwnUsageRecords: true },
    source: {
      read: 'vendor',
      vendor: 'Resend',
      page: 'data processing terms, marked updated 2025-12-31',
      opened: false,
    },
    checked: DECISIONS_DATE,
    toConfirm: founder(
      ['1.9'],
      "What the email company's data processing terms say it does with addresses and message text: that it handles them to deliver our emails for us, and that it also keeps and uses its own records of how its service is used, to keep that service safe and working and to run its business. And how it gives notice of a breach.",
    ),
    note: 'Not a yes or no: its terms do both. The legal and privacy reviews of 2026-11-30 read the terms through a summary, not the page itself, and both read that the company is a controller of its own usage records; the value is that reading and waits for the founder to read the terms. The notice says nothing that claims the company acts only on our instructions (decision 9 of add-terms-and-privacy-notice).',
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
    note: 'The notice says that our account at the company is protected by a second sign-in step and that the founder is its only user. Like tracking, it is the rule of decision 9 and not yet a fact: the account does not exist. Added when the notice was drafted, so that the sentence rests on a fact that must be confirmed.',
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
    value: 'US',
    source: {
      read: 'vendor',
      vendor: 'Cloudflare',
      page: 'its website terms of use, which say the websites and online services are operated by "Cloudflare, Inc., located at 101 Townsend St., San Francisco, California 94107"',
      opened: true,
    },
    checked: VENDOR_PAGES_DATE,
    note: 'Confirmed in task 1.4 of add-terms-and-privacy-notice. The notice does not state where this company is.',
  },
  'dnsCompany.receivesMemberData': {
    kind: 'flag',
    value: false,
    source: { read: 'repository', tag: 'config', files: [PROVISIONING] },
    checked: RECORD_DATE,
    toConfirm: founder(
      ['5.2'],
      'That every DNS record of the domain is set to "DNS only", so that no connection to the service passes through the DNS company.',
    ),
    note: 'Every record is "DNS only" in the checklist (E), so no connection to the service passes through it: what is planned, not what a real account shows, so it is confirmed when the founder has entered the records. It sees which of our names was asked for and by which resolver (dnsCompany.queryRecordRetention), and holds the founder\'s details as the domain\'s owner.',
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
      read: 'vendor',
      vendor: 'GitHub',
      page: 'its general privacy statement, which names GitHub, Inc., of San Francisco, California',
      opened: true,
    },
    checked: VENDOR_PAGES_DATE,
    note: 'Confirmed in task 1.4 of add-terms-and-privacy-notice. Where it keeps what it holds for us was not checked: nothing about members is there. The notice does not state where this company is.',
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
    note: 'The only issuer the CAA records of the checklist (E) allow. That holds once those records exist, and they must exist before the server first starts and asks for a certificate: until then any authority could issue one.',
  },
  'certificateAuthority.country': {
    kind: 'country',
    value: 'US',
    source: {
      read: 'vendor',
      vendor: "Let's Encrypt",
      page: 'its about page and its policy documents page, which name the Internet Security Research Group (ISRG), of San Francisco, California, as the authority that runs it; and its certification practice statement, version 6.3',
      opened: true,
    },
    checked: VENDOR_PAGES_DATE,
    note: 'Confirmed in task 1.4 of add-terms-and-privacy-notice. The notice does not state where this company is.',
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
      page: 'its page on certificate transparency logs, which says it submits every certificate it issues to them; read with RFC 6962, sections 1 and 3, which call such logs "publicly auditable, append-only", and RFC 9162, which replaces it',
      opened: true,
    },
    checked: VENDOR_PAGES_DATE,
    note: 'Confirmed in task 1.4 of add-terms-and-privacy-notice. Every certificate, which names our host names, goes into public logs that anyone can read and that nothing can be edited in or deleted from; a log can be closed to new entries, but what it holds stays. The notice does not state this fact; if it ever does, it says the logs "can be read by anyone and cannot be edited or deleted from", not that anything stays "for good".',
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

  // ── The founder's own list of requests ───────────────────────────────────

  'requestList.addressRetention': {
    kind: 'period',
    value: { amount: 14, unit: 'days' },
    source: {
      read: 'decision',
      change: NOTICE,
      decision:
        'decision 11, as the founder decided on 2026-11-30 and widened on 2026-12-01: when an account is deleted or suspended, on request or without being asked, the line holds the email address for 14 days and the address is then struck out',
    },
    checked: DECISIONS_DATE,
    note: 'Longer than the week a backup copy lasts, so that a deletion can be done again after a restore. A rule the founder follows by hand; nothing built enforces it.',
  },
  'requestList.lineRetention': {
    kind: 'period',
    value: { amount: 180, unit: 'days' },
    source: {
      read: 'decision',
      change: NOTICE,
      decision:
        'decision 11, as the founder decided on 2026-11-30: the dated line, without the address, is kept 180 days',
    },
    checked: DECISIONS_DATE,
    note: 'A rule the founder follows by hand; nothing built enforces it.',
  },

  // ── The outside body a person can complain to ────────────────────────────

  'dataProtectionBoard.knownToTakeComplaints': {
    kind: 'flag',
    value: false,
    source: {
      read: 'decision',
      change: NOTICE,
      decision:
        'decision 9, and the reviews of the drafted text recorded under "The drafted text: reviews of task 3.6": a report of 10 September 2026 said no chairperson or members of the Board had been appointed. Read through search summaries, not on an official page.',
    },
    checked: DECISIONS_DATE,
    note: 'The notice says the Board had been created in law and that we could not confirm it had started taking complaints. Check again at every version, and change the date with it; when the Board takes complaints the sentence is rewritten to say how to reach it.',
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
      'host.pagesSayWhereBackupsAreKept',
      'host.networkLogRetention',
      'hostConsole.recording',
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
      'emailCompany.sendingRegion',
      'emailCompany.subProcessors',
      'emailCompany.messageRetention',
      'emailCompany.doNotSendList',
      'emailCompany.deletesSentEmailsOnRequest',
      'emailCompany.useOfData',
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
