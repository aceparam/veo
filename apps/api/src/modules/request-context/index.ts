import { randomUUID } from 'node:crypto';

import { REQUEST_ID_HEADER } from '@app/contract';
import type { Context, MiddlewareHandler } from 'hono';
import { routePath } from 'hono/route';

import type { Logger } from '../logging/index.ts';

/** What every handler and middleware can read from the request context. */
export interface AppEnv {
  Variables: {
    /** The identifier generated for this request. */
    requestId: string;
  };
}

export type AppContext = Context<AppEnv>;

/** Logged as the route of a request that matched no defined route. */
export const UNMATCHED_ROUTE = 'unmatched';

/**
 * Gives every request a new identifier and returns it in `X-Request-Id`.
 *
 * The identifier is always generated here. One sent by the caller is ignored,
 * so nothing a client controls is written to the log under this name.
 */
export function requestIdentifier(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const requestId = randomUUID();
    c.set('requestId', requestId);
    await next();
    c.res.headers.set(REQUEST_ID_HEADER, requestId);
  };
}

/**
 * The route as it was defined, for example `/v1/config`, never the address
 * the client typed. A request that matched nothing is reported as `unmatched`,
 * so text a client puts in a URL does not reach the log.
 */
function routeOf(c: AppContext): string {
  const pattern = routePath(c, -1);
  return pattern === '' || pattern.includes('*') ? UNMATCHED_ROUTE : pattern;
}

/**
 * Writes one log line per served request with its identifier, method, route,
 * status and duration. It records nothing else: no IP address, no user agent,
 * no headers and no query string.
 */
export function requestLogging(logger: Logger): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const startedAt = performance.now();
    await next();
    const status = c.res.status;
    const fields = {
      requestId: c.get('requestId'),
      method: c.req.method,
      route: routeOf(c),
      status,
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
    };
    if (status >= 500) logger.error('request', fields);
    else logger.info('request', fields);
  };
}
