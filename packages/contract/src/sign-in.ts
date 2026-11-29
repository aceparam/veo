import { z } from 'zod';

/** How many digits a sign-in code has. The same for signing in, signing up and deleting an account. */
export const SIGN_IN_CODE_LENGTH = 6;

/** How long a code can be used after it was requested. The app counts this down itself. */
export const SIGN_IN_CODE_LIFETIME_MINUTES = 10;

/** The longest email address the API accepts. */
export const EMAIL_ADDRESS_MAX_LENGTH = 254;

/**
 * What an email address must look like, once surrounding spaces are dropped:
 *
 * - before the `@`, one or more of: unaccented letters, digits and
 *   `.` `_` `%` `+` `-`;
 * - after it, labels of unaccented letters, digits and `-`, joined by dots,
 *   with at least one dot, and a last label of two or more letters.
 *
 * This is deliberately narrower than what the standards allow. It leaves out
 * everything that means something in the header of an email (`,` `;` `<` `>`
 * `"` `(` `)` and spaces), every control character, and all text outside
 * ASCII, lone surrogates included, so that one mailbox cannot be written two
 * ways and nothing typed here can alter a message that is sent to it. An
 * address this refuses cannot be used with the service.
 *
 * A label after the `@` is never empty, so a domain cannot begin or end with
 * a dot or hold two in a row. Nothing more is checked: dots are not policed
 * before the `@`, nor hyphens at the ends of a label. Whether an address can
 * receive mail is proved by the code sent to it.
 *
 * Capitals are allowed here and lowered afterwards. The check comes before
 * the lowering on purpose: a few characters outside ASCII become ASCII
 * letters when lowered (the Kelvin sign becomes `k`), and would otherwise
 * slip through.
 */
const EMAIL_ADDRESS_SHAPE = /^[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}$/;

/**
 * An email address as a person types it. Only its shape is checked, against
 * `EMAIL_ADDRESS_SHAPE` above: the app uses this same schema to answer beside
 * the field, and the API checks again.
 *
 * Surrounding spaces are dropped and capitals are lowered, so the same
 * address typed differently is the same address. The parsed value is that
 * normalised form.
 */
export const emailAddressSchema = z
  .string()
  .trim()
  .max(EMAIL_ADDRESS_MAX_LENGTH)
  .regex(EMAIL_ADDRESS_SHAPE)
  .toLowerCase()
  .meta({
    description:
      'An email address: before the @, unaccented letters, digits and . _ % + -; after it, labels of unaccented letters, digits and -, joined by dots, the last of at least two letters. Surrounding spaces and the difference between capital and small letters are ignored.',
  });

/**
 * An invitation code as it was issued: the text after `#` in an invitation
 * link, or the code pasted into the app. It is opaque. The length limit only
 * keeps a hostile request small.
 */
export const invitationCodeSchema = z.string().trim().min(1).max(200).meta({
  description: 'An invitation code exactly as it was issued. Its internal form can change.',
});

/** A code sent by email: six digits. Surrounding spaces are dropped. */
export const signInCodeSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{6}$/)
  .meta({ description: 'The six-digit code sent by email.' });

/**
 * The version of a document or of a piece of wording, as `GET /v1/config`
 * gives it in `documents`. The app sends back the version it showed.
 */
export const documentVersionSchema = z.string().min(1).max(64);

/**
 * The three things a person agrees to at sign-up, each as the version of
 * what they were shown when they ticked its box:
 *
 * - `age18OrOver`: the declaration of being 18 or older, at
 *   `documents.ageDeclaration.version`;
 * - `emailUse`: consent to the email address being used to create the account,
 *   to sign in and to send essential messages about the account, at
 *   `documents.privacyNotice.version`, the notice that describes that use;
 * - `terms`: acceptance of the terms, at `documents.terms.version`.
 *
 * Sending a version states that the box was ticked. All three are required.
 */
export const acceptedAgreementsSchema = z.strictObject({
  age18OrOver: documentVersionSchema.meta({
    description: 'Version of the age declaration the person made: documents.ageDeclaration.',
  }),
  emailUse: documentVersionSchema.meta({
    description:
      'Version of the privacy notice shown when the person consented to the use of their email address: documents.privacyNotice.',
  }),
  terms: documentVersionSchema.meta({
    description: 'Version of the terms the person accepted: documents.terms.',
  }),
});
export type AcceptedAgreements = z.infer<typeof acceptedAgreementsSchema>;

/** `POST /v1/invitations/check`. */
export const checkInvitationRequestSchema = z.strictObject({
  invitationCode: invitationCodeSchema,
});
export type CheckInvitationRequest = z.input<typeof checkInvitationRequestSchema>;

/** What a request for a code adds when the person is creating an account. */
export const signUpSchema = z.strictObject({
  invitationCode: invitationCodeSchema,
  agreements: acceptedAgreementsSchema,
});

/**
 * `POST /v1/sign-in/codes`. With `email` alone it asks for a code to sign in.
 * With `signUp` it asks for a code to create an account, and must carry the
 * invitation and all three agreements.
 *
 * The answer is the same whatever the address: 202 and an empty body.
 */
export const signInCodeRequestSchema = z.strictObject({
  email: emailAddressSchema,
  signUp: signUpSchema.optional().meta({
    description:
      'Present when the person is creating an account: their invitation and what they agreed to.',
  }),
});
export type SignInCodeRequest = z.input<typeof signInCodeRequestSchema>;
