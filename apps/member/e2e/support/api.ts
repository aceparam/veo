import type { Page, Request, Route } from '@playwright/test';

/** A configuration every app version is allowed to run against. */
export const supportedConfig = {
  minimumVersions: { android: '1.0.0', ios: '1.0.0' },
  featureFlags: {},
};

/**
 * The web app calls the API on another origin, so the browser only lets it
 * read an answer that carries these headers, as the real API's does for the
 * app's configured origin.
 */
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
};

type Answer = (route: Route) => Promise<void>;

const json =
  (status: number, body: unknown): Answer =>
  (route) =>
    route.fulfill({ status, headers: cors, contentType: 'application/json', json: body });

/**
 * Stands in for the API. Call it before the page is opened: every request the
 * app makes to `/v1/...` is answered here, by whatever was set last.
 */
export async function stubApi(page: Page) {
  const requests: Request[] = [];
  const held: Route[] = [];
  let answer: Answer = json(200, supportedConfig);

  await page.route('**/v1/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    requests.push(route.request());
    await answer(route);
  });

  return {
    /** Every request the app made, oldest first. */
    requests,
    respondWithConfig(body: unknown = supportedConfig) {
      answer = json(200, body);
    },
    /** Answers with an error in the API's standard shape. */
    respondWithError(status: number, code: string) {
      answer = json(status, {
        code,
        message: `Developer detail for ${code}: SELECT 1 failed at pool.ts:42`,
        requestId: 'req_stub_1',
      });
    },
    /** Fails the way the browser does when the device is offline. */
    failWithNoNetwork() {
      answer = (route) => route.abort('internetdisconnected');
    },
    /** Leaves requests unanswered, as a very slow connection would. */
    neverRespond() {
      answer = (route) => {
        held.push(route);
        return Promise.resolve();
      };
    },
  };
}

export type StubApi = Awaited<ReturnType<typeof stubApi>>;
