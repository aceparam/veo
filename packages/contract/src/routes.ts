import { z } from 'zod';

import { accountResponseSchema, deleteAccountRequestSchema } from './account.ts';
import { configResponseSchema } from './config.ts';
import type { ErrorCode } from './errors.ts';
import { healthResponseSchema, readinessResponseSchema } from './health.ts';
import { opaqueIdSchema } from './identifiers.ts';
import {
  membersResponseSchema,
  ownProfileResponseSchema,
  profileInputShapeSchema,
  profileSchema,
} from './profile.ts';
import { sessionResponseSchema, verifySignInCodeRequestSchema } from './session.ts';
import { checkInvitationRequestSchema, signInCodeRequestSchema } from './sign-in.ts';

/** Every route lives under this prefix. Changes within a version are additive only. */
export const API_PREFIX = '/v1';

/**
 * The HTTP methods a route can use. `GET` reads; `POST`, `PUT` and `DELETE`
 * change something. `PUT` replaces or creates the one thing a path names.
 */
export const routeMethods = ['GET', 'POST', 'PUT', 'DELETE'] as const;
export type RouteMethod = (typeof routeMethods)[number];

/**
 * The body of a success that has nothing to say. Every success carries a JSON
 * body, even an empty one, so a client reads every response the same way.
 */
export const emptyResponseSchema = z.object({});
export type EmptyResponse = z.infer<typeof emptyResponseSchema>;

/** The name of the empty success in the OpenAPI document. */
const EMPTY_RESPONSE = 'EmptyResponse';

/**
 * One parameter of a route's path, such as `profileId` in
 * `/v1/members/{profileId}`. What it means is published from
 * `routeDocumentation` in `@app/contract/openapi`.
 */
export interface PathParameter {
  /** Always a plain string schema: a path parameter is opaque, like any identifier. */
  readonly schema: z.ZodType<string>;
}

/**
 * A route as the server and every client use it. The sentences the
 * OpenAPI document gives each route (its summary, what its success means,
 * what each path parameter is) are in `routeDocumentation` in
 * `@app/contract/openapi`, which clients do not import, so that the
 * member app's first page does not carry them (task 4.6 of
 * add-member-profiles).
 */
export interface RouteDefinition {
  readonly method: RouteMethod;
  /**
   * The path. A parameter is written `{name}`, as OpenAPI writes it, and is
   * listed in `params`; a client fills it in, encoded, and the server reads
   * it by that name.
   */
  readonly path: `${typeof API_PREFIX}/${string}`;
  /** The parameters of the path, by name. Left out for a path that has none. */
  readonly params?: Readonly<Record<string, PathParameter>>;
  /** Whether the request must carry the client platform and version headers. */
  readonly clientIdentification: 'required' | 'not_required';
  /** Whether an outdated Android or iOS app is refused with `update_required`. */
  readonly minimumVersionEnforced: boolean;
  /**
   * Whether the request must carry the session of a signed-in member: the
   * session cookie from a browser, `Authorization: Bearer` from an Android or
   * iOS app. Without a valid one the route answers `sign_in_required`.
   */
  readonly session: 'required' | 'not_required';
  /** The JSON body the request carries. Left out for a route that takes none. */
  readonly request?: {
    /** Name of the request body in the OpenAPI document. */
    readonly name: string;
    /** A strict schema: the server refuses a field it does not define. */
    readonly schema: z.ZodType;
  };
  readonly success: {
    /** The HTTP status of a success: 200, or 202 when the work happens after the answer. */
    readonly status: 200 | 202;
    /** Name of the response body in the OpenAPI document. */
    readonly name: string;
    /** Always a JSON object. Use `emptyResponseSchema` when there is nothing to return. */
    readonly schema: z.ZodType;
  };
  /** Error codes particular to this route. See `routeErrorCodes` for the full list. */
  readonly errors: readonly ErrorCode[];
}

export const routes = {
  health: {
    method: 'GET',
    path: `${API_PREFIX}/health`,
    clientIdentification: 'not_required',
    minimumVersionEnforced: false,
    session: 'not_required',
    success: {
      status: 200,
      name: 'HealthResponse',
      schema: healthResponseSchema,
    },
    errors: [],
  },
  readiness: {
    method: 'GET',
    path: `${API_PREFIX}/health/ready`,
    clientIdentification: 'not_required',
    minimumVersionEnforced: false,
    session: 'not_required',
    success: {
      status: 200,
      name: 'ReadinessResponse',
      schema: readinessResponseSchema,
    },
    errors: ['not_ready'],
  },
  config: {
    method: 'GET',
    path: `${API_PREFIX}/config`,
    clientIdentification: 'required',
    // An outdated app must still be able to learn what the minimum version is.
    minimumVersionEnforced: false,
    session: 'not_required',
    success: {
      status: 200,
      name: 'ConfigResponse',
      schema: configResponseSchema,
    },
    errors: [],
  },
  checkInvitation: {
    method: 'POST',
    path: `${API_PREFIX}/invitations/check`,
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    session: 'not_required',
    request: { name: 'CheckInvitationRequest', schema: checkInvitationRequestSchema },
    success: {
      status: 200,
      name: EMPTY_RESPONSE,
      schema: emptyResponseSchema,
    },
    // One answer for an invitation that is used, expired, revoked or unknown.
    errors: ['invalid_request', 'invitation_not_valid', 'too_many_requests'],
  },
  requestSignInCode: {
    method: 'POST',
    path: `${API_PREFIX}/sign-in/codes`,
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    session: 'not_required',
    request: { name: 'SignInCodeRequest', schema: signInCodeRequestSchema },
    success: {
      status: 202,
      name: EMPTY_RESPONSE,
      schema: emptyResponseSchema,
    },
    // Never `invitation_not_valid`: that would reveal something before the address is proved.
    errors: ['invalid_request', 'too_many_requests'],
  },
  verifySignInCode: {
    method: 'POST',
    path: `${API_PREFIX}/sign-in/sessions`,
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    session: 'not_required',
    request: { name: 'VerifySignInCodeRequest', schema: verifySignInCodeRequestSchema },
    success: {
      status: 200,
      name: 'SessionResponse',
      schema: sessionResponseSchema,
    },
    // One answer, `code_not_accepted`, for a code that is wrong, expired, used, superseded or exhausted.
    errors: ['invalid_request', 'code_not_accepted', 'invitation_not_valid', 'too_many_requests'],
  },
  signOut: {
    method: 'DELETE',
    path: `${API_PREFIX}/sign-in/sessions/current`,
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    session: 'required',
    success: {
      status: 200,
      name: EMPTY_RESPONSE,
      schema: emptyResponseSchema,
    },
    errors: [],
  },
  account: {
    method: 'GET',
    path: `${API_PREFIX}/account`,
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    session: 'required',
    success: {
      status: 200,
      name: 'AccountResponse',
      schema: accountResponseSchema,
    },
    errors: [],
  },
  requestAccountDeletionCode: {
    method: 'POST',
    path: `${API_PREFIX}/account/deletion-codes`,
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    session: 'required',
    success: {
      status: 202,
      name: EMPTY_RESPONSE,
      schema: emptyResponseSchema,
    },
    errors: ['too_many_requests'],
  },
  deleteAccount: {
    method: 'DELETE',
    path: `${API_PREFIX}/account`,
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    session: 'required',
    request: { name: 'DeleteAccountRequest', schema: deleteAccountRequestSchema },
    success: {
      status: 200,
      name: EMPTY_RESPONSE,
      schema: emptyResponseSchema,
    },
    // Guessing is bounded by the wrong attempts a code allows, by how many
    // codes can be requested, and by the growing wait after repeated wrong
    // deletion codes for the member's address, which answers
    // too_many_requests. It needs a session and has no network-origin limit.
    errors: ['invalid_request', 'code_not_accepted', 'too_many_requests'],
  },
  profile: {
    method: 'GET',
    path: `${API_PREFIX}/profile`,
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    session: 'required',
    success: {
      status: 200,
      name: 'OwnProfileResponse',
      schema: ownProfileResponseSchema,
    },
    errors: ['too_many_requests'],
  },
  saveProfile: {
    method: 'PUT',
    path: `${API_PREFIX}/profile`,
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    session: 'required',
    request: { name: 'SaveProfileRequest', schema: profileInputShapeSchema },
    success: {
      status: 200,
      name: 'Profile',
      schema: profileSchema,
    },
    // `invalid_request` also when the agreement to show the profile is needed and missing.
    errors: ['invalid_request', 'not_available', 'too_many_requests'],
  },
  deleteProfile: {
    method: 'DELETE',
    path: `${API_PREFIX}/profile`,
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    session: 'required',
    success: {
      status: 200,
      name: EMPTY_RESPONSE,
      schema: emptyResponseSchema,
    },
    errors: [],
  },
  members: {
    method: 'GET',
    path: `${API_PREFIX}/members`,
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    session: 'required',
    success: {
      status: 200,
      name: 'MembersResponse',
      schema: membersResponseSchema,
    },
    errors: ['not_available', 'too_many_requests'],
  },
  member: {
    method: 'GET',
    path: `${API_PREFIX}/members/{profileId}`,
    params: {
      profileId: {
        schema: opaqueIdSchema,
      },
    },
    clientIdentification: 'required',
    minimumVersionEnforced: true,
    session: 'required',
    success: {
      status: 200,
      name: 'Profile',
      schema: profileSchema,
    },
    // One answer, `not_found`, for a profile that is unknown, deleted, hidden or of a suspended member.
    errors: ['not_found', 'not_available', 'too_many_requests'],
  },
} as const satisfies Record<string, RouteDefinition>;

export type RouteName = keyof typeof routes;

/** The path of each route, for example `apiPaths.config` is `/v1/config`. */
export const apiPaths = {
  health: routes.health.path,
  readiness: routes.readiness.path,
  config: routes.config.path,
  checkInvitation: routes.checkInvitation.path,
  requestSignInCode: routes.requestSignInCode.path,
  verifySignInCode: routes.verifySignInCode.path,
  signOut: routes.signOut.path,
  account: routes.account.path,
  requestAccountDeletionCode: routes.requestAccountDeletionCode.path,
  deleteAccount: routes.deleteAccount.path,
  profile: routes.profile.path,
  saveProfile: routes.saveProfile.path,
  deleteProfile: routes.deleteProfile.path,
  members: routes.members.path,
  member: routes.member.path,
} as const satisfies Record<RouteName, string>;

/**
 * What identifies a route: its method and its path together, for example
 * `GET /v1/config`. Two routes may share a path when their methods differ.
 */
export function routeKey(route: Pick<RouteDefinition, 'method' | 'path'>): string {
  return `${route.method} ${route.path}`;
}

/** The names of the parameters a path holds, in the order they appear: `['profileId']`. */
export function pathParameterNames(path: string): string[] {
  return [...path.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)].map((match) => match[1] ?? '');
}

/**
 * Whether a value can fill a path parameter: anything but an empty value,
 * `.` and `..`. Encoding cannot make those safe: an empty one names the
 * route above, and a server or proxy that reads `%2E` as `.` (as RFC 3986
 * lets it) takes `%2E%2E` as "the one above". A value that cannot fill a
 * parameter names nothing, so a caller answers it as not found without
 * asking.
 */
export function isPathParameterValue(value: string): boolean {
  return value !== '' && value !== '.' && value !== '..';
}

/**
 * A route's path with each parameter filled in, encoded so that a value can
 * never add a segment, a query or a fragment. Throws when a parameter the
 * path holds is not given, or is a value no parameter can hold
 * (`isPathParameterValue`): a programming error, which a caller avoids by
 * checking first.
 */
export function fillPath(path: string, params: Readonly<Record<string, string>> = {}): string {
  return path.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (_whole, name: string) => {
    const value = Object.hasOwn(params, name) ? params[name] : undefined;
    if (value === undefined) throw new Error(`The path ${path} needs the parameter ${name}.`);
    if (!isPathParameterValue(value)) {
      throw new Error(
        `The parameter ${name} of ${path} is empty, "." or "..", which would name another path.`,
      );
    }
    // A `.` is encoded too, though that alone does not stop a dot-segment:
    // the value is never exactly `.` or `..` (checked above), and one that
    // only holds dots, such as `...`, is no dot-segment.
    return encodeURIComponent(value).replace(/\./g, '%2E');
  });
}

/**
 * Every error code a route can answer with: the ones particular to it, the
 * ones implied by its identification, version and session rules, and
 * `internal_error`, which any route can produce.
 */
export function routeErrorCodes(route: RouteDefinition): ErrorCode[] {
  const codes = new Set<ErrorCode>(route.errors);
  if (route.clientIdentification === 'required') codes.add('client_identification_required');
  if (route.minimumVersionEnforced) codes.add('update_required');
  if (route.session === 'required') codes.add('sign_in_required');
  codes.add('internal_error');
  return [...codes];
}
