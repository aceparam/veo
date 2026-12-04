import type { ClientIdentification, ClientPlatform, RouteDefinition } from '@app/contract';
import {
  clientIdentificationHeaders,
  clientIdentificationSchema,
  fillPath,
  isErrorCode,
  receivedErrorResponseSchema,
} from '@app/contract';

import type { ApiResult } from './result.ts';

/** How long a request may take, from sending it to reading the whole answer. */
export const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Gives the session token an Android or iOS app keeps in the device's
 * protected storage, or nothing when the person is not signed in. It may
 * answer at once or with a promise. It must not throw: a token that cannot be
 * read is the same as no token.
 */
export type SessionTokenProvider = () =>
  string | null | undefined | Promise<string | null | undefined>;

export interface ApiClientOptions {
  /** Origin of the API, for example `https://api.example.test`. Paths such as `/v1/config` are added to it. */
  readonly baseUrl: string;
  /** The platform this client runs on. Sent with every request. */
  readonly platform: ClientPlatform;
  /** The installed app version as a semantic version. Sent with every request. */
  readonly version: string;
  /**
   * Called whenever any request is answered with `update_required`, so the
   * app can replace its content with the update prompt in one place.
   */
  readonly onUpdateRequired?: () => void;
  /**
   * Called whenever any request is answered with `sign_in_required`: there is
   * no session, or it has ended. The call itself still resolves with that
   * error, so the caller can tell a person who was never signed in from one
   * whose session ended during use.
   */
  readonly onSignInRequired?: () => void;
  /**
   * Android and iOS only: where the session token comes from. It is asked
   * before each request to a route that needs a session, and the token is
   * sent as `Authorization: Bearer`. On web it is never called: the browser
   * carries the session in a cookie that scripts cannot read.
   */
  readonly getSessionToken?: SessionTokenProvider;
  /** Replaces the global `fetch`. For tests and unusual runtimes. */
  readonly fetch?: typeof fetch;
  /** Replaces `REQUEST_TIMEOUT_MS`. For tests. */
  readonly timeoutMs?: number;
}

/** The part of a schema the client relies on: parse leniently, never throw. */
interface ResponseSchema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

/** What `send` needs to know about a route. Every entry of the contract's route table fits. */
export interface SendableRoute<T> extends Pick<RouteDefinition, 'method' | 'path' | 'session'> {
  readonly success: { readonly schema: ResponseSchema<T> };
}

export interface SendOptions {
  /**
   * Set for the route that starts a session. On web the browser then keeps
   * the session cookie the answer sets, which it only does for a request
   * sent with credentials.
   */
  readonly startsSession?: boolean;
  /**
   * The values of the route's path parameters, by name. Each is encoded, so
   * a value can never add a segment, a query or a fragment to the path.
   */
  readonly params?: Readonly<Record<string, string>>;
}

/**
 * Sends one request for a route of the contract and reads the answer.
 * `body` is sent as JSON when it is given.
 */
export type Send = <T>(
  route: SendableRoute<T>,
  body?: unknown,
  options?: SendOptions,
) => Promise<ApiResult<T>>;

/**
 * Creates the one function every call goes through.
 *
 * Every request carries the platform and version headers, is abandoned after
 * a fixed time limit, and resolves to a result whose failures carry a code to
 * switch on. A body is sent as JSON. Every success is read as JSON too: the
 * API answers each one with a JSON body, even an empty one.
 *
 * A route that needs a session is sent with what carries it. On web that is
 * the browser's credentials, so the session cookie goes with the request; no
 * other request is sent with credentials. On Android and iOS it is the token
 * from `getSessionToken`, as `Authorization: Bearer`.
 *
 * Throws only for a programming error in `options`, such as a version that is
 * not a semantic version.
 */
export function createSender(options: ApiClientOptions): Send {
  const identification: ClientIdentification = clientIdentificationSchema.parse({
    platform: options.platform,
    version: options.version,
  });
  const onWeb = identification.platform === 'web';
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const baseHeaders = {
    Accept: 'application/json',
    ...clientIdentificationHeaders(identification),
  };

  return async function send<T>(
    route: SendableRoute<T>,
    body?: unknown,
    sendOptions: SendOptions = {},
  ): Promise<ApiResult<T>> {
    // Before anything is sent: a parameter left out is a programming error.
    const path = fillPath(route.path, sendOptions.params);
    const needsSession = route.session === 'required';
    const headers: Record<string, string> = { ...baseHeaders };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (needsSession && !onWeb) {
      // Outside the time limit and the failure handling below: reading the
      // device's storage is the app's own code, not a request.
      const token = await options.getSessionToken?.();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const withCredentials = onWeb && (needsSession || sendOptions.startsSession === true);

    const request = options.fetch ?? fetch;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const unexpected = (status: number): ApiResult<T> => ({
      ok: false,
      error: { source: 'client', code: 'unexpected_response', status },
    });

    const attempt = async (): Promise<ApiResult<T>> => {
      try {
        const response = await request(`${baseUrl}${path}`, {
          method: route.method,
          headers,
          signal: controller.signal,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          ...(withCredentials ? { credentials: 'include' as const } : {}),
        });
        const status = response.status;

        // The time limit also covers reading the body.
        let answer: unknown;
        try {
          answer = await response.json();
        } catch (error) {
          if (timedOut) throw error;
          return unexpected(status);
        }

        if (response.ok) {
          const parsed = route.success.schema.safeParse(answer);
          return parsed.success ? { ok: true, data: parsed.data } : unexpected(status);
        }

        const received = receivedErrorResponseSchema.safeParse(answer);
        if (!received.success || !isErrorCode(received.data.code)) return unexpected(status);
        const { code, message, requestId, fields, retryAfterSeconds } = received.data;
        return {
          ok: false,
          error: {
            source: 'server',
            code,
            status,
            message,
            requestId,
            ...(fields ? { fields } : {}),
            ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
          },
        };
      } catch {
        const code = timedOut ? 'timeout' : 'network_error';
        return { ok: false, error: { source: 'client', code } };
      } finally {
        clearTimeout(timer);
      }
    };

    const result = await attempt();
    // Outside the handling above, so a bug in the app's callback is not
    // mistaken for a network failure.
    if (!result.ok && result.error.code === 'update_required') options.onUpdateRequired?.();
    if (!result.ok && result.error.code === 'sign_in_required') options.onSignInRequired?.();
    return result;
  };
}
