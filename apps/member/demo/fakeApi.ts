import type { AccountResponse, ConfigResponse, ErrorCode } from '@app/contract';
import {
  checkInvitationRequestSchema,
  SIGN_IN_CODE_LENGTH,
  deleteAccountRequestSchema,
  signInCodeRequestSchema,
  verifySignInCodeRequestSchema,
} from '@app/contract';

import {
  DEMO_API_BASE_URL,
  DEMO_CODE,
  DEMO_DOCUMENT_VERSIONS,
  DEMO_INVITATION_CODE,
} from './settings';

/**
 * What the demo has to say above the app, besides that it is a demo: the
 * code the real service would have emailed, or that no code would arrive.
 */
export type DemoNotice =
  { readonly kind: 'code'; readonly code: string } | { readonly kind: 'noCode' };

/** The in-browser stand-in for the API, and what the banner listens to. */
export interface DemoApi {
  /** Answers the app's calls, as `fetch` would. Never makes a request. */
  readonly fetch: typeof fetch;
  /** What the banner shows now. */
  readonly notice: () => DemoNotice | null;
  /** Calls `listener` whenever the notice changes. Returns the way to stop. */
  readonly subscribe: (listener: () => void) => () => void;
}

/** The part of the browser's session storage the demo uses. */
export type DemoStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface DemoApiOptions {
  /**
   * Where the terms and the privacy notice are read: the address of the site
   * the demo is served with, such as `https://host/name`. The documents are
   * its `/terms` and `/privacy` pages.
   */
  readonly documentsBaseUrl: string;
  /**
   * Where the account and whether it is signed in are kept while the tab is
   * open, so that a reload or a document opened from the app does not lose
   * them. Nothing, or storage that refuses, keeps them in memory alone.
   */
  readonly storage?: DemoStorage | null;
  /** How long each answer takes, so the app's "please wait" states show. */
  readonly delayMs?: number;
  /** The clock. For tests. */
  readonly now?: () => Date;
}

/** What survives a reload while the tab stays open. Never a code. */
interface KeptState {
  readonly account: AccountResponse | null;
  readonly signedIn: boolean;
}

/** A request for a code that has not been used yet. */
interface PendingCode {
  readonly email: string;
  /** Present when the code is for creating an account. */
  readonly signUp?: { readonly agreements: Record<'age18OrOver' | 'emailUse' | 'terms', string> };
}

type Answer = readonly [status: number, body: unknown];

/** The key the demo's state is kept under in session storage. */
export const DEMO_STORAGE_KEY = 'member-demo';

/** An error in the API's standard shape. */
function refusal(status: number, code: ErrorCode): Answer {
  return [status, { code, message: `Demo: ${code}`, requestId: 'demo' }];
}

const signInRequired = refusal(401, 'sign_in_required');
const codeNotAccepted = refusal(400, 'code_not_accepted');
const invalidRequest = refusal(400, 'invalid_request');
const notAvailable = refusal(404, 'not_available');
const notFound = refusal(404, 'not_found');
const accepted: Answer = [202, {}];
const done: Answer = [200, {}];

function abortError(): Error {
  const error = new Error('The request was abandoned.');
  error.name = 'AbortError';
  return error;
}

/** Waits like a network would, and stops when the caller abandons the request. */
function wait(ms: number, signal: AbortSignal | null | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(abortError());
      },
      { once: true },
    );
  });
}

function readKept(storage: DemoStorage | null): KeptState {
  const empty: KeptState = { account: null, signedIn: false };
  try {
    const text = storage?.getItem(DEMO_STORAGE_KEY);
    if (!text) return empty;
    const kept = JSON.parse(text) as Partial<KeptState>;
    const account = kept.account ?? null;
    return { account, signedIn: account !== null && kept.signedIn === true };
  } catch {
    return empty;
  }
}

/**
 * Creates the stand-in for the API that the demo's app talks to.
 *
 * It behaves as the contract says the API does, as the browser tests' stub
 * does (`e2e/support/api.ts`): the demo invitation can be used while the demo
 * holds no account, a sign-up records the three agreements at the versions
 * the configuration served, the one correct code starts a session and every
 * other code gets the same refusal, signing out and deleting the account end
 * the session, and a route that needs a session answers `sign_in_required`
 * without one. Profiles are off. Where the service would email a code, the
 * notice says the code instead; where it would email nothing, because no
 * account uses the address, the notice says that no code would arrive.
 *
 * It never makes a request: an address other than the demo's API is refused
 * the way the browser refuses an address it cannot reach.
 */
export function createDemoApi({
  documentsBaseUrl,
  storage = null,
  delayMs = 300,
  now = () => new Date(),
}: DemoApiOptions): DemoApi {
  let { account, signedIn } = readKept(storage);
  let pending: PendingCode | null = null;
  let deletionCodeSent = false;
  let notice: DemoNotice | null = null;
  const listeners = new Set<() => void>();

  const keep = () => {
    try {
      if (account === null) storage?.removeItem(DEMO_STORAGE_KEY);
      else storage?.setItem(DEMO_STORAGE_KEY, JSON.stringify({ account, signedIn }));
    } catch {
      // Storage that refuses keeps the demo in memory alone.
    }
  };
  const tell = (next: DemoNotice | null) => {
    notice = next;
    for (const listener of listeners) listener();
  };

  const config: ConfigResponse = {
    minimumVersions: { android: '1.0.0', ios: '1.0.0' },
    featureFlags: { profiles: false },
    documents: {
      terms: { version: DEMO_DOCUMENT_VERSIONS.terms, url: `${documentsBaseUrl}/terms` },
      privacyNotice: {
        version: DEMO_DOCUMENT_VERSIONS.privacyNotice,
        url: `${documentsBaseUrl}/privacy`,
      },
      ageDeclaration: { version: DEMO_DOCUMENT_VERSIONS.ageDeclaration },
    },
    signInCodeLength: SIGN_IN_CODE_LENGTH,
  };

  const routes: Record<string, (body: unknown) => Answer> = {
    'GET /v1/config': () => [200, config],
    'GET /v1/health': () => [200, { status: 'ok' }],

    'POST /v1/invitations/check': (body) => {
      const request = checkInvitationRequestSchema.safeParse(body);
      if (!request.success) return invalidRequest;
      return request.data.invitationCode === DEMO_INVITATION_CODE && account === null
        ? done
        : refusal(400, 'invitation_not_valid');
    },

    'POST /v1/sign-in/codes': (body) => {
      const request = signInCodeRequestSchema.safeParse(body);
      if (!request.success) return invalidRequest;
      const { email, signUp } = request.data;
      pending = signUp ? { email, signUp: { agreements: signUp.agreements } } : { email };
      // The service answers the same whatever the address. Only the notice,
      // which stands in for the person's inbox, says whether a code came.
      const codeComes = signUp !== undefined || account?.email === email;
      tell(codeComes ? { kind: 'code', code: DEMO_CODE } : { kind: 'noCode' });
      return accepted;
    },

    'POST /v1/sign-in/sessions': (body) => {
      const request = verifySignInCodeRequestSchema.safeParse(body);
      if (!request.success) return invalidRequest;
      const { email, code } = request.data;
      if (pending?.email !== email || code !== DEMO_CODE) return codeNotAccepted;
      if (pending.signUp) {
        if (account !== null) return refusal(400, 'invitation_not_valid');
        const acceptedAt = now().toISOString();
        const { agreements } = pending.signUp;
        account = {
          email,
          joinedAt: acceptedAt,
          agreements: {
            age18OrOver: { version: agreements.age18OrOver, acceptedAt },
            emailUse: { version: agreements.emailUse, acceptedAt },
            terms: { version: agreements.terms, acceptedAt },
          },
        };
      } else if (account?.email !== email) {
        return codeNotAccepted;
      }
      pending = null;
      signedIn = true;
      keep();
      tell(null);
      // A browser is never given a token: the answer holds the account alone.
      return [200, { account }];
    },

    'DELETE /v1/sign-in/sessions/current': () => {
      if (!signedIn) return signInRequired;
      signedIn = false;
      keep();
      tell(null);
      return done;
    },

    'GET /v1/account': () => (signedIn && account ? [200, account] : signInRequired),

    'POST /v1/account/deletion-codes': () => {
      if (!signedIn) return signInRequired;
      deletionCodeSent = true;
      tell({ kind: 'code', code: DEMO_CODE });
      return accepted;
    },

    'DELETE /v1/account': (body) => {
      if (!signedIn) return signInRequired;
      const request = deleteAccountRequestSchema.safeParse(body);
      if (!request.success) return invalidRequest;
      if (!deletionCodeSent || request.data.code !== DEMO_CODE) return codeNotAccepted;
      account = null;
      signedIn = false;
      deletionCodeSent = false;
      keep();
      tell(null);
      return done;
    },

    // Profiles are off, as in the pilot. The own profile can be read, and is none.
    'GET /v1/profile': () => (signedIn ? [200, { profile: null }] : signInRequired),
    'PUT /v1/profile': () => (signedIn ? notAvailable : signInRequired),
    'DELETE /v1/profile': () => (signedIn ? done : signInRequired),
    'GET /v1/members': () => (signedIn ? notAvailable : signInRequired),
  };

  const answer = (method: string, pathname: string, body: unknown): Answer => {
    if (method === 'GET' && /^\/v1\/members\/[^/]+$/.test(pathname)) {
      return signedIn ? notAvailable : signInRequired;
    }
    return routes[`${method} ${pathname}`]?.(body) ?? notFound;
  };

  const demoFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const address =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!address.startsWith(`${DEMO_API_BASE_URL}/`)) {
      throw new TypeError('The demo answers its own API only.');
    }
    await wait(delayMs, init?.signal);
    let body: unknown;
    if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = undefined;
      }
    }
    const { pathname } = new URL(address);
    const [status, json] = answer((init?.method ?? 'GET').toUpperCase(), pathname, body);
    return new Response(JSON.stringify(json), {
      status,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  };

  return {
    fetch: demoFetch,
    notice: () => notice,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
