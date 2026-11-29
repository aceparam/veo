import type { EmailSender } from './email.ts';
import { createDevelopmentEmailSender } from './email.ts';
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
 * real one its three settings and nothing more: no address to send to and no
 * way of making the request can come from configuration.
 */
export function createConfiguredEmailSender(configuration: EmailSenderChoice): EmailSender {
  if (configuration.emailSender === 'development') return createDevelopmentEmailSender();
  // The configuration has already refused to load without them.
  if (!configuration.resend) throw new Error('The resend sender has no settings.');
  return createResendEmailSender({
    apiKey: configuration.resend.apiKey,
    from: configuration.resend.from,
    replyTo: configuration.contact.email,
  });
}
