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

/**
 * Answers 429 `too_many_requests` with the time to wait, in the body as
 * `retryAfterSeconds` and in the `Retry-After` header.
 */
export function sendTooManyRequests(c: AppContext, retryAfterSeconds: number) {
  const body: ErrorResponse = {
    code: 'too_many_requests',
    message: 'Too many requests. Wait before trying again.',
    requestId: c.get('requestId'),
    retryAfterSeconds,
  };
  c.header('Retry-After', String(retryAfterSeconds));
  return c.json(body, errorStatus.too_many_requests);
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

/**
 * The largest request body that is read, in bytes. The longest body the
 * contract describes is a few hundred bytes; this leaves room and no more.
 */
export const REQUEST_BODY_LIMIT_BYTES = 16 * 1024;

/**
 * The body of a request as text, or `undefined` when it is larger than the
 * limit. A body that says how long it is, is refused on that alone; one that
 * does not is read only up to the limit and then abandoned, so a caller
 * cannot make the service hold a body of any size in memory.
 */
async function readLimitedText(request: Request): Promise<string | undefined> {
  const declared = request.headers.get('Content-Length');
  if (declared !== null && !(Number(declared) <= REQUEST_BODY_LIMIT_BYTES)) return undefined;
  if (request.body === null) return '';

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > REQUEST_BODY_LIMIT_BYTES) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Whether a request says its body is JSON: `Content-Type: application/json`,
 * in any capitals, with or without parameters such as `charset=utf-8`. The
 * media type must be exactly that one: `text/plain`, a form, `text/json` and
 * `application/something+json` are not it, and neither is no header at all.
 */
function saysItsBodyIsJson(request: Request): boolean {
  const mediaType = (request.headers.get('Content-Type') ?? '').split(';')[0] ?? '';
  return mediaType.trim().toLowerCase() === 'application/json';
}

/**
 * The JSON body of a request, or `undefined` when there is none, it is not
 * JSON, or it is larger than `REQUEST_BODY_LIMIT_BYTES`. Give the result to
 * `parseInput`, which then refuses it as `invalid_request` like any other
 * input of the wrong shape.
 *
 * The request must say that its body is JSON. One that does not is refused
 * as `invalid_request` here, before a byte of the body is read. A page on
 * another site can make a browser send a form or plain text to any address
 * without asking first; it cannot make it send `application/json` without
 * the browser asking the API, which answers only the origins it was told
 * about. So this is a second lock on the door the client identification
 * headers already hold shut. Only a route that takes a body calls this, so a
 * request without a body to a route without one is not affected.
 */
export async function readJsonBody(c: AppContext): Promise<unknown> {
  if (!saysItsBodyIsJson(c.req.raw)) {
    throw new InvalidRequestError([
      { field: '(request)', message: 'Send the body with Content-Type: application/json.' },
    ]);
  }
  try {
    const text = await readLimitedText(c.req.raw);
    return text === undefined ? undefined : (JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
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
    logger.error('unhandled_error', { requestId: c.get('requestId'), ...describeFailure(thrown) });
    return sendError(c, 'internal_error', 'The request could not be served.');
  };
}

/** True for a failed database statement, whose message repeats the statement and its values. */
function carriesStatement(error: Error): boolean {
  return 'query' in error || 'params' in error;
}

/** The error code of a failure or of its cause, such as `ECONNREFUSED` or a Postgres code. */
function codeOf(error: Error): string | null {
  for (const candidate of [error, error.cause]) {
    const code = (candidate as { code?: unknown } | null | undefined)?.code;
    if (typeof code === 'string' && code !== '') return code;
  }
  return null;
}

/**
 * What is written to the log about an unexpected failure: its name and where
 * it was thrown, and its message unless that could hold personal data.
 *
 * A failed database statement is the case that could. The database layer
 * puts the statement and every value given to it in the message, and those
 * values include email addresses and the stored forms of codes and secrets.
 * For such a failure the message is left out: the log gets the error code
 * and the lines of the stack that say where, and nothing else.
 */
export function describeFailure(thrown: unknown): Record<string, string | null> {
  if (!(thrown instanceof Error)) {
    return {
      errorName: `thrown ${typeof thrown}`,
      stack: 'A value that is not an Error was thrown.',
    };
  }
  if (!carriesStatement(thrown)) {
    return { errorName: thrown.name, stack: thrown.stack ?? thrown.message };
  }
  const frames = (thrown.stack ?? '')
    .split('\n')
    .filter((line) => /^\s+at\s/.test(line))
    .join('\n');
  return {
    errorName: thrown.name,
    reason: codeOf(thrown),
    stack: `${thrown.name}: a database statement failed; its text and values are not logged\n${frames}`,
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
