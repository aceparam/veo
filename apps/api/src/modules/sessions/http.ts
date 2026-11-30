import { deleteCookie, getCookie, setCookie } from 'hono/cookie';

import type { Clock } from '../clock/index.ts';
import type { Executor } from '../database/index.ts';
import type { AppContext } from '../request-context/index.ts';
import type { SessionChannel } from './schema.ts';
import type { LiveSession } from './store.ts';
import { findLiveSession, SESSION_ABSOLUTE_MS } from './store.ts';

/**
 * The cookie a browser carries its session in. The `__Host-` prefix makes
 * the browser itself refuse the cookie unless it is `Secure`, has `Path=/`
 * and has no `Domain`: it belongs to this exact host, and no sibling
 * subdomain can set or replace it.
 */
export const SESSION_COOKIE = '__Host-session';

/**
 * The attributes of the session cookie, the same when it is set and when it
 * is cleared:
 *
 * - `HttpOnly`: page scripts cannot read it;
 * - `Secure`: sent over HTTPS only (a browser treats `http://localhost` as
 *   secure, which is what development uses). There is no exception;
 * - `SameSite=Strict`: not sent on requests that start from another site.
 *   Kept, but not relied on: sibling subdomains count as the same site;
 * - `Path=/` and no `Domain`, as the prefix demands.
 */
const cookieAttributes = {
  path: '/',
  httpOnly: true,
  secure: true,
  sameSite: 'Strict',
} as const;

/**
 * How a session started by this request will be carried. A request with an
 * `Origin` header comes from a browser page, whatever platform it says it
 * is, and gets a cookie: the secret is never put in a response a page
 * script could read. Only a request without one, which is how the Android
 * and iOS apps call, is given the secret in the body.
 */
export function channelOf(c: AppContext): SessionChannel {
  return c.req.header('Origin') === undefined ? 'bearer' : 'cookie';
}

/** Gives the browser its session. The cookie lasts as long as a session can: 180 days. */
export function setSessionCookie(c: AppContext, secret: string): void {
  setCookie(c, SESSION_COOKIE, secret, {
    ...cookieAttributes,
    maxAge: Math.floor(SESSION_ABSOLUTE_MS / 1000),
  });
}

/** Tells the browser to forget its session. */
export function clearSessionCookie(c: AppContext): void {
  deleteCookie(c, SESSION_COOKIE, cookieAttributes);
}

export interface AuthenticationOptions {
  readonly db: Executor;
  readonly clock: Clock;
  /** The one origin whose pages may make signed-in requests: the member web app. */
  readonly memberAppOrigin: string;
}

const BEARER = /^Bearer ([A-Za-z0-9_-]+)$/;

/**
 * The session a request is made with, or `null` when it carries none that
 * is acceptable. This is the only place a session secret is read from a
 * request.
 *
 * - **From a browser page** (the request has an `Origin` header): the page
 *   must be the member web app, exactly, and the session is the one in the
 *   cookie. A page on any other origin, the public site included, is
 *   refused although its browser sent the cookie. An `Authorization` header
 *   is not looked at: a browser's session is its cookie.
 * - **With `Authorization: Bearer`** and no `Origin`: an Android or iOS
 *   app. The cookie is not looked at.
 * - **With neither**: a browser reading from its own origin, which is how a
 *   page calls when it is served from the same host as the API. Browsers
 *   leave `Origin` out of such a `GET`, and put it in every request that
 *   changes something. So the cookie is accepted here for `GET` and `HEAD`
 *   only; anything else without an `Origin` is refused. Browsers also say
 *   where a request started, in `Sec-Fetch-Site`, a header no page script
 *   can set. When it is there it must say `same-origin`: a request another
 *   site, a sibling subdomain or the address bar started (`cross-site`,
 *   `same-site`, `none`) is refused. A request without the header is judged
 *   by the method alone, since older browsers do not send it.
 *
 * Either way the session must have been issued for the channel it arrives
 * on: a secret from a cookie is refused as a bearer token and the reverse.
 */
export async function authenticate(
  c: AppContext,
  options: AuthenticationOptions,
): Promise<LiveSession | null> {
  const now = options.clock();
  const origin = c.req.header('Origin');
  const authorization = c.req.header('Authorization');
  const cookie = getCookie(c, SESSION_COOKIE);

  if (origin !== undefined) {
    if (origin !== options.memberAppOrigin || !cookie) return null;
    return findLiveSession(options.db, { secret: cookie, channel: 'cookie', now });
  }

  if (authorization !== undefined) {
    const secret = BEARER.exec(authorization)?.[1];
    if (!secret) return null;
    return findLiveSession(options.db, { secret, channel: 'bearer', now });
  }

  if (!cookie) return null;
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return null;
  const startedFrom = c.req.header('Sec-Fetch-Site');
  if (startedFrom !== undefined && startedFrom !== 'same-origin') return null;
  return findLiveSession(options.db, { secret: cookie, channel: 'cookie', now });
}
