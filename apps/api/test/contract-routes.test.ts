import type { ErrorCode, RouteDefinition, RouteName } from '@app/contract';
import {
  API_PREFIX,
  apiPaths,
  errorResponseSchema,
  errorStatus,
  isErrorCode,
  routeErrorCodes,
  REQUEST_ID_HEADER,
  routeKey,
  routes,
} from '@app/contract';
import type { JsonObject } from '@app/contract/openapi';
import { buildOpenApiDocument } from '@app/contract/openapi';
import { describe, expect, it } from 'vitest';

import { NOT_IMPLEMENTED_MESSAGE } from '../src/modules/placeholder/index.ts';
import type { TestApp } from './support/app.ts';
import { createTestApp, identifiedAs, testConfiguration, webClient } from './support/app.ts';
import type { RouteCall } from './support/route-fixtures.ts';
import { routeFixtures } from './support/route-fixtures.ts';

const contractRoutes = Object.entries(routes) as Array<[RouteName, RouteDefinition]>;
const key = (method: string, path: string) => `${method.toUpperCase()} ${path}`;

/** The routes the service really serves, leaving out the steps every request passes through. */
function servedRoutes(testApp: TestApp): string[] {
  return testApp.app.routes
    .filter((route) => route.method !== 'ALL')
    .map((route) => key(route.method, route.path))
    .sort();
}

/** The operation the OpenAPI document publishes for a route, found by path and method. */
function publishedOperation(route: RouteDefinition): JsonObject {
  const paths = buildOpenApiDocument().paths as Record<string, Record<string, JsonObject>>;
  const operation = paths[route.path]?.[route.method.toLowerCase()];
  if (!operation) throw new Error(`${routeKey(route)} is not in the OpenAPI document`);
  return operation;
}

const outdatedAndroid = identifiedAs('android', '0.0.1');
const unidentified: Record<string, string> = {};

// A route is checked in full once its handler exists. Until then it answers
// "not implemented", and only what already holds is checked.
const implementedRoutes = contractRoutes.filter(
  ([name]) => routeFixtures[name].handler === 'implemented',
);
const placeholderRoutes = contractRoutes.filter(
  ([name]) => routeFixtures[name].handler === 'placeholder',
);

/**
 * Makes one call from a route's fixture, as the given client. The method and
 * the path come from the contract; the body and anything else the route
 * needs come from the fixture. `withoutSession` leaves out what the fixture
 * prepares, which for a route that needs a session is the session.
 */
async function call(
  route: RouteDefinition,
  routeCall: RouteCall,
  client: Record<string, string>,
  { withoutSession = false } = {},
): Promise<Response> {
  const testApp = createTestApp(routeCall.app);
  const prepared = withoutSession ? {} : ((await routeCall.prepare?.(testApp)) ?? {});
  const body = prepared.body ?? routeCall.body;
  return testApp.app.request(route.path, {
    method: route.method,
    headers: {
      ...client,
      ...routeCall.headers,
      ...prepared.headers,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe('the routes the API serves', () => {
  it('are exactly the routes in the contract: same methods, same paths, nothing more', () => {
    expect(servedRoutes(createTestApp())).toEqual(
      contractRoutes.map(([, route]) => routeKey(route)).sort(),
    );
  });

  it('are exactly the routes in the published OpenAPI document', () => {
    const paths = buildOpenApiDocument().paths as Record<string, JsonObject>;
    const published = Object.entries(paths)
      .flatMap(([path, operations]) => Object.keys(operations).map((method) => key(method, path)))
      .sort();
    expect(servedRoutes(createTestApp())).toEqual(published);
  });

  it('are published under their own names, one operation each', () => {
    for (const [name, route] of contractRoutes) {
      expect(publishedOperation(route).operationId).toBe(name);
    }
  });

  it('all live under the version prefix', () => {
    for (const route of createTestApp().app.routes.filter(({ method }) => method !== 'ALL')) {
      expect(route.path.startsWith(`${API_PREFIX}/`)).toBe(true);
    }
    expect(Object.values(apiPaths).sort()).toEqual(
      contractRoutes.map(([, route]) => route.path).sort(),
    );
  });

  it.each(contractRoutes)('%s has a fixture that fits the contract', (name, route) => {
    const fixture = routeFixtures[name];

    // A body exactly where the contract asks for one, and one the contract accepts.
    const calls = [fixture.success, ...Object.values(fixture.failures)];
    if (route.request) {
      expect(route.request.schema.safeParse(fixture.success.body).success).toBe(true);
    } else {
      for (const routeCall of calls) expect(routeCall.body).toBeUndefined();
    }

    if (fixture.handler === 'placeholder') {
      expect(fixture.failures).toEqual({});
      return;
    }
    // A failing call for each error code particular to the route, and no other.
    expect(Object.keys(fixture.failures).sort()).toEqual([...route.errors].sort());
    // A session to make the successful call with, where the route needs one.
    if (route.session === 'required') expect(fixture.success.prepare).toBeTypeOf('function');
  });

  it.each(contractRoutes)(
    '%s follows the identification rule the contract gives it',
    async (name, route) => {
      const fixture = routeFixtures[name];
      const response = await call(route, fixture.success, unidentified);
      if (route.clientIdentification === 'required') {
        expect(response.status).toBe(errorStatus.client_identification_required);
        expect(await response.json()).toMatchObject({ code: 'client_identification_required' });
      } else {
        expect(fixture.handler).toBe('implemented');
        expect(response.status).toBe(route.success.status);
      }
    },
  );

  it.each(contractRoutes)(
    '%s follows the minimum-version rule the contract gives it',
    async (name, route) => {
      const fixture = routeFixtures[name];
      const response = await call(route, fixture.success, outdatedAndroid);
      if (route.minimumVersionEnforced) {
        expect(response.status).toBe(errorStatus.update_required);
        expect(await response.json()).toMatchObject({ code: 'update_required' });
      } else {
        expect(fixture.handler).toBe('implemented');
        expect(response.status).toBe(route.success.status);
      }
    },
  );

  it('never exempt a request that changes something from identifying the client', () => {
    for (const [name, route] of contractRoutes) {
      if (route.method !== 'GET') expect(route.clientIdentification, name).toBe('required');
    }
  });
});

describe('a route whose handler exists', () => {
  it('is every route that reads only what the foundation already serves', () => {
    expect(implementedRoutes.map(([name]) => name)).toEqual(
      expect.arrayContaining(['health', 'readiness', 'config']),
    );
  });

  it.each(implementedRoutes)(
    '%s answers its success status with exactly the body the contract publishes',
    async (name, route) => {
      const response = await call(route, routeFixtures[name].success, webClient);
      expect(response.status).toBe(route.success.status);
      expect(response.headers.get('content-type')).toContain('application/json');

      const json: unknown = await response.json();
      const parsed = route.success.schema.safeParse(json);
      expect(parsed.success).toBe(true);
      // Nothing is served that the contract does not describe.
      expect(json).toEqual(parsed.data);
    },
  );

  it.each(implementedRoutes)(
    '%s follows the session rule the contract gives it',
    async (name, route) => {
      const response = await call(route, routeFixtures[name].success, webClient, {
        withoutSession: true,
      });
      if (route.session === 'required') {
        expect(response.status).toBe(errorStatus.sign_in_required);
        expect(await response.json()).toMatchObject({ code: 'sign_in_required' });
      } else {
        expect(response.status).toBe(route.success.status);
      }
    },
  );

  it.each(implementedRoutes)(
    '%s only ever answers with a status and error code the contract publishes for it',
    async (name, route) => {
      const fixture = routeFixtures[name];
      const publishedStatuses = Object.keys(publishedOperation(route).responses as JsonObject).map(
        Number,
      );
      const publishedCodes = routeErrorCodes(route);
      expect(publishedStatuses).toContain(route.success.status);

      const responses = [
        await call(route, fixture.success, webClient),
        await call(route, fixture.success, unidentified),
        await call(route, fixture.success, outdatedAndroid),
        await call(route, fixture.success, webClient, { withoutSession: true }),
      ];
      for (const failure of Object.values(fixture.failures)) {
        responses.push(await call(route, failure, webClient));
      }

      const seenStatuses = new Set<number>();
      const seenCodes = new Set<string>();
      for (const response of responses) {
        seenStatuses.add(response.status);
        expect(publishedStatuses, `${name} answered ${response.status}`).toContain(response.status);
        if (response.status !== route.success.status) {
          const body = errorResponseSchema.parse(await response.json());
          seenCodes.add(body.code);
          expect(isErrorCode(body.code)).toBe(true);
          expect(publishedCodes).toContain(body.code);
          expect(response.status).toBe(errorStatus[body.code]);
        }
      }

      // Every status and code the contract publishes for the route was really
      // produced, apart from 500 internal_error, which any route may answer
      // and none does on purpose.
      const expectedStatuses = publishedStatuses.filter(
        (status) => status !== errorStatus.internal_error,
      );
      expect([...seenStatuses].sort()).toEqual(expectedStatuses.sort());
      expect([...seenCodes].sort()).toEqual(
        publishedCodes.filter((code) => code !== 'internal_error').sort(),
      );
    },
  );

  it.each(implementedRoutes)(
    '%s answers each error code particular to it when its fixture provokes it',
    async (name, route) => {
      const failures = Object.entries(routeFixtures[name].failures) as Array<
        [ErrorCode, RouteCall]
      >;
      for (const [code, failure] of failures) {
        const response = await call(route, failure, webClient);
        expect(response.status, `${name} ${code}`).toBe(errorStatus[code]);
        expect(errorResponseSchema.parse(await response.json()).code).toBe(code);
      }
    },
  );
});

// Routes that are in the contract so the client and the app can be written
// against them, and that the API does not serve yet. When the last handler
// exists this list is empty and these tests check nothing.
describe('a route that is in the contract but not built yet', () => {
  it('is one of the sign-in and account routes, and no other', () => {
    const signInAndAccount = [
      'checkInvitation',
      'requestSignInCode',
      'verifySignInCode',
      'signOut',
      'account',
      'requestAccountDeletionCode',
      'deleteAccount',
    ];
    for (const [name] of placeholderRoutes) expect(signInAndAccount).toContain(name);
  });

  it.each(placeholderRoutes)(
    '%s answers "not implemented" in the standard error shape, with a code the contract publishes',
    async (name, route) => {
      const testApp = createTestApp();
      const body = routeFixtures[name].success.body;
      const response = await testApp.app.request(route.path, {
        method: route.method,
        headers: {
          ...webClient,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });

      expect(response.status).toBe(errorStatus.internal_error);
      const json: unknown = await response.json();
      const error = errorResponseSchema.parse(json);
      expect(json).toEqual(error);
      expect(error).toEqual({
        code: 'internal_error',
        message: NOT_IMPLEMENTED_MESSAGE,
        requestId: response.headers.get(REQUEST_ID_HEADER),
      });
      expect(routeErrorCodes(route)).toContain(error.code);
      expect(Object.keys(publishedOperation(route).responses as JsonObject)).toContain('500');

      // Nothing that was sent is written to the log.
      const logged = testApp.logLines.join('\n');
      for (const value of Object.values((body ?? {}) as Record<string, unknown>)) {
        if (typeof value === 'string') expect(logged).not.toContain(value);
      }
      expect(testApp.requestLogs()).toEqual([
        expect.objectContaining({ method: route.method, route: route.path, status: 500 }),
      ]);
    },
  );

  it.each(placeholderRoutes)('%s answers the same whatever is sent to it', async (_name, route) => {
    // A request that reads cannot carry a body at all.
    const malformed =
      route.method === 'GET'
        ? {}
        : {
            headers: { 'Content-Type': 'application/json' },
            body: '{"not":"what the contract asks for"',
          };
    const response = await createTestApp().app.request(route.path, {
      method: route.method,
      ...malformed,
      headers: { ...webClient, ...malformed.headers },
    });
    expect(response.status).toBe(errorStatus.internal_error);
    expect(errorResponseSchema.parse(await response.json()).message).toBe(NOT_IMPLEMENTED_MESSAGE);
  });
});

describe('what the API publishes', () => {
  it('issues identifiers as opaque strings: typed as a plain string in the published contract', async () => {
    const document = buildOpenApiDocument() as unknown as {
      components: {
        schemas: { ErrorResponse: { properties: { requestId: JsonObject } } };
        headers: { RequestId: { schema: JsonObject } };
      };
    };
    for (const schema of [
      document.components.schemas.ErrorResponse.properties.requestId,
      document.components.headers.RequestId.schema,
    ]) {
      // A type and a description, and no format, pattern or length to rely on.
      expect(Object.keys(schema).sort()).toEqual(['description', 'type']);
      expect(schema.type).toBe('string');
    }

    const response = await createTestApp().app.request('/v1/nothing-here', { headers: webClient });
    const body = errorResponseSchema.parse(await response.json());
    expect(typeof body.requestId).toBe('string');
  });

  it('serves the configured values, so the tests above are not passing on empty answers', async () => {
    const response = await createTestApp().app.request(apiPaths.config, { headers: webClient });
    expect(await response.json()).toMatchObject({
      minimumVersions: testConfiguration.minimumVersions,
    });
  });
});
