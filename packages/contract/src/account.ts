import { z } from 'zod';

import { signInCodeSchema } from './sign-in.ts';

/**
 * How long the closed-account record is kept after an account is deleted,
 * before it is deleted too. The delete screen states this number and the API
 * purges by it, so both take it from here.
 */
export const CLOSED_ACCOUNT_RETENTION_DAYS = 180;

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
 * What the person agreed to at sign-up, and when: the declaration of being 18
 * or older, consent to the use of their email address, and the terms.
 */
export const accountAgreementsSchema = z.object({
  age18OrOver: recordedAgreementSchema,
  emailUse: recordedAgreementSchema,
  terms: recordedAgreementSchema,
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
