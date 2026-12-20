import type {
  AccountResponse,
  ConfigResponse,
  ErrorCode,
  MemberListEntry,
  Profile,
  ProfileAgreementRecord,
} from '@app/contract';
import {
  checkInvitationRequestSchema,
  currentYearInIndia,
  deleteAccountRequestSchema,
  profileInputSchema,
  SIGN_IN_CODE_LENGTH,
  signInCodeRequestSchema,
  verifySignInCodeRequestSchema,
} from '@app/contract';

import {
  EARLIER_DOCUMENT_VERSIONS,
  sampleAccount,
  sampleMembers,
  sampleOwnProfile,
  sampleProfileAgreedAt,
} from './sampleData';
import {
  DEMO_API_BASE_URL,
  DEMO_CODE,
  DEMO_DOCUMENT_VERSIONS,
  DEMO_INVITATION_CODE,
  DEMO_SAMPLE_EMAIL,
} from './settings';
import type { DemoState, DemoStep } from './states';
import { demoStateById } from './states';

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
  /** Whether the profiles preview is on, which the banner says. */
  readonly profilesPreview: () => boolean;
  /** The screen the demo's layout shows first for the state it was opened in, if any. */
  readonly startStep: () => DemoStep | null;
  /** The address inside the app the demo goes on to once started, for the state it was opened in, if any. */
  readonly startOpen: () => string | null;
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
  /**
   * The id of the state the demo was opened in (`states.ts`), from the link
   * of the start page's index. It replaces whatever the tab kept. Nothing,
   * or an id the demo does not have, starts from what the tab kept.
   */
  readonly state?: string | null;
}

/**
 * The profiles preview: what the demo holds for profiles while it is on.
 * Profiles are switched off in the pilot; only the demo's states turn this on.
 */
interface ProfilesPreview {
  /** The signed-in member's own profile. */
  readonly own: Profile | null;
  /** Their agreement to show it, while they have one. */
  readonly agreement: ProfileAgreementRecord | null;
  /** Everyone else's profiles. */
  readonly others: readonly Profile[];
}

/** What survives a reload while the tab stays open. Never a code. */
interface KeptState {
  readonly account: AccountResponse | null;
  readonly signedIn: boolean;
  /** The profiles preview, or `null` while it is off, as profiles are in the pilot. */
  readonly profiles: ProfilesPreview | null;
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
/** `invalid_request` naming the fields at fault, as the API answers a save it refuses. */
const refusedFields = (fields: readonly { field: string; message: string }[]): Answer => [
  400,
  { code: 'invalid_request', message: 'Demo: invalid_request', requestId: 'demo', fields },
];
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
  const empty: KeptState = { account: null, signedIn: false, profiles: null };
  try {
    const text = storage?.getItem(DEMO_STORAGE_KEY);
    if (!text) return empty;
    const kept = JSON.parse(text) as Partial<KeptState>;
    const account = kept.account ?? null;
    return {
      account,
      signedIn: account !== null && kept.signedIn === true,
      profiles: kept.profiles ?? null,
    };
  } catch {
    return empty;
  }
}

/** The agreements a sign-up gives, at the versions the demo serves. */
const currentSignUpAgreements = {
  age18OrOver: DEMO_DOCUMENT_VERSIONS.ageDeclaration,
  emailUse: DEMO_DOCUMENT_VERSIONS.privacyNotice,
  terms: DEMO_DOCUMENT_VERSIONS.terms,
};

/** The profiles preview with the sample members and, if given, an own profile. */
function preview(own: 'none' | 'current' | 'earlier', others = sampleMembers): ProfilesPreview {
  if (own === 'none') return { own: null, agreement: null, others };
  const versions =
    own === 'current'
      ? { terms: DEMO_DOCUMENT_VERSIONS.terms, privacyNotice: DEMO_DOCUMENT_VERSIONS.privacyNotice }
      : EARLIER_DOCUMENT_VERSIONS;
  return {
    own: sampleOwnProfile,
    agreement: { ...versions, acceptedAt: sampleProfileAgreedAt },
    others,
  };
}

/** Where a state starts: what is kept, and what lasts only until the page is left. */
interface Start {
  readonly kept: KeptState;
  readonly pending?: PendingCode;
  readonly deletionCodeSent?: boolean;
  /** How many times the configuration is refused before it is served. */
  readonly configFailures?: number;
  /** The configuration names no documents, so sign-up cannot be offered. */
  readonly noDocuments?: boolean;
}

const signedOutWithAccount: KeptState = { account: sampleAccount, signedIn: false, profiles: null };
const signedInWithAccount: KeptState = { account: sampleAccount, signedIn: true, profiles: null };
const nobody: KeptState = { account: null, signedIn: false, profiles: null };
const withProfiles = (profiles: ProfilesPreview): KeptState => ({
  ...signedInWithAccount,
  profiles,
});

/** What each state of the index starts from. */
function startOf(state: DemoState): Start {
  switch (state.id) {
    case 'sign-up-unavailable':
      return { kept: nobody, noDocuments: true };
    case 'code-after-sign-up':
      return {
        kept: nobody,
        pending: { email: DEMO_SAMPLE_EMAIL, signUp: { agreements: currentSignUpAgreements } },
      };
    case 'signed-out':
    case 'update-required':
      return { kept: signedOutWithAccount };
    case 'code-after-sign-in':
      return { kept: signedOutWithAccount, pending: { email: DEMO_SAMPLE_EMAIL } };
    case 'home':
    case 'account':
    case 'delete-account':
      return { kept: signedInWithAccount };
    case 'delete-account-code':
      return { kept: signedInWithAccount, deletionCodeSent: true };
    case 'cannot-connect':
      return { kept: signedOutWithAccount, configFailures: 1 };
    case 'profiles-home':
    case 'members':
    case 'member-profile':
    case 'report-profile':
    case 'member-profile-gone':
    case 'profile-edit':
    case 'profiles-account':
      return { kept: withProfiles(preview('current')) };
    case 'members-none':
      return { kept: withProfiles(preview('none', [])) };
    case 'profile-new':
      return { kept: withProfiles(preview('none')) };
    case 'profile-agreement-again':
      return { kept: withProfiles(preview('earlier')) };
    default:
      // The start of the journey, the invitations, and an account just deleted: nobody yet.
      return { kept: nobody };
  }
}

/** What a list entry holds of a profile: no role. */
function listEntry({ id, displayName, formerEmployer, yearLeft }: Profile): MemberListEntry {
  return {
    id,
    displayName,
    ...(formerEmployer === undefined ? {} : { formerEmployer }),
    ...(yearLeft === undefined ? {} : { yearLeft }),
  };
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
 * without one. Profiles are off, as in the pilot, unless the demo was opened
 * in a state of the profiles preview: then the configuration switches them
 * on and the profile routes answer from sample data held here. Where the service would email a code, the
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
  state: stateId = null,
}: DemoApiOptions): DemoApi {
  const state = demoStateById(stateId);
  const start: Start = state ? startOf(state) : { kept: readKept(storage) };
  let { account, signedIn, profiles } = start.kept;
  let pending: PendingCode | null = start.pending ?? null;
  let deletionCodeSent = start.deletionCodeSent ?? false;
  let configFailures = start.configFailures ?? 0;
  const noDocuments = start.noDocuments ?? false;
  const step: DemoStep | null = state?.step ?? null;
  // Where a state starts with a code waiting, the banner already shows it.
  let notice: DemoNotice | null =
    pending !== null || deletionCodeSent ? { kind: 'code', code: DEMO_CODE } : null;
  const listeners = new Set<() => void>();

  const keep = () => {
    try {
      if (account === null && profiles === null) storage?.removeItem(DEMO_STORAGE_KEY);
      else storage?.setItem(DEMO_STORAGE_KEY, JSON.stringify({ account, signedIn, profiles }));
    } catch {
      // Storage that refuses keeps the demo in memory alone.
    }
  };
  // A state chosen from the index replaces what the tab kept.
  if (state) keep();
  const tell = (next: DemoNotice | null) => {
    notice = next;
    for (const listener of listeners) listener();
  };

  const documents = {
    terms: { version: DEMO_DOCUMENT_VERSIONS.terms, url: `${documentsBaseUrl}/terms` },
    privacyNotice: {
      version: DEMO_DOCUMENT_VERSIONS.privacyNotice,
      url: `${documentsBaseUrl}/privacy`,
    },
    ageDeclaration: { version: DEMO_DOCUMENT_VERSIONS.ageDeclaration },
  };
  const config = (): ConfigResponse => ({
    minimumVersions: { android: '1.0.0', ios: '1.0.0' },
    featureFlags: { profiles: profiles !== null },
    ...(noDocuments ? {} : { documents }),
    signInCodeLength: SIGN_IN_CODE_LENGTH,
  });

  /** The account as the service shows it: with the agreement to show a profile while there is one. */
  const accountShown = (shown: AccountResponse): AccountResponse =>
    profiles?.agreement
      ? { ...shown, agreements: { ...shown.agreements, profileShownToMembers: profiles.agreement } }
      : shown;

  // The own profile can be read and deleted whether or not profiles are on,
  // as the contract says; the rest answers `not_available` while they are off.
  const saveProfile = (body: unknown): Answer => {
    if (!signedIn) return signInRequired;
    if (profiles === null) return notAvailable;
    const parsed = profileInputSchema({
      currentYear: currentYearInIndia(now()),
      countGraphemes: (text) => [...text].length,
    }).safeParse(body);
    if (!parsed.success) {
      const fields = parsed.error.issues.map((issue) => ({
        field: issue.path.map(String).join('.') || 'body',
        message: issue.message,
      }));
      return refusedFields(fields);
    }
    const input = parsed.data;
    const { own, agreement } = profiles;
    const inForce = {
      terms: DEMO_DOCUMENT_VERSIONS.terms,
      privacyNotice: DEMO_DOCUMENT_VERSIONS.privacyNotice,
    };
    const fields: { field: string; message: string }[] = [];
    const agreedTo = input.agreement ?? agreement;
    if (agreedTo?.terms !== inForce.terms || agreedTo.privacyNotice !== inForce.privacyNotice) {
      fields.push({ field: 'agreement', message: 'Demo: agree to the versions in force.' });
    }
    if (own === null && input.displayName === undefined) {
      fields.push({ field: 'displayName', message: 'Demo: required when the profile is created.' });
    }
    if (fields.length > 0) return refusedFields(fields);

    const next: Record<string, unknown> = { ...(own ?? { id: sampleOwnProfile.id }) };
    for (const field of ['displayName', 'formerEmployer', 'role', 'yearLeft'] as const) {
      const value = input[field];
      if (value === null) delete next[field];
      else if (value !== undefined) next[field] = value;
    }
    const saved = next as Profile;
    profiles = {
      ...profiles,
      own: saved,
      agreement: input.agreement
        ? { ...input.agreement, acceptedAt: now().toISOString() }
        : agreement,
    };
    keep();
    return [200, saved];
  };

  /** Every profile members see, by display name, the own one included. */
  const shownProfiles = (): Profile[] =>
    profiles === null
      ? []
      : [...profiles.others, ...(profiles.own ? [profiles.own] : [])].sort((a, b) =>
          a.displayName.localeCompare(b.displayName),
        );

  const routes: Record<string, (body: unknown) => Answer> = {
    'GET /v1/config': () => {
      if (configFailures > 0) {
        configFailures -= 1;
        return refusal(500, 'internal_error');
      }
      return [200, config()];
    },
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
      return [200, { account: accountShown(account) }];
    },

    'DELETE /v1/sign-in/sessions/current': () => {
      if (!signedIn) return signInRequired;
      signedIn = false;
      keep();
      tell(null);
      return done;
    },

    'GET /v1/account': () => (signedIn && account ? [200, accountShown(account)] : signInRequired),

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
      // The profile and the agreement to show it go with the account.
      if (profiles !== null) profiles = { ...profiles, own: null, agreement: null };
      keep();
      tell(null);
      return done;
    },

    'GET /v1/profile': () =>
      signedIn ? [200, { profile: profiles?.own ?? null }] : signInRequired,
    'PUT /v1/profile': saveProfile,
    'DELETE /v1/profile': () => {
      if (!signedIn) return signInRequired;
      if (profiles !== null) profiles = { ...profiles, own: null, agreement: null };
      keep();
      return done;
    },
    'GET /v1/members': () => {
      if (!signedIn) return signInRequired;
      if (profiles === null) return notAvailable;
      return [200, { members: shownProfiles().map(listEntry) }];
    },
  };

  const answer = (method: string, pathname: string, body: unknown): Answer => {
    const member = /^\/v1\/members\/([^/]+)$/.exec(pathname);
    if (method === 'GET' && member) {
      if (!signedIn) return signInRequired;
      if (profiles === null) return notAvailable;
      const id = decodeURIComponent(member[1] ?? '');
      const found = shownProfiles().find((profile) => profile.id === id);
      return found ? [200, found] : notFound;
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
    profilesPreview: () => profiles !== null,
    startStep: () => step,
    startOpen: () => state?.open ?? null,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
