import type { ConfigResponse } from '@app/contract';

/** One request the app made, as the stub saw it. */
export interface ReceivedRequest {
  readonly url: string;
  readonly method: string | undefined;
  readonly headers: Readonly<Record<string, string>>;
  readonly signal: AbortSignal | undefined;
}

type Answer = (request: ReceivedRequest) => Promise<Response>;

/** A configuration every app version is allowed to run against. */
export const supportedConfig: ConfigResponse = {
  minimumVersions: { android: '1.0.0', ios: '1.0.0' },
  featureFlags: {},
};

function jsonResponse(status: number, body: unknown): Response {
  // The API client reads only these three members.
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

/**
 * Stands in for the API at the `fetch` boundary, so a test exercises the real
 * API client: its headers, its time limit and its mapping of failures.
 */
export function stubApi() {
  const requests: ReceivedRequest[] = [];
  let answer: Answer = () => Promise.resolve(jsonResponse(200, supportedConfig));

  // The API client always calls `fetch` with the address as text.
  const fetchStub = jest.fn((url: string, init?: RequestInit) => {
    const request: ReceivedRequest = {
      url,
      method: init?.method,
      headers: (init?.headers ?? {}) as Record<string, string>,
      signal: init?.signal ?? undefined,
    };
    requests.push(request);
    return answer(request);
  });

  return {
    /** Give this to `AppShell`. */
    fetch: fetchStub as unknown as typeof fetch,
    /** Every request received so far, oldest first. */
    requests,

    /** Answers 200 with this body. Pass any shape to imitate a newer server. */
    respondWithConfig(body: unknown = supportedConfig) {
      answer = () => Promise.resolve(jsonResponse(200, body));
    },
    /** Answers with an error in the API's standard shape. */
    respondWithError(status: number, code: string) {
      answer = () =>
        Promise.resolve(
          jsonResponse(status, {
            code,
            message: `Developer detail for ${code}: SELECT 1 failed at pool.ts:42`,
            requestId: 'req_stub_1',
          }),
        );
    },
    /** Answers with something that is not the API at all, such as a proxy's error page. */
    respondWithGarbage(status: number) {
      answer = () =>
        Promise.resolve({
          ok: false,
          status,
          json: () => Promise.reject(new SyntaxError('Unexpected token < in JSON')),
        } as Response);
    },
    /** Fails the way `fetch` does when the device has no network. */
    failWithNoNetwork() {
      answer = () => Promise.reject(new TypeError('Network request failed'));
    },
    /** Never answers. Like `fetch`, the request ends only when the caller gives up on it. */
    neverRespond() {
      answer = ({ signal }) =>
        new Promise<Response>((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        });
    },
  };
}

export type StubApi = ReturnType<typeof stubApi>;
