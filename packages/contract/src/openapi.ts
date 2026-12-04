import { z } from 'zod';

import { clientPlatformSchema } from './client.ts';
import type { ErrorCode } from './errors.ts';
import { errorResponseSchema, errorStatus } from './errors.ts';
import { CLIENT_PLATFORM_HEADER, CLIENT_VERSION_HEADER, REQUEST_ID_HEADER } from './headers.ts';
import { opaqueIdSchema } from './identifiers.ts';
import type { RouteDefinition } from './routes.ts';
import { API_PREFIX, pathParameterNames, routeErrorCodes, routes } from './routes.ts';
import { versionSchema } from './version.ts';

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

const ERROR_RESPONSE = 'ErrorResponse';

const SESSION_REQUIRED =
  'Needs the session of a signed-in member: the session cookie from a browser, or Authorization: Bearer with the session token from an Android or iOS app. Without a valid session the answer is 401 sign_in_required.';

/**
 * Describes a schema as clients must read it: unknown properties are
 * allowed, because a newer server may add fields at any time.
 */
function describe(schema: z.ZodType): JsonObject {
  return z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input' }) as JsonObject;
}

function reference(kind: 'schemas' | 'parameters' | 'headers', name: string): JsonObject {
  return { $ref: `#/components/${kind}/${name}` };
}

function jsonBody(schemaName: string): JsonObject {
  return { 'application/json': { schema: reference('schemas', schemaName) } };
}

const responseHeaders: JsonObject = { [REQUEST_ID_HEADER]: reference('headers', 'RequestId') };

function errorResponses(route: RouteDefinition): JsonObject {
  const codesByStatus = new Map<number, ErrorCode[]>();
  for (const code of routeErrorCodes(route)) {
    const status = errorStatus[code];
    codesByStatus.set(status, [...(codesByStatus.get(status) ?? []), code]);
  }

  const responses: JsonObject = {};
  for (const status of [...codesByStatus.keys()].sort((a, b) => a - b)) {
    const codes = (codesByStatus.get(status) ?? []).sort();
    responses[String(status)] = {
      description: `Error with code ${codes.join(' or ')}.`,
      headers: responseHeaders,
      content: jsonBody(ERROR_RESPONSE),
    };
  }
  return responses;
}

/** The parameters of a route's path, in the order the path holds them. */
function pathParameters(route: RouteDefinition): JsonObject[] {
  return pathParameterNames(route.path).map((name) => {
    const parameter = route.params?.[name];
    if (!parameter)
      throw new Error(`${route.path} holds {${name}}, which params does not describe.`);
    return {
      name,
      in: 'path',
      required: true,
      description: parameter.description,
      schema: describe(parameter.schema),
    };
  });
}

function operation(name: string, route: RouteDefinition): JsonObject {
  const identified = route.clientIdentification === 'required';
  const parameters = [
    ...pathParameters(route),
    ...(identified
      ? [reference('parameters', 'ClientPlatform'), reference('parameters', 'ClientVersion')]
      : []),
  ];
  return {
    operationId: name,
    summary: route.summary,
    ...(route.session === 'required' ? { description: SESSION_REQUIRED } : {}),
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(route.request
      ? { requestBody: { required: true, content: jsonBody(route.request.name) } }
      : {}),
    responses: {
      [String(route.success.status)]: {
        description: route.success.description,
        headers: responseHeaders,
        content: jsonBody(route.success.name),
      },
      ...errorResponses(route),
    },
  };
}

/**
 * Builds the OpenAPI 3.0 description of the API from the contract. The result
 * is deterministic: the same contract always gives the same document, which
 * is what lets the committed copy act as the published baseline.
 *
 * `definitions` is the route table to describe, by route name. It is the
 * contract's own table unless a test passes another.
 */
export function buildOpenApiDocument(
  definitions: Readonly<Record<string, RouteDefinition>> = routes,
): JsonObject {
  const paths: JsonObject = {};
  const schemas: JsonObject = { [ERROR_RESPONSE]: describe(errorResponseSchema) };

  for (const name of Object.keys(definitions).sort()) {
    const route = definitions[name];
    if (!route) continue;
    // Routes are keyed by method and path together, so two routes may share a path.
    const operations = (paths[route.path] ?? {}) as JsonObject;
    operations[route.method.toLowerCase()] = operation(name, route);
    paths[route.path] = operations;
    if (route.request) schemas[route.request.name] = describe(route.request.schema);
    schemas[route.success.name] = describe(route.success.schema);
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'API',
      version: '1.0.0',
      description: [
        `Every route is served under ${API_PREFIX}, and changes within a version are additive only.`,
        'A path that is not listed here is answered with status 404 and an error response whose code is not_found.',
        'Clients must ignore response properties and feature flag names they do not recognise.',
        'Identifiers and cursors are opaque strings.',
        'Every success has a JSON body, which is an empty object when there is nothing to return.',
      ].join(' '),
    },
    paths,
    components: {
      schemas,
      parameters: {
        ClientPlatform: {
          name: CLIENT_PLATFORM_HEADER,
          in: 'header',
          required: true,
          description: 'The platform the client runs on.',
          schema: describe(clientPlatformSchema),
        },
        ClientVersion: {
          name: CLIENT_VERSION_HEADER,
          in: 'header',
          required: true,
          description: 'The version of the client app.',
          schema: describe(versionSchema),
        },
      },
      headers: {
        RequestId: {
          description: 'Identifier of this request, also written to the server log.',
          schema: describe(opaqueIdSchema),
        },
      },
    },
  };
}

/** The exact text of the published document: stable key order, two-space indent. */
export function serializeOpenApiDocument(document: JsonObject = buildOpenApiDocument()): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}
