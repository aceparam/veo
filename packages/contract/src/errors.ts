import { z } from 'zod';

import { opaqueIdSchema } from './identifiers.ts';

/**
 * Every error code the API can return. The list is closed: clients switch on
 * these codes and never on message text. Adding a code is a compatible
 * change; removing or renaming one breaks installed apps.
 */
export const errorCodes = [
  'not_found',
  'invalid_request',
  'internal_error',
  'not_ready',
  'client_identification_required',
  'update_required',
  'sign_in_required',
  'too_many_requests',
  'code_not_accepted',
  'invitation_not_valid',
  'not_available',
] as const;
export type ErrorCode = (typeof errorCodes)[number];
export const errorCodeSchema = z.enum(errorCodes);

/** The HTTP status the API sends with each error code. */
export const errorStatus = {
  not_found: 404,
  invalid_request: 400,
  internal_error: 500,
  not_ready: 503,
  client_identification_required: 400,
  update_required: 426,
  sign_in_required: 401,
  too_many_requests: 429,
  code_not_accepted: 400,
  invitation_not_valid: 400,
  // A feature that is switched off: the route exists, and is not offered now.
  not_available: 404,
} as const satisfies Record<ErrorCode, number>;

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (errorCodes as readonly string[]).includes(value);
}

/** One input field that failed validation. */
export const invalidFieldSchema = z.object({
  field: z.string().meta({ description: 'Name or path of the invalid input field.' }),
  message: z.string().meta({ description: 'What is wrong with the field, for developers.' }),
});
export type InvalidField = z.infer<typeof invalidFieldSchema>;

/**
 * The body of every error response.
 *
 * `message` is for developers and logs. Wording shown to people comes from
 * the message catalogue, chosen by `code`.
 */
export const errorResponseSchema = z.object({
  code: errorCodeSchema,
  message: z.string().meta({ description: 'Explanation for developers. Not shown to people.' }),
  requestId: opaqueIdSchema,
  fields: z
    .array(invalidFieldSchema)
    .optional()
    .meta({ description: 'Present with invalid_request: each input field that failed.' }),
  retryAfterSeconds: z.number().min(0).optional().meta({
    description: 'Present with too_many_requests: whole seconds to wait before trying again.',
  }),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

/**
 * An error response as a released client reads it. A newer server may send a
 * code this build has never heard of, so the code is accepted as any string;
 * check it with `isErrorCode` before switching on it.
 */
export const receivedErrorResponseSchema = errorResponseSchema.extend({ code: z.string() });
export type ReceivedErrorResponse = z.infer<typeof receivedErrorResponseSchema>;
