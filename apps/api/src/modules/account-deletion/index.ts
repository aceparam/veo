import { deleteAccountRequestSchema, routes } from '@app/contract';

import { deleteAccountEventsOf, recordAccountEvent } from '../account-events/index.ts';
import { closeAccount, lockMemberById } from '../accounts/index.ts';
import type { BackgroundTasks } from '../background/index.ts';
import type { Clock } from '../clock/index.ts';
import type { Db } from '../database/index.ts';
import { parseInput, readJsonBody, sendError, sendTooManyRequests } from '../errors/index.ts';
import type { Logger } from '../logging/index.ts';
import type { LimitSizes, RateLimiter } from '../rate-limits/index.ts';
import { clearSessionCookie } from '../sessions/index.ts';
import type { EmailContact, EmailSender } from '../sign-in/index.ts';
import {
  consumeCode,
  deleteAccountEmail,
  deliverCode,
  discardCodesFor,
  freshCode,
  tryCode,
} from '../sign-in/index.ts';
import type { SignedInHandler } from '../signed-in/index.ts';

export interface DeletionCodeOptions {
  readonly db: Db;
  readonly clock: Clock;
  readonly limiter: RateLimiter;
  readonly background: BackgroundTasks;
  readonly emailSender: EmailSender;
  /** The server secret that the stored form of a code is keyed with. */
  readonly key: string;
  readonly contact: EmailContact;
  /** Deletes what has been kept as long as it may be, as every request for a code does. */
  readonly purge: (now: Date) => Promise<unknown>;
  /** Replaces the time allowed for sending an email. For tests. */
  readonly sendTimeoutMs?: number;
}

/**
 * `POST /v1/account/deletion-codes`: sends the signed-in member a fresh code
 * to confirm deleting their account, in an email worded for deletion.
 *
 * The code is issued for that purpose and for the member's own address. A
 * code issued for signing in is a different code and is refused when
 * deleting. Requests are counted on their own, per network origin and per
 * address, so a member who has used up their sign-in codes can still delete
 * their account.
 */
export function createDeletionCodeHandler(options: DeletionCodeOptions): SignedInHandler {
  return async (c, signedIn) => {
    const { email } = signedIn.member;

    const fromOrigin = await options.limiter.countRequest('request_deletion_code', c.req.raw);
    if (!fromOrigin.allowed) return sendTooManyRequests(c, fromOrigin.retryAfterSeconds);
    const forAddress = await options.limiter.countCode('delete_account', email);
    if (!forAddress.allowed) return sendTooManyRequests(c, forAddress.retryAfterSeconds);

    const now = options.clock();
    await options.purge(now);
    const fresh = freshCode(options.key, email);

    options.background.run({
      name: 'send_deletion_code',
      requestId: c.get('requestId'),
      work: () =>
        deliverCode(
          options,
          { email, purpose: 'delete_account', codeHmac: fresh.hmac.delete_account, now },
          deleteAccountEmail(email, fresh.code, options.contact),
        ),
    });

    return c.json({}, routes.requestAccountDeletionCode.success.status);
  };
}

export interface DeleteAccountOptions {
  readonly db: Db;
  readonly clock: Clock;
  readonly limits: Pick<LimitSizes, 'wrongAttemptsPerCode'>;
  readonly logger: Logger;
  /** The server secret that the stored form of a code is keyed with. */
  readonly key: string;
}

/**
 * `DELETE /v1/account`: deletes the signed-in member's account, given the
 * code from the deletion email.
 *
 * The code is tried like any other: counted first, at most five times, and
 * accepted only if it was issued to this member's address for deleting an
 * account. Then, in one transaction: the code is used up, the closed-account
 * record is written, the member is deleted and with it every session and
 * agreement, any other code waiting for the address is removed, the events
 * recorded for the account so far are deleted, and the deletion is recorded.
 * That record is then the only event left for the account's identifier, and
 * the closed-account record does not hold the identifier. The invitation
 * the member used stays used and is no longer linked to anyone.
 *
 * With a code that is not accepted, nothing is deleted.
 */
export function createDeleteAccountHandler(options: DeleteAccountOptions): SignedInHandler {
  const { db } = options;

  return async (c, signedIn) => {
    const input = parseInput(deleteAccountRequestSchema, await readJsonBody(c));
    const { id: memberId, email } = signedIn.member;
    const now = options.clock();

    const refuse = () => {
      options.logger.info('verification_failed', {
        requestId: c.get('requestId'),
        code: 'code_not_accepted',
      });
      return sendError(c, 'code_not_accepted', 'The code was not accepted.');
    };

    const matched = await tryCode(db, {
      email,
      purposes: ['delete_account'],
      code: input.code,
      key: options.key,
      maxAttempts: options.limits.wrongAttemptsPerCode,
      now,
    });
    if (!matched) return refuse();

    const deleted = await db.transaction(async (tx) => {
      // The member's row first, as everywhere: signing in and the operator
      // commands take the same lock, in the same order, so none of them can
      // be left waiting on this deletion while it waits on them.
      if (!(await lockMemberById(tx, memberId))) return false;
      // Gone already when another request used it at the same moment.
      if (!(await consumeCode(tx, matched))) return false;
      if (!(await closeAccount(tx, memberId, now))) return false;
      await discardCodesFor(tx, email);
      // The account's history goes with it. Only the deletion stays on record.
      await deleteAccountEventsOf(tx, memberId);
      await recordAccountEvent(tx, { memberId, kind: 'account_deleted', at: now });
      return true;
    });
    if (!deleted) return refuse();

    if (signedIn.channel === 'cookie') clearSessionCookie(c);
    return c.json({});
  };
}
