// examples/sign-up.ts
// How the app asks for a code to create an account. The versions it sends
// back are the ones `GET /v1/config` gave it and it showed on the screen.
import type { ConfigResponse, SignInCodeRequest } from '@app/contract';
import { emailAddressSchema } from '@app/contract';

/** Returns the request to send, or `null` when sign-up cannot be offered or the address is not one. */
export function signUpRequest(
  config: ConfigResponse,
  typedEmail: string,
  invitationCode: string,
): SignInCodeRequest | null {
  // A quick check of the shape, to answer beside the field. The API checks again.
  const email = emailAddressSchema.safeParse(typedEmail);
  if (!email.success || !config.documents) return null;

  const { ageDeclaration, privacyNotice, terms } = config.documents;
  return {
    email: email.data,
    signUp: {
      invitationCode,
      // One version for each box the person ticked.
      agreements: {
        age18OrOver: ageDeclaration.version,
        emailUse: privacyNotice.version,
        terms: terms.version,
      },
    },
  };
}
