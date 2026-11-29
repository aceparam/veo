import { sendError } from '../errors/index.ts';
import type { AppContext } from '../request-context/index.ts';

/** What a route that is in the contract but not built yet says to developers. */
export const NOT_IMPLEMENTED_MESSAGE = 'This route is not implemented yet.';

/**
 * Stands in for the handler of a route that is in the contract but not built
 * yet, so that the contract, the client and the app can be written against
 * the route before the API serves it.
 *
 * It answers 500 `internal_error`, the code every route already publishes for
 * a failure on the server. A code of its own would have to be taken out of
 * the contract again once the routes exist, and removing a code breaks
 * installed apps. It reads no input, so nothing sent to it is stored or
 * logged.
 *
 * Replace each use in `src/app.ts` with the real handler, and delete this
 * module with the last one.
 */
export function notImplementedHandler(c: AppContext) {
  return sendError(c, 'internal_error', NOT_IMPLEMENTED_MESSAGE);
}
