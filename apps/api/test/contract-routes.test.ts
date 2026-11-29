import type { RouteDefinition, RouteName } from '@app/contract';
import {
  API_PREFIX,
  apiPaths,
  errorResponseSchema,
  errorStatus,
  isErrorCode,
  routeErrorCodes,
  routes,
} from '@app/contract';
import type { JsonObject } from '@app/contract/openapi';
import { buildOpenApiDocument } from '@app/contract/openapi';
import { describe, expect, it } from 'vitest';

import type { TestApp } from './support/app.ts';
import { createTestApp, identifiedAs, testConfiguration, webClient } from './support/app.ts';

const contractRoutes = Object.entries(routes) as Array<[RouteName, RouteDefinition]>;
const key = (method: string, path: string) => `${method.toUpperCase()} ${path}`;

/** The routes the service really serves, leaving out the steps every request passes through. */
function servedRoutes(testApp: TestApp): string[] {
  return testApp.app.routes
    .filter((route) => route.method !== 'ALL')
    .map((route) => key(route.method, route.path))
    .sort();
}

const unreachableDatabase = { isReachable: () => Promise.resolve(false) };
const outdatedAndroid = identifiedAs('android', '0.0.1');

describe('the routes the API serves', () => {
  it('are exactly the routes in the contract: same methods, same paths, nothing more', () => {
    expect(servedRoutes(createTestApp())).toEqual(
      contractRoutes.map(([, route]) => key(route.method, route.path)).sort(),
    );
  });

  it('are exactly the routes in the published OpenAPI document', () => {
    const paths = buildOpenApiDocument().paths as Record<string, JsonObject>;
    const published = Object.entries(paths)
      .flatMap(([path, operations]) => Object.keys(operations).map((method) => key(method, path)))
      .sort();
    expect(servedRoutes(createTestApp())).toEqual(published);
  });

  it('all live under the version prefix', () => {
    for (const route of createTestApp().app.routes.filter(({ method }) => method !== 'ALL')) {
      expect(route.path.startsWith(`${API_PREFIX}/`)).toBe(true);
    }
    expect(Object.values(apiPaths).sort()).toEqual(
      contractRoutes.map(([, route]) => route.path).sort(),
    );
  });

  it.each(contractRoutes)(
    '%s answers 200 with exactly the body the contract publishes',
    async (_name, route) => {
      const response = await createTestApp().app.request(route.path, {
        method: route.method,
        headers: webClient,
      });
      expect(response.status).toBe(200);

      const json: unknown = await response.json();
      const parsed = route.success.schema.safeParse(json);
      expect(parsed.success).toBe(true);
      // Nothing is served that the contract does not describe.
      expect(json).toEqual(parsed.data);
    },
  );

  it.each(contractRoutes)(
    '%s follows the identification rule the contract gives it',
    async (_name, route) => {
      const response = await createTestApp().app.request(route.path, { method: route.method });
      if (route.clientIdentification === 'required') {
        expect(response.status).toBe(errorStatus.client_identification_required);
        expect(await response.json()).toMatchObject({ code: 'client_identification_required' });
      } else {
        expect(response.status).toBe(200);
      }
    },
  );

  it.each(contractRoutes)(
    '%s follows the minimum-version rule the contract gives it',
    async (_name, route) => {
      const response = await createTestApp().app.request(route.path, {
        method: route.method,
        headers: outdatedAndroid,
      });
      expect(response.status).toBe(
        route.minimumVersionEnforced ? errorStatus.update_required : 200,
      );
    },
  );

  it.each(contractRoutes)(
    '%s only ever answers with a status and error code the contract publishes for it',
    async (name, route) => {
      const operation = (buildOpenApiDocument().paths as Record<string, JsonObject>)[route.path]?.[
        route.method.toLowerCase()
      ] as JsonObject;
      const publishedStatuses = Object.keys(operation.responses as JsonObject).map(Number);
      const publishedCodes = routeErrorCodes(route);

      const attempts: Array<[TestApp, Record<string, string>]> = [
        [createTestApp(), webClient],
        [createTestApp(), {}],
        [createTestApp(), outdatedAndroid],
        [createTestApp({ database: unreachableDatabase }), webClient],
      ];

      const seen = new Set<number>();
      for (const [testApp, headers] of attempts) {
        const response = await testApp.app.request(route.path, { method: route.method, headers });
        seen.add(response.status);
        expect(publishedStatuses, `${name} answered ${response.status}`).toContain(response.status);
        if (response.status !== 200) {
          const body = errorResponseSchema.parse(await response.json());
          expect(isErrorCode(body.code)).toBe(true);
          expect(publishedCodes).toContain(body.code);
          expect(response.status).toBe(errorStatus[body.code]);
        }
      }
      // Every status the contract publishes for the route was really produced,
      // apart from 500, which any route may answer and none does on purpose.
      const expected = publishedStatuses.filter((status) => status !== errorStatus.internal_error);
      expect([...seen].sort()).toEqual(expected.sort());
    },
  );

  it('issue identifiers as opaque strings: typed as a plain string in the published contract', async () => {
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

  it('serve the configured values, so the test above is not passing on empty answers', async () => {
    const response = await createTestApp().app.request(apiPaths.config, { headers: webClient });
    expect(await response.json()).toMatchObject({
      minimumVersions: testConfiguration.minimumVersions,
    });
  });
});
