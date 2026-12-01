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
  withTimeout,
} from './deliver.ts';
export type { EmailContact, EmailMessage, EmailSender, EmailWording } from './email.ts';
export {
  createDevelopmentEmailSender,
  createEmailWording,
  DEVELOPMENT_EMAIL_EVENT,
} from './email.ts';
export type { EmailAnswerClass, EmailFailureKind, ResendSenderSettings } from './resend.ts';
export {
  createResendEmailSender,
  EmailDeliveryError,
  emailAnswerClasses,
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
