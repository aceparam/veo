import {
  CLIENT_PLATFORM_HEADER,
  CLIENT_VERSION_HEADER,
  REQUEST_ID_HEADER,
  routes,
} from '@app/contract';
import type { MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';

/** How long a browser may remember the answer to a preflight request, in seconds. */
const PREFLIGHT_MAX_AGE_SECONDS = 600;

/**
 * The request headers a page on an allowed origin may send: the two that
 * identify the client, and `Content-Type` for a JSON body.
 *
 * `Authorization` is not among them and must never be added. A browser
 * carries its session in a cookie; a bearer token is for the Android and iOS
 * apps, which are not pages and ask nobody's permission. Leaving the header
 * out means no page on any origin can present one.
 */
export const ALLOWED_REQUEST_HEADERS = [
  CLIENT_PLATFORM_HEADER,
  CLIENT_VERSION_HEADER,
  'Content-Type',
] as const;

export interface BrowserAccessOptions {
  /** Every origin that may read responses: the member web app and the public site. */
  readonly allowedOrigins: readonly string[];
  /**
   * The one origin that may also send credentials, which is to say the
   * session cookie: the member web app. Never the public site.
   */
  readonly memberAppOrigin: string;
}

/**
 * Lets browser pages on the configured origins, and no others, read API
 * responses. A request from any other origin gets no
 * `Access-Control-Allow-Origin` header, so the browser withholds the response
 * from the page, and a preflight request from it is not approved, so the
 * browser does not send the real request at all.
 *
 * Allowed origins may use the methods of the contract's routes, send the
 * headers in `ALLOWED_REQUEST_HEADERS` and read `X-Request-Id`.
 *
 * Only the member web app is told it may send credentials. For every other
 * origin, allowed or not, `Access-Control-Allow-Credentials` is absent, so a
 * browser refuses to hand a page there the answer to a request that carried
 * the session cookie. The API also refuses such a request itself; see the
 * `sessions` module.
 */
export function browserAccess(options: BrowserAccessOptions): MiddlewareHandler {
  const allowed = new Set(options.allowedOrigins);
  const methods = [...new Set(Object.values(routes).map((route) => route.method))];

  const settings = {
    origin: (origin: string) => (allowed.has(origin) ? origin : null),
    allowMethods: methods,
    allowHeaders: [...ALLOWED_REQUEST_HEADERS],
    exposeHeaders: [REQUEST_ID_HEADER],
    maxAge: PREFLIGHT_MAX_AGE_SECONDS,
  };
  const withoutCredentials = cors(settings);
  const withCredentials = cors({ ...settings, credentials: true });

  return (c, next) =>
    c.req.header('Origin') === options.memberAppOrigin
      ? withCredentials(c, next)
      : withoutCredentials(c, next);
}
