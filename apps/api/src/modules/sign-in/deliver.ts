import type { Executor } from '../database/index.ts';
import { InvalidRequestError } from '../errors/index.ts';
import type { CodePurpose } from '../secrets/index.ts';
import { generateSignInCode, signInCodeHmac } from '../secrets/index.ts';
import type { NewCode } from './codes.ts';
import { discardCode, storeCode } from './codes.ts';
import type { EmailMessage, EmailSender } from './email.ts';

/** How long sending one email may take before it counts as failed. */
export const EMAIL_SEND_TIMEOUT_MS = 20_000;

/**
 * Refuses an address that holds a control character. The contract's grammar
 * for an address already leaves these out, with everything else that is not
 * plain ASCII; this stays as a second check where the address is about to be
 * stored and sent to, because the database cannot store one of them at all.
 * Refusing it here is a decision about the request's shape alone, like the
 * rest of the validation.
 */
export function refuseUnstorableAddress(email: string): void {
  if (/\p{Cc}/u.test(email)) {
    throw new InvalidRequestError([{ field: 'email', message: 'Not an email address.' }]);
  }
}

/** A code that was just generated, with the form in which it would be stored for each purpose. */
export interface FreshCode {
  /** The eight digits. They go into the email and nowhere else. */
  readonly code: string;
  readonly hmac: Readonly<Record<CodePurpose, string>>;
}

/**
 * Generates a code for an address and computes its stored form for every
 * purpose. All of them are computed every time, so the work does not depend
 * on which, if any, will be used.
 */
export function freshCode(key: string, email: string): FreshCode {
  const code = generateSignInCode();
  const hmacFor = (purpose: CodePurpose) => signInCodeHmac(key, { purpose, email, code });
  return {
    code,
    hmac: {
      sign_in: hmacFor('sign_in'),
      sign_up: hmacFor('sign_up'),
      delete_account: hmacFor('delete_account'),
    },
  };
}

export interface Delivery {
  readonly db: Executor;
  readonly emailSender: EmailSender;
  /** Replaces `EMAIL_SEND_TIMEOUT_MS`. For tests. */
  readonly sendTimeoutMs?: number;
}

/** The email was not accepted within the time allowed. */
export class EmailTimeoutError extends Error {
  /** The kind of failure, for the log. */
  readonly code = 'email_timeout';

  constructor() {
    super('The email was not accepted in time.');
    this.name = 'EmailTimeoutError';
  }
}

/**
 * Gives a send the time allowed and no more. When the time is over the send
 * counts as failed and its signal is aborted, so a sender that is waiting on
 * another machine gives up the connection. A sender that takes no notice of
 * the signal is left to finish or fail on its own; either way its result no
 * longer matters.
 */
export function withTimeout(
  send: (signal: AbortSignal) => Promise<void>,
  timeoutMs: number,
): Promise<void> {
  const limit = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new EmailTimeoutError();
      reject(error);
      limit.abort(error);
    }, timeoutMs);
  });
  // Inside the chain, so a sender that throws at once is handled like one that rejects.
  const sending = Promise.resolve().then(() => send(limit.signal));
  sending.catch(() => undefined);
  return Promise.race([sending, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Stores a code and sends the email that carries it, in that order, so that
 * a code which arrives always works. When the email is not accepted, or not
 * in time, the code is removed again: nobody holds it, and no record of the
 * address is left behind. The failure is then thrown on, for the background
 * helper to log.
 *
 * Runs after the response, never before it.
 */
export async function deliverCode(
  delivery: Delivery,
  code: NewCode,
  message: EmailMessage,
): Promise<void> {
  const id = await storeCode(delivery.db, code);
  try {
    await withTimeout(
      (signal) => delivery.emailSender.send(message, signal),
      delivery.sendTimeoutMs ?? EMAIL_SEND_TIMEOUT_MS,
    );
  } catch (error) {
    await discardCode(delivery.db, id);
    throw error;
  }
}
