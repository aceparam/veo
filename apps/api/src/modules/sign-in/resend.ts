import { emailAddressSchema } from '@app/contract';

import { EMAIL_SEND_TIMEOUT_MS } from './deliver.ts';
import type { EmailSender } from './email.ts';

/**
 * Where the email delivery service takes an email. It is a constant on
 * purpose: no setting, and nothing else a person can configure, changes where
 * a sign-in code is sent.
 */
export const RESEND_SEND_URL = 'https://api.resend.com/emails';

/**
 * How this service names itself to the delivery service, which refuses a
 * request that does not say. It says nothing about the product.
 */
const USER_AGENT = 'app-api/1.0';

/**
 * The ways handing over an email can fail:
 *
 * - `refused`: the delivery service answered, and did not accept the email;
 * - `quota_exhausted`: it answered that no more may be sent for now (status
 *   429, which it gives when the day's or month's allowance is spent and when
 *   requests come too fast);
 * - `timeout`: it did not answer in the time allowed;
 * - `network`: no answer could be had at all, or the answer was a redirect.
 */
export const emailFailureKinds = ['refused', 'quota_exhausted', 'timeout', 'network'] as const;
export type EmailFailureKind = (typeof emailFailureKinds)[number];

const failureMessages: Record<EmailFailureKind, string> = {
  refused: 'The email delivery service did not accept the email.',
  quota_exhausted: 'The email delivery service accepts no more email for now.',
  timeout: 'The email delivery service did not answer in time.',
  network: 'The email delivery service could not be reached.',
};

/**
 * An email was not handed over. It carries the kind of failure and nothing
 * else: not what the delivery service answered, which can repeat the
 * address, and not the error underneath. `code` is what the log shows.
 */
export class EmailDeliveryError extends Error {
  readonly kind: EmailFailureKind;
  readonly code: `email_${EmailFailureKind}`;

  constructor(kind: EmailFailureKind) {
    super(failureMessages[kind]);
    this.name = 'EmailDeliveryError';
    this.kind = kind;
    this.code = `email_${kind}`;
  }
}

/**
 * The address a message was to go to is not one the service sends to. Every
 * address is checked when it is typed, so this means a fault in this
 * service. The address is not in the error.
 */
export class EmailRecipientError extends Error {
  constructor() {
    super('The recipient is not an address the service sends to.');
    this.name = 'EmailRecipientError';
  }
}

/**
 * The sender could not be built: the name or the address email is to be
 * sent from cannot be written into a "from" line as it is. `part` says
 * which. Neither value is in the error.
 */
export class EmailSenderLineError extends Error {
  readonly part: 'name' | 'address';

  constructor(part: 'name' | 'address') {
    super(
      part === 'name'
        ? "The name email is sent under may hold only unaccented letters and digits, in words joined by single spaces or single hyphens. It is the product name: the setting PRODUCT_NAME, or the message catalogue's own."
        : 'The address email is sent from is not one plain email address.',
    );
    this.name = 'EmailSenderLineError';
    this.part = part;
  }
}

/**
 * Words of unaccented letters and digits, joined by single spaces or single
 * hyphens. It is the form `@app/i18n` allows a supplied product name
 * (`productNameProblem`); a test holds the two together.
 */
const PLAIN_SENDER_NAME = /^[A-Za-z0-9]+(?:[ -][A-Za-z0-9]+)*$/;

/**
 * The "from" line the delivery service is given: the name people see in
 * their inbox, then the sending address in angle brackets.
 *
 * This is the one value the service writes in the form of an email header,
 * and the delivery service takes it apart again into a name and an address.
 * A name with a comma could become two senders there; one with an angle
 * bracket or a quotation mark, a different address; one with a line break, a
 * header of its own. So a name is not quoted or escaped here: anything but
 * unaccented letters and digits, in words joined by single spaces or single
 * hyphens, is refused, and the sender is not built. Such a name needs no
 * quoting, whoever reads the line: a hyphen, like a letter, is one of the
 * characters an unquoted name is made of. Quoting
 * would rest on how the delivery service reads a quoted name, which is not
 * something this service can check. The address must pass the contract's
 * grammar for an address, unchanged, which allows none of those characters
 * either.
 *
 * Throws `EmailSenderLineError`, which repeats neither value.
 */
export function senderLine(name: string, address: string): string {
  if (!PLAIN_SENDER_NAME.test(name)) throw new EmailSenderLineError('name');
  const parsed = emailAddressSchema.safeParse(address);
  if (!parsed.success || parsed.data !== address) throw new EmailSenderLineError('address');
  return `${name} <${parsed.data}>`;
}

export interface ResendSenderSettings {
  /** The credential the delivery service issued. */
  readonly apiKey: string;
  /** The name email is sent under: the product's display name. */
  readonly fromName: string;
  /** The address email is sent from, bare: `EMAIL_FROM`. */
  readonly from: string;
  /** The address a reply goes to: the contact address. */
  readonly replyTo: string;
}

/**
 * Sends through Resend: one HTTPS request for one email.
 *
 * - The recipient is a list of exactly one address, and that address is the
 *   one the code was requested for, after it has passed the contract's
 *   grammar once more. It is never built into a header by hand, so nothing
 *   typed as an address can add a recipient.
 * - The sender is the product's name and the sending address, put together
 *   by `senderLine` once, here, before anything is sent. A name or an
 *   address that cannot be written there safely means no sender at all: this
 *   function throws, and the service does not start.
 * - Plain text only, with replies directed to the contact address.
 * - A redirect is refused, so the credential goes to the one address above
 *   and nowhere else.
 * - There is no second attempt. "Send again" is the retry. A message that
 *   carries an idempotency key is sent with it, so that the delivery
 *   service accepts it once even when it is handed over again.
 * - The answer's body is not read. It can repeat the address, so it must not
 *   reach a log line or an error; only the status is looked at.
 *
 * `transport` is how the request is made. The service never passes it, so it
 * is Node's own `fetch`; a test passes one that leads to a stub. It is an
 * argument of this function and of nothing that reads settings.
 */
export function createResendEmailSender(
  settings: ResendSenderSettings,
  transport: typeof fetch = fetch,
): EmailSender {
  const from = senderLine(settings.fromName, settings.from);
  const headers = {
    Authorization: `Bearer ${settings.apiKey}`,
    'Content-Type': 'application/json',
    'User-Agent': USER_AGENT,
  };

  return {
    async send(message, signal) {
      const recipient = emailAddressSchema.safeParse(message.to);
      if (!recipient.success || recipient.data !== message.to) throw new EmailRecipientError();

      const limit = signal ?? AbortSignal.timeout(EMAIL_SEND_TIMEOUT_MS);
      let response: Response;
      try {
        response = await transport(RESEND_SEND_URL, {
          method: 'POST',
          redirect: 'error',
          signal: limit,
          headers:
            message.idempotencyKey === undefined
              ? headers
              : { ...headers, 'Idempotency-Key': message.idempotencyKey },
          body: JSON.stringify({
            from,
            to: [recipient.data],
            subject: message.subject,
            text: message.text,
            reply_to: settings.replyTo,
          }),
        });
      } catch {
        // What was thrown is dropped: only the kind of failure goes on.
        throw new EmailDeliveryError(limit.aborted ? 'timeout' : 'network');
      }

      // Let go of the answer without reading it.
      await response.body?.cancel().catch(() => undefined);
      if (response.ok) return;
      throw new EmailDeliveryError(response.status === 429 ? 'quota_exhausted' : 'refused');
    },
  };
}
