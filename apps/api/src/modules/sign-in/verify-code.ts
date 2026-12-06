import type { SessionResponse } from '@app/contract';
import {
  readClientIdentification,
  routeKey,
  routes,
  verifySignInCodeRequestSchema,
} from '@app/contract';

import { recordAccountEvent } from '../account-events/index.ts';
import { createMember, lockMemberByEmail, readAccount } from '../accounts/index.ts';
import type { Clock } from '../clock/index.ts';
import type { Db } from '../database/index.ts';
import { parseInput, readJsonBody, sendError, sendTooManyRequests } from '../errors/index.ts';
import { claimInvitation } from '../invitations/index.ts';
import type { Logger } from '../logging/index.ts';
import type { LimitSizes, RateLimiter } from '../rate-limits/index.ts';
import type { AppContext } from '../request-context/index.ts';
import { channelOf, setSessionCookie, startSession } from '../sessions/index.ts';
import { consumeCode, discardCode, tryCode } from './codes.ts';
import { refuseUnstorableAddress } from './deliver.ts';

export interface VerifyCodeOptions {
  readonly db: Db;
  readonly clock: Clock;
  readonly limiter: RateLimiter;
  readonly limits: Pick<LimitSizes, 'wrongAttemptsPerCode'>;
  readonly logger: Logger;
  /** The server secret that the stored form of a code is keyed with. */
  readonly key: string;
}

type Refusal = 'code_not_accepted' | 'invitation_not_valid';

/** Thrown inside the transaction to undo everything it did and refuse the request. */
class Refused extends Error {
  readonly code: Refusal;

  constructor(code: Refusal) {
    super(code);
    this.name = 'Refused';
    this.code = code;
  }
}

const ROUTE = routeKey(routes.verifySignInCode);

const refusalMessage: Record<Refusal, string> = {
  code_not_accepted: 'The code was not accepted.',
  invitation_not_valid: 'The invitation is not valid.',
};

/**
 * `POST /v1/sign-in/sessions`: exchanges an address and the code sent to it
 * for a session, creating the account when the code was sent for sign-up.
 *
 * Everything is checked again here, whatever was true when the code was
 * requested:
 *
 * - the code must be one issued for this address, to sign in or to sign up
 *   (a code issued to confirm deleting an account is never looked at), not
 *   expired, not replaced, and tried fewer than five times. Each try is
 *   counted first, atomically, before anything is compared;
 * - to sign in, the address must still belong to an active member, so a code
 *   sent before a suspension does not work after it. The member's row is
 *   locked first and stays locked until the session exists, and the operator
 *   commands and account deletion take the same lock. A sign-in therefore
 *   never overlaps a suspension, an ending of sessions or a deletion: its
 *   session is either there for the command to end, or is never started;
 * - to sign up, the invitation must still be usable. Using up the code,
 *   creating the member, claiming the invitation, storing the agreements and
 *   starting the session are one transaction: an address that was not
 *   proved never becomes an account, and one invitation never creates two.
 *
 * A code that fails for any reason gets the one answer `code_not_accepted`.
 *
 * Before the code is looked at, the attempt is counted against the address
 * as if it will be wrong (decision 2 of `harden-sign-in`): after three wrong
 * codes within 11 hours less a minute, each further attempt waits, and one
 * made during a wait is refused with `too_many_requests` and neither
 * compared nor counted.
 * The count is kept the same way whatever the address. Only a correct code
 * that passes every check clears it, in the transaction that starts the
 * session; a code that matched and is refused for another reason still
 * counts.
 */
export function createVerifySignInCodeHandler(options: VerifyCodeOptions) {
  const { db } = options;

  function refuse(c: AppContext, code: Refusal) {
    // Says that a verification failed and for which request. Never the
    // address or the code.
    options.logger.info('verification_failed', { requestId: c.get('requestId'), code });
    return sendError(c, code, refusalMessage[code]);
  }

  return async (c: AppContext) => {
    const input = parseInput(verifySignInCodeRequestSchema, await readJsonBody(c));
    refuseUnstorableAddress(input.email);
    const { email } = input;

    // The client gate has already refused a request without valid
    // identification, so this never fails; it is read again for the platform.
    const identified = readClientIdentification((name) => c.req.header(name));
    if (!identified.ok) {
      return sendError(c, 'client_identification_required', 'Identify the client.');
    }
    const { platform } = identified.identification;
    const channel = channelOf(c);

    const fromOrigin = await options.limiter.countRequest('verify_code', c.req.raw);
    if (!fromOrigin.allowed) return sendTooManyRequests(c, fromOrigin.retryAfterSeconds);

    const wrongCodes = await options.limiter.countWrongCode('sign_in', email);
    if (!wrongCodes.allowed) return sendTooManyRequests(c, wrongCodes.retryAfterSeconds);
    /** Says, naming only the route and the group, that a wrong code set a wait. */
    const noteWait = () => {
      if (wrongCodes.waitSet) {
        options.logger.info('wrong_code_wait_set', { route: ROUTE, group: 'sign_in' });
      }
    };

    const now = options.clock();
    const matched = await tryCode(db, {
      email,
      purposes: ['sign_in', 'sign_up'],
      code: input.code,
      key: options.key,
      maxAttempts: options.limits.wrongAttemptsPerCode,
      now,
    });
    if (!matched) {
      noteWait();
      return refuse(c, 'code_not_accepted');
    }

    let signedIn: { readonly secret: string; readonly account: SessionResponse['account'] };
    try {
      signedIn = await db.transaction(async (tx) => {
        let memberId: string;
        if (matched.signUp) {
          // Gone already when another request used it at the same moment.
          if (!(await consumeCode(tx, matched))) throw new Refused('code_not_accepted');
          const created = await createMember(tx, {
            email,
            agreements: matched.signUp.agreements,
            now,
          });
          // The address got an account in the meantime.
          if (!created) throw new Refused('code_not_accepted');
          if (!(await claimInvitation(tx, matched.signUp.invitationId, created.id, now))) {
            throw new Refused('invitation_not_valid');
          }
          memberId = created.id;
          await recordAccountEvent(tx, { memberId, kind: 'account_created', at: now });
        } else {
          // The member's row first, locked, before the code and the session:
          // see `lockMemberByEmail`. A suspension that got there first has
          // finished by the time this returns, and shows in the status.
          const member = await lockMemberByEmail(tx, email);
          if (!member || member.status !== 'active') throw new Refused('code_not_accepted');
          // Gone already when another request used it at the same moment.
          if (!(await consumeCode(tx, matched))) throw new Refused('code_not_accepted');
          memberId = member.id;
        }

        await options.limiter.clearWrongCodes(tx, 'sign_in', email);
        await recordAccountEvent(tx, { memberId, kind: 'signed_in', at: now });
        const session = await startSession(tx, { memberId, channel, platform, now });
        const account = await readAccount(tx, memberId);
        if (!account) throw new Error('The account that was just signed in to cannot be read.');
        return { secret: session.secret, account };
      });
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      // The transaction was undone, and with it the use of the code. The code
      // matched and still cannot work, so it is removed for good.
      await discardCode(db, matched.id);
      noteWait();
      return refuse(c, error.code);
    }

    if (channel === 'cookie') {
      // A browser: the secret goes into a cookie scripts cannot read, and
      // never into the body.
      setSessionCookie(c, signedIn.secret);
      const body: SessionResponse = { account: signedIn.account };
      return c.json(body);
    }
    const body: SessionResponse = { account: signedIn.account, sessionToken: signedIn.secret };
    return c.json(body);
  };
}
