import { parseArgs } from 'node:util';

import type { DocumentHistory, DocumentVersion } from '@app/i18n/documents';
import { documentHistory, PROFILES_ON, statedNumbers } from '@app/i18n/documents';
import { productNameProblem } from '@app/i18n';

import { createLogger } from '../logging/index.ts';
import type {
  FormerMemberNotice,
  NoticeContext,
  NoticeDate,
  NoticeKind,
  NoticeRequest,
  NoticeStanding,
  SoonerReason,
} from '../member-notices/index.ts';
import {
  documentAddressNeeded,
  earlierWordings,
  familyStartedAt,
  noticeDocuments,
  noticeFamily,
  noticeKinds,
  noticeName,
  noticeStanding,
  noticeTextProblem,
  reachesFormerMembers,
  recordedParameters,
  renderNotice,
  sendNotice,
  soonerReasons,
  soonerReasonsOf,
} from '../member-notices/index.ts';
import type { EmailSender } from '../sign-in/index.ts';
import type { Ask } from './input.ts';

/**
 * `members:notify`: sends every member one email, to them alone, for one
 * of the things the terms and the privacy notice promise to tell members
 * by email (task 5.1 of `add-terms-and-privacy-notice`). The wording is the
 * catalogue's (`@app/i18n/notices`); the operator gives a kind and typed
 * values, and for a breach two short sentences, held to tight rules. A
 * change to a document takes its date and what is changing from the
 * version the service is configured with. A breach notice also goes to
 * every former member whose closed-account record is kept, in words of
 * their own (decided by the founder on 2026-12-01).
 */

/** What `members:notify` is given besides the database and the clock. */
export interface NoticeSettings {
  readonly context: NoticeContext;
  /** The versions the service is configured with, for the record of a run; `null` when none. */
  readonly versions: {
    readonly terms: string;
    readonly privacyNotice: string;
    readonly ageDeclaration: string;
  } | null;
  /**
   * The sender the service uses, or `null` where this run may not send:
   * with the development sender, which would print every address, or where
   * only a dry run was set up.
   */
  readonly sender: EmailSender | null;
  /** The most emails a day: `EMAIL_DAILY_ALLOWANCE`, or the email company's free plan. */
  readonly dailyAllowance: number;
  /**
   * The versions of the documents, where a change's date and change-log
   * line are read: `@app/i18n/documents` unless a test passes its own.
   */
  readonly history?: DocumentHistory;
  /** Replaces the time an email may take. For tests. */
  readonly sendTimeoutMs?: number;
  /**
   * Whether profiles are on: `PROFILES_ON` unless a test says. A rules
   * reminder is sent only while they are; its dry run shows it either way.
   */
  readonly profilesOn?: boolean;
}

/** What the command needs of the operator's dependencies. */
export interface NotifyDependencies {
  readonly db: Parameters<typeof sendNotice>[0]['db'];
  readonly clock: () => Date;
  readonly ask: Ask;
  readonly interactive: boolean;
  readonly print: (line: string) => void;
  readonly notices: NoticeSettings | null;
}

/** A mistake in how the command was asked. Nothing has been sent when it is thrown. */
export class NotifyUsageError extends Error {}

/** The word the operator types to send. */
export const SEND_WORD = 'SEND';

/**
 * The second word the operator types, after SEND, to send a notice about
 * something members were already sent a notice about in other words.
 */
export const AGAIN_WORD = 'AGAIN';

/**
 * The exit status of a dry run that found the same notice run before in
 * other words: a real run needs `AGAIN_WORD`, or `--new-wording`. The
 * server's wrapper reads it.
 */
export const REWORDED_EXIT_CODE = 3;

export const NOTIFY_USAGE = [
  '  members:notify --kind K [options] [--dry-run] [--confirmed] [--include-uncertain] [--new-wording]',
  '                                        Send every member one email, to them alone, worded from the',
  '                                        catalogue. --dry-run shows it and the number of members and',
  `                                        sends nothing. Otherwise it is shown and you type ${SEND_WORD}, or,`,
  '                                        where nobody can be asked, --confirmed. Run it again with the',
  '                                        same values to send only to those it has not reached. When',
  '                                        a notice of the same kind, document and date went out before',
  `                                        in other words, you type ${AGAIN_WORD} after ${SEND_WORD}, or, where nobody`,
  '                                        can be asked, add --new-wording: it goes to every member again.',
  '      --kind document-change --document terms|privacy-notice [--sooner R]',
  '                                        (the configured version: its date and what changed)',
  '      --kind name-change --new-name N --date D [--sooner R]',
  '      --kind company-takeover --company N --date D      (asks for its postal address)',
  '      --kind pilot-ending --date D [--sooner R|pilot-cannot-continue]',
  "      --kind restore --date D --since D                 (the day of the restore, the copy's day)",
  '      --kind breach --date D                            (asks what happened, what we are doing;',
  '                                        also sent to every former member whose record is kept)',
  '      --kind rules-reminder --date D                    (the reminder of the rules for profiles,',
  '                                        every three months while profiles are on; D is the day',
  '                                        this round began, today or earlier)',
  `      D is a date such as 2026-12-20. R is ${soonerReasonsOf['document-change'].join(', ')}.`,
].join('\n');

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealDate(text: string): text is NoticeDate {
  if (!DATE.test(text)) return false;
  const date = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

function daysAfter(date: string, days: number): NoticeDate {
  return new Date(new Date(`${date}T00:00:00.000Z`).getTime() + days * 86_400_000)
    .toISOString()
    .slice(0, 10) as NoticeDate;
}

/** The options each kind takes, besides the ones every kind takes. */
const optionsOfKind: Record<NoticeKind, readonly string[]> = {
  'document-change': ['document', 'sooner'],
  'name-change': ['new-name', 'date', 'sooner'],
  'company-takeover': ['company', 'date'],
  'pilot-ending': ['date', 'sooner'],
  restore: ['date', 'since'],
  breach: ['date'],
  'rules-reminder': ['date'],
};

const required: Record<NoticeKind, readonly string[]> = {
  'document-change': ['document'],
  'name-change': ['new-name', 'date'],
  'company-takeover': ['company', 'date'],
  'pilot-ending': ['date'],
  restore: ['date', 'since'],
  breach: ['date'],
  'rules-reminder': ['date'],
};

/**
 * How long ahead a notice must be sent: for a change, a company or the end
 * of the pilot. Checked once the day it is counted from is known
 * (`checkNoticePeriod`).
 */
interface NoticePeriod {
  readonly days: number;
  /** "members are told of a change", and so on. */
  readonly why: string;
  /** What names the date in a refusal: `--date`, or the version a change announces. */
  readonly dateIs: string;
}

/** One line the command asks for, checked; never repeated in a refusal. */
async function lineOf(
  ask: Ask,
  question: string,
  kind: 'sentence' | 'postalAddress',
): Promise<string> {
  const line = (await ask(question))?.trim() ?? '';
  if (line === '') {
    throw new NotifyUsageError('Nothing was given. Nothing was sent.');
  }
  const problem = noticeTextProblem(line, kind);
  if (problem !== null) throw new NotifyUsageError(`${problem} Nothing was sent.`);
  return line;
}

/** A name, of the product or of a company, held to the product name's rule. */
function nameOf(value: string, what: string): string {
  const problem = productNameProblem(value);
  if (problem !== null) {
    throw new NotifyUsageError(
      `${what} may hold only unaccented letters and digits, in words joined by single spaces or hyphens, as a product name may. Nothing was sent.`,
    );
  }
  return value.trim();
}

/** The entry of the version the service is configured with, for a change to one document. */
function configuredVersion(
  document: 'terms' | 'privacy-notice',
  notices: NoticeSettings,
): DocumentVersion {
  const configured =
    document === 'terms' ? notices.versions?.terms : notices.versions?.privacyNotice;
  if (configured === undefined) {
    throw new NotifyUsageError(
      'The service is configured with no document versions (DOCUMENT_*_VERSION), so there is no change to announce. Nothing was sent.',
    );
  }
  const history = notices.history ?? documentHistory;
  const entry = history[document === 'terms' ? 'terms' : 'privacyNotice'].find(
    (version) => version.version === configured,
  );
  if (entry === undefined) {
    throw new NotifyUsageError(
      `The configured version of ${document}, ${configured}, is not in the documents' catalogue of this build. Nothing was sent.`,
    );
  }
  if (entry.effectiveDate === null) {
    throw new NotifyUsageError(
      `The configured version of ${document}, ${configured}, is a draft: it never takes effect, so there is nothing to tell members. Publish an approved version first (runbook, section 23.2). Nothing was sent.`,
    );
  }
  // A version that asks only members with a profile to agree again does so
  // in the app before their next save, and everyone is still told by email
  // (decision 5 of add-member-profiles). One that asks everyone cannot be
  // announced by email alone.
  if (entry.freshAgreementNeeded === true) {
    throw new NotifyUsageError(
      `The configured version of ${document}, ${configured}, needs members to agree again in the app: an email alone is not enough for it, and nothing for that is built. Nothing was sent.`,
    );
  }
  if (entry.kind === 'correction') {
    throw new NotifyUsageError(
      `The configured version of ${document}, ${configured}, is a correction of spelling or layout, which the documents promise to send to nobody. Nothing was sent.`,
    );
  }
  if (entry.whatChanged === null) {
    throw new NotifyUsageError(
      `The configured version of ${document}, ${configured}, does not say what changed. Nothing was sent.`,
    );
  }
  return entry;
}

async function requestFrom(
  rest: readonly string[],
  { ask, clock, notices }: Pick<NotifyDependencies, 'ask' | 'clock'> & { notices: NoticeSettings },
): Promise<{
  request: NoticeRequest;
  period: NoticePeriod | null;
  dryRun: boolean;
  confirmed: boolean;
  includeUncertain: boolean;
  newWording: boolean;
}> {
  let values: Record<string, string | boolean | undefined>;
  try {
    values = parseArgs({
      args: [...rest],
      options: {
        kind: { type: 'string' },
        document: { type: 'string' },
        date: { type: 'string' },
        since: { type: 'string' },
        sooner: { type: 'string' },
        'new-name': { type: 'string' },
        company: { type: 'string' },
        'dry-run': { type: 'boolean' },
        confirmed: { type: 'boolean' },
        'include-uncertain': { type: 'boolean' },
        'new-wording': { type: 'boolean' },
      },
      allowPositionals: false,
      strict: true,
    }).values;
  } catch {
    throw new NotifyUsageError(`Use:\n${NOTIFY_USAGE}`);
  }
  const kind = values.kind;
  if (kind === undefined) throw new NotifyUsageError(`Use:\n${NOTIFY_USAGE}`);
  if (typeof kind !== 'string' || !(noticeKinds as readonly string[]).includes(kind)) {
    throw new NotifyUsageError(`--kind must be one of: ${noticeKinds.join(', ')}.`);
  }
  const noticeKind = kind as NoticeKind;
  const given = Object.keys(values).filter(
    (name) => !['kind', 'dry-run', 'confirmed', 'include-uncertain', 'new-wording'].includes(name),
  );
  const stray = given.filter((name) => !optionsOfKind[noticeKind].includes(name));
  if (stray.length > 0) {
    const dateFromCatalogue =
      noticeKind === 'document-change' && stray.includes('date')
        ? ' Its date is the day the configured version takes effect, from the catalogue.'
        : '';
    throw new NotifyUsageError(
      `--kind ${noticeKind} does not take ${stray.map((name) => `--${name}`).join(', ')}.${dateFromCatalogue} Nothing was sent.`,
    );
  }
  const missing = required[noticeKind].filter((name) => values[name] === undefined);
  if (missing.length > 0) {
    throw new NotifyUsageError(
      `--kind ${noticeKind} needs ${missing.map((name) => `--${name}`).join(', ')}. Nothing was sent.`,
    );
  }

  const today = clock().toISOString().slice(0, 10);
  const dateOf = (name: 'date' | 'since'): NoticeDate => {
    const value = values[name];
    if (typeof value !== 'string' || !isRealDate(value)) {
      throw new NotifyUsageError(`--${name} must be a date such as 2026-12-20. Nothing was sent.`);
    }
    return value;
  };
  const sooner = ((): SoonerReason | null => {
    const value = values.sooner;
    if (value === undefined) return null;
    const allowed: readonly string[] =
      noticeKind in soonerReasonsOf
        ? soonerReasonsOf[noticeKind as keyof typeof soonerReasonsOf]
        : [];
    if (typeof value !== 'string' || !allowed.includes(value)) {
      throw new NotifyUsageError(
        (soonerReasons as readonly string[]).includes(String(value))
          ? `--kind ${noticeKind} does not take --sooner ${String(value)}: it takes ${allowed.join(', ')}.`
          : `--sooner must be one of: ${allowed.join(', ')}.`,
      );
    }
    return value as SoonerReason;
  })();

  let request: NoticeRequest;
  let period: NoticePeriod | null = null;
  switch (noticeKind) {
    case 'document-change': {
      const document = values.document;
      if (
        typeof document !== 'string' ||
        !(noticeDocuments as readonly string[]).includes(document)
      ) {
        throw new NotifyUsageError(`--document must be one of: ${noticeDocuments.join(', ')}.`);
      }
      const which = document as 'terms' | 'privacy-notice';
      const entry = configuredVersion(which, notices);
      // Checked by configuredVersion.
      const date = entry.effectiveDate as NoticeDate;
      const whatChanged = entry.whatChanged as NonNullable<DocumentVersion['whatChanged']>;
      period = {
        days: statedNumbers.changeNoticeDays,
        why: 'members are told of a change',
        dateIs: `The configured version, ${entry.version}, takes effect on ${date}, and that day`,
      };
      request = {
        kind: noticeKind,
        document: which,
        version: entry.version,
        date,
        whatChanged,
        sooner,
      };
      break;
    }
    case 'pilot-ending':
      period = {
        days: statedNumbers.pilotEndNoticeDays,
        why: 'members are told of the end of the pilot',
        dateIs: '--date',
      };
      request = { kind: noticeKind, date: dateOf('date'), sooner };
      break;
    case 'name-change':
      // A rename is an ordinary change (decided by the founder on
      // 2026-12-01): as long a notice as any other change.
      period = {
        days: statedNumbers.changeNoticeDays,
        why: 'members are told of a change of name',
        dateIs: '--date',
      };
      request = {
        kind: noticeKind,
        date: dateOf('date'),
        newName: nameOf(String(values['new-name']), '--new-name'),
        sooner,
      };
      break;
    case 'company-takeover': {
      period = {
        days: statedNumbers.handoverNoticeDays,
        why: 'members are told of a company taking over',
        dateIs: '--date',
      };
      const date = dateOf('date');
      const companyName = nameOf(String(values.company), '--company');
      const companyAddress = await lineOf(
        ask,
        "The company's postal address, on one line: ",
        'postalAddress',
      );
      request = { kind: noticeKind, date, companyName, companyAddress };
      break;
    }
    case 'restore': {
      const date = dateOf('date');
      const since = dateOf('since');
      if (date > today || since > date) {
        throw new NotifyUsageError(
          '--date is the day of the restore, today or earlier, and --since the day the copy was made, no later than that. Nothing was sent.',
        );
      }
      request = { kind: noticeKind, date, since };
      break;
    }
    case 'breach': {
      const date = dateOf('date');
      if (date > today) {
        throw new NotifyUsageError(
          '--date is the day it was found, today or earlier. Nothing was sent.',
        );
      }
      const whatHappened = await lineOf(
        ask,
        `What happened, as it ends the sentence "On that day we found that ...": `,
        'sentence',
      );
      const whatWeAreDoing = await lineOf(
        ask,
        'What we are doing about it, in a sentence or two: ',
        'sentence',
      );
      request = { kind: noticeKind, date, whatHappened, whatWeAreDoing };
      break;
    }
    case 'rules-reminder': {
      const date = dateOf('date');
      if (date > today) {
        throw new NotifyUsageError(
          '--date is the day this round of reminders began, today or earlier. Nothing was sent.',
        );
      }
      request = { kind: noticeKind, date };
      break;
    }
  }
  return {
    request,
    period,
    dryRun: values['dry-run'] === true,
    confirmed: values.confirmed === true,
    includeUncertain: values['include-uncertain'] === true,
    newWording: values['new-wording'] === true,
  };
}

/**
 * A notice is sent at least `period.days` before what it announces, unless
 * it had to come sooner and says why. The days are counted from the first
 * day a notice about the same thing was run, in any words, so that a run
 * again on a later day, to reach those the first did not, is held to the
 * same date and never needs `--sooner` (the legal review of task 3.6).
 */
function checkNoticePeriod(
  request: NoticeRequest,
  period: NoticePeriod,
  today: NoticeDate,
  firstRun: NoticeDate | null,
): void {
  const from = firstRun ?? today;
  const sooner = 'sooner' in request ? request.sooner : null;
  const counted =
    firstRun === null ? '' : ` Counted from ${from}, the day this notice was first sent.`;
  if (sooner === null) {
    const earliest = daysAfter(from, period.days);
    if (request.date < earliest) {
      throw new NotifyUsageError(
        `${period.dateIs} must be ${earliest} or later: ${period.why} at least ${String(period.days)} days before.${counted} Choose a later date. --sooner is only for what truly could not wait, for one of the reasons the documents give, and never to get past this check. Nothing was sent.`,
      );
    }
  } else if (request.date < from) {
    throw new NotifyUsageError(
      `${period.dateIs} must be ${from} or later.${counted} Nothing was sent.`,
    );
  }
}

/** What the command says of a notice already run, for one kind of recipient. */
function standingLines(
  standing: NoticeStanding,
  includeUncertain: boolean,
  who: { readonly one: string; readonly many: string; readonly first: string },
): string[] {
  if (standing.startedAt === null) return [];
  const toSend = standing.toSend + (includeUncertain ? standing.uncertain : 0);
  return [
    `${who.first} Sent: ${String(standing.sent)}. Not yet reached: ${String(standing.toSend)}. Not known whether it arrived: ${String(standing.uncertain)}.`,
    `This run sends only to ${plural(toSend, who.one, who.many)}${includeUncertain ? ', those whose earlier attempt had no answer included' : ''}.`,
  ];
}

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/**
 * Runs `members:notify`. Returns the exit code: 1 when any recipient was
 * not reached; for a dry run, `REWORDED_EXIT_CODE` when a real run would
 * need the second confirmation.
 */
export async function notifyMembers(
  rest: readonly string[],
  dependencies: NotifyDependencies,
): Promise<number> {
  const { db, clock, ask, print, notices } = dependencies;
  if (notices === null) {
    throw new NotifyUsageError('members:notify was not given its settings. Nothing was sent.');
  }
  const { request, period, dryRun, confirmed, includeUncertain, newWording } = await requestFrom(
    rest,
    { ask, clock, notices },
  );
  const today = clock().toISOString().slice(0, 10) as NoticeDate;
  const family = noticeFamily(request);
  const familyStart = await familyStartedAt(db, family);
  if (period !== null) {
    checkNoticePeriod(
      request,
      period,
      today,
      familyStart === null ? null : (familyStart.toISOString().slice(0, 10) as NoticeDate),
    );
  }
  const needed = documentAddressNeeded(request);
  if (needed !== null && notices.context.documentAddresses === null) {
    throw new NotifyUsageError(
      'This notice points to a document, and the service has no document addresses (DOCUMENT_TERMS_URL, DOCUMENT_PRIVACY_NOTICE_URL). Nothing was sent.',
    );
  }
  // The reminder is of the rules for profiles: while profiles are off,
  // members cannot make one and the terms in force have no such rules.
  const profilesOff = request.kind === 'rules-reminder' && !(notices.profilesOn ?? PROFILES_ON);
  if (profilesOff && !dryRun) {
    throw new NotifyUsageError(
      'Profiles are off (PROFILES_ON), so there are no rules for profiles to remind members of. Nothing was sent. --dry-run shows the email.',
    );
  }
  const message = renderNotice(request, notices.context);
  const notice = noticeName(request, message);
  const former: FormerMemberNotice | null = reachesFormerMembers(request)
    ? (() => {
        const formerMessage = renderNotice(request, notices.context, 'formerMember');
        return { notice: noticeName(request, formerMessage), message: formerMessage };
      })()
    : null;
  const standing = await noticeStanding(db, notice, clock());
  const formerStanding =
    former === null ? null : await noticeStanding(db, former.notice, clock(), 'formerMembers');
  // Former members are fixed with members at the first run: a run again
  // adds nobody, as for members.
  const firstRun = standing.startedAt === null && (formerStanding?.startedAt ?? null) === null;
  const toSendOf = (of: NoticeStanding | null) =>
    of === null || (!firstRun && of.startedAt === null)
      ? 0
      : of.toSend + (includeUncertain ? of.uncertain : 0);
  const toSendMembers = toSendOf(standing);
  const toSendFormer = toSendOf(formerStanding);
  const toSend = toSendMembers + toSendFormer;

  print(`Notice: ${notice}`);
  if (former !== null) print(`Notice to former members: ${former.notice}`);
  if (firstRun) {
    print(
      `A new notice. It goes to every member: ${String(toSendMembers)}, suspended ones included.`,
    );
    if (former !== null) {
      print(
        `It also goes to every former member whose closed-account record is kept, in words of their own: ${String(toSendFormer)}.`,
      );
    }
  } else {
    const started = (standing.startedAt ?? formerStanding?.startedAt) as Date;
    // Every member it was sent to may since have deleted their account.
    const members =
      standing.startedAt === null
        ? { ...standing, startedAt: started, sent: 0, toSend: 0, uncertain: 0 }
        : standing;
    for (const line of standingLines(members, includeUncertain, {
      one: 'member',
      many: 'members',
      first: `This notice was first run at ${started.toISOString()}.`,
    })) {
      print(line);
    }
    if (formerStanding !== null && formerStanding.startedAt !== null) {
      for (const line of standingLines(formerStanding, includeUncertain, {
        one: 'former member',
        many: 'former members',
        first: 'To former members:',
      })) {
        print(line);
      }
    }
  }
  // The same thing announced before in other words. Only a notice not yet
  // run is asked about: once its new words have been confirmed and run, a
  // run again reaches only those it has not.
  const none = { notices: 0, reached: 0, uncertain: 0 };
  const earlier = firstRun ? await earlierWordings(db, notice, family) : none;
  const earlierFormer =
    firstRun && former !== null
      ? await earlierWordings(db, former.notice, family, 'formerMembers')
      : none;
  const reworded = earlier.notices + earlierFormer.notices > 0;
  if (reworded) {
    const formerPart =
      earlierFormer.notices > 0
        ? ` It reached ${plural(earlierFormer.reached, 'former member', 'former members')}; for ${String(earlierFormer.uncertain)} it is not known whether it arrived.`
        : '';
    print(
      `WARNING: a notice of this kind for the same date was already run in other words. It reached ${plural(earlier.reached, 'member', 'members')}; for ${String(earlier.uncertain)} it is not known whether it arrived.${formerPart}`,
    );
    print(
      `Its words differ from these: a message, a setting or a typed sentence changed since. This one is a new notice and goes to every member again, those included. To finish the earlier one instead, run it with exactly what it was run with. To send this one, type ${AGAIN_WORD} after ${SEND_WORD}, or, where nobody can be asked, add --new-wording.`,
    );
  }
  const overAllowance = standing.attemptedToday + toSend > notices.dailyAllowance;

  const show = (heading: string) => {
    print(heading);
    print('');
    print(`Subject: ${message.subject}`);
    print('');
    for (const line of message.text.split('\n')) print(line);
    print('');
    if (former !== null) {
      print(
        toSendFormer > 0 || dryRun
          ? 'Each former member whose closed-account record is kept would receive this email, to them alone:'
          : 'No former member is to be sent this notice.',
      );
      if (toSendFormer > 0 || dryRun) {
        print('');
        print(`Subject: ${former.message.subject}`);
        print('');
        for (const line of former.message.text.split('\n')) print(line);
        print('');
      }
    }
  };

  if (dryRun) {
    show('Dry run: nothing is sent. Each member would receive this email, to them alone:');
    if (profilesOff) {
      print('Profiles are off (PROFILES_ON): a real run of this reminder is refused.');
    }
    if (overAllowance) {
      print(
        `A real run would be refused today: ${String(standing.attemptedToday)} notice emails were sent in the last 24 hours, and the allowance is ${String(notices.dailyAllowance)} a day.`,
      );
    }
    return reworded ? REWORDED_EXIT_CODE : 0;
  }

  if (toSend === 0) {
    print('Nothing to send: every member this notice is for has been sent it.');
    if (standing.uncertain + (formerStanding?.uncertain ?? 0) > 0) {
      print(
        'To send again to those whose earlier attempt had no answer, add --include-uncertain. The email service drops a repeat within a day of the first attempt.',
      );
    }
    return 0;
  }
  if (overAllowance) {
    throw new NotifyUsageError(
      `Refused: this run would send ${String(toSend)} emails, and ${String(standing.attemptedToday)} notice emails were sent in the last 24 hours. The allowance is ${String(notices.dailyAllowance)} a day (EMAIL_DAILY_ALLOWANCE). Nothing was sent. Run it again tomorrow: it sends only to those not yet reached.`,
    );
  }
  if (notices.sender === null) {
    throw new NotifyUsageError(
      'This service sends no real email (EMAIL_SENDER is "development", which would print every address). Nothing was sent. Use --dry-run to see the email.',
    );
  }
  const againNeeded = reworded && !newWording;
  if (againNeeded && (confirmed || !dependencies.interactive)) {
    throw new NotifyUsageError(
      `Refused: a notice of this kind for the same date was already run in other words, and this one would go to every member again. Nothing was sent. If that is meant, add --new-wording.`,
    );
  }
  const recipients =
    former === null
      ? plural(toSendMembers, 'member', 'members')
      : `${plural(toSendMembers, 'member', 'members')} and ${plural(toSendFormer, 'former member', 'former members')}`;
  if (!confirmed) {
    if (!dependencies.interactive) {
      throw new NotifyUsageError(
        'Nothing was sent. Nobody is at a terminal to be asked: run it with --dry-run to see the email, then again with --confirmed.',
      );
    }
    show('Each member will receive this email, to them alone:');
    const answer = await ask(
      `Type ${SEND_WORD} in capital letters to send it to ${recipients}, or anything else to stop: `,
    );
    if (answer?.trim() !== SEND_WORD) throw new NotifyUsageError('Stopped. Nothing was sent.');
    if (againNeeded) {
      const again = await ask(
        `Type ${AGAIN_WORD} in capital letters to send it to every member again, those the earlier wording reached included, or anything else to stop: `,
      );
      if (again?.trim() !== AGAIN_WORD) throw new NotifyUsageError('Stopped. Nothing was sent.');
    }
  }

  print(`Sending to ${recipients}, one email each.`);
  const results = await sendNotice({
    db,
    sender: notices.sender,
    clock,
    notice,
    message,
    formerMembers: former,
    includeUncertain,
    ...(notices.sendTimeoutMs === undefined ? {} : { sendTimeoutMs: notices.sendTimeoutMs }),
  });
  const result = results.members;
  print(
    `Sent: ${String(result.sent)}. Not sent: ${String(result.failed)}. No answer, so not known: ${String(result.uncertain)}.`,
  );
  const formerResult = results.formerMembers;
  if (formerResult !== null) {
    print(
      `To former members: sent: ${String(formerResult.sent)}. Not sent: ${String(formerResult.failed)}. No answer, so not known: ${String(formerResult.uncertain)}.`,
    );
  }
  // The one line that records the run: the kind, what was asked that is not
  // personal or a name, the versions, the counts and the time. It is kept
  // where the command's output is kept: on the server, the system journal.
  createLogger(print).info('member_notice_run', {
    notice,
    kind: request.kind,
    ...recordedParameters(request),
    termsVersion: notices.versions?.terms ?? null,
    privacyNoticeVersion: notices.versions?.privacyNotice ?? null,
    ageDeclarationVersion: notices.versions?.ageDeclaration ?? null,
    firstRun,
    includeUncertain,
    newWording: reworded,
    recipients: toSendMembers,
    sent: result.sent,
    failed: result.failed,
    uncertain: result.uncertain,
    ...(former === null || formerResult === null
      ? {}
      : {
          formerMemberNotice: former.notice,
          formerRecipients: toSendFormer,
          formerSent: formerResult.sent,
          formerFailed: formerResult.failed,
          formerUncertain: formerResult.uncertain,
        }),
  });
  const unreached =
    result.failed + result.uncertain + (formerResult?.failed ?? 0) + (formerResult?.uncertain ?? 0);
  if (unreached > 0) {
    print(
      'Not every member was reached. Run the same command again, with the same values and words, to send only to those not reached.',
    );
    return 1;
  }
  return 0;
}
