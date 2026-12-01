import { createHash } from 'node:crypto';

import { catalogues, createTranslator } from '@app/i18n';
import type { NoticeMessageKey } from '@app/i18n/notices';
import { noticesEn } from '@app/i18n/notices';

/**
 * The notices `members:notify` sends to every member, one for each thing
 * the terms and the privacy notice promise to tell members by email (task
 * 5.1 of `add-terms-and-privacy-notice`), and how each is worded.
 *
 * Every word comes from the catalogue (`@app/i18n/notices`). What varies is
 * a typed, checked value: a date, which document, why a change comes
 * sooner, a name held to the product name's rule, and, only for a breach
 * and a company's address, a short sentence held to tight rules
 * (`noticeTextProblem`).
 */

export const noticeKinds = [
  'document-change',
  'name-change',
  'email-service-change',
  'retention-change',
  'company-takeover',
  'pilot-ending',
  'restore',
  'breach',
] as const;
export type NoticeKind = (typeof noticeKinds)[number];

/** The two documents a change can be to, as the command names them. */
export const noticeDocuments = ['terms', 'privacy-notice'] as const;
export type NoticeDocument = (typeof noticeDocuments)[number];

/** Why a change takes effect sooner than members were promised, as the command names it. */
export const soonerReasons = ['safety', 'law', 'company-failed'] as const;
export type SoonerReason = (typeof soonerReasons)[number];

/** A calendar date, such as `2026-12-20`. */
export type NoticeDate = `${number}-${number}-${number}`;

/** One notice, as the operator asked for it, after every value was checked. */
export type NoticeRequest =
  | {
      readonly kind: 'document-change';
      readonly document: NoticeDocument;
      readonly date: NoticeDate;
      readonly sooner: SoonerReason | null;
    }
  | {
      readonly kind: 'name-change';
      readonly date: NoticeDate;
      readonly newName: string;
      readonly sooner: SoonerReason | null;
    }
  | {
      readonly kind: 'email-service-change' | 'retention-change';
      readonly date: NoticeDate;
      readonly sooner: SoonerReason | null;
    }
  | {
      readonly kind: 'company-takeover';
      readonly date: NoticeDate;
      readonly companyName: string;
      readonly companyAddress: string;
    }
  | {
      readonly kind: 'pilot-ending';
      readonly date: NoticeDate;
      readonly sooner: SoonerReason | null;
    }
  | { readonly kind: 'restore'; readonly date: NoticeDate; readonly since: NoticeDate }
  | {
      readonly kind: 'breach';
      readonly date: NoticeDate;
      readonly whatHappened: string;
      readonly whatWeAreDoing: string;
    };

/** What every notice is worded with besides the request: all of it from the configuration. */
export interface NoticeContext {
  /** The deployment's `PRODUCT_NAME`, or `null` for the catalogue's own name. */
  readonly productName: string | null;
  readonly contact: { readonly email: string; readonly replyDays: number };
  /** The addresses of the two documents' pages, or `null` when none are configured. */
  readonly documentAddresses: { readonly terms: string; readonly privacyNotice: string } | null;
}

/** The subject and the plain text of a notice: the same words for every member. */
export interface NoticeMessage {
  readonly subject: string;
  readonly text: string;
}

/** A date written out in full, as in India: "5 December 2026". */
export function formatNoticeDate(date: NoticeDate): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00.000Z`));
}

const soonerKey: Record<SoonerReason, NoticeMessageKey> = {
  safety: 'notice.sooner.safety',
  law: 'notice.sooner.law',
  'company-failed': 'notice.sooner.companyFailed',
};

/** Which notices need the address of a document's page, and of which. */
export function documentAddressNeeded(request: NoticeRequest): 'terms' | 'privacyNotice' | null {
  switch (request.kind) {
    case 'document-change':
      return request.document === 'terms' ? 'terms' : 'privacyNotice';
    case 'email-service-change':
    case 'retention-change':
    case 'company-takeover':
    case 'pilot-ending':
      return 'privacyNotice';
    default:
      return null;
  }
}

/**
 * The notice as every member receives it. Throws when it needs the address
 * of a document and none is configured: the caller checks that first
 * (`documentAddressNeeded`).
 */
export function renderNotice(request: NoticeRequest, context: NoticeContext): NoticeMessage {
  const { t } = createTranslator(
    'en',
    { en: { ...catalogues.en, ...noticesEn } },
    { productName: context.productName },
  );
  const needed = documentAddressNeeded(request);
  const address = needed === null ? '' : context.documentAddresses?.[needed];
  if (address === undefined) throw new Error('The notice needs a document address.');
  const date = formatNoticeDate(request.date);
  const sooner =
    'sooner' in request && request.sooner !== null ? [t(soonerKey[request.sooner])] : [];

  let subject: string;
  let body: string[];
  switch (request.kind) {
    case 'document-change': {
      const documentName = t(
        request.document === 'terms' ? 'notice.document.terms' : 'notice.document.privacyNotice',
      );
      subject = t('notice.documentChange.subject', { documentName });
      body = [
        t('notice.documentChange.what', { documentName, date }),
        ...sooner,
        t('notice.documentChange.read', { address }),
        t('notice.documentChange.disagree', { date }),
      ];
      break;
    }
    case 'name-change':
      subject = t('notice.nameChange.subject');
      body = [
        t('notice.nameChange.what', { date, newName: request.newName }),
        ...sooner,
        t('notice.nameChange.nothingElse'),
      ];
      break;
    case 'email-service-change':
      subject = t('notice.emailServiceChange.subject');
      body = [
        t('notice.emailServiceChange.what', { date }),
        ...sooner,
        t('notice.emailServiceChange.read', { address }),
      ];
      break;
    case 'retention-change':
      subject = t('notice.retentionChange.subject');
      body = [
        t('notice.retentionChange.what', { date }),
        ...sooner,
        t('notice.retentionChange.read', { address }),
      ];
      break;
    case 'company-takeover':
      subject = t('notice.companyTakeover.subject');
      body = [
        t('notice.companyTakeover.what', {
          date,
          companyName: request.companyName,
          companyAddress: request.companyAddress,
        }),
        t('notice.companyTakeover.read', { address }),
        t('notice.companyTakeover.disagree', { date }),
      ];
      break;
    case 'pilot-ending':
      subject = t('notice.pilotEnding.subject');
      body = [
        t('notice.pilotEnding.what', { date }),
        ...sooner,
        t('notice.pilotEnding.kept', { address }),
        t('notice.pilotEnding.sooner'),
      ];
      break;
    case 'restore':
      subject = t('notice.restore.subject');
      body = [
        t('notice.restore.what', { date, since: formatNoticeDate(request.since) }),
        t('notice.restore.ifYouDeleted'),
        t('notice.restore.otherwise'),
      ];
      break;
    case 'breach':
      subject = t('notice.breach.subject');
      body = [
        t('notice.breach.whatHappened.heading'),
        t('notice.breach.whatHappened', { date, whatHappened: request.whatHappened }),
        t('notice.breach.whatItMeans.heading'),
        t('notice.breach.whatItMeans'),
        t('notice.breach.whatWeAreDoing.heading'),
        t('notice.breach.whatWeAreDoing', { whatWeAreDoing: request.whatWeAreDoing }),
        t('notice.breach.whatYouCanDo.heading'),
        t('notice.breach.whatYouCanDo'),
      ];
      break;
  }

  const { contact } = context;
  return {
    subject,
    text: [
      t('notice.opening'),
      ...body,
      t('notice.why'),
      t('email.contact.address', { contactAddress: contact.email }),
      contact.replyDays === 1
        ? t('email.contact.replyTime.one')
        : t('email.contact.replyTime.many', { days: contact.replyDays }),
    ].join('\n\n'),
  };
}

/**
 * What a notice is about, whatever its words: its kind, its document where
 * it has one, and its date, as the start of its name. Two notices with the
 * same start announce the same thing; when their words differ, the second
 * would go to every member again, so `members:notify` asks before it sends
 * it (`earlierWordings`).
 */
export function noticeFamily(request: NoticeRequest): string {
  const document = request.kind === 'document-change' ? [request.document] : [];
  return [request.kind, ...document, request.date].join(' ');
}

/**
 * The name a notice is stored under for every member it is sent to: what
 * it is about (`noticeFamily`), the day of the copy for a restore, and the
 * first 16 hexadecimal digits of the SHA-256 of its words. The same request
 * worded the same way has the same name, so a run of it again sends only to
 * those it has not reached; anything that changes a word is another notice.
 * Nothing in it names a person, a company or the product.
 */
export function noticeName(request: NoticeRequest, message: NoticeMessage): string {
  const fingerprint = createHash('sha256')
    .update(`${message.subject}\n\n${message.text}`)
    .digest('hex')
    .slice(0, 16);
  const since = request.kind === 'restore' ? [request.since] : [];
  return [noticeFamily(request), ...since, fingerprint].join(' ');
}

/**
 * What the record of a run says about the request: what is not personal
 * and not a name. A new name, a company's name and address, and the
 * operator's sentences about a breach are left out: the record is read
 * where those need not be, and the email service keeps the words sent.
 */
export function recordedParameters(
  request: NoticeRequest,
): Readonly<Record<string, string | null>> {
  return {
    document: request.kind === 'document-change' ? request.document : null,
    date: request.date,
    since: request.kind === 'restore' ? request.since : null,
    sooner: 'sooner' in request ? request.sooner : null,
  };
}

// ── The rules for what the operator types ─────────────────────────────────

/** Characters a sentence typed for a notice may hold: no @, no slash, no angle brackets, no quotation marks. */
const SENTENCE = /^[A-Za-z0-9 .,;:'()-]+$/;
/** Characters of a company's postal address: as a sentence, with "/" and "#" for flat and plot numbers. */
const POSTAL_ADDRESS = /^[A-Za-z0-9 .,;:'()/#-]+$/;

/** The longest sentence a breach notice takes from the operator, in characters. */
export const NOTICE_SENTENCE_MAX = 400;
/** The shortest: a few words. */
export const NOTICE_SENTENCE_MIN = 20;
/** The longest postal address of a company. */
export const POSTAL_ADDRESS_MAX = 200;

/**
 * What is wrong with a sentence or an address the operator typed for a
 * notice, or `null` when nothing is. It reaches every member and the email
 * company, so it is held tight: one line of plain letters, digits and a few
 * marks, of a bounded length, ending with a full stop, with no address of
 * any kind (no @, no web address) and nothing that could be read as markup.
 * The problem never repeats what was typed.
 */
export function noticeTextProblem(text: string, kind: 'sentence' | 'postalAddress'): string | null {
  const max = kind === 'sentence' ? NOTICE_SENTENCE_MAX : POSTAL_ADDRESS_MAX;
  const min = kind === 'sentence' ? NOTICE_SENTENCE_MIN : 10;
  if (text.length < min || text.length > max) {
    return `It must be ${String(min)} to ${String(max)} characters long.`;
  }
  if (!(kind === 'sentence' ? SENTENCE : POSTAL_ADDRESS).test(text)) {
    return kind === 'sentence'
      ? "It may hold only letters A to Z, digits, spaces and . , ; : ' ( ) -: no @, no slash, no quotation marks."
      : "It may hold only letters A to Z, digits, spaces and . , ; : ' ( ) / # -: no @ and no quotation marks.";
  }
  if (/https?|www\.|\.(com|in|org|net|io)\b|\/\//i.test(text)) {
    return 'It must not hold a web address: a notice links only to the documents.';
  }
  if (/ {2}/.test(text) || text !== text.trim()) {
    return 'It must not begin or end with a space, or hold two spaces together.';
  }
  if (kind === 'sentence' && !text.endsWith('.')) return 'It must end with a full stop.';
  return null;
}
