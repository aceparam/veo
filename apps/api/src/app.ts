import type { RouteName } from '@app/contract';
import { routes } from '@app/contract';
import { Hono } from 'hono';

import { browserAccess } from './modules/browser-access/index.ts';
import { clientGate } from './modules/client-compatibility/index.ts';
import { createConfigHandler } from './modules/client-config/index.ts';
import type { Configuration } from './modules/configuration/index.ts';
import { createErrorHandler, failureGuard, notFoundHandler } from './modules/errors/index.ts';
import type { ReadinessProbe } from './modules/health/index.ts';
import { createReadinessHandler, healthHandler } from './modules/health/index.ts';
import type { Logger } from './modules/logging/index.ts';
import type { AppContext, AppEnv } from './modules/request-context/index.ts';
import { requestIdentifier, requestLogging } from './modules/request-context/index.ts';

export interface AppDependencies {
  readonly configuration: Pick<
    Configuration,
    'allowedOrigins' | 'minimumVersions' | 'featureFlags'
  >;
  readonly logger: Logger;
  readonly database: ReadinessProbe;
}

export type App = Hono<AppEnv>;

type RouteHandler = (c: AppContext) => Response | Promise<Response>;

/**
 * The API.
 *
 * Every request passes through the same steps in this order: the request
 * identifier, the request log, browser access, then the client
 * identification and minimum-version check. Errors and unknown paths are
 * answered in the standard shape.
 *
 * Routes are registered from the contract's route table, one handler per
 * entry, so a route cannot exist in the contract without a handler or be
 * served at a different method or path than the contract publishes.
 */
export function createApp(dependencies: AppDependencies): App {
  const { configuration, logger } = dependencies;
  const app = new Hono<AppEnv>();

  app.use('*', requestIdentifier());
  app.use('*', requestLogging(logger));
  app.use('*', failureGuard(logger));
  app.use('*', browserAccess(configuration.allowedOrigins));
  app.use('*', clientGate(configuration.minimumVersions));

  app.notFound(notFoundHandler);
  app.onError(createErrorHandler(logger));

  const handlers: Record<RouteName, RouteHandler> = {
    health: healthHandler,
    readiness: createReadinessHandler(dependencies.database),
    config: createConfigHandler(configuration),
  };

  for (const name of Object.keys(handlers) as RouteName[]) {
    const route = routes[name];
    app.on(route.method, route.path, handlers[name]);
  }
  return app;
}
