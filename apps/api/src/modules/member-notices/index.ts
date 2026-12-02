import { createHash } from 'node:crypto';

import { and, count, eq, gt, isNull, sql } from 'drizzle-orm';

import { closedAccount, member } from '../accounts/schema.ts';
import type { Clock } from '../clock/index.ts';
import type { Db, Executor } from '../database/index.ts';
import type { EmailSender } from '../sign-in/index.ts';
import { EMAIL_SEND_TIMEOUT_MS, EmailDeliveryError, withTimeout } from '../sign-in/index.ts';
import type { NoticeMessage } from './notices.ts';
import { formerMemberNotice, memberNotice } from './schema.ts';

export type {
  NoticeAudience,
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
  reachesFormerMembers,
  recordedParameters,
  renderNotice,
  soonerReasons,
  soonerReasonsOf,
} from './notices.ts';
export { formerMemberNotice, memberNotice } from './schema.ts';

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
  /** Recipients it was sent to, and the delivery service accepted it. */
  readonly sent: number;
  /** Recipients it has not reached: never tried, or refused. A run sends to these. */
  readonly toSend: number;
  /**
   * Recipients to whom it was handed over without an answer: the delivery
   * service may or may not have accepted it. A run does not send to these
   * again unless told to (`includeUncertain`).
   */
  readonly uncertain: number;
  /** Notice emails handed over in the last 24 hours, of every notice, to members and former members. */
  readonly attemptedToday: number;
}

/**
 * Whom a notice is sent to: members, whose rows are in `member_notice`, or,
 * for a breach alone, former members, whose rows are in
 * `former_member_notice`.
 */
export type NoticeRecipients = 'members' | 'formerMembers';

/** The table of each kind of recipient, and the column that names the recipient. */
const tables = {
  members: { table: memberNotice, recipient: memberNotice.memberId },
  formerMembers: { table: formerMemberNotice, recipient: formerMemberNotice.closedAccountId },
} as const;

/**
 * The former members a breach notice goes to, at its first run: one
 * closed-account record for each address in a record still kept (not yet
 * past its `purge_after`), the latest where there are several, and none for
 * an address that has an account again, whose owner is sent the members'
 * email.
 */
function formerMembersNow(db: Executor, now: Date) {
  return db
    .selectDistinctOn([closedAccount.email], {
      id: closedAccount.id,
      email: closedAccount.email,
    })
    .from(closedAccount)
    .where(
      and(
        gt(closedAccount.purgeAfter, now),
        sql`not exists (select 1 from ${member} where ${member.email} = ${closedAccount.email})`,
      ),
    )
    .orderBy(closedAccount.email, sql`${closedAccount.deletedAt} desc`);
}

async function attemptedInTheLastDay(db: Executor, now: Date): Promise<number> {
  const since = new Date(now.getTime() - DAY_MS);
  const [members] = await db
    .select({ attempted: count() })
    .from(memberNotice)
    .where(gt(memberNotice.attemptedAt, since));
  const [former] = await db
    .select({ attempted: count() })
    .from(formerMemberNotice)
    .where(gt(formerMemberNotice.attemptedAt, since));
  return (members?.attempted ?? 0) + (former?.attempted ?? 0);
}

/**
 * How far a notice has got with one kind of recipient. For a notice never
 * run, every member is still to be sent it, suspended or not: a notice goes
 * to every account; and for a breach, every former member `formerMembersNow`
 * finds.
 */
export async function noticeStanding(
  db: Executor,
  notice: string,
  now: Date,
  recipients: NoticeRecipients = 'members',
): Promise<NoticeStanding> {
  const { table } = tables[recipients];
  const rows = await db
    .select({
      startedAt: sql<Date | null>`min(${table.startedAt})`.mapWith((value: unknown) =>
        value === null ? null : new Date(value as string),
      ),
      sent: sql<number>`count(*) filter (where ${table.sentAt} is not null)`.mapWith(Number),
      toSend:
        sql<number>`count(*) filter (where ${table.sentAt} is null and ${table.attemptedAt} is null)`.mapWith(
          Number,
        ),
      uncertain:
        sql<number>`count(*) filter (where ${table.sentAt} is null and ${table.attemptedAt} is not null)`.mapWith(
          Number,
        ),
    })
    .from(table)
    .where(eq(table.notice, notice));
  const standing = rows[0];
  const attemptedToday = await attemptedInTheLastDay(db, now);
  if (!standing || standing.startedAt === null) {
    const toSend =
      recipients === 'members'
        ? ((await db.select({ members: count() }).from(member))[0]?.members ?? 0)
        : (await formerMembersNow(db, now)).length;
    return { startedAt: null, sent: 0, toSend, uncertain: 0, attemptedToday };
  }
  return { ...standing, attemptedToday };
}

/**
 * The first day a notice about the same thing (`noticeFamily`: kind,
 * document, date) was run, in any words: `null` when none was. The notice
 * period a run is held to is counted from that day, not from the day of a
 * run that finishes it, so that a run again on a later day is not refused,
 * and never needs a reason to come sooner (the legal review of task 3.6).
 */
export async function familyStartedAt(db: Executor, family: string): Promise<Date | null> {
  const result = await db.execute<{ started: string | Date | null }>(sql`
    select min(started) as started from (
      select ${memberNotice.startedAt} as started from ${memberNotice}
        where starts_with(${memberNotice.notice}, ${`${family} `})
      union all
      select ${formerMemberNotice.startedAt} from ${formerMemberNotice}
        where starts_with(${formerMemberNotice.notice}, ${`${family} `})
    ) as runs
  `);
  const started = result.rows[0]?.started ?? null;
  return started === null ? null : new Date(started);
}

/** Notices about the same thing as another, run before in other words. */
export interface EarlierWordings {
  /** How many such notices there are: 0 when there are none. */
  readonly notices: number;
  /** Recipients at least one of them was sent to, and the delivery service accepted it. */
  readonly reached: number;
  /** Recipients none of them was accepted for, and at least one may have arrived. */
  readonly uncertain: number;
}

/**
 * The notices of the same family (`noticeFamily`: kind, document, date) as
 * `notice`, under any other name: the same thing announced in other words,
 * because a catalogue string, a setting or a typed sentence changed between
 * runs. A run of `notice` would go to every recipient again, those these
 * reached included. Counts only.
 */
export async function earlierWordings(
  db: Executor,
  notice: string,
  family: string,
  recipients: NoticeRecipients = 'members',
): Promise<EarlierWordings> {
  const { table, recipient } = tables[recipients];
  const result = await db.execute<{ notices: string; reached: string; uncertain: string }>(sql`
    select
      (select count(distinct ${table.notice}) from ${table}
        where starts_with(${table.notice}, ${`${family} `}) and ${table.notice} <> ${notice}) as notices,
      count(*) filter (where reached) as reached,
      count(*) filter (where not reached and maybe) as uncertain
    from (
      select
        bool_or(${table.sentAt} is not null) as reached,
        bool_or(${table.sentAt} is null and ${table.attemptedAt} is not null) as maybe
      from ${table}
      where starts_with(${table.notice}, ${`${family} `}) and ${table.notice} <> ${notice}
      group by ${recipient}
    ) as earlier
  `);
  const [row] = result.rows;
  return {
    notices: Number(row?.notices ?? 0),
    reached: Number(row?.reached ?? 0),
    uncertain: Number(row?.uncertain ?? 0),
  };
}

/** What one run of a notice did with one kind of recipient, by count only. */
export interface NoticeRunResult {
  /** Accepted by the delivery service in this run. */
  readonly sent: number;
  /** Refused by it, or not tried because it accepted no more for now: sent by the next run. */
  readonly failed: number;
  /** Handed over with no answer: it may have arrived. Not sent again unless asked. */
  readonly uncertain: number;
}

/** What one run of a notice did, members and former members apart. */
export interface NoticeRunResults {
  readonly members: NoticeRunResult;
  /** `null` for every notice but a breach. */
  readonly formerMembers: NoticeRunResult | null;
}

/** The former members' email of a breach notice, and its name. */
export interface FormerMemberNotice {
  readonly notice: string;
  readonly message: NoticeMessage;
}

export interface SendNoticeOptions {
  readonly db: Db;
  readonly sender: EmailSender;
  readonly clock: Clock;
  readonly notice: string;
  readonly message: NoticeMessage;
  /**
   * For a breach alone: the former members' email. Their recipients are
   * fixed at the notice's first run, with the members'.
   */
  readonly formerMembers?: FormerMemberNotice | null;
  /** Also send to recipients whose earlier attempt had no answer. */
  readonly includeUncertain?: boolean;
  /** Replaces `EMAIL_SEND_TIMEOUT_MS`. For tests. */
  readonly sendTimeoutMs?: number;
}

/**
 * The key the delivery service is given with one recipient's email of one
 * notice, so that it accepts that email once even when it is handed over
 * again. A hash of the notice's name, the kind of recipient and the
 * identifier of the account or the closed-account record: it names nobody.
 */
function idempotencyKeyFor(
  notice: string,
  recipients: NoticeRecipients,
  recipientId: string,
): string {
  const input =
    recipients === 'members' ? `${notice}\n${recipientId}` : `${notice}\nformer\n${recipientId}`;
  return createHash('sha256').update(input).digest('hex');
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
 * their own, and records for each whether it was accepted; and, for a
 * breach, the same to every former member, in the former members' words.
 *
 * - The first run of a notice writes a row for every member there is then,
 *   suspended or not, and, for a breach, for every former member
 *   `formerMembersNow` finds then. A later run of the same notice adds
 *   nobody: it sends only to the recipients of the first run it has not
 *   reached. So a member who got the notice and deleted their account
 *   afterwards is not sent it again as a former member.
 * - Before an email is handed over, its row is marked as attempted, and
 *   only if no other run has done so; it is marked sent once accepted. So a
 *   recipient is never sent the same notice twice by this command, even
 *   when two runs overlap.
 * - An email the delivery service refused with a 4xx is marked as not
 *   attempted again, so the next run sends it. When the service says it
 *   accepts no more for now (429), the run stops, and the rest wait for the
 *   next run.
 * - An email that got no answer in time, whose connection failed, or that
 *   was answered with a 409 or a 5xx, may have arrived. It is not sent again unless `includeUncertain` is given,
 *   and then with the same idempotency key, which the delivery service
 *   honours for a day.
 *
 * Nothing about a recipient is returned, logged or thrown: only counts.
 */
export async function sendNotice(options: SendNoticeOptions): Promise<NoticeRunResults> {
  const { db, sender, clock, notice, message } = options;
  const former = options.formerMembers ?? null;
  const startedAt = clock();
  await db.transaction(async (tx) => {
    // Taken by every run of a notice, so two first runs cannot both write.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${notice}))`);
    // A notice has been run once rows of it exist for members or for former
    // members: once every member it was sent to has deleted their account,
    // only the latter are left.
    const [existing] = await tx
      .select({ rows: count() })
      .from(memberNotice)
      .where(eq(memberNotice.notice, notice));
    const [existingFormer] =
      former === null
        ? [{ rows: 0 }]
        : await tx
            .select({ rows: count() })
            .from(formerMemberNotice)
            .where(eq(formerMemberNotice.notice, former.notice));
    if ((existing?.rows ?? 0) + (existingFormer?.rows ?? 0) > 0) return;
    const at = sql<Date>`${startedAt.toISOString()}::timestamptz`.as('started_at');
    await tx.insert(memberNotice).select(
      tx
        .select({
          notice: sql<string>`${notice}`.as('notice'),
          memberId: member.id,
          startedAt: at,
          attemptedAt: sql<Date | null>`null::timestamptz`.as('attempted_at'),
          sentAt: sql<Date | null>`null::timestamptz`.as('sent_at'),
        })
        .from(member),
    );
    if (former === null) return;
    const recipients = await formerMembersNow(tx, startedAt);
    if (recipients.length === 0) return;
    await tx
      .insert(formerMemberNotice)
      .values(
        recipients.map(({ id }) => ({
          notice: former.notice,
          closedAccountId: id,
          startedAt,
          attemptedAt: null,
          sentAt: null,
        })),
      )
      .onConflictDoNothing();
  });

  const shared = {
    db,
    sender,
    clock,
    includeUncertain: options.includeUncertain === true,
    timeoutMs: options.sendTimeoutMs ?? EMAIL_SEND_TIMEOUT_MS,
  };
  const members = await deliver({ ...shared, recipients: 'members', notice, message });
  // When the delivery service accepts no more for now, the former members
  // wait for the next run too.
  const formerMembers =
    former === null
      ? null
      : await deliver({
          ...shared,
          recipients: 'formerMembers',
          notice: former.notice,
          message: former.message,
          stopped: members.stopped,
        });
  return {
    members: { sent: members.sent, failed: members.failed, uncertain: members.uncertain },
    formerMembers:
      formerMembers === null
        ? null
        : {
            sent: formerMembers.sent,
            failed: formerMembers.failed,
            uncertain: formerMembers.uncertain,
          },
  };
}

interface DeliverOptions {
  readonly db: Db;
  readonly sender: EmailSender;
  readonly clock: Clock;
  readonly recipients: NoticeRecipients;
  readonly notice: string;
  readonly message: NoticeMessage;
  readonly includeUncertain: boolean;
  readonly timeoutMs: number;
  /** The delivery service already said it accepts no more for now. */
  readonly stopped?: boolean;
}

/** Sends one notice's email to every recipient of one kind it has not reached. */
async function deliver(
  options: DeliverOptions,
): Promise<NoticeRunResult & { readonly stopped: boolean }> {
  const { db, sender, clock, notice, message, includeUncertain } = options;
  const { table, recipient } = tables[options.recipients];
  const pending = and(
    eq(table.notice, notice),
    isNull(table.sentAt),
    includeUncertain ? undefined : isNull(table.attemptedAt),
  );
  const due =
    options.recipients === 'members'
      ? await db
          .select({ id: memberNotice.memberId, email: member.email })
          .from(memberNotice)
          .innerJoin(member, eq(member.id, memberNotice.memberId))
          .where(pending)
      : await db
          .select({ id: formerMemberNotice.closedAccountId, email: closedAccount.email })
          .from(formerMemberNotice)
          .innerJoin(closedAccount, eq(closedAccount.id, formerMemberNotice.closedAccountId))
          .where(pending);

  let sent = 0;
  let failed = 0;
  let uncertain = 0;
  let stopped = options.stopped === true;
  for (const { id, email } of due) {
    if (stopped) {
      failed += 1;
      continue;
    }
    const mine = and(eq(table.notice, notice), eq(recipient, id), isNull(table.sentAt));
    const claimed = await db
      .update(table)
      .set({ attemptedAt: clock() })
      .where(and(mine, includeUncertain ? undefined : isNull(table.attemptedAt)))
      .returning({ notice: table.notice });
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
              idempotencyKey: idempotencyKeyFor(notice, options.recipients, id),
            },
            signal,
          ),
        options.timeoutMs,
      );
      await db.update(table).set({ sentAt: clock() }).where(mine);
      sent += 1;
    } catch (error) {
      if (notTaken(error)) {
        // Not accepted: the next run sends it.
        await db.update(table).set({ attemptedAt: null }).where(mine);
        failed += 1;
        if (error.kind === 'quota_exhausted') stopped = true;
      } else {
        // No answer, no connection, a 409 or a 5xx: it may have arrived.
        uncertain += 1;
      }
    }
  }
  return { sent, failed, uncertain, stopped };
}
