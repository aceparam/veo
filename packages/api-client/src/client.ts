import type {
  ClientIdentification,
  ClientPlatform,
  ConfigResponse,
  HealthResponse,
} from '@app/contract';
import {
  apiPaths,
  clientIdentificationHeaders,
  clientIdentificationSchema,
  configResponseSchema,
  healthResponseSchema,
  isErrorCode,
  receivedErrorResponseSchema,
} from '@app/contract';

import type { ApiResult } from './result.ts';

/** How long a request may take, from sending it to reading the whole answer. */
export const REQUEST_TIMEOUT_MS = 10_000;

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
  /** Replaces the global `fetch`. For tests and unusual runtimes. */
  readonly fetch?: typeof fetch;
  /** Replaces `REQUEST_TIMEOUT_MS`. For tests. */
  readonly timeoutMs?: number;
}

export interface ApiClient {
  /** `GET /v1/config`: minimum supported versions and feature flags. */
  readonly getConfig: () => Promise<ApiResult<ConfigResponse>>;
  /** `GET /v1/health`: whether the service is running. */
  readonly getHealth: () => Promise<ApiResult<HealthResponse>>;
}

/** The part of a schema the client relies on: parse leniently, never throw. */
interface ResponseSchema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

/**
 * Creates the client every surface uses to call the API.
 *
 * Every request carries the platform and version headers, is abandoned after
 * a fixed time limit, and resolves to a result whose failures carry a code to
 * switch on.
 *
 * Throws only for a programming error in `options`, such as a version that is
 * not a semantic version.
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const identification: ClientIdentification = clientIdentificationSchema.parse({
    platform: options.platform,
    version: options.version,
  });
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const headers = { Accept: 'application/json', ...clientIdentificationHeaders(identification) };

  async function attempt<T>(path: string, schema: ResponseSchema<T>): Promise<ApiResult<T>> {
    const send = options.fetch ?? fetch;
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

    try {
      const response = await send(`${baseUrl}${path}`, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      const status = response.status;

      // The time limit also covers reading the body.
      let body: unknown;
      try {
        body = await response.json();
      } catch (error) {
        if (timedOut) throw error;
        return unexpected(status);
      }

      if (response.ok) {
        const parsed = schema.safeParse(body);
        return parsed.success ? { ok: true, data: parsed.data } : unexpected(status);
      }

      const received = receivedErrorResponseSchema.safeParse(body);
      if (!received.success || !isErrorCode(received.data.code)) return unexpected(status);
      const { code, message, requestId, fields } = received.data;
      return {
        ok: false,
        error: {
          source: 'server',
          code,
          status,
          message,
          requestId,
          ...(fields ? { fields } : {}),
        },
      };
    } catch {
      const code = timedOut ? 'timeout' : 'network_error';
      return { ok: false, error: { source: 'client', code } };
    } finally {
      clearTimeout(timer);
    }
  }

  async function get<T>(path: string, schema: ResponseSchema<T>): Promise<ApiResult<T>> {
    const result = await attempt(path, schema);
    if (!result.ok && result.error.code === 'update_required') options.onUpdateRequired?.();
    return result;
  }

  return {
    getConfig: () => get(apiPaths.config, configResponseSchema),
    getHealth: () => get(apiPaths.health, healthResponseSchema),
  };
}
