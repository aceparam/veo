import { z } from 'zod';

/**
 * How many digits a sign-in code has. The same for signing in, signing up and
 * deleting an account. Every code the service issues has this many digits.
 */
export const SIGN_IN_CODE_LENGTH = 8;

/**
 * The lengths a code may have in a request. Six is still accepted for apps
 * built when codes had six digits, so that `/v1` changes only by adding;
 * none is issued any more, so a six-digit code is refused as not accepted,
 * like any wrong code. Clients send `SIGN_IN_CODE_LENGTH` digits.
 */
export const ACCEPTED_SIGN_IN_CODE_LENGTHS: readonly number[] = [6, SIGN_IN_CODE_LENGTH];

/** The most characters a code may have as typed, spaces and hyphens included. */
export const SIGN_IN_CODE_MAX_INPUT_LENGTH = 20;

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

/**
 * A code sent by email, as a person typed or pasted it.
 *
 * - First the raw text: ASCII digits, spaces and hyphens only, 6 to 20
 *   characters (`SIGN_IN_CODE_MAX_INPUT_LENGTH`). This is the pattern the
 *   published document carries. The length is limited before anything is
 *   dropped, so a hostile request stays small.
 * - Then the spaces and hyphens are dropped, and what is left must be six or
 *   eight digits (`ACCEPTED_SIGN_IN_CODE_LENGTHS`). Only `0` to `9` count as
 *   digits: digits of other scripts are refused, never mapped.
 *
 * The parsed value is the digits alone. The app does not use this schema to
 * judge what a person typed: it asks for exactly `SIGN_IN_CODE_LENGTH`
 * digits, so it never sends six.
 */
export const signInCodeSchema = z
  .string()
  .regex(new RegExp(`^[0-9 -]{6,${SIGN_IN_CODE_MAX_INPUT_LENGTH}}$`))
  .transform((typed) => typed.replace(/[ -]/g, ''))
  .pipe(z.string().regex(/^(?:[0-9]{6}|[0-9]{8})$/))
  .meta({
    description:
      'The eight-digit code sent by email. Spaces and hyphens are ignored. Six digits are also accepted in the shape of a request, for apps built when codes had six, but no such code is issued any more.',
  });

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
