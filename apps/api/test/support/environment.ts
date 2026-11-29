import { MEMBER_ORIGIN, SITE_ORIGIN, TEST_DOCUMENTS, TEST_SIGN_IN_CODE_KEY } from './app.ts';

export { TEST_SIGN_IN_CODE_KEY } from './app.ts';

/**
 * Everything the service needs from its environment except the database,
 * which each test chooses. With it the real service starts, listening on
 * this machine alone.
 */
export const serviceEnvironment = {
  CORS_ALLOWED_ORIGINS: `${MEMBER_ORIGIN},${SITE_ORIGIN}`,
  MINIMUM_VERSION_ANDROID: '1.4.0',
  MINIMUM_VERSION_IOS: '1.2.0',
  SIGN_IN_CODE_KEY: TEST_SIGN_IN_CODE_KEY,
  EMAIL_SENDER: 'development',
  MEMBER_APP_ORIGIN: MEMBER_ORIGIN,
  MEMBER_APP_URL: `${MEMBER_ORIGIN}/`,
  CONTACT_EMAIL: 'help@example.com',
  CONTACT_REPLY_DAYS: '3',
} as const;

/** The five variables that describe the documents shown at sign-up. */
export const documentEnvironment = {
  DOCUMENT_TERMS_VERSION: TEST_DOCUMENTS.terms.version,
  DOCUMENT_TERMS_URL: TEST_DOCUMENTS.terms.url,
  DOCUMENT_PRIVACY_NOTICE_VERSION: TEST_DOCUMENTS.privacyNotice.version,
  DOCUMENT_PRIVACY_NOTICE_URL: TEST_DOCUMENTS.privacyNotice.url,
  DOCUMENT_AGE_DECLARATION_VERSION: TEST_DOCUMENTS.ageDeclaration.version,
} as const;
