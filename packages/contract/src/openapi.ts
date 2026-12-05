import { z } from 'zod';

import { clientPlatformSchema } from './client.ts';
import type { ErrorCode } from './errors.ts';
import { errorResponseSchema, errorStatus } from './errors.ts';
import { CLIENT_PLATFORM_HEADER, CLIENT_VERSION_HEADER, REQUEST_ID_HEADER } from './headers.ts';
import { opaqueIdSchema } from './identifiers.ts';
import type { RouteDefinition, RouteName } from './routes.ts';
import { API_PREFIX, pathParameterNames, routeErrorCodes, routes } from './routes.ts';
import { versionSchema } from './version.ts';

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

const ERROR_RESPONSE = 'ErrorResponse';

/**
 * The sentences the document gives one route: its summary, what its
 * success means, and what each parameter of its path is. They are kept
 * here, apart from the route table, because every client imports the
 * table and none imports this entry point: the member app's first page
 * then does not carry them (task 4.6 of add-member-profiles).
 */
export interface RouteDocumentation {
  readonly summary: string;
  /** The description of the success response. */
  readonly success: string;
  /** What each parameter of the path is, by name. Left out for a path that has none. */
  readonly params?: Readonly<Record<string, string>>;
}

/** The sentences of each route of the contract, by route name. */
export const routeDocumentation = {
  health: {
    summary: 'Report whether the service is running.',
    success: 'The service is running.',
  },
  readiness: {
    summary: 'Report whether the service can reach its database.',
    success: 'The service can reach its database.',
  },
  config: {
    summary:
      'Return the minimum supported app versions, the feature flags and the length of the codes sent by email.',
    success: 'The current client configuration.',
  },
  checkInvitation: {
    summary: 'Say whether an invitation can be used to create an account now.',
    success: 'The invitation can be used to create an account now.',
  },
  requestSignInCode: {
    summary: 'Ask for a code to be sent to an email address, to sign in or to create an account.',
    success:
      'The request was taken. The answer is the same whether or not a code will be sent, so it does not reveal who has an account.',
  },
  verifySignInCode: {
    summary:
      'Exchange an email address and the code sent to it for a session. Creates the account when the code was sent for sign-up.',
    success:
      'The person is signed in. A browser is given the session as a cookie; an Android or iOS app is given sessionToken.',
  },
  signOut: {
    summary: 'Sign out: end the session the request carries.',
    success: 'The session has ended and is refused from now on.',
  },
  account: {
    summary:
      'Return the email address, the date of joining and the agreements of the signed-in member.',
    success: 'The account of the signed-in member.',
  },
  requestAccountDeletionCode: {
    summary: 'Send a fresh code to the signed-in member, to confirm deleting their account.',
    success: 'The request was taken.',
  },
  deleteAccount: {
    summary: 'Delete the account of the signed-in member, given the code sent to confirm it.',
    success: 'The account is deleted and every session of it has ended.',
  },
  profile: {
    summary: "Return the signed-in member's own profile, or null when there is none.",
    success:
      "The member's own profile. Answered whether or not profiles are on, so a member can always see what they saved.",
  },
  saveProfile: {
    summary:
      "Create or change the signed-in member's profile. A field left out keeps its value; null clears it.",
    success: 'The profile as stored, which every signed-in member can now see.',
  },
  deleteProfile: {
    summary:
      "Delete the signed-in member's profile and the agreement to show it. The account stays.",
    success:
      'The profile is deleted, or there was none. Answered whether or not profiles are on, and never limited.',
  },
  members: {
    summary: 'List the members who have a profile, by display name.',
    success:
      "Other members' profiles while they are shown, and the signed-in member's own profile always, hidden or not, ordered by display name. At most 500.",
  },
  member: {
    summary: "Return one member's profile.",
    success: 'The profile.',
    params: { profileId: 'The id of a profile, as the members list gives it.' },
  },
} as const satisfies Record<RouteName, RouteDocumentation>;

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
function pathParameters(route: RouteDefinition, documentation: RouteDocumentation): JsonObject[] {
  return pathParameterNames(route.path).map((name) => {
    const parameter = route.params?.[name];
    if (!parameter)
      throw new Error(`${route.path} holds {${name}}, which params does not describe.`);
    const description = documentation.params?.[name];
    if (description === undefined)
      throw new Error(`${route.path} holds {${name}}, which its documentation does not describe.`);
    return {
      name,
      in: 'path',
      required: true,
      description,
      schema: describe(parameter.schema),
    };
  });
}

function operation(
  name: string,
  route: RouteDefinition,
  documentation: RouteDocumentation,
): JsonObject {
  const identified = route.clientIdentification === 'required';
  const parameters = [
    ...pathParameters(route, documentation),
    ...(identified
      ? [reference('parameters', 'ClientPlatform'), reference('parameters', 'ClientVersion')]
      : []),
  ];
  return {
    operationId: name,
    summary: documentation.summary,
    ...(route.session === 'required' ? { description: SESSION_REQUIRED } : {}),
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(route.request
      ? { requestBody: { required: true, content: jsonBody(route.request.name) } }
      : {}),
    responses: {
      [String(route.success.status)]: {
        description: documentation.success,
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
 * `definitions` is the route table to describe, by route name, and
 * `documentation` the sentences of each of its routes, by the same names.
 * They are the contract's own unless a test passes others.
 */
export function buildOpenApiDocument(
  definitions: Readonly<Record<string, RouteDefinition>> = routes,
  documentation: Readonly<Record<string, RouteDocumentation>> = routeDocumentation,
): JsonObject {
  const paths: JsonObject = {};
  const schemas: JsonObject = { [ERROR_RESPONSE]: describe(errorResponseSchema) };

  for (const name of Object.keys(definitions).sort()) {
    const route = definitions[name];
    if (!route) continue;
    // Routes are keyed by method and path together, so two routes may share a path.
    const operations = (paths[route.path] ?? {}) as JsonObject;
    const sentences = documentation[name];
    if (!sentences) throw new Error(`The route ${name} has no documentation.`);
    operations[route.method.toLowerCase()] = operation(name, route, sentences);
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
