import { SIGN_IN_CODE_LIFETIME_MINUTES } from '@app/contract';
import type { MessageKey, Translator } from '@app/i18n';
import { createTranslator } from '@app/i18n';

/** An email as plain text. There is no HTML part, so no image and no link can be hidden in it. */
export interface EmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  /**
   * A key that makes the delivery service accept this one email once, even
   * when it is handed over again: a notice sent again after an attempt whose
   * outcome is not known (`members:notify`). Derived from nothing that names
   * the person. Not given for a sign-in code, which "Send again" replaces.
   */
  readonly idempotencyKey?: string;
}

/**
 * How the service sends email. There are two senders: the development sender
 * below, which prints, and the one in `resend.ts`, which hands the message to
 * the email delivery service. The tests use one that records.
 */
export interface EmailSender {
  /**
   * Resolves when the message has been accepted for delivery, and rejects
   * when it has not. `signal` is aborted when the time allowed for sending is
   * over: a sender that talks to another machine stops then.
   */
  send(message: EmailMessage, signal?: AbortSignal): Promise<void>;
}

/** How to reach the operator. Every email ends with it. */
export interface EmailContact {
  readonly email: string;
  readonly replyDays: number;
}

/** What the development sender writes as the `event` of its line. */
export const DEVELOPMENT_EMAIL_EVENT = 'development_email';

const writeToStandardOutput = (line: string) => {
  process.stdout.write(`${line}\n`);
};

/**
 * Sends nothing. It prints each message, with its code, to standard output
 * as one JSON line: `{"event":"development_email","to":…,"subject":…,"text":…}`,
 * for a developer or an integration test to read.
 *
 * This is the one place where an address and a code are written out, and it
 * is not the log: the logger is never given either. The configuration
 * refuses this sender unless the service listens on this machine alone.
 */
export function createDevelopmentEmailSender(
  write: (line: string) => void = writeToStandardOutput,
): EmailSender {
  return {
    send(message) {
      write(
        JSON.stringify({
          event: DEVELOPMENT_EMAIL_EVENT,
          to: message.to,
          subject: message.subject,
          text: message.text,
        }),
      );
      return Promise.resolve();
    },
  };
}

/**
 * The catalogue entries of one email, a paragraph each, in the order they
 * are sent.
 *
 * A locked phone and the delivery service's own list of sent emails both
 * show how a message starts, about 50 to 140 characters of it. So the three
 * paragraphs before the code say nothing: no code, no product name, nothing
 * about what the product is or what the code is for. Together they are
 * longer than 150 characters, and the tests hold the catalogue to that.
 */
interface CodeEmailWording {
  readonly subject: MessageKey;
  /** The first line of the body. */
  readonly opening: MessageKey;
  /** How long the code works. */
  readonly validity: MessageKey;
  /** That the code is to be given to nobody, us included. */
  readonly neverShare: MessageKey;
  /** The line with the code, and the first to name the product. */
  readonly code: MessageKey;
  readonly notRequested: MessageKey;
}

const signInWording: CodeEmailWording = {
  subject: 'email.signIn.subject',
  opening: 'email.signIn.opening',
  validity: 'email.signIn.validity',
  neverShare: 'email.signIn.neverShare',
  code: 'email.signIn.code',
  notRequested: 'email.signIn.notRequested',
};

const deleteAccountWording: CodeEmailWording = {
  subject: 'email.deleteAccount.subject',
  opening: 'email.deleteAccount.opening',
  validity: 'email.deleteAccount.validity',
  neverShare: 'email.deleteAccount.neverShare',
  code: 'email.deleteAccount.code',
  notRequested: 'email.deleteAccount.notRequested',
};

function codeEmail(
  t: Translator['t'],
  wording: CodeEmailWording,
  to: string,
  code: string,
  contact: EmailContact,
): EmailMessage {
  return {
    to,
    // The subject takes no values: it cannot contain the code.
    subject: t(wording.subject),
    text: [
      // Before the code: what a lock screen shows. None of the three is
      // given the code, so it cannot be in them.
      t(wording.opening),
      t(wording.validity, { minutes: SIGN_IN_CODE_LIFETIME_MINUTES }),
      t(wording.neverShare),
      // The code, on a line that ends with it.
      t(wording.code, { code }),
      // After the code, as before.
      t(wording.notRequested),
      t('email.contact.address', { contactAddress: contact.email }),
      contact.replyDays === 1
        ? t('email.contact.replyTime.one')
        : t('email.contact.replyTime.many', { days: contact.replyDays }),
    ].join('\n\n'),
  };
}

/**
 * The emails the service sends, worded under one product name, and the name
 * they are sent under. Both come from one lookup, so the sender's name and
 * the name in the text cannot differ.
 */
export interface EmailWording {
  /** The name email is sent under: the product's display name. */
  readonly senderName: string;
  /** The email carrying a code to sign in or to finish creating an account. */
  readonly signInEmail: (to: string, code: string, contact: EmailContact) => EmailMessage;
  /** The email carrying a code to confirm deleting an account, in its own wording. */
  readonly deleteAccountEmail: (to: string, code: string, contact: EmailContact) => EmailMessage;
}

/**
 * The emails under the product name the service was given in its
 * configuration (`PRODUCT_NAME`), or, with none, under the message
 * catalogue's own name. The running service calls this in one place per
 * use, each time with the configuration's value.
 *
 * English is the only catalogue so far, and the service does not know a
 * person's language before they have an account.
 */
export function createEmailWording(productName?: string | null): EmailWording {
  const { t } = createTranslator('en', undefined, { productName });
  return {
    senderName: t('product.name'),
    signInEmail: (to, code, contact) => codeEmail(t, signInWording, to, code, contact),
    deleteAccountEmail: (to, code, contact) =>
      codeEmail(t, deleteAccountWording, to, code, contact),
  };
}
