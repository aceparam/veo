// examples/sign-in.ts
// Signing in with the client, on any platform.
import type { ApiError } from '@app/api-client';
import { createApiClient } from '@app/api-client';

/** Where an Android or iOS app keeps the session token: the device's protected storage. */
declare const tokenStore: {
  read(): Promise<string | null>;
  write(token: string): Promise<void>;
  remove(): Promise<void>;
};
/** Returns to the sign-in screen and says the person needs to sign in again. */
declare function showSignInAgain(): void;

let signedIn = false;

const api = createApiClient({
  baseUrl: 'https://api.example.test',
  platform: 'ios',
  version: '1.4.0',
  // Android and iOS: asked before every call that needs a session. On web,
  // leave it out: the browser carries the session in a cookie.
  getSessionToken: () => tokenStore.read(),
  // Any call that needs a session and has none, or one that has ended.
  onSignInRequired: () => {
    void tokenStore.remove();
    // At start-up nobody was signed in yet: `start` below shows the sign-in
    // screen with no message. Later, the session ended while it was in use.
    if (signedIn) showSignInAgain();
    signedIn = false;
  },
});

/** At start-up: read the configuration and find out whether the person is signed in. */
export async function start() {
  const [config, account] = await Promise.all([api.getConfig(), api.getAccount()]);
  if (!config.ok) return { screen: 'cannot-connect' } as const;
  if (account.ok) {
    signedIn = true;
    return { screen: 'home', email: account.data.email } as const;
  }
  // `sign_in_required` here simply means signed out. Anything else is a failure.
  return account.error.code === 'sign_in_required'
    ? ({ screen: 'sign-in' } as const)
    : ({ screen: 'cannot-connect' } as const);
}

/** How long to wait after `too_many_requests`, in whole minutes, when the API said. */
function minutesToWait(error: ApiError): number | undefined {
  if (error.source !== 'server' || error.retryAfterSeconds === undefined) return undefined;
  return Math.max(1, Math.ceil(error.retryAfterSeconds / 60));
}

/** The person entered their address. The answer is the same whether or not it has an account. */
export async function askForCode(email: string) {
  const result = await api.requestSignInCode({ email });
  if (result.ok) return { screen: 'enter-code' } as const;
  switch (result.error.code) {
    case 'too_many_requests':
      return { screen: 'sign-in', problem: 'wait', minutes: minutesToWait(result.error) } as const;
    case 'invalid_request':
      return { screen: 'sign-in', problem: 'not-an-email-address' } as const;
    default:
      return { screen: 'sign-in', problem: 'cannot-connect' } as const;
  }
}

/** The person entered the code from the email. */
export async function enterCode(email: string, code: string) {
  const result = await api.verifySignInCode({ email, code });
  if (result.ok) {
    // Android and iOS are given the token once. A browser never is.
    if (result.data.sessionToken) await tokenStore.write(result.data.sessionToken);
    signedIn = true;
    return { screen: 'home', email: result.data.account.email } as const;
  }
  switch (result.error.code) {
    case 'code_not_accepted':
      // One message, whatever was wrong with the code.
      return { screen: 'enter-code', problem: 'code-did-not-work' } as const;
    case 'invitation_not_valid':
      return { screen: 'invitation-not-valid' } as const;
    case 'too_many_requests':
      return {
        screen: 'enter-code',
        problem: 'wait',
        minutes: minutesToWait(result.error),
      } as const;
    default:
      return { screen: 'enter-code', problem: 'cannot-connect' } as const;
  }
}

/** The person chose to sign out. The session ends on the server; the token goes either way. */
export async function signOut() {
  signedIn = false;
  await api.signOut();
  await tokenStore.remove();
  return { screen: 'sign-in' } as const;
}
