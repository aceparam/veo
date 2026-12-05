import type { ErrorCode, RouteName } from '@app/contract';

import { revokeInvitation } from '../../src/modules/invitations/index.ts';
import { defaultLimitSizes } from '../../src/modules/rate-limits/index.ts';
import type { TestApp, TestAppOptions } from './app.ts';
import { CURRENT_AGREEMENTS, TEST_DOCUMENTS } from './app.ts';
import {
  androidApp,
  call,
  deletionCode,
  invite,
  latestCode,
  newEmail,
  requestCode,
  signUp,
  signUpRequest,
} from './flows.ts';

/** What `prepare` adds to a call once the API it will be made against exists. */
export interface PreparedCall {
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  readonly params?: Readonly<Record<string, string>>;
}

/**
 * One way of calling a route. The test adds the client identification, the
 * method and the path from the contract; a call says only what is particular
 * to it.
 */
export interface RouteCall {
  /** Builds the API differently for this call, for example with a database that cannot be reached. */
  readonly app?: TestAppOptions;
  /** Headers sent besides the client identification. */
  readonly headers?: Readonly<Record<string, string>>;
  /** The JSON body to send. Left out for a route that takes none. */
  readonly body?: unknown;
  /** The values of the path's parameters, for a route that has some. */
  readonly params?: Readonly<Record<string, string>>;
  /**
   * Runs against the API before the call, for what cannot be written down in
   * advance, such as a session that has to exist first. What it returns is
   * added to the call and wins over `headers` and `body`.
   */
  readonly prepare?: (testApp: TestApp) => PreparedCall | Promise<PreparedCall>;
}

/**
 * How to call one route, so that the contract test can check every route the
 * same way whatever its method, body or needs.
 */
export interface RouteFixture {
  /**
   * `implemented` for every route today, which the contract test insists
   * on. `placeholder` is for a route that is added to the contract before
   * the API serves it; no route is in that state now.
   */
  readonly handler: 'implemented' | 'placeholder';
  /**
   * A call the route answers with its success status. `body` is one the
   * contract accepts; where it must name something that exists, `prepare`
   * replaces it. For a route that needs a session, `prepare` creates one and
   * returns the header that carries it; the test also makes this call
   * without what `prepare` returns and expects `sign_in_required`.
   */
  readonly success: RouteCall;
  /**
   * For each error code particular to the route (`errors` in the contract), a
   * call the route answers with that code. The codes a route has through its
   * rules are produced by the test itself: no identification, an outdated
   * app, no session. Left empty for a placeholder.
   */
  readonly failures: Readonly<Partial<Record<ErrorCode, RouteCall>>>;
}

// Values for the calls below. None belongs to a real person or was ever issued.
const EMAIL = 'asha@example.com';
const UNKNOWN_INVITATION = 'example-invitation-code';
const UNKNOWN_CODE = '012345';

/** Nothing is allowed from any network origin, so the first request is one too many. */
const NO_REQUESTS_ALLOWED: TestAppOptions = { limits: { requestsPerNetworkOrigin: 0 } };

/** Profiles on, as the routes behind the switch need for anything but `not_available`. */
const PROFILES_ON: TestAppOptions = { profilesOn: true };

/** Profiles on, and no save or read allowed, so the first is one too many. */
const NO_PROFILE_REQUESTS_ALLOWED: TestAppOptions = {
  profilesOn: true,
  limits: { profileSavesPerMember: 0, profileReadsPerMember: 0 },
};

/** A profile id of the right form that names no profile. */
const UNKNOWN_PROFILE_ID = '00000000-0000-4000-8000-000000000000';

/** A profile the contract accepts, with the agreement to show it at the configured versions. */
const NEW_PROFILE = {
  displayName: 'Asha Rao',
  agreement: {
    terms: TEST_DOCUMENTS.terms.version,
    privacyNotice: TEST_DOCUMENTS.privacyNotice.version,
  },
};

/** A member who has just created a profile: the header that carries their session, and the profile's id. */
async function memberWithProfile(
  testApp: TestApp,
): Promise<{ headers: Record<string, string>; id: string }> {
  const person = await signUp(testApp, { client: androidApp });
  const saved = await call(testApp, 'saveProfile', { client: person.client, body: NEW_PROFILE });
  const { id } = (await saved.json()) as { id: string };
  return { headers: { Authorization: person.client.Authorization ?? '' }, id };
}

/**
 * A member who has just signed up, as the header that carries their session.
 * The fixtures sign in the way an app does, with a bearer token, because the
 * contract test sends no `Origin`.
 */
async function asMember(testApp: TestApp): Promise<PreparedCall> {
  const person = await signUp(testApp, { client: androidApp });
  return { headers: { Authorization: person.client.Authorization ?? '' } };
}

/** A member who has entered three wrong deletion codes, and so must wait before the next. */
async function memberMadeToWait(testApp: TestApp): Promise<PreparedCall> {
  const prepared = await asMember(testApp);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await call(testApp, 'deleteAccount', {
      client: { ...androidApp, ...prepared.headers },
      body: { code: UNKNOWN_CODE },
    });
  }
  return prepared;
}

/**
 * One fixture per route in the contract. TypeScript refuses to compile until
 * a new route has one, and `contract-routes.test.ts` fails until the fixture
 * fits the route: a body where the contract asks for one, and a failing call
 * for each of its error codes.
 *
 * Where a call needs something to exist first (an invitation, a code that
 * was sent, a session), `prepare` makes it through the API itself.
 */
export const routeFixtures: Readonly<Record<RouteName, RouteFixture>> = {
  health: { handler: 'implemented', success: {}, failures: {} },
  readiness: {
    handler: 'implemented',
    success: {},
    failures: { not_ready: { app: { database: { isReachable: () => Promise.resolve(false) } } } },
  },
  config: { handler: 'implemented', success: {}, failures: {} },

  checkInvitation: {
    handler: 'implemented',
    success: {
      body: { invitationCode: UNKNOWN_INVITATION },
      prepare: async (testApp) => ({ body: { invitationCode: await invite(testApp) } }),
    },
    failures: {
      invalid_request: { body: {} },
      invitation_not_valid: { body: { invitationCode: UNKNOWN_INVITATION } },
      too_many_requests: { app: NO_REQUESTS_ALLOWED, body: { invitationCode: UNKNOWN_INVITATION } },
    },
  },
  requestSignInCode: {
    handler: 'implemented',
    success: {
      body: {
        email: EMAIL,
        signUp: { invitationCode: UNKNOWN_INVITATION, agreements: CURRENT_AGREEMENTS },
      },
      // An address of its own each time, so the limit per address is never reached.
      prepare: () => ({ body: signUpRequest(newEmail(), UNKNOWN_INVITATION) }),
    },
    failures: {
      invalid_request: { body: { email: 'not an address' } },
      too_many_requests: { app: NO_REQUESTS_ALLOWED, body: { email: EMAIL } },
    },
  },
  verifySignInCode: {
    handler: 'implemented',
    success: {
      body: { email: EMAIL, code: UNKNOWN_CODE },
      prepare: async (testApp) => {
        const email = newEmail();
        await requestCode(testApp, signUpRequest(email, await invite(testApp)));
        return { body: { email, code: latestCode(testApp, email) } };
      },
    },
    failures: {
      invalid_request: { body: { email: EMAIL } },
      code_not_accepted: { body: { email: EMAIL, code: UNKNOWN_CODE } },
      invitation_not_valid: {
        // The invitation is revoked after the code was sent.
        prepare: async (testApp) => {
          const email = newEmail();
          const invitationCode = await invite(testApp);
          await requestCode(testApp, signUpRequest(email, invitationCode));
          await revokeInvitation(testApp.db, invitationCode, testApp.clock.now());
          return { body: { email, code: latestCode(testApp, email) } };
        },
      },
      too_many_requests: { app: NO_REQUESTS_ALLOWED, body: { email: EMAIL, code: UNKNOWN_CODE } },
    },
  },
  signOut: { handler: 'implemented', success: { prepare: asMember }, failures: {} },
  account: { handler: 'implemented', success: { prepare: asMember }, failures: {} },
  requestAccountDeletionCode: {
    handler: 'implemented',
    success: { prepare: asMember },
    failures: {
      too_many_requests: {
        // The member has already asked for every deletion code an hour allows.
        prepare: async (testApp) => {
          const person = await signUp(testApp, { client: androidApp });
          for (let asked = 0; asked < defaultLimitSizes.codesPerAddress; asked += 1) {
            await call(testApp, 'requestAccountDeletionCode', { client: person.client });
          }
          await testApp.settle();
          return { headers: { Authorization: person.client.Authorization ?? '' } };
        },
      },
    },
  },
  deleteAccount: {
    handler: 'implemented',
    success: {
      body: { code: UNKNOWN_CODE },
      prepare: async (testApp) => {
        const person = await signUp(testApp, { client: androidApp });
        return {
          headers: { Authorization: person.client.Authorization ?? '' },
          body: { code: await deletionCode(testApp, person) },
        };
      },
    },
    failures: {
      invalid_request: { prepare: asMember, body: {} },
      code_not_accepted: { prepare: asMember, body: { code: UNKNOWN_CODE } },
      // Three wrong deletion codes start a wait (harden-sign-in, decision 2).
      too_many_requests: { prepare: memberMadeToWait, body: { code: UNKNOWN_CODE } },
    },
  },

  // Profiles (add-member-profiles). A member's own profile can be read and
  // deleted while profiles are off; the other routes need them on.
  profile: {
    handler: 'implemented',
    success: { prepare: asMember },
    failures: { too_many_requests: { app: NO_PROFILE_REQUESTS_ALLOWED, prepare: asMember } },
  },
  saveProfile: {
    handler: 'implemented',
    success: { app: PROFILES_ON, body: NEW_PROFILE, prepare: asMember },
    failures: {
      // No agreement to show the profile.
      invalid_request: { app: PROFILES_ON, body: { displayName: 'Asha Rao' }, prepare: asMember },
      not_available: { body: NEW_PROFILE, prepare: asMember },
      too_many_requests: { app: NO_PROFILE_REQUESTS_ALLOWED, body: NEW_PROFILE, prepare: asMember },
    },
  },
  deleteProfile: { handler: 'implemented', success: { prepare: asMember }, failures: {} },
  members: {
    handler: 'implemented',
    success: {
      app: PROFILES_ON,
      prepare: async (testApp) => ({ headers: (await memberWithProfile(testApp)).headers }),
    },
    failures: {
      not_available: { prepare: asMember },
      too_many_requests: { app: NO_PROFILE_REQUESTS_ALLOWED, prepare: asMember },
    },
  },
  member: {
    handler: 'implemented',
    success: {
      app: PROFILES_ON,
      params: { profileId: UNKNOWN_PROFILE_ID },
      prepare: async (testApp) => {
        const { headers, id } = await memberWithProfile(testApp);
        return { headers, params: { profileId: id } };
      },
    },
    failures: {
      not_found: { app: PROFILES_ON, params: { profileId: UNKNOWN_PROFILE_ID }, prepare: asMember },
      not_available: { params: { profileId: UNKNOWN_PROFILE_ID }, prepare: asMember },
      too_many_requests: {
        app: NO_PROFILE_REQUESTS_ALLOWED,
        params: { profileId: UNKNOWN_PROFILE_ID },
        prepare: asMember,
      },
    },
  },
};
