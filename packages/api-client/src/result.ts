import type { ErrorCode, InvalidField } from '@app/contract';

/** Failures that happen before a usable answer arrives. The API never sends these. */
export const clientFailureCodes = ['timeout', 'network_error', 'unexpected_response'] as const;
export type ClientFailureCode = (typeof clientFailureCodes)[number];

/** The API answered with an error response in the standard shape. */
export interface ServerError {
  readonly source: 'server';
  readonly code: ErrorCode;
  readonly status: number;
  /** For developers and logs. Never show it to people; choose wording by `code`. */
  readonly message: string;
  readonly requestId: string;
  /** Present with `invalid_request`. */
  readonly fields?: readonly InvalidField[];
  /** Present with `too_many_requests`: whole seconds to wait before trying again. */
  readonly retryAfterSeconds?: number;
}

/**
 * No usable answer arrived:
 *
 * - `timeout`: the request was abandoned after the fixed time limit.
 * - `network_error`: the request could not be sent or the connection failed.
 * - `unexpected_response`: something answered, but not in the shape of the
 *   contract (for example a proxy error page, or an error code this build
 *   does not know).
 */
export interface ClientFailure {
  readonly source: 'client';
  readonly code: ClientFailureCode;
  /** The HTTP status, when there was a response. */
  readonly status?: number;
}

export type ApiError = ServerError | ClientFailure;

/** Every call resolves to one of these. Calls do not throw for failed requests. */
export type ApiResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: ApiError };
