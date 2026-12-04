import type { Member } from '../accounts/index.ts';
import { findMemberById } from '../accounts/index.ts';
import type { Clock } from '../clock/index.ts';
import type { Db } from '../database/index.ts';
import { sendError, sendTooManyRequests } from '../errors/index.ts';
import type { MemberLimit, RateLimiter } from '../rate-limits/index.ts';
import type { AppContext } from '../request-context/index.ts';
import type { SessionChannel } from '../sessions/index.ts';
import { authenticate, clearSessionCookie, endSession } from '../sessions/index.ts';

/** Who a request is made by, once its session has been accepted. */
export interface SignedIn {
  readonly sessionId: string;
  /** How the session is carried: a cookie in a browser, a bearer token in an app. */
  readonly channel: SessionChannel;
  /** The member, who is active: a suspended member is never signed in. */
  readonly member: Member;
}

/** The handler of a route that needs a session. It is only ever called with one. */
export type SignedInHandler = (c: AppContext, signedIn: SignedIn) => Response | Promise<Response>;

export interface SignedInOptions {
  readonly db: Db;
  readonly clock: Clock;
  /** The one origin whose pages may make signed-in requests: the member web app. */
  readonly memberAppOrigin: string;
}

/**
 * Wraps the handler of a route that needs a session. The handler runs only
 * when the request carries an acceptable session of an active member;
 * otherwise the answer is 401 `sign_in_required`, the same whatever was
 * wrong: no session, an unknown, ended or expired one, one carried the wrong
 * way or sent from another origin, or a member who is suspended or gone.
 *
 * Suspending a member ends their sessions, so the check of the member's
 * status is a second lock on the same door.
 */
export function requireSignedIn(options: SignedInOptions) {
  return (handler: SignedInHandler) =>
    async (c: AppContext): Promise<Response> => {
      const session = await authenticate(c, options);
      const member = session ? await findMemberById(options.db, session.memberId) : null;
      if (!session || !member || member.status !== 'active') {
        return sendError(c, 'sign_in_required', 'Sign in to use this route.');
      }
      return handler(c, { sessionId: session.id, channel: session.channel, member });
    };
}

/**
 * Wraps the handler of a route that belongs to a feature behind a switch
 * (decision 6 of `add-member-profiles`). It runs after the check for a
 * session, so a request without one is answered `sign_in_required` whether
 * the feature is on or off, and nobody who is not signed in learns whether
 * it is on. While the feature is off the answer is 404 `not_available`.
 */
export function requireFeature(on: boolean) {
  return (handler: SignedInHandler): SignedInHandler =>
    (c, signedIn) =>
      on ? handler(c, signedIn) : sendError(c, 'not_available', 'This feature is not available.');
}

/**
 * Wraps a handler so that each request is counted against the member's
 * hourly allowance first, and refused with `too_many_requests` past it.
 * `when` says whether to count: a route that also serves while its feature
 * is off counts only while it is on, because the count is a record of its
 * own (a keyed hash of the account identifier) that only the documents
 * describing the feature describe.
 */
export function limitPerMember(limiter: RateLimiter, limit: MemberLimit, when: boolean = true) {
  return (handler: SignedInHandler): SignedInHandler =>
    async (c, signedIn) => {
      if (!when) return handler(c, signedIn);
      const decision = await limiter.countMember(limit, signedIn.member.id);
      if (!decision.allowed) return sendTooManyRequests(c, decision.retryAfterSeconds);
      return handler(c, signedIn);
    };
}

/**
 * `DELETE /v1/sign-in/sessions/current`: signs out. The session ends on the
 * server at once, so its secret is refused from then on wherever it is
 * still held, and a browser is told to forget its cookie.
 */
export function createSignOutHandler(
  options: Pick<SignedInOptions, 'db' | 'clock'>,
): SignedInHandler {
  return async (c, signedIn) => {
    await endSession(options.db, signedIn.sessionId, options.clock());
    if (signedIn.channel === 'cookie') clearSessionCookie(c);
    return c.json({});
  };
}
