import type {
  AccountResponse,
  CheckInvitationRequest,
  ConfigResponse,
  DeleteAccountRequest,
  EmptyResponse,
  HealthResponse,
  MembersResponse,
  OwnProfileResponse,
  Profile,
  ProfileInput,
  SessionResponse,
  SignInCodeRequest,
  VerifySignInCodeRequest,
} from '@app/contract';
import { routes } from '@app/contract';

import type { ApiResult } from './result.ts';
import type { ApiClientOptions } from './send.ts';
import { createSender } from './send.ts';

export interface ApiClient {
  /** `GET /v1/config`: minimum supported versions, feature flags, and the documents shown at sign-up. */
  readonly getConfig: () => Promise<ApiResult<ConfigResponse>>;
  /** `GET /v1/health`: whether the service is running. */
  readonly getHealth: () => Promise<ApiResult<HealthResponse>>;

  /**
   * `POST /v1/invitations/check`: whether an invitation can be used now.
   * Succeeds when it can. Fails with `invitation_not_valid` when it is used,
   * expired, revoked or unknown, without saying which.
   */
  readonly checkInvitation: (input: CheckInvitationRequest) => Promise<ApiResult<EmptyResponse>>;
  /**
   * `POST /v1/sign-in/codes`: asks for a code to be sent to an email address.
   * With `email` alone the code is for signing in; with `signUp` it is for
   * creating an account. Success says only that the request was taken: the
   * answer is the same whether or not a code is sent, so show the code screen
   * either way.
   */
  readonly requestSignInCode: (input: SignInCodeRequest) => Promise<ApiResult<EmptyResponse>>;
  /**
   * `POST /v1/sign-in/sessions`: exchanges the address and the code sent to
   * it for a session, creating the account when the code was sent for
   * sign-up. Fails with `code_not_accepted` for a code that is wrong,
   * expired, used or replaced, and with `invitation_not_valid` when the
   * invitation stopped being valid in the meantime.
   *
   * On web the browser keeps the session and `sessionToken` is absent. On
   * Android and iOS `sessionToken` is in the answer, once: store it in the
   * device's protected storage, where `getSessionToken` reads it from.
   */
  readonly verifySignInCode: (
    input: VerifySignInCodeRequest,
  ) => Promise<ApiResult<SessionResponse>>;
  /**
   * `DELETE /v1/sign-in/sessions/current`: signs out. Needs a session. On
   * Android and iOS, remove the stored token afterwards whatever the result.
   */
  readonly signOut: () => Promise<ApiResult<EmptyResponse>>;
  /**
   * `GET /v1/account`: the signed-in person's email address, date of joining
   * and agreements. Needs a session, so `sign_in_required` here means the
   * person is not signed in.
   */
  readonly getAccount: () => Promise<ApiResult<AccountResponse>>;
  /**
   * `POST /v1/account/deletion-codes`: sends the signed-in person a fresh
   * code to confirm deleting their account. Needs a session.
   */
  readonly requestAccountDeletionCode: () => Promise<ApiResult<EmptyResponse>>;
  /**
   * `DELETE /v1/account`: deletes the account, given the code from the
   * deletion email. Needs a session. Fails with `code_not_accepted` for any
   * code that does not work, and then nothing is deleted. After a success
   * every session has ended; on Android and iOS, remove the stored token.
   */
  readonly deleteAccount: (input: DeleteAccountRequest) => Promise<ApiResult<EmptyResponse>>;

  /**
   * `GET /v1/profile`: the signed-in member's own profile, or `null`. Needs a
   * session. Answered whether or not profiles are on.
   */
  readonly getProfile: () => Promise<ApiResult<OwnProfileResponse>>;
  /**
   * `PUT /v1/profile`: creates or changes the signed-in member's profile. A
   * field left out keeps its value; `null` clears it. Fails with
   * `invalid_request` naming each field at fault, `agreement` included when
   * the member must agree first; with `not_available` when profiles are off;
   * with `too_many_requests` past the hourly allowance.
   */
  readonly saveProfile: (input: ProfileInput) => Promise<ApiResult<Profile>>;
  /** `DELETE /v1/profile`: deletes the profile and the agreement to show it. Never limited. */
  readonly deleteProfile: () => Promise<ApiResult<EmptyResponse>>;
  /** `GET /v1/members`: the members with a profile. `not_available` when profiles are off. */
  readonly getMembers: () => Promise<ApiResult<MembersResponse>>;
  /**
   * `GET /v1/members/{profileId}`: one profile. `not_found` for a profile
   * that is not there, whatever the reason; `not_available` when profiles are off.
   * Throws, sending nothing, for an id that is empty, `.` or `..`, which no
   * path can carry: check it first with `isPathParameterValue`.
   */
  readonly getMember: (profileId: string) => Promise<ApiResult<Profile>>;
}

/**
 * Creates the client every surface uses to call the API.
 *
 * Every request carries the platform and version headers, is abandoned after
 * a fixed time limit, and resolves to a result whose failures carry a code to
 * switch on.
 *
 * Each call names its route in the contract, which supplies the method, the
 * path, whether a session is needed and the shape of the answer. `send` in
 * `send.ts` does the rest.
 *
 * Throws only for a programming error in `options`, such as a version that is
 * not a semantic version.
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const send = createSender(options);

  return {
    getConfig: () => send(routes.config),
    getHealth: () => send(routes.health),

    checkInvitation: (input) => send(routes.checkInvitation, input),
    requestSignInCode: (input) => send(routes.requestSignInCode, input),
    // The answer sets the session cookie in a browser, which keeps it only
    // for a request that was sent with credentials.
    verifySignInCode: (input) => send(routes.verifySignInCode, input, { startsSession: true }),
    signOut: () => send(routes.signOut),
    getAccount: () => send(routes.account),
    requestAccountDeletionCode: () => send(routes.requestAccountDeletionCode),
    deleteAccount: (input) => send(routes.deleteAccount, input),

    getProfile: () => send(routes.profile),
    saveProfile: (input) => send(routes.saveProfile, input),
    deleteProfile: () => send(routes.deleteProfile),
    getMembers: () => send(routes.members),
    getMember: (profileId) => send(routes.member, undefined, { params: { profileId } }),
  };
}
