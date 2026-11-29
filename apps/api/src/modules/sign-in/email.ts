import { SIGN_IN_CODE_LIFETIME_MINUTES } from '@app/contract';
import type { MessageKey } from '@app/i18n';
import { createTranslator } from '@app/i18n';

/** An email as plain text. There is no HTML part, so no image and no link can be hidden in it. */
export interface EmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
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

// English is the only catalogue so far, and the service does not know a
// person's language before they have an account.
const { t } = createTranslator('en');

/** The catalogue entries of one email, a paragraph each. */
interface CodeEmailWording {
  readonly subject: MessageKey;
  /**
   * The first line of the body. It says nothing: no code and no product
   * name. A locked phone and the delivery service's own list of sent emails
   * both show how a message starts.
   */
  readonly opening: MessageKey;
  readonly code: MessageKey;
  readonly validity: MessageKey;
  readonly neverShare: MessageKey;
  readonly notRequested: MessageKey;
}

const signInWording: CodeEmailWording = {
  subject: 'email.signIn.subject',
  opening: 'email.signIn.opening',
  code: 'email.signIn.code',
  validity: 'email.signIn.validity',
  neverShare: 'email.signIn.neverShare',
  notRequested: 'email.signIn.notRequested',
};

const deleteAccountWording: CodeEmailWording = {
  subject: 'email.deleteAccount.subject',
  opening: 'email.deleteAccount.opening',
  code: 'email.deleteAccount.code',
  validity: 'email.deleteAccount.validity',
  neverShare: 'email.deleteAccount.neverShare',
  notRequested: 'email.deleteAccount.notRequested',
};

function codeEmail(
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
      // Takes no values either: the code cannot be in the first line.
      t(wording.opening),
      t(wording.code, { code }),
      t(wording.validity, { minutes: SIGN_IN_CODE_LIFETIME_MINUTES }),
      t(wording.neverShare),
      t(wording.notRequested),
      t('email.contact.address', { contactAddress: contact.email }),
      contact.replyDays === 1
        ? t('email.contact.replyTime.one')
        : t('email.contact.replyTime.many', { days: contact.replyDays }),
    ].join('\n\n'),
  };
}

/** The email carrying a code to sign in or to finish creating an account. */
export function signInEmail(to: string, code: string, contact: EmailContact): EmailMessage {
  return codeEmail(signInWording, to, code, contact);
}

/** The email carrying a code to confirm deleting an account, in its own wording. */
export function deleteAccountEmail(to: string, code: string, contact: EmailContact): EmailMessage {
  return codeEmail(deleteAccountWording, to, code, contact);
}
