import type { ErrorCode, ErrorResponse, InvalidField } from '@app/contract';
import { errorStatus } from '@app/contract';
import type { ErrorHandler, MiddlewareHandler, NotFoundHandler } from 'hono';
import type { z } from 'zod';

import type { Logger } from '../logging/index.ts';
import type { AppContext, AppEnv } from '../request-context/index.ts';

/**
 * Answers with an error in the standard shape: `code`, `message` and the
 * request identifier, with the status the contract assigns to the code.
 *
 * `message` is written for developers and must be a fixed sentence. Never
 * pass an exception message, query text or anything else internal.
 */
export function sendError(
  c: AppContext,
  code: ErrorCode,
  message: string,
  fields?: readonly InvalidField[],
) {
  const body: ErrorResponse = {
    code,
    message,
    requestId: c.get('requestId'),
    ...(fields ? { fields: [...fields] } : {}),
  };
  return c.json(body, errorStatus[code]);
}

/** Request input failed validation. Answered with 400 `invalid_request` and the fields at fault. */
export class InvalidRequestError extends Error {
  readonly fields: readonly InvalidField[];

  constructor(fields: readonly InvalidField[]) {
    super('The request input is not valid.');
    this.name = 'InvalidRequestError';
    this.fields = fields;
  }
}

function fieldName(path: readonly PropertyKey[]): string {
  return path.length === 0 ? '(request)' : path.map(String).join('.');
}

function invalidFields(error: z.ZodError): InvalidField[] {
  const fields: InvalidField[] = [];
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      // A strict schema reports unknown keys on their parent; name each key.
      for (const key of issue.keys) {
        fields.push({ field: fieldName([...issue.path, key]), message: 'Unrecognised field.' });
      }
    } else {
      fields.push({ field: fieldName(issue.path), message: issue.message });
    }
  }
  return fields;
}

/**
 * Validates request input against a contract schema and returns the parsed
 * value. Throws `InvalidRequestError` naming every field that failed, which
 * the error handler turns into the 400 response.
 *
 * Request schemas are strict, so an unknown field is an error as well.
 */
export function parseInput<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
): z.infer<Schema> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new InvalidRequestError(invalidFields(parsed.error));
  return parsed.data;
}

/** Any path that is not a defined route. */
export const notFoundHandler: NotFoundHandler<AppEnv> = (c) =>
  sendError(c, 'not_found', 'There is no such route.');

/**
 * Turns anything thrown while serving a request into a response in the
 * standard shape. The cause of an unexpected failure goes to the log, tied to
 * the request identifier, and never to the client.
 */
function createFailureResponder(logger: Logger) {
  return (thrown: unknown, c: AppContext) => {
    if (thrown instanceof InvalidRequestError) {
      return sendError(c, 'invalid_request', thrown.message, thrown.fields);
    }
    const isError = thrown instanceof Error;
    logger.error('unhandled_error', {
      requestId: c.get('requestId'),
      errorName: isError ? thrown.name : `thrown ${typeof thrown}`,
      stack: isError
        ? (thrown.stack ?? thrown.message)
        : 'A value that is not an Error was thrown.',
    });
    return sendError(c, 'internal_error', 'The request could not be served.');
  };
}

/** Handles errors thrown by a handler or middleware. Register with `app.onError`. */
export function createErrorHandler(logger: Logger): ErrorHandler<AppEnv> {
  return createFailureResponder(logger);
}

/**
 * Catches what `app.onError` is never given: a thrown value that is not an
 * `Error`. Without it such a failure would escape as a bare 500 with no
 * request identifier and no standard body.
 */
export function failureGuard(logger: Logger): MiddlewareHandler<AppEnv> {
  const respond = createFailureResponder(logger);
  return async (c, next) => {
    try {
      await next();
    } catch (thrown) {
      c.res = respond(thrown, c);
    }
  };
}
