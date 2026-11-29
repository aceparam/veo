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
 * Lets browser pages on the configured origins, and no others, read API
 * responses. A request from any other origin gets no
 * `Access-Control-Allow-Origin` header, so the browser withholds the response
 * from the page.
 *
 * Allowed origins may send the two client identification headers and read
 * `X-Request-Id`. Credentials are not allowed: the API sets no cookie.
 */
export function browserAccess(allowedOrigins: readonly string[]): MiddlewareHandler {
  const allowed = new Set(allowedOrigins);
  const methods = [...new Set(Object.values(routes).map((route) => route.method))];

  return cors({
    origin: (origin) => (allowed.has(origin) ? origin : null),
    allowMethods: methods,
    allowHeaders: [CLIENT_PLATFORM_HEADER, CLIENT_VERSION_HEADER],
    exposeHeaders: [REQUEST_ID_HEADER],
    maxAge: PREFLIGHT_MAX_AGE_SECONDS,
  });
}
