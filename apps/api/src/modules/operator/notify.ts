import { parseArgs } from 'node:util';

import { statedNumbers } from '@app/i18n/documents';
import { productNameProblem } from '@app/i18n';

import { createLogger } from '../logging/index.ts';
import type {
  NoticeContext,
  NoticeDate,
  NoticeKind,
  NoticeRequest,
  SoonerReason,
} from '../member-notices/index.ts';
import {
  documentAddressNeeded,
  earlierWordings,
  noticeDocuments,
  noticeFamily,
  noticeKinds,
  noticeName,
  noticeStanding,
  noticeTextProblem,
  recordedParameters,
  renderNotice,
  sendNotice,
  soonerReasons,
} from '../member-notices/index.ts';
import type { EmailSender } from '../sign-in/index.ts';
import type { Ask } from './input.ts';

/**
 * `members:notify`: sends every member one email, to them alone, for one
 * of the things the terms and the privacy notice promise to tell members
 * by email (task 5.1 of `add-terms-and-privacy-notice`). The wording is the
 * catalogue's (`@app/i18n/notices`); the operator gives a kind and typed
 * values, and for a breach two short sentences, held to tight rules.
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
  /** Replaces the time an email may take. For tests. */
  readonly sendTimeoutMs?: number;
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
  '      --kind document-change --document terms|privacy-notice --date D [--sooner R]',
  '      --kind name-change --new-name N --date D [--sooner R]',
  '      --kind email-service-change --date D [--sooner R]',
  '      --kind retention-change --date D [--sooner R]',
  '      --kind company-takeover --company N --date D      (asks for its postal address)',
  '      --kind pilot-ending --date D [--sooner R]',
  "      --kind restore --date D --since D                 (the day of the restore, the copy's day)",
  '      --kind breach --date D                            (asks what happened, what we are doing)',
  `      D is a date such as 2026-12-20. R is ${soonerReasons.join(', ')}.`,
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
  'document-change': ['document', 'date', 'sooner'],
  'name-change': ['new-name', 'date', 'sooner'],
  'email-service-change': ['date', 'sooner'],
  'retention-change': ['date', 'sooner'],
  'company-takeover': ['company', 'date'],
  'pilot-ending': ['date', 'sooner'],
  restore: ['date', 'since'],
  breach: ['date'],
};

const required: Record<NoticeKind, readonly string[]> = {
  'document-change': ['document', 'date'],
  'name-change': ['new-name', 'date'],
  'email-service-change': ['date'],
  'retention-change': ['date'],
  'company-takeover': ['company', 'date'],
  'pilot-ending': ['date'],
  restore: ['date', 'since'],
  breach: ['date'],
};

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

async function requestFrom(
  rest: readonly string[],
  { ask, clock }: Pick<NotifyDependencies, 'ask' | 'clock'>,
): Promise<{
  request: NoticeRequest;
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
    throw new NotifyUsageError(
      `--kind ${noticeKind} does not take ${stray.map((name) => `--${name}`).join(', ')}. Nothing was sent.`,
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
    if (typeof value !== 'string' || !(soonerReasons as readonly string[]).includes(value)) {
      throw new NotifyUsageError(`--sooner must be one of: ${soonerReasons.join(', ')}.`);
    }
    return value as SoonerReason;
  })();
  const date = dateOf('date');
  /** A notice is sent at least `days` before what it announces, unless it had to come sooner. */
  const noticeGiven = (days: number, why: string) => {
    const earliest = sooner === null ? daysAfter(today, days) : today;
    if (date < earliest) {
      throw new NotifyUsageError(
        sooner === null
          ? `--date must be ${earliest} or later: ${why} at least ${String(days)} days before. If it had to come sooner, say why with --sooner. Nothing was sent.`
          : `--date must be today or later. Nothing was sent.`,
      );
    }
  };

  let request: NoticeRequest;
  switch (noticeKind) {
    case 'document-change': {
      const document = values.document;
      if (
        typeof document !== 'string' ||
        !(noticeDocuments as readonly string[]).includes(document)
      ) {
        throw new NotifyUsageError(`--document must be one of: ${noticeDocuments.join(', ')}.`);
      }
      noticeGiven(statedNumbers.changeNoticeDays, 'members are told of a change');
      request = {
        kind: noticeKind,
        document: document as 'terms' | 'privacy-notice',
        date,
        sooner,
      };
      break;
    }
    case 'email-service-change':
    case 'retention-change':
      noticeGiven(
        statedNumbers.changeNoticeDays,
        'members are told of a change to the privacy notice',
      );
      request = { kind: noticeKind, date, sooner };
      break;
    case 'pilot-ending':
      noticeGiven(statedNumbers.pilotEndNoticeDays, 'members are told of the end of the pilot');
      request = { kind: noticeKind, date, sooner };
      break;
    case 'name-change':
      // A rename is an ordinary change (decided by the founder on
      // 2026-12-01): as long a notice as any other change.
      noticeGiven(statedNumbers.changeNoticeDays, 'members are told of a change of name');
      request = {
        kind: noticeKind,
        date,
        newName: nameOf(String(values['new-name']), '--new-name'),
        sooner,
      };
      break;
    case 'company-takeover': {
      noticeGiven(statedNumbers.handoverNoticeDays, 'members are told of a company taking over');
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
  }
  return {
    request,
    dryRun: values['dry-run'] === true,
    confirmed: values.confirmed === true,
    includeUncertain: values['include-uncertain'] === true,
    newWording: values['new-wording'] === true,
  };
}

/**
 * Runs `members:notify`. Returns the exit code: 1 when any member was not
 * reached; for a dry run, `REWORDED_EXIT_CODE` when a real run would need
 * the second confirmation.
 */
export async function notifyMembers(
  rest: readonly string[],
  dependencies: NotifyDependencies,
): Promise<number> {
  const { db, clock, ask, print, notices } = dependencies;
  if (notices === null) {
    throw new NotifyUsageError('members:notify was not given its settings. Nothing was sent.');
  }
  const { request, dryRun, confirmed, includeUncertain, newWording } = await requestFrom(
    rest,
    dependencies,
  );
  const needed = documentAddressNeeded(request);
  if (needed !== null && notices.context.documentAddresses === null) {
    throw new NotifyUsageError(
      'This notice points to a document, and the service has no document addresses (DOCUMENT_TERMS_URL, DOCUMENT_PRIVACY_NOTICE_URL). Nothing was sent.',
    );
  }
  const message = renderNotice(request, notices.context);
  const notice = noticeName(request, message);
  const standing = await noticeStanding(db, notice, clock());
  const toSend = standing.toSend + (includeUncertain ? standing.uncertain : 0);

  print(`Notice: ${notice}`);
  if (standing.startedAt === null) {
    print(`A new notice. It goes to every member: ${String(toSend)}, suspended ones included.`);
  } else {
    print(
      `This notice was first run at ${standing.startedAt.toISOString()}. Sent: ${String(standing.sent)}. Not yet reached: ${String(standing.toSend)}. Not known whether it arrived: ${String(standing.uncertain)}.`,
    );
    print(
      `This run sends only to ${String(toSend)} member${toSend === 1 ? '' : 's'}${includeUncertain ? ', those whose earlier attempt had no answer included' : ''}.`,
    );
  }
  // The same thing announced before in other words. Only a notice not yet
  // run is asked about: once its new words have been confirmed and run, a
  // run again reaches only those it has not.
  const earlier =
    standing.startedAt === null
      ? await earlierWordings(db, notice, noticeFamily(request))
      : { notices: 0, reached: 0, uncertain: 0 };
  const reworded = earlier.notices > 0;
  if (reworded) {
    print(
      `WARNING: a notice of this kind for the same date was already run in other words. It reached ${String(earlier.reached)} member${earlier.reached === 1 ? '' : 's'}; for ${String(earlier.uncertain)} it is not known whether it arrived.`,
    );
    print(
      `Its words differ from these: a message, a setting or a typed sentence changed since. This one is a new notice and goes to every member again, those included. To finish the earlier one instead, run it with exactly what it was run with. To send this one, type ${AGAIN_WORD} after ${SEND_WORD}, or, where nobody can be asked, add --new-wording.`,
    );
  }
  const overAllowance = standing.attemptedToday + toSend > notices.dailyAllowance;

  if (dryRun) {
    print('Dry run: nothing is sent. Each member would receive this email, to them alone:');
    print('');
    print(`Subject: ${message.subject}`);
    print('');
    for (const line of message.text.split('\n')) print(line);
    print('');
    if (overAllowance) {
      print(
        `A real run would be refused today: ${String(standing.attemptedToday)} notice emails were sent in the last 24 hours, and the allowance is ${String(notices.dailyAllowance)} a day.`,
      );
    }
    return reworded ? REWORDED_EXIT_CODE : 0;
  }

  if (toSend === 0) {
    print('Nothing to send: every member this notice is for has been sent it.');
    if (standing.uncertain > 0) {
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
  if (!confirmed) {
    if (!dependencies.interactive) {
      throw new NotifyUsageError(
        'Nothing was sent. Nobody is at a terminal to be asked: run it with --dry-run to see the email, then again with --confirmed.',
      );
    }
    print('Each member will receive this email, to them alone:');
    print('');
    print(`Subject: ${message.subject}`);
    print('');
    for (const line of message.text.split('\n')) print(line);
    print('');
    const answer = await ask(
      `Type ${SEND_WORD} in capital letters to send it to ${String(toSend)} member${toSend === 1 ? '' : 's'}, or anything else to stop: `,
    );
    if (answer?.trim() !== SEND_WORD) throw new NotifyUsageError('Stopped. Nothing was sent.');
    if (againNeeded) {
      const again = await ask(
        `Type ${AGAIN_WORD} in capital letters to send it to every member again, those the earlier wording reached included, or anything else to stop: `,
      );
      if (again?.trim() !== AGAIN_WORD) throw new NotifyUsageError('Stopped. Nothing was sent.');
    }
  }

  print(`Sending to ${String(toSend)} member${toSend === 1 ? '' : 's'}, one email each.`);
  const result = await sendNotice({
    db,
    sender: notices.sender,
    clock,
    notice,
    message,
    includeUncertain,
    ...(notices.sendTimeoutMs === undefined ? {} : { sendTimeoutMs: notices.sendTimeoutMs }),
  });
  print(
    `Sent: ${String(result.sent)}. Not sent: ${String(result.failed)}. No answer, so not known: ${String(result.uncertain)}.`,
  );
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
    firstRun: standing.startedAt === null,
    includeUncertain,
    newWording: reworded,
    recipients: toSend,
    sent: result.sent,
    failed: result.failed,
    uncertain: result.uncertain,
  });
  if (result.failed + result.uncertain > 0) {
    print(
      'Not every member was reached. Run the same command again, with the same values and words, to send only to those not reached.',
    );
    return 1;
  }
  return 0;
}
