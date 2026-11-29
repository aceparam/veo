import { z } from 'zod';

import { accountResponseSchema } from './account.ts';
import { emailAddressSchema, signInCodeSchema } from './sign-in.ts';

/** `POST /v1/sign-in/sessions`: the address the code was sent to, and the code. */
export const verifySignInCodeRequestSchema = z.strictObject({
  email: emailAddressSchema,
  code: signInCodeSchema,
});
export type VerifySignInCodeRequest = z.input<typeof verifySignInCodeRequestSchema>;

/**
 * The answer to a correct code: the person is signed in.
 *
 * How the session is carried depends on who asked. A browser gets it as a
 * cookie that page scripts cannot read, and `sessionToken` is absent. An
 * Android or iOS app gets `sessionToken`, once, keeps it in the device's
 * protected storage and sends it as `Authorization: Bearer`.
 */
export const sessionResponseSchema = z.object({
  account: accountResponseSchema,
  sessionToken: z.string().optional().meta({
    description:
      'Android and iOS only: the session secret, given once. Never present in an answer to a browser, which carries the session in a cookie.',
  }),
});
export type SessionResponse = z.infer<typeof sessionResponseSchema>;
