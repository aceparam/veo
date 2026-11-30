// examples/route.ts
// How the API serves a route from the contract's table: the method, the path,
// the request schema and the success status all come from the route's entry.
import type { ErrorCode } from '@app/contract';
import { errorStatus, routeErrorCodes, routeKey, routes } from '@app/contract';

const route = routes.verifySignInCode;

/** "POST /v1/sign-in/sessions": a route is its method and its path together. */
export const key = routeKey(route);

/** Reads the body strictly: a field the contract does not define is refused. */
export function readBody(json: unknown) {
  const parsed = route.request.schema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** The status to answer with: the route's own for a success, the code's for an error. */
export function statusFor(outcome: 'success' | ErrorCode): number {
  if (outcome === 'success') return route.success.status;
  if (!routeErrorCodes(route).includes(outcome)) {
    throw new Error(`${key} does not publish ${outcome}`);
  }
  return errorStatus[outcome];
}
