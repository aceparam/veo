import { createHash } from 'node:crypto';

import { and, count, eq, gt, isNull, sql } from 'drizzle-orm';

import { member } from '../accounts/schema.ts';
import type { Clock } from '../clock/index.ts';
import type { Db, Executor } from '../database/index.ts';
import type { EmailSender } from '../sign-in/index.ts';
import { EMAIL_SEND_TIMEOUT_MS, EmailDeliveryError, withTimeout } from '../sign-in/index.ts';
import type { NoticeMessage } from './notices.ts';
import { memberNotice } from './schema.ts';

export type {
  NoticeContext,
  NoticeDate,
  NoticeDocument,
  NoticeKind,
  NoticeMessage,
  NoticeRequest,
  SoonerReason,
} from './notices.ts';
export {
  documentAddressNeeded,
  formatNoticeDate,
  NOTICE_SENTENCE_MAX,
  NOTICE_SENTENCE_MIN,
  noticeDocuments,
  noticeFamily,
  noticeKinds,
  noticeName,
  noticeTextProblem,
  POSTAL_ADDRESS_MAX,
  recordedParameters,
  renderNotice,
  soonerReasons,
} from './notices.ts';
export { memberNotice } from './schema.ts';

/**
 * How many emails a day the email company's plan allows, unless the setting
 * EMAIL_DAILY_ALLOWANCE says otherwise. Its free plan allows 100 a day; the
 * sign-in codes go out under the same allowance and are not counted here,
 * so with at most ten members a notice to all of them leaves room for them.
 */
export const DEFAULT_EMAIL_DAILY_ALLOWANCE = 100;

const DAY_MS = 24 * 60 * 60 * 1000;

/** How far one notice has got, before a run of it. */
export interface NoticeStanding {
  /** `null` while the notice has never been run; otherwise when it first was. */
  readonly startedAt: Date | null;
  /** Members it was sent to, and the delivery service accepted it. */
  readonly sent: number;
  /** Members it has not reached: never tried, or refused. A run sends to these. */
  readonly toSend: number;
  /**
   * Members to whom it was handed over without an answer: the delivery
   * service may or may not have accepted it. A run does not send to these
   * again unless told to (`includeUncertain`).
   */
  readonly uncertain: number;
  /** Notice emails handed over in the last 24 hours, of every notice. */
  readonly attemptedToday: number;
}

/**
 * How far a notice has got. For a notice never run, every member is still
 * to be sent it, suspended or not: a notice goes to every account.
 */
export async function noticeStanding(
  db: Executor,
  notice: string,
  now: Date,
): Promise<NoticeStanding> {
  const rows = await db
    .select({
      startedAt: sql<Date | null>`min(${memberNotice.startedAt})`.mapWith((value: unknown) =>
        value === null ? null : new Date(value as string),
      ),
      sent: sql<number>`count(*) filter (where ${memberNotice.sentAt} is not null)`.mapWith(Number),
      toSend:
        sql<number>`count(*) filter (where ${memberNotice.sentAt} is null and ${memberNotice.attemptedAt} is null)`.mapWith(
          Number,
        ),
      uncertain:
        sql<number>`count(*) filter (where ${memberNotice.sentAt} is null and ${memberNotice.attemptedAt} is not null)`.mapWith(
          Number,
        ),
    })
    .from(memberNotice)
    .where(eq(memberNotice.notice, notice));
  const [today] = await db
    .select({ attempted: count() })
    .from(memberNotice)
    .where(gt(memberNotice.attemptedAt, new Date(now.getTime() - DAY_MS)));
  const standing = rows[0];
  const attemptedToday = today?.attempted ?? 0;
  if (!standing || standing.startedAt === null) {
    const [members] = await db.select({ members: count() }).from(member);
    return {
      startedAt: null,
      sent: 0,
      toSend: members?.members ?? 0,
      uncertain: 0,
      attemptedToday,
    };
  }
  return { ...standing, attemptedToday };
}

/** Notices about the same thing as another, run before in other words. */
export interface EarlierWordings {
  /** How many such notices there are: 0 when there are none. */
  readonly notices: number;
  /** Members at least one of them was sent to, and the delivery service accepted it. */
  readonly reached: number;
  /** Members none of them was accepted for, and at least one may have arrived. */
  readonly uncertain: number;
}

/**
 * The notices of the same family (`noticeFamily`: kind, document, date) as
 * `notice`, under any other name: the same thing announced in other words,
 * because a catalogue string, a setting or a typed sentence changed between
 * runs. A run of `notice` would go to every member again, those these
 * reached included. Counts only.
 */
export async function earlierWordings(
  db: Executor,
  notice: string,
  family: string,
): Promise<EarlierWordings> {
  const result = await db.execute<{ notices: string; reached: string; uncertain: string }>(sql`
    select
      (select count(distinct ${memberNotice.notice}) from ${memberNotice}
        where starts_with(${memberNotice.notice}, ${`${family} `}) and ${memberNotice.notice} <> ${notice}) as notices,
      count(*) filter (where reached) as reached,
      count(*) filter (where not reached and maybe) as uncertain
    from (
      select
        bool_or(${memberNotice.sentAt} is not null) as reached,
        bool_or(${memberNotice.sentAt} is null and ${memberNotice.attemptedAt} is not null) as maybe
      from ${memberNotice}
      where starts_with(${memberNotice.notice}, ${`${family} `}) and ${memberNotice.notice} <> ${notice}
      group by ${memberNotice.memberId}
    ) as earlier
  `);
  const [row] = result.rows;
  return {
    notices: Number(row?.notices ?? 0),
    reached: Number(row?.reached ?? 0),
    uncertain: Number(row?.uncertain ?? 0),
  };
}

/** What one run of a notice did, by count only. */
export interface NoticeRunResult {
  /** Accepted by the delivery service in this run. */
  readonly sent: number;
  /** Refused by it, or not tried because it accepted no more for now: sent by the next run. */
  readonly failed: number;
  /** Handed over with no answer: it may have arrived. Not sent again unless asked. */
  readonly uncertain: number;
}

export interface SendNoticeOptions {
  readonly db: Db;
  readonly sender: EmailSender;
  readonly clock: Clock;
  readonly notice: string;
  readonly message: NoticeMessage;
  /** Also send to members whose earlier attempt had no answer. */
  readonly includeUncertain?: boolean;
  /** Replaces `EMAIL_SEND_TIMEOUT_MS`. For tests. */
  readonly sendTimeoutMs?: number;
}

/**
 * The key the delivery service is given with one member's email of one
 * notice, so that it accepts that email once even when it is handed over
 * again. A hash of the notice's name and the account's identifier: it
 * names nobody.
 */
function idempotencyKeyFor(notice: string, memberId: string): string {
  return createHash('sha256').update(`${notice}\n${memberId}`).digest('hex');
}

/**
 * Whether a failed send certainly did not hand the email over: the delivery
 * service answered with a 4xx other than 409 (`refused`), or with 429
 * (`quota_exhausted`). A 409 is its answer to an idempotency key it is still
 * working on or has seen, and a 5xx a failure on its side, possibly after it
 * took the email: after either, as after no answer at all, it is not known.
 */
function notTaken(error: unknown): error is EmailDeliveryError {
  return (
    error instanceof EmailDeliveryError &&
    (error.answered === 'client_error' || error.answered === 'rate_limited')
  );
}

/**
 * Sends one notice to every member it has not reached, each in an email of
 * their own, and records for each whether it was accepted.
 *
 * - The first run of a notice writes a row for every member there is then,
 *   suspended or not. A later run of the same notice adds nobody: it sends
 *   only to the members of the first run it has not reached.
 * - Before an email is handed over, its row is marked as attempted, and
 *   only if no other run has done so; it is marked sent once accepted. So a
 *   member is never sent the same notice twice by this command, even when
 *   two runs overlap.
 * - An email the delivery service refused with a 4xx is marked as not
 *   attempted again, so the next run sends it. When the service says it
 *   accepts no more for now (429), the run stops, and the rest wait for the
 *   next run.
 * - An email that got no answer in time, whose connection failed, or that
 *   was answered with a 409 or a 5xx, may have arrived. It is not sent again unless `includeUncertain` is given,
 *   and then with the same idempotency key, which the delivery service
 *   honours for a day.
 *
 * Nothing about a member is returned, logged or thrown: only counts.
 */
export async function sendNotice(options: SendNoticeOptions): Promise<NoticeRunResult> {
  const { db, sender, clock, notice, message } = options;
  const startedAt = clock();
  await db.transaction(async (tx) => {
    // Taken by every run of a notice, so two first runs cannot both write.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${notice}))`);
    const [existing] = await tx
      .select({ rows: count() })
      .from(memberNotice)
      .where(eq(memberNotice.notice, notice));
    if ((existing?.rows ?? 0) === 0) {
      await tx.insert(memberNotice).select(
        tx
          .select({
            notice: sql<string>`${notice}`.as('notice'),
            memberId: member.id,
            startedAt: sql<Date>`${startedAt.toISOString()}::timestamptz`.as('started_at'),
            attemptedAt: sql<Date | null>`null::timestamptz`.as('attempted_at'),
            sentAt: sql<Date | null>`null::timestamptz`.as('sent_at'),
          })
          .from(member),
      );
    }
  });

  const due = await db
    .select({ memberId: memberNotice.memberId, email: member.email })
    .from(memberNotice)
    .innerJoin(member, eq(member.id, memberNotice.memberId))
    .where(
      and(
        eq(memberNotice.notice, notice),
        isNull(memberNotice.sentAt),
        options.includeUncertain === true ? undefined : isNull(memberNotice.attemptedAt),
      ),
    );

  let sent = 0;
  let failed = 0;
  let uncertain = 0;
  let stopped = false;
  for (const { memberId, email } of due) {
    if (stopped) {
      failed += 1;
      continue;
    }
    const mine = and(
      eq(memberNotice.notice, notice),
      eq(memberNotice.memberId, memberId),
      isNull(memberNotice.sentAt),
    );
    const claimed = await db
      .update(memberNotice)
      .set({ attemptedAt: clock() })
      .where(
        and(mine, options.includeUncertain === true ? undefined : isNull(memberNotice.attemptedAt)),
      )
      .returning({ memberId: memberNotice.memberId });
    // Another run took it in the meantime.
    if (claimed.length === 0) continue;

    try {
      await withTimeout(
        (signal) =>
          sender.send(
            {
              to: email,
              subject: message.subject,
              text: message.text,
              idempotencyKey: idempotencyKeyFor(notice, memberId),
            },
            signal,
          ),
        options.sendTimeoutMs ?? EMAIL_SEND_TIMEOUT_MS,
      );
      await db.update(memberNotice).set({ sentAt: clock() }).where(mine);
      sent += 1;
    } catch (error) {
      if (notTaken(error)) {
        // Not accepted: the next run sends it.
        await db.update(memberNotice).set({ attemptedAt: null }).where(mine);
        failed += 1;
        if (error.kind === 'quota_exhausted') stopped = true;
      } else {
        // No answer, no connection, a 409 or a 5xx: it may have arrived.
        uncertain += 1;
      }
    }
  }
  return { sent, failed, uncertain };
}
