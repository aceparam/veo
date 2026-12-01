import type { EmailSender } from './email.ts';
import { createDevelopmentEmailSender, createEmailWording } from './email.ts';
import { createResendEmailSender } from './resend.ts';

/** What the choice of sender is made from. All of it comes from the validated configuration. */
export interface EmailSenderChoice {
  readonly emailSender: 'development' | 'resend';
  readonly resend: { readonly apiKey: string; readonly from: string } | null;
  readonly contact: { readonly email: string };
  /** The product's name as the deployment gave it, or `null` for the message catalogue's own. */
  readonly productName: string | null;
}

/**
 * The sender the service runs with, as its configuration chose it. This is
 * the only place the running service creates a sender, and it passes the
 * real one its three settings and the product's name, and nothing more: no
 * address to send to and no way of making the request can come from
 * configuration.
 *
 * The name is the one the emails themselves are worded under: the
 * deployment's `PRODUCT_NAME`, through the same lookup as the text
 * (`createEmailWording`), so the sender's name and the name in the text
 * cannot differ. The configuration has already refused a name that cannot
 * be written before an address; should one get this far all the same, this
 * throws (`EmailSenderLineError`) and the service does not start.
 */
export function createConfiguredEmailSender(configuration: EmailSenderChoice): EmailSender {
  if (configuration.emailSender === 'development') return createDevelopmentEmailSender();
  // The configuration has already refused to load without them.
  if (!configuration.resend) throw new Error('The resend sender has no settings.');
  return createResendEmailSender({
    apiKey: configuration.resend.apiKey,
    fromName: createEmailWording(configuration.productName).senderName,
    from: configuration.resend.from,
    replyTo: configuration.contact.email,
  });
}
