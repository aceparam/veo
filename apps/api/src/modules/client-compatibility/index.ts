import type { MinimumVersions, RouteDefinition } from '@app/contract';
import { isUpdateRequired, readClientIdentification, routes } from '@app/contract';
import type { MiddlewareHandler } from 'hono';

import { sendError } from '../errors/index.ts';
import type { AppEnv } from '../request-context/index.ts';

const routesByPath = new Map<string, RouteDefinition>(
  Object.values(routes).map((route) => [route.path, route]),
);

/**
 * Checks who is calling before anything else is done with a request.
 *
 * The rule for each route comes from the contract: the health routes are not
 * checked at all, and `/v1/config` needs identification but is still served
 * to an outdated app so that it can learn the minimum version. Every other
 * path, including one that is not a defined route, is held to both rules:
 * identification is required, and an Android or iOS version below the minimum
 * is refused. A new route is therefore protected unless the contract says
 * otherwise.
 *
 * A header that is present but not valid (an unknown platform, a version
 * that is not a semantic version) is treated the same as a missing one.
 */
export function clientGate(minimumVersions: MinimumVersions): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const route = routesByPath.get(c.req.path);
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
