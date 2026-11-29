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

/** `GET /v1/health/ready`: the service can reach its database, or 503 `not_ready`. */
export function createReadinessHandler(database: ReadinessProbe) {
  return async (c: AppContext) => {
    if (!(await database.isReachable())) {
      return sendError(c, 'not_ready', 'The service cannot reach its database.');
    }
    const body: ReadinessResponse = { status: 'ready' };
    return c.json(body);
  };
}
