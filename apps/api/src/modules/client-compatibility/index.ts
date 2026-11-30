import type { MinimumVersions, RouteDefinition } from '@app/contract';
import { isUpdateRequired, readClientIdentification, routeKey, routes } from '@app/contract';
import type { MiddlewareHandler } from 'hono';

import { sendError } from '../errors/index.ts';
import type { AppEnv } from '../request-context/index.ts';

const routesByKey = new Map<string, RouteDefinition>(
  Object.values(routes).map((route) => [routeKey(route), route]),
);

/**
 * The contract's route for a request, found by method and path together.
 * `HEAD` is served by the `GET` route of the same path, so it follows that
 * route's rules.
 */
function routeOf(method: string, path: string): RouteDefinition | undefined {
  return routesByKey.get(`${method === 'HEAD' ? 'GET' : method} ${path}`);
}

/**
 * Checks who is calling before anything else is done with a request.
 *
 * The rule for each route comes from the contract: the health routes are not
 * checked at all, and `/v1/config` needs identification but is still served
 * to an outdated app so that it can learn the minimum version. Every other
 * request, including one that matches no defined route, is held to both
 * rules: identification is required, and an Android or iOS version below the
 * minimum is refused. A new route is therefore protected unless the contract
 * says otherwise.
 *
 * A route is its method and path together. An exemption given to
 * `GET /v1/health` does not extend to another method on that path, so no
 * request that could change something is ever exempt by accident.
 *
 * A header that is present but not valid (an unknown platform, a version
 * that is not a semantic version) is treated the same as a missing one.
 */
export function clientGate(minimumVersions: MinimumVersions): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const route = routeOf(c.req.method, c.req.path);
    if (route?.clientIdentification === 'not_required') return next();

    const result = readClientIdentification((name) => c.req.header(name));
    if (!result.ok) {
      const problems = result.problems
        .map(({ header, problem }) => `${header} is ${problem}`)
        .join(' and ');
      return sendError(
        c,
        'client_identification_required',
        `Every request must identify the client platform and version: ${problems}.`,
      );
    }

    const enforceMinimumVersion = route ? route.minimumVersionEnforced : true;
    if (enforceMinimumVersion && isUpdateRequired(result.identification, minimumVersions)) {
      return sendError(c, 'update_required', 'This app version is no longer supported.');
    }
    return next();
  };
}
