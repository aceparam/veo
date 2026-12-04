import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { z } from 'zod';

import type { RouteDefinition } from '../src/index.ts';
import {
  apiPaths,
  emptyResponseSchema,
  routeErrorCodes,
  routeKey,
  routeMethods,
  routes,
} from '../src/index.ts';
import type { JsonObject, JsonValue, RouteDocumentation } from '../src/openapi.ts';
import {
  buildOpenApiDocument,
  routeDocumentation,
  serializeOpenApiDocument,
} from '../src/openapi.ts';

const baselineUrl = new URL('../openapi/v1.json', import.meta.url);

/** Every property in the document, at any depth, with the name it is declared under. */
function collectProperties(node: JsonValue, found: Array<[string, JsonValue]> = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectProperties(item, found);
  } else if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === 'properties' && value !== null && typeof value === 'object') {
        found.push(...Object.entries(value as JsonObject));
      }
      collectProperties(value, found);
    }
  }
  return found;
}

/** Every operation in the document as `METHOD /path`, sorted. */
function publishedOperations(document: JsonObject): string[] {
  return Object.entries(document.paths as Record<string, JsonObject>)
    .flatMap(([path, operations]) =>
      Object.keys(operations).map((method) => `${method.toUpperCase()} ${path}`),
    )
    .sort();
}

const isIdentifierName = (name: string) => /^(id|.*Ids?|cursor|.*Cursor)$/.test(name);

describe('published OpenAPI document', () => {
  it('matches the committed baseline, so regenerating produces no difference', () => {
    expect(serializeOpenApiDocument()).toBe(readFileSync(baselineUrl, 'utf8'));
  });

  it('is generated the same way every time', () => {
    expect(serializeOpenApiDocument()).toBe(serializeOpenApiDocument());
  });

  it('describes every route under the version prefix and nothing else', () => {
    expect(publishedOperations(buildOpenApiDocument())).toEqual(
      Object.values(routes).map(routeKey).sort(),
    );
    for (const path of Object.values(apiPaths)) expect(path.startsWith('/v1/')).toBe(true);
  });

  it('types identifiers and cursors as plain strings with no documented structure', () => {
    const identifiers = collectProperties(buildOpenApiDocument()).filter(([name]) =>
      isIdentifierName(name),
    );
    expect(identifiers.map(([name]) => name)).toContain('requestId');
    for (const [, schema] of identifiers) {
      const { description: _description, ...rest } = schema as JsonObject;
      expect(rest).toEqual({ type: 'string' });
    }

    const headers = (buildOpenApiDocument().components as JsonObject).headers as JsonObject;
    const { description: _description, ...requestIdHeader } = (headers.RequestId as JsonObject)
      .schema as JsonObject;
    expect(requestIdHeader).toEqual({ type: 'string' });
  });

  it('does not forbid additional properties in any response, so additions stay compatible', () => {
    const document = buildOpenApiDocument();
    const schemas = (document.components as JsonObject).schemas as JsonObject;
    const responseNames = new Set(['ErrorResponse']);
    const requestNames = new Set<string>();
    for (const route of Object.values<RouteDefinition>(routes)) {
      responseNames.add(route.success.name);
      if (route.request) requestNames.add(route.request.name);
    }
    expect([...responseNames, ...requestNames].sort()).toEqual(Object.keys(schemas).sort());

    for (const name of responseNames) {
      expect(JSON.stringify(schemas[name]), name).not.toContain('"additionalProperties":false');
    }
    // A request is the opposite: the server refuses a field it does not define.
    for (const name of requestNames) {
      expect((schemas[name] as JsonObject).additionalProperties, name).toBe(false);
    }
  });
});

// The released routes only read. These stand in for routes that change
// something, so the machinery is proven before the first real one uses it.
describe('a route table with routes that change things', () => {
  const noteRequestSchema = z.strictObject({ text: z.string() });
  const noteResponseSchema = z.object({ text: z.string() });
  const base = {
    path: '/v1/test/note',
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    errors: [],
  } as const;
  const table = {
    readNote: {
      ...base,
      method: 'GET',
      session: 'not_required',
      success: {
        status: 200,
        name: 'NoteResponse',
        schema: noteResponseSchema,
      },
    },
    writeNote: {
      ...base,
      method: 'POST',
      session: 'not_required',
      request: { name: 'NoteRequest', schema: noteRequestSchema },
      success: {
        status: 202,
        name: 'EmptyResponse',
        schema: emptyResponseSchema,
      },
    },
    removeNote: {
      ...base,
      method: 'DELETE',
      session: 'not_required',
      success: {
        status: 200,
        name: 'EmptyResponse',
        schema: emptyResponseSchema,
      },
    },
  } as const satisfies Record<string, RouteDefinition>;
  const documentation = {
    readNote: { summary: 'Read the note.', success: 'The note.' },
    writeNote: { summary: 'Write the note.', success: 'Accepted.' },
    removeNote: { summary: 'Remove the note.', success: 'Removed.' },
  } as const satisfies Record<keyof typeof table, RouteDocumentation>;

  const document = buildOpenApiDocument(table, documentation);
  const operations = (document.paths as Record<string, Record<string, JsonObject>>)[base.path];
  const schemas = (document.components as JsonObject).schemas as JsonObject;

  it('keeps routes that share a path apart by method', () => {
    expect(publishedOperations(document)).toEqual([
      'DELETE /v1/test/note',
      'GET /v1/test/note',
      'POST /v1/test/note',
    ]);
    expect(operations?.get?.operationId).toBe('readNote');
    expect(operations?.post?.operationId).toBe('writeNote');
    expect(operations?.delete?.operationId).toBe('removeNote');
  });

  it('publishes the request body of a route that takes one, and none otherwise', () => {
    expect(operations?.post?.requestBody).toEqual({
      required: true,
      content: { 'application/json': { schema: { $ref: '#/components/schemas/NoteRequest' } } },
    });
    expect(schemas.NoteRequest).toMatchObject({ type: 'object', required: ['text'] });
    expect(operations?.get).not.toHaveProperty('requestBody');
    expect(operations?.delete).not.toHaveProperty('requestBody');
  });

  it('publishes each success under its own status, always with a JSON body', () => {
    const postResponses = operations?.post?.responses as Record<string, JsonObject>;
    expect(Object.keys(postResponses)).toContain('202');
    expect(Object.keys(postResponses)).not.toContain('200');
    for (const method of ['get', 'post', 'delete']) {
      const responses = operations?.[method]?.responses as Record<string, JsonObject>;
      for (const response of Object.values(responses)) {
        expect(Object.keys(response.content as JsonObject)).toEqual(['application/json']);
      }
    }
    expect(schemas.EmptyResponse).toMatchObject({ type: 'object' });
  });

  it('gives the same document every time', () => {
    expect(serializeOpenApiDocument(buildOpenApiDocument(table, documentation))).toBe(
      serializeOpenApiDocument(document),
    );
  });
});

describe('the sentences of each route (task 4.6 of add-member-profiles)', () => {
  it('are kept apart from the route table that clients import, which holds none', () => {
    // Every client imports `routes`; the member app's first page carries
    // whatever it holds. The sentences are published from here instead.
    const prose: string[] = [];
    const look = (node: unknown, at: string) => {
      if (node === null || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        if (key === 'summary' || key === 'description') prose.push(`${at}.${key}`);
        if (!(value instanceof z.ZodType)) look(value, `${at}.${key}`);
      }
    };
    look(routes, 'routes');
    expect(prose).toEqual([]);
  });

  it('describe every route of the table and no other', () => {
    expect(Object.keys(routeDocumentation).sort()).toEqual(Object.keys(routes).sort());
    const operations = Object.values(buildOpenApiDocument().paths as Record<string, JsonObject>)
      .flatMap((byMethod) => Object.values(byMethod) as JsonObject[])
      .map((operation) => ({
        id: operation.operationId as keyof typeof routeDocumentation,
        summary: operation.summary,
      }));
    for (const { id, summary } of operations) {
      expect(summary, id).toBe(routeDocumentation[id].summary);
    }
  });
});

describe('a route with a parameter in its path, and a route that puts', () => {
  const document = buildOpenApiDocument();
  const paths = document.paths as Record<string, Record<string, JsonObject>>;

  it('publishes the parameter, required and opaque, before the identification headers', () => {
    const operation = paths['/v1/members/{profileId}']?.get;
    expect(operation?.operationId).toBe('member');
    expect(operation?.parameters).toEqual([
      {
        name: 'profileId',
        in: 'path',
        required: true,
        description: 'The id of a profile, as the members list gives it.',
        schema: {
          type: 'string',
          description:
            'Opaque identifier. Store it and send it back unchanged; its internal form can change.',
        },
      },
      { $ref: '#/components/parameters/ClientPlatform' },
      { $ref: '#/components/parameters/ClientVersion' },
    ]);
  });

  it('describes every parameter a path holds, and holds every parameter it describes', () => {
    const definitions: Record<string, RouteDefinition> = routes;
    for (const [name, route] of Object.entries(definitions)) {
      const held = [...route.path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
      expect(held.sort(), name).toEqual(Object.keys(route.params ?? {}).sort());
    }
    expect(() =>
      buildOpenApiDocument(
        { broken: { ...routes.member, params: {} } },
        { broken: routeDocumentation.member },
      ),
    ).toThrow('{profileId}');
    expect(() =>
      buildOpenApiDocument({ broken: routes.member }, { broken: routeDocumentation.health }),
    ).toThrow('{profileId}, which its documentation does not describe');
    expect(() => buildOpenApiDocument({ broken: routes.member }, {})).toThrow(
      'The route broken has no documentation.',
    );
  });

  it('publishes PUT /v1/profile with its strict body, beside GET and DELETE on the same path', () => {
    expect(Object.keys(paths['/v1/profile'] ?? {}).sort()).toEqual(['delete', 'get', 'put']);
    expect(paths['/v1/profile']?.put?.requestBody).toEqual({
      required: true,
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/SaveProfileRequest' } },
      },
    });
  });

  it('answers not_available with 404, as not_found is', () => {
    const responses = paths['/v1/members']?.get?.responses as Record<string, JsonObject>;
    expect(responses['404']?.description).toBe('Error with code not_available.');
    const one = paths['/v1/members/{profileId}']?.get?.responses as Record<string, JsonObject>;
    expect(one['404']?.description).toBe('Error with code not_available or not_found.');
  });
});

describe('routes', () => {
  it('are told apart by method and path together', () => {
    expect(routeMethods).toEqual(['GET', 'POST', 'PUT', 'DELETE']);
    expect(routeKey(routes.config)).toBe('GET /v1/config');
    const keys = Object.values(routes).map(routeKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('have a path in the path table for every name, and nothing else', () => {
    const definitions: Record<string, RouteDefinition> = routes;
    expect(Object.keys(apiPaths).sort()).toEqual(Object.keys(definitions).sort());
    for (const [name, path] of Object.entries(apiPaths)) expect(definitions[name]?.path).toBe(path);
  });

  it('always answer a success with a JSON object, never an empty response', () => {
    const definitions: Record<string, RouteDefinition> = routes;
    for (const [name, route] of Object.entries(definitions)) {
      expect([200, 202], name).toContain(route.success.status);
      const described = z.toJSONSchema(route.success.schema, { target: 'openapi-3.0' });
      expect(described.type, name).toBe('object');
    }
  });

  it('publish one schema per name, so a name shared by two routes means the same body', () => {
    const byName = new Map<string, z.ZodType>();
    const definitions: Record<string, RouteDefinition> = routes;
    for (const route of Object.values(definitions)) {
      for (const { name, schema } of [route.success, ...(route.request ? [route.request] : [])]) {
        expect(byName.get(name) ?? schema, name).toBe(schema);
        byName.set(name, schema);
      }
    }
  });

  it('needs no identification for the health routes', () => {
    expect(routes.health.clientIdentification).toBe('not_required');
    expect(routes.readiness.clientIdentification).toBe('not_required');
  });

  it('requires identification for configuration but never refuses an outdated app', () => {
    expect(routes.config.clientIdentification).toBe('required');
    expect(routes.config.minimumVersionEnforced).toBe(false);
    expect(routeErrorCodes(routes.config)).not.toContain('update_required');
    expect(routeErrorCodes(routes.config)).toContain('client_identification_required');
  });

  it('lets readiness answer not_ready and any route answer internal_error', () => {
    expect(routeErrorCodes(routes.readiness)).toContain('not_ready');
    for (const route of Object.values(routes)) {
      expect(routeErrorCodes(route)).toContain('internal_error');
    }
  });
});
