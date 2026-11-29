import type { HealthResponse, ReadinessResponse } from '@app/contract';

import { sendError } from '../errors/index.ts';
import type { AppContext } from '../request-context/index.ts';

/** `GET /v1/health`: the service is running. It does not touch the database. */
export function healthHandler(c: AppContext) {
  const body: HealthResponse = { status: 'ok' };
  return c.json(body);
}

/** The one thing readiness needs to know about the database. */
export interface ReadinessProbe {
  isReachable(): Promise<boolean>;
}

/**
 * `GET /v1/health/ready`: the service can reach its database, or 503
 * `not_ready`.
 *
 * A ready answer also says when the scheduled purge last succeeded, once it
 * has, for whoever watches the service from outside. That time never decides
 * the answer: a purge that is late or has failed leaves the service ready,
 * because a deploy waits on this route and members can be served all the
 * same.
 */
export function createReadinessHandler(database: ReadinessProbe, lastPurgeAt: () => Date | null) {
  return async (c: AppContext) => {
    if (!(await database.isReachable())) {
      return sendError(c, 'not_ready', 'The service cannot reach its database.');
    }
    const purgedAt = lastPurgeAt();
    const body: ReadinessResponse = {
      status: 'ready',
      ...(purgedAt === null ? {} : { lastPurgeAt: purgedAt.toISOString() }),
    };
    return c.json(body);
  };
}
