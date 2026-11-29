import type { z } from 'zod';

import { configResponseSchema } from './config.ts';
import type { ErrorCode } from './errors.ts';
import { healthResponseSchema, readinessResponseSchema } from './health.ts';

/** Every route lives under this prefix. Changes within a version are additive only. */
export const API_PREFIX = '/v1';

export interface RouteDefinition {
  readonly method: 'GET';
  readonly path: `${typeof API_PREFIX}/${string}`;
  readonly summary: string;
  /** Whether the request must carry the client platform and version headers. */
  readonly clientIdentification: 'required' | 'not_required';
  /** Whether an outdated Android or iOS app is refused with `update_required`. */
  readonly minimumVersionEnforced: boolean;
  readonly success: {
    /** Name of the response body in the OpenAPI document. */
    readonly name: string;
    readonly description: string;
    readonly schema: z.ZodType;
  };
  /** Error codes particular to this route. See `routeErrorCodes` for the full list. */
  readonly errors: readonly ErrorCode[];
}

export const routes = {
  health: {
    method: 'GET',
    path: `${API_PREFIX}/health`,
    summary: 'Report whether the service is running.',
    clientIdentification: 'not_required',
    minimumVersionEnforced: false,
    success: {
      name: 'HealthResponse',
      description: 'The service is running.',
      schema: healthResponseSchema,
    },
    errors: [],
  },
  readiness: {
    method: 'GET',
    path: `${API_PREFIX}/health/ready`,
    summary: 'Report whether the service can reach its database.',
    clientIdentification: 'not_required',
    minimumVersionEnforced: false,
    success: {
      name: 'ReadinessResponse',
      description: 'The service can reach its database.',
      schema: readinessResponseSchema,
    },
    errors: ['not_ready'],
  },
  config: {
    method: 'GET',
    path: `${API_PREFIX}/config`,
    summary: 'Return the minimum supported app versions and the feature flags.',
    clientIdentification: 'required',
    // An outdated app must still be able to learn what the minimum version is.
    minimumVersionEnforced: false,
    success: {
      name: 'ConfigResponse',
      description: 'The current client configuration.',
      schema: configResponseSchema,
    },
    errors: [],
  },
} as const satisfies Record<string, RouteDefinition>;

export type RouteName = keyof typeof routes;

/** The path of each route, for example `apiPaths.config` is `/v1/config`. */
export const apiPaths = {
  health: routes.health.path,
  readiness: routes.readiness.path,
  config: routes.config.path,
} as const satisfies Record<RouteName, string>;

/**
 * Every error code a route can answer with: the ones particular to it, the
 * ones implied by its identification and version rules, and `internal_error`,
 * which any route can produce.
 */
export function routeErrorCodes(route: RouteDefinition): ErrorCode[] {
  const codes = new Set<ErrorCode>(route.errors);
  if (route.clientIdentification === 'required') codes.add('client_identification_required');
  if (route.minimumVersionEnforced) codes.add('update_required');
  codes.add('internal_error');
  return [...codes];
}
