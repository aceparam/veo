import { z } from 'zod';

import { signInCodeSchema } from './sign-in.ts';

/**
 * How long the closed-account record is kept after an account is deleted,
 * before it is deleted too. The delete screen states this number and the API
 * purges by it, so both take it from here.
 */
export const CLOSED_ACCOUNT_RETENTION_DAYS = 180;

/**
 * For how many days, at most, the company that delivers our emails keeps its
 * own record of an email it sent for us, with the address it went to. The
 * delete-account screen states this number, because deleting an account
 * cannot remove that record. It is that company's period and not a setting
 * of this service: change it only when the delivery service or its period
 * changes, together with the privacy notice.
 */
export const EMAIL_SERVICE_RETENTION_DAYS = 30;

/**
 * The country the company that delivers our emails is in, as a two-letter
 * code. The sign-up screen's short notice states it, in the words the
 * message catalogue has for that country. Like the days above, it restates a
 * fact about another company (`emailCompany.country` in `@app/i18n/facts`,
 * where a test holds the two together): change it only when the delivery
 * service changes, together with the privacy notice.
 */
export const EMAIL_SERVICE_COUNTRY = 'US';

/** A moment in time, as text. */
export const timestampSchema = z.string().meta({
  description: 'A moment in time as ISO 8601 in UTC, for example 2026-12-01T09:30:00.000Z.',
});

/** One thing the person agreed to when the account was created. */
export const recordedAgreementSchema = z.object({
  version: z.string().meta({ description: 'The version of the document or wording shown.' }),
  acceptedAt: timestampSchema,
});
export type RecordedAgreement = z.infer<typeof recordedAgreementSchema>;

/** The kinds of agreement an account holds, by the name each has in the account. */
export const agreementKinds = ['age18OrOver', 'emailUse', 'terms'] as const;
export type AgreementKind = (typeof agreementKinds)[number];

/**
 * The agreement to show a profile to every signed-in member
 * (`add-member-profiles`, decision 5): the versions of the terms and the
 * privacy notice the member was shown when they gave it, and when.
 */
export const profileAgreementRecordSchema = z.object({
  terms: z.string().meta({ description: 'The version of the terms shown when the member agreed.' }),
  privacyNotice: z
    .string()
    .meta({ description: 'The version of the privacy notice shown when the member agreed.' }),
  acceptedAt: timestampSchema,
});
export type ProfileAgreementRecord = z.infer<typeof profileAgreementRecordSchema>;

/**
 * What the person agreed to at sign-up, and when: the declaration of being 18
 * or older, consent to the use of their email address, and the terms. And,
 * while they have one, the agreement to show their profile to other members;
 * it is deleted with the profile.
 */
export const accountAgreementsSchema = z.object({
  age18OrOver: recordedAgreementSchema,
  emailUse: recordedAgreementSchema,
  terms: recordedAgreementSchema,
  profileShownToMembers: profileAgreementRecordSchema.optional().meta({
    description:
      'Present while the member has agreed that their profile may be shown to every signed-in member. Absent when they have not, or deleted their profile.',
  }),
});
export type AccountAgreements = z.infer<typeof accountAgreementsSchema>;

/** `GET /v1/account`: everything the service holds for the person to see. */
export const accountResponseSchema = z.object({
  email: z.string().meta({ description: 'The email address the person signs in with.' }),
  joinedAt: timestampSchema,
  agreements: accountAgreementsSchema,
});
export type AccountResponse = z.infer<typeof accountResponseSchema>;

/**
 * `DELETE /v1/account`: the code from the email sent by
 * `POST /v1/account/deletion-codes`. A code sent for signing in is refused.
 */
export const deleteAccountRequestSchema = z.strictObject({ code: signInCodeSchema });
export type DeleteAccountRequest = z.input<typeof deleteAccountRequestSchema>;
