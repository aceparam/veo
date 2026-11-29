import type { EmailSender } from './email.ts';
import { createDevelopmentEmailSender, senderName } from './email.ts';
import { createResendEmailSender } from './resend.ts';

/** What the choice of sender is made from. All of it comes from the validated configuration. */
export interface EmailSenderChoice {
  readonly emailSender: 'development' | 'resend';
  readonly resend: { readonly apiKey: string; readonly from: string } | null;
  readonly contact: { readonly email: string };
}

/**
 * The sender the service runs with, as its configuration chose it. This is
 * the only place the running service creates a sender, and it passes the
 * real one its three settings and the product's name from the message
 * catalogue, and nothing more: no address to send to and no way of making
 * the request can come from configuration.
 *
 * The name is not a setting. It is the one the emails themselves use, so
 * the sender's name and the name in the text cannot differ. Should the
 * catalogue's name ever be one that cannot be written before an address,
 * this throws (`EmailSenderLineError`) and the service does not start.
 */
export function createConfiguredEmailSender(configuration: EmailSenderChoice): EmailSender {
  if (configuration.emailSender === 'development') return createDevelopmentEmailSender();
  // The configuration has already refused to load without them.
  if (!configuration.resend) throw new Error('The resend sender has no settings.');
  return createResendEmailSender({
    apiKey: configuration.resend.apiKey,
    fromName: senderName(),
    from: configuration.resend.from,
    replyTo: configuration.contact.email,
  });
}
