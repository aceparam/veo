import type { RouteDefinition, RouteName } from '@app/contract';
import { FEATURE_PROFILES, routeKey, routes, segmenterGraphemeCounter } from '@app/contract';
import { createTranslator } from '@app/i18n';
import type { DocumentHistory } from '@app/i18n/documents';
import { PROFILES_ON } from '@app/i18n/documents';
import type { MiddlewareHandler } from 'hono';
import { Hono } from 'hono';

import {
  createDeleteAccountHandler,
  createDeletionCodeHandler,
} from './modules/account-deletion/index.ts';
import { createAccountHandler } from './modules/accounts/index.ts';
import type { BackgroundTasks } from './modules/background/index.ts';
import { browserAccess } from './modules/browser-access/index.ts';
import { clientGate } from './modules/client-compatibility/index.ts';
import type { Clock } from './modules/clock/index.ts';
import { createConfigHandler } from './modules/client-config/index.ts';
import type { Configuration } from './modules/configuration/index.ts';
import type { Db } from './modules/database/index.ts';
import { createErrorHandler, failureGuard, notFoundHandler } from './modules/errors/index.ts';
import type { ReadinessProbe } from './modules/health/index.ts';
import { createReadinessHandler, healthHandler } from './modules/health/index.ts';
import { createCheckInvitationHandler } from './modules/invitations/index.ts';
import type { Logger } from './modules/logging/index.ts';
import type { LimitSizes, NetworkOriginResolver } from './modules/rate-limits/index.ts';
import { createRateLimiter } from './modules/rate-limits/index.ts';
import type { AppContext, AppEnv } from './modules/request-context/index.ts';
import { requestIdentifier, requestLogging } from './modules/request-context/index.ts';
import {
  createDeleteProfileHandler,
  createMemberHandler,
  createMembersHandler,
  createOwnProfileHandler,
  createSaveProfileHandler,
} from './modules/profiles/index.ts';
import { purgeStaleData } from './modules/retention/index.ts';
import type { EmailSender } from './modules/sign-in/index.ts';
import {
  createEmailWording,
  createRequestSignInCodeHandler,
  createVerifySignInCodeHandler,
} from './modules/sign-in/index.ts';
import type { SignedInHandler } from './modules/signed-in/index.ts';
import type { Sleep } from './modules/answer-floor/index.ts';
import { answerNoSoonerThan } from './modules/answer-floor/index.ts';
import {
  createSignOutHandler,
  limitPerMember,
  requireFeature,
  requireSignedIn,
} from './modules/signed-in/index.ts';

export interface AppDependencies {
  readonly configuration: Pick<
    Configuration,
    | 'allowedOrigins'
    | 'minimumVersions'
    | 'featureFlags'
    | 'memberAppOrigin'
    | 'documents'
    | 'contact'
    | 'productName'
    | 'signInCodeKey'
  >;
  readonly logger: Logger;
  /** Whether the database can be reached, for the readiness route. */
  readonly database: ReadinessProbe;
  /** Queries. Each module uses it for its own tables only. */
  readonly db: Db;
  /**
   * The time now. Handlers and everything they call take the time from here
   * and never from the system, so a test can set it.
   */
  readonly clock: Clock;
  /** How much each limit allows. */
  readonly limits: LimitSizes;
  /** Finds the network origin of a request, which the limits count by. */
  readonly networkOrigin: NetworkOriginResolver;
  /** How email is sent. */
  readonly emailSender: EmailSender;
  /** Runs work after a response. Whoever starts the service drains it before stopping. */
  readonly background: BackgroundTasks;
  /**
   * When the scheduled purge last succeeded, or `null` when it has not yet.
   * The readiness route reports it and decides nothing by it.
   */
  readonly lastPurgeAt: () => Date | null;
  /** Replaces the time allowed for sending an email. For tests. */
  readonly emailSendTimeoutMs?: number;
  /**
   * Whether profiles are on. The service runs with `PROFILES_ON`, which
   * `main.ts` refuses to start with unless the documents in force allow it;
   * a test switches them itself.
   */
  readonly profilesOn?: boolean;
  /** The versions of the documents. The catalogue's unless a test gives its own. */
  readonly documentHistory?: DocumentHistory;
  /**
   * The time before which the routes that request or verify a code, or
   * confirm a deletion, give no answer (`answerNoSoonerThan`). The service
   * runs with `SIGN_IN_ANSWER_FLOOR_MS`; left out, as in most tests, they
   * answer at once.
   */
  readonly answerFloor?: { readonly floorMs: number; readonly sleep?: Sleep };
}

export type App = Hono<AppEnv>;

type RouteHandler = (c: AppContext) => Response | Promise<Response>;

/** The routes the contract gives a session rule of `required`. */
type MemberRouteName = {
  [Name in RouteName]: (typeof routes)[Name]['session'] extends 'required' ? Name : never;
}[RouteName];

/** The routes anyone may call. */
type OpenRouteName = Exclude<RouteName, MemberRouteName>;

/**
 * A route's path in the form Hono registers it: `/v1/members/{profileId}`
 * becomes `/v1/members/:profileId`.
 */
export function honoPath(path: RouteDefinition['path']): string {
  return path.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, ':$1');
}

/**
 * Marks every answer under a path, errors included, as not to be stored by
 * the browser or anything between it and the service.
 */
const neverStored: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  c.res.headers.set('Cache-Control', 'no-store');
};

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
 * served at a different method or path than the contract publishes. A route
 * is its method and path together: two entries may share a path. A route
 * that needs a session is wrapped in the check for one here, from the
 * contract's own rule.
 */
export function createApp(dependencies: AppDependencies): App {
  const { configuration, logger, db, clock, limits, background, emailSender } = dependencies;
  const app = new Hono<AppEnv>();
  const profilesOn = dependencies.profilesOn ?? PROFILES_ON;

  app.use('*', requestIdentifier());
  app.use('*', requestLogging(logger));
  app.use('*', failureGuard(logger));
  // Sign-in, invitation and account answers are personal: never stored. So
  // is every answer of a route the contract says needs a session, refusals
  // included, so that a route added later cannot forget it.
  const personalPaths = new Set([
    '/v1/sign-in/*',
    '/v1/invitations/*',
    '/v1/account',
    '/v1/account/*',
    ...Object.values<RouteDefinition>(routes)
      .filter((route) => route.session === 'required')
      .map((route) => honoPath(route.path)),
  ]);
  for (const path of personalPaths) app.use(path, neverStored);
  app.use('*', browserAccess(configuration));
  app.use('*', clientGate(configuration.minimumVersions));

  app.notFound(notFoundHandler);
  app.onError(createErrorHandler(logger));

  const key = configuration.signInCodeKey;
  const limiter = createRateLimiter({
    db,
    clock,
    sizes: limits,
    networkOrigin: dependencies.networkOrigin,
    key,
  });
  const codes = {
    db,
    clock,
    limiter,
    background,
    emailSender,
    key,
    contact: configuration.contact,
    // Worded under the name the deployment gave, which is also the name the
    // sender is built with (`createConfiguredEmailSender`).
    emails: createEmailWording(configuration.productName),
    purge: (now: Date) => purgeStaleData(db, now),
    ...(dependencies.emailSendTimeoutMs === undefined
      ? {}
      : { sendTimeoutMs: dependencies.emailSendTimeoutMs }),
  };

  // One handler per route in the contract, in two tables. Which table a
  // route belongs in is decided by the contract's session rule, through the
  // types: a route that needs a session cannot be put with the open routes,
  // and TypeScript refuses to compile until every route is in its table.
  /** Holds a route's answers until the floor has passed: see `answerNoSoonerThan`. */
  const floored = <Rest extends unknown[]>(
    name: RouteName,
    handler: (c: AppContext, ...rest: Rest) => Response | Promise<Response>,
  ) =>
    answerNoSoonerThan(
      {
        floorMs: dependencies.answerFloor?.floorMs ?? 0,
        route: routeKey(routes[name]),
        logger,
        ...(dependencies.answerFloor?.sleep ? { sleep: dependencies.answerFloor.sleep } : {}),
      },
      handler,
    );

  const openRoutes: Record<OpenRouteName, RouteHandler> = {
    health: healthHandler,
    readiness: createReadinessHandler(dependencies.database, dependencies.lastPurgeAt),
    // The profiles flag is the switch in the code, whatever else is configured.
    config: createConfigHandler({
      ...configuration,
      featureFlags: { ...configuration.featureFlags, [FEATURE_PROFILES]: profilesOn },
    }),
    checkInvitation: createCheckInvitationHandler({ db, clock, limiter }),
    requestSignInCode: floored(
      'requestSignInCode',
      createRequestSignInCodeHandler({ ...codes, documents: configuration.documents }),
    ),
    verifySignInCode: floored(
      'verifySignInCode',
      createVerifySignInCodeHandler({ db, clock, limiter, limits, logger, key }),
    ),
  };
  // Profiles (add-member-profiles): after the session, the switch, then the
  // member's hourly allowance, then the handler. A member's own profile can
  // be read and deleted while profiles are off; deleting is never limited.
  const profiles = {
    db,
    clock,
    countGraphemes: segmenterGraphemeCounter(),
    productName: configuration.productName ?? createTranslator('en').t('product.name'),
    documents: configuration.documents,
    ...(dependencies.documentHistory ? { history: dependencies.documentHistory } : {}),
  };
  const profilesFeature = requireFeature(profilesOn);
  const saves = limitPerMember(limiter, 'profile_save');
  const reads = limitPerMember(limiter, 'profile_read');

  const memberRoutes: Record<MemberRouteName, SignedInHandler> = {
    signOut: createSignOutHandler({ db, clock }),
    account: createAccountHandler({ db }),
    requestAccountDeletionCode: createDeletionCodeHandler(codes),
    deleteAccount: floored(
      'deleteAccount',
      createDeleteAccountHandler({ db, clock, limiter, limits, logger, key }),
    ),
    profile: limitPerMember(limiter, 'profile_read', profilesOn)(createOwnProfileHandler(profiles)),
    saveProfile: profilesFeature(saves(createSaveProfileHandler(profiles))),
    deleteProfile: createDeleteProfileHandler(profiles),
    members: profilesFeature(reads(createMembersHandler(profiles))),
    member: profilesFeature(reads(createMemberHandler(profiles))),
  };

  for (const name of Object.keys(openRoutes) as OpenRouteName[]) {
    app.on(routes[name].method, honoPath(routes[name].path), openRoutes[name]);
  }
  // Every handler in this table is reached only through the check for a session.
  const signedIn = requireSignedIn({
    db,
    clock,
    memberAppOrigin: configuration.memberAppOrigin,
  });
  for (const name of Object.keys(memberRoutes) as MemberRouteName[]) {
    app.on(routes[name].method, honoPath(routes[name].path), signedIn(memberRoutes[name]));
  }

  return app;
}
