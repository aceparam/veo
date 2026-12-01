import type { AcceptedAgreements, Documents } from '@app/contract';
import { routes, signInCodeRequestSchema } from '@app/contract';

import { findMemberByEmail } from '../accounts/index.ts';
import type { BackgroundTasks } from '../background/index.ts';
import type { Clock } from '../clock/index.ts';
import type { Db } from '../database/index.ts';
import {
  InvalidRequestError,
  parseInput,
  readJsonBody,
  sendTooManyRequests,
} from '../errors/index.ts';
import { findUsableInvitation } from '../invitations/index.ts';
import type { RateLimiter } from '../rate-limits/index.ts';
import type { AppContext } from '../request-context/index.ts';
import { deliverCode, freshCode, refuseUnstorableAddress } from './deliver.ts';
import type { EmailContact, EmailSender, EmailWording } from './email.ts';

export interface RequestCodeOptions {
  readonly db: Db;
  readonly clock: Clock;
  readonly limiter: RateLimiter;
  readonly background: BackgroundTasks;
  readonly emailSender: EmailSender;
  /** The server secret that the stored form of a code is keyed with. */
  readonly key: string;
  /** What is shown at sign-up, at its current versions, or `null` when sign-up is unavailable. */
  readonly documents: Documents | null;
  readonly contact: EmailContact;
  /** The emails, worded under the name the service runs as. */
  readonly emails: EmailWording;
  /**
   * Deletes what has been kept as long as it may be. Every request for a
   * code does this first, on top of the schedule the service runs, so that
   * the periods hold whatever becomes of the schedule.
   */
  readonly purge: (now: Date) => Promise<unknown>;
  /** Replaces the time allowed for sending an email. For tests. */
  readonly sendTimeoutMs?: number;
}

/**
 * Refuses a sign-up whose agreements are not for what the service is showing
 * now. This is decided from the request and the configuration alone, before
 * anything is looked up, so it says nothing about the address or the
 * invitation.
 */
function refuseOutdatedAgreements(agreements: AcceptedAgreements, documents: Documents | null) {
  const current: AcceptedAgreements | null = documents && {
    age18OrOver: documents.ageDeclaration.version,
    emailUse: documents.privacyNotice.version,
    terms: documents.terms.version,
  };
  const outdated = (['age18OrOver', 'emailUse', 'terms'] as const).filter(
    (kind) => current === null || agreements[kind] !== current[kind],
  );
  if (outdated.length > 0) {
    throw new InvalidRequestError(
      outdated.map((kind) => ({
        field: `signUp.agreements.${kind}`,
        message: 'Not the version that is current.',
      })),
    );
  }
}

/**
 * `POST /v1/sign-in/codes`: asks for a code to be sent to an address, to
 * sign in or, with an invitation, to create an account.
 *
 * Nobody may learn from this route whether an address is a member, so every
 * request that has the right shape is treated the same until it has been
 * answered:
 *
 * 1. The shape is checked, and nothing else: an address that looks like one,
 *    and for sign-up an invitation code and the three current versions.
 * 2. The request is counted, for its network origin and for its address. A
 *    limit that is reached answers 429, whoever the address belongs to.
 * 3. The same work is done whatever will be found: stale records are purged,
 *    the member is looked up, the invitation is looked up if one was sent, a
 *    code is generated and its stored forms are computed.
 * 4. The answer is 202 with an empty body.
 * 5. Only then, in the background, is it decided what happens: an active
 *    member is sent a code to sign in; an address without an account, with a
 *    usable invitation, is sent a code to sign up; anyone else is sent
 *    nothing and nothing is stored. A failure there is logged and changes
 *    nothing the client can see.
 */
export function createRequestSignInCodeHandler(options: RequestCodeOptions) {
  const { db, limiter } = options;

  return async (c: AppContext) => {
    const input = parseInput(signInCodeRequestSchema, await readJsonBody(c));
    refuseUnstorableAddress(input.email);
    if (input.signUp) refuseOutdatedAgreements(input.signUp.agreements, options.documents);
    const { email, signUp } = input;

    const fromOrigin = await limiter.countRequest('request_code', c.req.raw);
    if (!fromOrigin.allowed) return sendTooManyRequests(c, fromOrigin.retryAfterSeconds);
    const forAddress = await limiter.countCode('sign_in', email);
    if (!forAddress.allowed) return sendTooManyRequests(c, forAddress.retryAfterSeconds);

    const now = options.clock();
    await options.purge(now);
    const member = await findMemberByEmail(db, email);
    const invitation = signUp ? await findUsableInvitation(db, signUp.invitationCode, now) : null;
    const fresh = freshCode(options.key, email);

    options.background.run({
      name: 'send_sign_in_code',
      requestId: c.get('requestId'),
      work: async () => {
        const message = options.emails.signInEmail(email, fresh.code, options.contact);
        if (member?.status === 'active') {
          await deliverCode(
            options,
            { email, purpose: 'sign_in', codeHmac: fresh.hmac.sign_in, now },
            message,
          );
        } else if (member === null && signUp && invitation) {
          await deliverCode(
            options,
            {
              email,
              purpose: 'sign_up',
              codeHmac: fresh.hmac.sign_up,
              signUp: { invitationId: invitation.id, agreements: signUp.agreements },
              now,
            },
            message,
          );
        }
        // Anyone else: a suspended member, an address without an account and
        // without a usable invitation. Nothing is stored and nothing is sent.
      },
    });

    return c.json({}, routes.requestSignInCode.success.status);
  };
}
