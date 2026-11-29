import type { ApiError } from '@app/api-client';

import { t } from '../i18n';

/**
 * What to say when the API answered `too_many_requests`: how long to wait in
 * whole minutes, rounded up, when the API said, and "a while" when it did not.
 */
export function waitMessage(retryAfterSeconds: number | undefined): string {
  if (retryAfterSeconds === undefined) return t('member.error.tooManyRequests.later');
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return minutes === 1
    ? t('member.error.tooManyRequests.one')
    : t('member.error.tooManyRequests.many', { minutes });
}

/**
 * The message for a failure that is not about what the person typed: a limit
 * was reached, the service could not be reached, or something went wrong on
 * the way. Always plain wording from the catalogue, never a code or a
 * developer's message.
 */
export function problemMessage(error: ApiError): string {
  if (error.code === 'too_many_requests') {
    return waitMessage(error.source === 'server' ? error.retryAfterSeconds : undefined);
  }
  if (error.code === 'network_error' || error.code === 'timeout') {
    return t('member.cannotConnect.body');
  }
  return t('member.error.unexpected');
}
