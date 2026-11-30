export type { CodeAttempt, MatchedCode, NewCode, SignUpDetails } from './codes.ts';
export {
  CODE_LIFETIME_MS,
  CODE_RETENTION_MS,
  consumeCode,
  discardCode,
  discardCodesFor,
  purgeCodes,
  storeCode,
  tryCode,
} from './codes.ts';
export type { Delivery, FreshCode } from './deliver.ts';
export {
  deliverCode,
  EMAIL_SEND_TIMEOUT_MS,
  EmailTimeoutError,
  freshCode,
  refuseUnstorableAddress,
} from './deliver.ts';
export type { EmailContact, EmailMessage, EmailSender } from './email.ts';
export {
  createDevelopmentEmailSender,
  deleteAccountEmail,
  DEVELOPMENT_EMAIL_EVENT,
  senderName,
  signInEmail,
} from './email.ts';
export type { EmailFailureKind, ResendSenderSettings } from './resend.ts';
export {
  createResendEmailSender,
  EmailDeliveryError,
  emailFailureKinds,
  EmailRecipientError,
  EmailSenderLineError,
  RESEND_SEND_URL,
  senderLine,
} from './resend.ts';
export type { EmailSenderChoice } from './sender.ts';
export { createConfiguredEmailSender } from './sender.ts';
export type { RequestCodeOptions } from './request-code.ts';
export { createRequestSignInCodeHandler } from './request-code.ts';
export type { VerifyCodeOptions } from './verify-code.ts';
export { createVerifySignInCodeHandler } from './verify-code.ts';
