import { performance } from 'node:perf_hooks';

import { errorStatus } from '@app/contract';

import { InvalidRequestError } from '../errors/index.ts';
import type { Logger } from '../logging/index.ts';
import type { AppContext } from '../request-context/index.ts';

/**
 * The fixed time, in milliseconds, before which the routes that request or
 * verify a code, or confirm a deletion, give no answer (decision 3 of
 * `harden-sign-in`): longer than the slowest normal answer, so that how long
 * an answer takes does not depend on what it means. `SIGN_IN_ANSWER_FLOOR_MS`
 * replaces it, within the bounds below.
 */
export const DEFAULT_SIGN_IN_ANSWER_FLOOR_MS = 500;
export const SIGN_IN_ANSWER_FLOOR_MIN_MS = 100;
export const SIGN_IN_ANSWER_FLOOR_MAX_MS = 3000;

/** The event logged when the work behind an answer took longer than the floor. */
export const LATE_ANSWER_EVENT = 'sign_in_answer_late';

/** Waits so many milliseconds. Passed in so that a test can watch or skip it. */
export type Sleep = (milliseconds: number) => Promise<void>;

export const realSleep: Sleep = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

export interface AnswerFloorOptions {
  /** The floor. `0` answers at once, as the test app does unless a test asks for one. */
  readonly floorMs: number;
  /** The route, as `routeKey` gives it, for the late-answer line. */
  readonly route: string;
  readonly logger: Logger;
  readonly sleep?: Sleep;
  /** A monotonic clock in milliseconds. Never the injected `Clock`, which tests freeze. */
  readonly now?: () => number;
}

/**
 * Wraps a handler so that it answers no sooner than `floorMs` after it was
 * called, whatever it found:
 *
 * - a refusal of the request's shape (`InvalidRequestError`) is rethrown at
 *   once: it is decided from the request alone;
 * - a 429 is sent at once, whichever limit gave it: each is decided the same
 *   way for any address;
 * - every other answer, the success answer and a thrown error included, is
 *   held until the floor has passed.
 *
 * When the work took longer than the floor, the answer is sent at once and
 * one line names the route, and nothing else, so that late answers can be
 * counted (`pilot-diagnose` does).
 */
export function answerNoSoonerThan<Rest extends unknown[]>(
  options: AnswerFloorOptions,
  handler: (c: AppContext, ...rest: Rest) => Response | Promise<Response>,
): (c: AppContext, ...rest: Rest) => Promise<Response> {
  const sleep = options.sleep ?? realSleep;
  const now = options.now ?? (() => performance.now());

  return async (c, ...rest) => {
    const started = now();
    let sendAtOnce = false;
    try {
      const response = await handler(c, ...rest);
      if (response.status === errorStatus.too_many_requests) sendAtOnce = true;
      return response;
    } catch (error) {
      if (error instanceof InvalidRequestError) sendAtOnce = true;
      throw error;
    } finally {
      if (!sendAtOnce && options.floorMs > 0) {
        let remaining = options.floorMs - (now() - started);
        if (remaining <= 0) {
          options.logger.info(LATE_ANSWER_EVENT, { route: options.route });
        }
        // A timer may fire up to a millisecond early, so the time is looked
        // at again until the whole floor has passed.
        while (remaining > 0) {
          await sleep(Math.ceil(remaining));
          remaining = options.floorMs - (now() - started);
        }
      }
    }
  };
}
