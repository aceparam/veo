// examples/server.ts
// How the API uses the contract to check who is calling and to answer in the
// standard error shape. `getHeader` is whatever the server framework offers
// for reading a request header.
import type { ErrorCode, ErrorResponse, MinimumVersions } from '@app/contract';
import { errorStatus, isUpdateRequired, readClientIdentification } from '@app/contract';

function refuse(code: ErrorCode, message: string, requestId: string) {
  const body: ErrorResponse = { code, message, requestId };
  return { status: errorStatus[code], body };
}

/** Returns the error to send, or `null` when the request may proceed. */
export function checkClient(
  getHeader: (name: string) => string | undefined,
  minimumVersions: MinimumVersions,
  requestId: string,
) {
  const result = readClientIdentification(getHeader);
  if (!result.ok) {
    const headers = result.problems.map((problem) => problem.header).join(', ');
    return refuse('client_identification_required', `Send ${headers}.`, requestId);
  }
  if (isUpdateRequired(result.identification, minimumVersions)) {
    return refuse('update_required', 'This app version is no longer supported.', requestId);
  }
  return null;
}
