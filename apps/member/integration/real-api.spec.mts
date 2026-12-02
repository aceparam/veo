import { CLIENT_PLATFORM_HEADER, CLIENT_VERSION_HEADER } from '@app/contract';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { button, press } from '../e2e/support/screens.ts';
import type { ApiEvent, RunningApi } from '../scripts/lib/real-api-stack.mts';
import {
  createInvitation,
  REAL_API_BASE_URL,
  REAL_CONTACT,
  REAL_DOCUMENTS,
  REAL_PUBLIC_SITE_ORIGIN,
  REAL_PUBLIC_SITE_PORT,
  REAL_UNKNOWN_ORIGIN,
  REAL_UNKNOWN_PORT,
  REAL_WEB_ORIGIN,
  serveEmptyPage,
  startRealApi,
  stopServer,
} from '../scripts/lib/real-api-stack.mts';
import type { Stack } from './journey.mts';
import {
  addressIsTreatedAsAnyOther,
  collectApiAnswers,
  createInvitationStep,
  deleteAccountStep,
  firstSignInStep,
  profileStep,
  randomAddress,
  SESSION_COOKIE,
  sessionIsHiddenStep,
  signInAgainStep,
  signOutStep,
  signUpStep,
  staysSignedInStep,
  t,
} from './journey.mts';

// The web export in a browser against the real API process and the real
// Postgres. Nothing is stubbed, so this is the only test in which a browser
// sends the API its real cross-origin preflight for the client identification
// headers, and the only one in which a browser holds the real session cookie.
//
// Specs: member-app-shell "Start-up" and "Service unreachable"; api-platform
// "Browser access limited to known origins"; member-sign-in "An invitation is
// required to create an account", "Invitations are single-use and expire",
// "Sign-in by emailed code", "The same answer whether or not an address can
// sign in", "Staying signed in", "Session secrets are protected on each
// surface", "Only the member web app may use a web session" and "Signing
// out"; member-account "Deleting your account".
//
// It runs in Chromium only, at desktop size and at phone size. It reads the
// codes from what the API prints, because the API is started with the
// development email sender. Each run uses an address made up for that run.
//
// The steps of the journey itself are in journey.mts, which the one-origin
// test of the production arrangement (one-origin.spec.mts) shares. What only
// two origins can show stays here: the browser's real preflight, and what a
// page on another origin can and cannot do with the session.

/**
 * The API as this test process reaches it when it calls the API itself, with
 * no browser. A browser finds `localhost` at this address whatever the
 * machine's own name lookup says; Node asks the machine, so it is given the
 * address.
 */
const API_FROM_HERE = REAL_API_BASE_URL.replace('localhost', '127.0.0.1');

/** The request lines the API has logged so far. */
function loggedRequests(api: RunningApi): ApiEvent[] {
  return api.events().filter((entry) => entry.event === 'request');
}

/** What a visitor who is not signed in is shown once the app has started. */
async function expectSignInScreen(page: Page) {
  await expect(
    page.getByRole('heading', { level: 1, name: t('member.signIn.title') }),
  ).toBeVisible();
  // The contact details compiled into the export, which the API was given too.
  await expect(
    page.getByText(t('member.contact.address', { contactAddress: REAL_CONTACT.email })),
  ).toBeVisible();
  // Nobody was signed in, so nothing is said about signing in again.
  await expect(page.getByText(t('member.signIn.again'))).toHaveCount(0);
  await expect(page.getByTestId('cannot-connect-screen')).toHaveCount(0);
  await expect(page.getByTestId('home-screen')).toHaveCount(0);
}

/**
 * Collects anything that goes wrong in the page itself. The browser logs
 * every refusal it receives, and the app expects one of them: status 401 is
 * how it learns that nobody is signed in.
 */
function watchForProblems(page: Page): string[] {
  const problems: string[] = [];
  const signedOut = /Failed to load resource: the server responded with a status of 401/;
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !signedOut.test(message.text())) {
      problems.push(message.text());
    }
  });
  return problems;
}

async function expectCannotConnectScreen(page: Page) {
  await expect(
    page.getByRole('heading', { level: 1, name: t('member.cannotConnect.title') }),
  ).toBeVisible();
  await expect(page.getByText(t('member.cannotConnect.body'))).toBeVisible();
  await expect(page.getByRole('button', { name: t('member.cannotConnect.retry') })).toBeVisible();
  await expect(page.getByTestId('home-screen')).toHaveCount(0);
  await expect(page.getByTestId('sign-in-screen')).toHaveCount(0);
}

test.describe('the web app against the real API', () => {
  let api: RunningApi | undefined;

  test.afterEach(async () => {
    await api?.stop();
    api = undefined;
  });

  test('a visitor who is not signed in reaches the sign-in screen through the real API, which is reading the real database', async ({
    page,
    request,
  }) => {
    api = await startRealApi();
    // The service is really connected to Postgres, not merely running.
    const ready = await request.get(`${API_FROM_HERE}/v1/health/ready`);
    expect(ready.status()).toBe(200);

    const problems = watchForProblems(page);
    const configuration = page.waitForResponse(`${REAL_API_BASE_URL}/v1/config`);
    const account = page.waitForResponse(`${REAL_API_BASE_URL}/v1/account`);

    await page.goto('/');

    await expectSignInScreen(page);
    const response = await configuration;
    expect(response.status()).toBe(200);
    // The API let this origin read the answer.
    expect(response.headers()['access-control-allow-origin']).toBe(REAL_WEB_ORIGIN);
    // Sign-up is available: the API serves the documents a person agrees to.
    expect(await response.json()).toMatchObject({ documents: REAL_DOCUMENTS });
    // With no session, the account request is how the app learned that
    // nobody is signed in.
    expect((await account).status()).toBe(401);
    expect(problems).toEqual([]);

    // The browser asked permission to send the identification headers before
    // it sent them, and the API granted it: the real preflight. (The log
    // names a preflight's route "unmatched", since no route answers OPTIONS.)
    const requests = loggedRequests(api);
    expect(requests).toContainEqual(expect.objectContaining({ method: 'OPTIONS', status: 204 }));
    expect(requests).toContainEqual(
      expect.objectContaining({ method: 'GET', route: '/v1/config', status: 200 }),
    );
    expect(requests).toContainEqual(
      expect.objectContaining({ method: 'GET', route: '/v1/account', status: 401 }),
    );
  });

  test('shows cannot-connect when the API is stopped, and retry reaches the sign-in screen once it is back', async ({
    page,
  }) => {
    api = await startRealApi();
    await page.goto('/');
    await expectSignInScreen(page);

    await api.stop();
    api = undefined;
    await page.reload();
    await expectCannotConnectScreen(page);

    api = await startRealApi();
    await press(page, button(page, t('member.cannotConnect.retry')));
    await expectSignInScreen(page);
    expect(loggedRequests(api)).toContainEqual(
      expect.objectContaining({ method: 'GET', route: '/v1/config', status: 200 }),
    );
  });

  test('a page on an origin the API was not told about cannot read its answers', async ({
    page,
  }) => {
    api = await startRealApi();
    // The same export, reached by another name for this machine: a different origin.
    await page.goto(REAL_WEB_ORIGIN.replace('localhost', '127.0.0.1'));

    await expectCannotConnectScreen(page);
  });
});

/** The headers by which every client says what it is. Any page can claim to be the web app. */
const identification = { [CLIENT_PLATFORM_HEADER]: 'web', [CLIENT_VERSION_HEADER]: '0.1.0' };

/** One request a page's script makes to the API, written the way an attacker's page could. */
interface Call {
  readonly method: 'GET' | 'POST' | 'DELETE';
  readonly path: string;
  /**
   * Whether the request says what client it is, as the API demands of every
   * request. A browser asks the API's permission (a preflight) before it
   * sends these headers from another origin, and never sends the request if
   * permission is not given. Without them it sends the request unasked.
   */
  readonly identified: boolean;
  /** Whether the browser is asked to send its cookies along. */
  readonly withCookies: boolean;
  /** For a POST without identification: a body of a kind a plain form could send. */
  readonly plainBody?: string;
}

/** What the script that made a call was given: the status and body, or nothing at all. */
type Answer = { readonly status: number; readonly body: unknown } | { readonly status: null };

/** Makes one call to the API from a script in the page, and says what the script got back. */
function call(
  page: Page,
  { method, path, identified, withCookies, plainBody }: Call,
): Promise<Answer> {
  return page.evaluate(
    async ({ url, init }): Promise<Answer> => {
      try {
        const response = await fetch(url, init);
        return { status: response.status, body: (await response.json()) as unknown };
      } catch {
        // The browser refused to make the request, or to hand over the answer.
        return { status: null };
      }
    },
    {
      url: `${REAL_API_BASE_URL}${path}`,
      init: {
        method,
        credentials: withCookies ? ('include' as const) : ('omit' as const),
        headers: {
          ...(identified ? identification : {}),
          ...(plainBody === undefined ? {} : { 'Content-Type': 'text/plain' }),
        },
        ...(plainBody === undefined ? {} : { body: plainBody }),
      },
    },
  );
}

/** One request as it left the browser for the API, and what came back, seen from outside the page. */
interface Exchange {
  method?: string;
  path?: string;
  /** Whether the request, as it went out on the network, carried the session cookie. */
  carriedSession: boolean;
  /** The status the API answered with, whether or not the page was allowed to see it. */
  status: number | null;
  /** The API's own identifier for the request, by which its log line is found. */
  requestId: string | null;
}

/**
 * Watches what a page's browser really sends to the API and really gets
 * back, through the browser's debugging protocol. A page is told nothing
 * about a response it may not read, and a test asking the page would learn
 * no more, so this is the only way to see that a refused request did carry
 * the cookie, and which status it was refused with. Preflight requests are
 * left out: they never carry cookies.
 */
async function watchApiTraffic(page: Page, secret: string): Promise<() => Exchange[]> {
  const exchanges = new Map<string, Exchange>();
  const exchange = (id: string) => {
    let found = exchanges.get(id);
    if (!found)
      exchanges.set(id, (found = { carriedSession: false, status: null, requestId: null }));
    return found;
  };
  const header = (headers: Record<string, string>, name: string) =>
    Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];

  const session = await page.context().newCDPSession(page);
  session.on('Network.requestWillBeSent', ({ requestId, request }) => {
    if (!request.url.startsWith(REAL_API_BASE_URL)) return;
    Object.assign(exchange(requestId), {
      method: request.method,
      path: new URL(request.url).pathname,
    });
  });
  // The headers as they went out on the network, cookies included.
  session.on('Network.requestWillBeSentExtraInfo', ({ requestId, headers }) => {
    const cookies = header(headers, 'cookie') ?? '';
    exchange(requestId).carriedSession = cookies.includes(`${SESSION_COOKIE}=${secret}`);
  });
  // The answer as it came in from the network, before the browser decided
  // whether the page may have it.
  session.on('Network.responseReceivedExtraInfo', ({ requestId, statusCode, headers }) => {
    Object.assign(exchange(requestId), {
      status: statusCode,
      requestId: header(headers, 'x-request-id') ?? null,
    });
  });
  await session.send('Network.enable');

  return () =>
    [...exchanges.values()].filter(({ method }) => method !== undefined && method !== 'OPTIONS');
}

/**
 * What the journey's steps need from this arrangement: the export and the API
 * on two ports of this machine, the API as a process that prints its emails.
 */
function twoPortStack(first: RunningApi): Stack {
  const started = [first];
  let running: RunningApi | undefined = first;
  return {
    webOrigin: REAL_WEB_ORIGIN,
    apiBaseUrl: REAL_API_BASE_URL,
    contactEmail: REAL_CONTACT.email,
    emailsTo: (address) => Promise.resolve(started.flatMap((api) => api.emailsTo(address))),
    createInvitation,
    async stopApi() {
      await running?.stop();
      running = undefined;
    },
    async startApi() {
      running = await startRealApi();
      started.push(running);
    },
    async accountWith(secret, origin) {
      const response = await fetch(`${API_FROM_HERE}/v1/account`, {
        headers: {
          ...identification,
          ...(origin === undefined ? {} : { Origin: origin }),
          Cookie: `${SESSION_COOKIE}=${secret}`,
        },
      });
      return { status: response.status, body: (await response.json()) as unknown };
    },
  };
}

test.describe('a person with an invitation, against the real API', () => {
  let stack: Stack | undefined;

  test.afterEach(async () => {
    await stack?.stopApi();
    stack = undefined;
  });

  test('joins, stays signed in, signs out, signs in again, makes and deletes a profile, and deletes the account', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const service = await startRealApi();
    const arrangement = twoPortStack(service);
    stack = arrangement;
    const address = randomAddress();
    // The body of everything the API sends this page.
    const answers = collectApiAnswers(page, arrangement);

    if (testInfo.project.name === 'phone') {
      expect(page.viewportSize()).toEqual({ width: 360, height: 740 });
      expect(await page.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0);
    }

    const invitation = await createInvitationStep(arrangement);
    await signUpStep(page, invitation, address);
    await firstSignInStep(page, arrangement, address);
    await staysSignedInStep(page, address);
    const secret = await sessionIsHiddenStep(page, arrangement, address, answers);

    await test.step('a page on another origin cannot use the session', async () => {
      const publicSite = await serveEmptyPage(REAL_PUBLIC_SITE_PORT);
      const unknownSite = await serveEmptyPage(REAL_UNKNOWN_PORT);
      try {
        const account: Call = {
          method: 'GET',
          path: '/v1/account',
          identified: true,
          withCookies: true,
        };
        const signOut: Call = {
          ...account,
          method: 'DELETE',
          path: '/v1/sign-in/sessions/current',
        };
        const deletionCode: Call = {
          ...account,
          method: 'POST',
          path: '/v1/account/deletion-codes',
        };

        // The member web app's own origin, for comparison: the same call
        // carries the cookie and is answered with the account.
        const memberTraffic = await watchApiTraffic(page, secret);
        expect(await call(page, account)).toEqual({
          status: 200,
          body: expect.objectContaining({ email: address }),
        });
        await expect
          .poll(memberTraffic)
          .toContainEqual(
            expect.objectContaining({ path: '/v1/account', carriedSession: true, status: 200 }),
          );

        for (const origin of [REAL_PUBLIC_SITE_ORIGIN, REAL_UNKNOWN_ORIGIN]) {
          // A second tab of the same browser, so it has the same cookies.
          const other = await page.context().newPage();
          const traffic = await watchApiTraffic(other, secret);
          await other.goto(origin);
          const logged = loggedRequests(service).length;

          // Calls that say what client they are: the browser asks the API
          // first, the API does not let this origin send cookies, and the
          // browser sends nothing more. The cookie never leaves it.
          for (const attempt of [account, signOut, deletionCode]) {
            expect(await call(other, attempt)).toEqual({ status: null });
          }
          const sinceArriving = () =>
            loggedRequests(service)
              .slice(logged)
              .map(({ method, route, status }) => `${method} ${route} ${status}`);
          const preflights = Array.from({ length: 3 }, () => 'OPTIONS unmatched 204');
          await expect.poll(sinceArriving).toEqual(preflights);
          expect(traffic().filter(({ status }) => status !== null)).toEqual([]);

          // Calls a browser sends without asking, as a link or a plain form
          // would: these do reach the API with the cookie. The API refuses
          // them before it looks at the session, and the page is told
          // nothing.
          const unasked: Call[] = [
            { ...account, identified: false },
            { ...deletionCode, identified: false, plainBody: '{}' },
          ];
          for (const attempt of unasked) {
            expect(await call(other, attempt)).toEqual({ status: null });
            await expect.poll(traffic).toContainEqual(
              expect.objectContaining({
                method: attempt.method,
                path: attempt.path,
                carriedSession: true,
                status: 400,
              }),
            );
          }
          // The API saw the three questions and the two unasked requests,
          // and nothing else from this origin.
          await expect
            .poll(sinceArriving)
            .toEqual([...preflights, 'GET /v1/account 400', 'POST /v1/account/deletion-codes 400']);
          await other.close();
        }

        // If the browser's question were ever answered yes by mistake, the
        // API itself still refuses. Here the test answers the preflight in
        // the API's place, so the browser does send the identified request
        // with the cookie from the other origin: the API answers that the
        // person must sign in, changes nothing, and the page is told nothing.
        const trusted = await page.context().newPage();
        const trustedTraffic = await watchApiTraffic(trusted, secret);
        await trusted.route(`${REAL_API_BASE_URL}/**`, async (route) => {
          const request = route.request();
          if (request.method() !== 'OPTIONS') return route.continue();
          // Playwright answers a preflight like this itself once a page's
          // requests pass through a handler; this says so in the open.
          const asked = await request.allHeaders();
          return route.fulfill({
            status: 204,
            headers: {
              'Access-Control-Allow-Origin': REAL_PUBLIC_SITE_ORIGIN,
              'Access-Control-Allow-Credentials': 'true',
              'Access-Control-Allow-Methods': asked['access-control-request-method'] ?? '',
              'Access-Control-Allow-Headers': asked['access-control-request-headers'] ?? '',
            },
          });
        });
        await trusted.goto(REAL_PUBLIC_SITE_ORIGIN);
        const beforeTrusted = loggedRequests(service).length;
        for (const attempt of [account, signOut, deletionCode]) {
          expect(await call(trusted, attempt)).toEqual({ status: null });
          await expect.poll(trustedTraffic).toContainEqual(
            expect.objectContaining({
              method: attempt.method,
              path: attempt.path,
              carriedSession: true,
              status: 401,
            }),
          );
        }
        // The API was asked no question this time, and refused all three.
        await expect
          .poll(() =>
            loggedRequests(service)
              .slice(beforeTrusted)
              .map(({ method, route, status }) => `${method} ${route} ${status}`),
          )
          .toEqual([
            'GET /v1/account 401',
            'DELETE /v1/sign-in/sessions/current 401',
            'POST /v1/account/deletion-codes 401',
          ]);
        await trusted.close();
        // The same request made directly, to read the answer no page is
        // given: the session is refused from that origin and from an unknown
        // one, and accepted from the member web app's.
        for (const origin of [REAL_PUBLIC_SITE_ORIGIN, REAL_UNKNOWN_ORIGIN]) {
          expect(await arrangement.accountWith(secret, origin)).toEqual({
            status: 401,
            body: expect.objectContaining({ code: 'sign_in_required' }),
          });
        }
        expect(await arrangement.accountWith(secret, REAL_WEB_ORIGIN)).toEqual({
          status: 200,
          body: expect.objectContaining({ email: address }),
        });

        // The stand-in for the public site is an origin the API does answer:
        // without cookies it may read what anyone may read.
        const reader = await page.context().newPage();
        await reader.goto(REAL_PUBLIC_SITE_ORIGIN);
        expect(
          await call(reader, {
            method: 'GET',
            path: '/v1/config',
            identified: true,
            withCookies: false,
          }),
        ).toMatchObject({ status: 200 });
        await reader.close();

        // From another site altogether (a different host name) the browser
        // does not even send the cookie.
        const elsewhere = await page.context().newPage();
        const elsewhereTraffic = await watchApiTraffic(elsewhere, secret);
        await elsewhere.goto(REAL_UNKNOWN_ORIGIN.replace('localhost', '127.0.0.1'));
        expect(await call(elsewhere, { ...account, identified: false })).toEqual({ status: null });
        await expect
          .poll(elsewhereTraffic)
          .toContainEqual(
            expect.objectContaining({ path: '/v1/account', carriedSession: false, status: 400 }),
          );
        await elsewhere.close();

        // None of that ended the session or asked for a deletion code.
        expect(await call(page, account)).toMatchObject({ status: 200 });
        expect(service.emailsTo(address)).toHaveLength(1);
      } finally {
        await stopServer(publicSite);
        await stopServer(unknownSite);
      }
    });

    await signOutStep(page, arrangement, address, secret);
    const codeScreenForMember = await signInAgainStep(page, arrangement, address, secret);
    await profileStep(page);
    await deleteAccountStep(page, arrangement, address);

    await test.step('the account is gone: the address is treated as any other, and is sent nothing', async () => {
      const stranger = await addressIsTreatedAsAnyOther(
        page,
        invitation,
        address,
        codeScreenForMember,
      );

      // Stopping the service lets it finish whatever it was still doing, so
      // an email on its way would have been printed by now. Neither address
      // was sent one: three emails in all went to the deleted address, for
      // signing up, signing in and deleting.
      await arrangement.stopApi();
      const codeRequests = loggedRequests(service).filter(
        ({ route }) => route === '/v1/sign-in/codes',
      );
      expect(codeRequests.map(({ status }) => status)).toEqual([202, 202, 202, 202]);
      expect(service.emailsTo(address)).toHaveLength(3);
      expect(service.emailsTo(stranger)).toHaveLength(0);
    });
  });
});
