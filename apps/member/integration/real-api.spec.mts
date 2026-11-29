import { randomUUID } from 'node:crypto';

import { CLIENT_PLATFORM_HEADER, CLIENT_VERSION_HEADER } from '@app/contract';
import { createTranslator } from '@app/i18n';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { box, button, enterCode, field, link, press } from '../e2e/support/screens.ts';
import type { ApiEvent, DevelopmentEmail, RunningApi } from '../scripts/lib/real-api-stack.mts';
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

/** The English wording, which is what a browser set to English is shown. */
const { t } = createTranslator('en');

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

/** A new address for each run, under a domain reserved for examples: nobody's mailbox. */
function randomAddress(): string {
  return `integration-${randomUUID()}@example.com`;
}

/**
 * The email with this number, counting from one, among those the API has
 * printed for an address. The API sends after it has answered, so this waits.
 */
async function emailNumber(
  api: RunningApi,
  address: string,
  number: number,
): Promise<DevelopmentEmail> {
  await expect
    .poll(() => api.emailsTo(address).length, {
      message: `email number ${number} to the address of this run`,
      timeout: 10_000,
    })
    .toBe(number);
  const email = api.emailsTo(address)[number - 1];
  if (email === undefined) throw new Error('The email disappeared from the output.');
  return email;
}

/** The code in an email: the only six-digit number in its text. */
function codeIn(email: DevelopmentEmail): string {
  const numbers = email.text.match(/(?<!\d)\d{6}(?!\d)/g) ?? [];
  expect(numbers).toHaveLength(1);
  return numbers[0] ?? '';
}

/** A six-digit code that is certainly not the given one. */
function codeOtherThan(code: string): string {
  return String((Number(code) + 1) % 1_000_000).padStart(6, '0');
}

/** The cookie the API gives a browser its session in (`apps/api`, the `sessions` module). */
const SESSION_COOKIE = '__Host-session';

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

/** Asks the API for the account directly, the way a browser page on `origin` holding this session would. */
async function accountWithSession(secret: string, origin: string) {
  const response = await fetch(`${API_FROM_HERE}/v1/account`, {
    headers: { ...identification, Origin: origin, Cookie: `${SESSION_COOKIE}=${secret}` },
  });
  return { status: response.status, body: (await response.json()) as unknown };
}

/** The session cookie the browser holds for the API, or nothing. */
async function sessionCookie(page: Page) {
  const cookies = await page.context().cookies(REAL_API_BASE_URL);
  return cookies.find((cookie) => cookie.name === SESSION_COOKIE);
}

test.describe('a person with an invitation, against the real API', () => {
  let api: RunningApi | undefined;

  test.afterEach(async () => {
    await api?.stop();
    api = undefined;
  });

  test('joins, stays signed in, signs out, signs in again and deletes the account', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const service = await startRealApi();
    api = service;
    const address = randomAddress();
    const signedInAs = page.getByText(t('member.home.signedInAs', { email: address }));
    // The body of everything the API sends this page.
    const answers: Promise<string>[] = [];
    page.on('response', (response) => {
      if (response.url().startsWith(REAL_API_BASE_URL)) {
        answers.push(response.text().catch(() => ''));
      }
    });

    if (testInfo.project.name === 'phone') {
      expect(page.viewportSize()).toEqual({ width: 360, height: 740 });
      expect(await page.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0);
    }

    const invitation =
      await test.step('the operator creates an invitation with the command', async () => {
        const created = await createInvitation();
        // The link leads to the member web app, with the code after the #.
        expect(created.link).toBe(`${REAL_WEB_ORIGIN}/invitation#${created.code}`);
        return created;
      });

    await test.step('the invitation link leads to sign-up, and a code arrives by email', async () => {
      await page.goto(invitation.link);
      await expect(page.getByTestId('sign-up-screen')).toBeVisible();

      await field(page, t('member.email.label')).fill(address);
      for (const key of ['age', 'emailUse', 'terms'] as const) await press(page, box(page, key));
      await press(page, button(page, t('member.signUp.submit')));
      await expect(page.getByTestId('code-screen')).toBeVisible();
    });

    await test.step('the code from the email signs the person in', async () => {
      const email = await emailNumber(service, address, 1);
      expect(email.subject).toBe(t('email.signIn.subject'));
      // The email names the same contact address as the sign-in screen.
      expect(email.text).toContain(
        t('email.contact.address', { contactAddress: REAL_CONTACT.email }),
      );
      const verification = page.waitForResponse(
        (response) =>
          response.url() === `${REAL_API_BASE_URL}/v1/sign-in/sessions` &&
          response.request().method() === 'POST',
      );
      await enterCode(page, codeIn(email), t('member.code.submit'));

      await expect(page.getByTestId('home-screen')).toBeVisible();
      await expect(signedInAs).toBeVisible();
      await expect(page).toHaveURL('/');
      // The answer that started the session holds the account and no token,
      // and may not be stored.
      const verified = await verification;
      expect(Object.keys((await verified.json()) as object)).toEqual(['account']);
      expect(verified.headers()['cache-control']).toBe('no-store');
    });

    await test.step('a reload, and a new tab, find the person still signed in', async () => {
      await page.reload();
      await expect(page.getByTestId('home-screen')).toBeVisible();
      await expect(signedInAs).toBeVisible();

      const tab = await page.context().newPage();
      await tab.goto('/');
      await expect(tab.getByText(t('member.home.signedInAs', { email: address }))).toBeVisible();
      await tab.close();
    });

    const secret = await test.step('scripts in the page cannot read the session', async () => {
      // The browser holds the session as the API set it: for this host name
      // alone, hidden from scripts, and kept off requests from other sites.
      const cookie = await sessionCookie(page);
      expect(cookie).toMatchObject({
        domain: 'localhost',
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
      });
      const value = cookie?.value ?? '';
      expect(value.length).toBeGreaterThanOrEqual(43);

      // Everywhere a script can look. The page is on the API's host name, so
      // a cookie that scripts could read would show up here.
      const readable = await page.evaluate(async () => ({
        cookie: document.cookie,
        cookieStore: (await cookieStore.getAll()).map(({ name }) => name),
        localStorage: Object.entries(localStorage),
        sessionStorage: Object.entries(sessionStorage),
        databases: (await indexedDB.databases()).map(({ name }) => name),
      }));
      expect(readable).toEqual({
        cookie: '',
        cookieStore: [],
        localStorage: [],
        sessionStorage: [],
        databases: [],
      });

      // Nor was it in anything the API sent the page, or in the page itself.
      const bodies = await Promise.all(answers);
      expect(bodies.filter((body) => body.includes(address)).length).toBeGreaterThan(0);
      expect(bodies.filter((body) => body.includes(value))).toEqual([]);
      expect(await page.content()).not.toContain(value);
      return value;
    });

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
          expect(await accountWithSession(secret, origin)).toEqual({
            status: 401,
            body: expect.objectContaining({ code: 'sign_in_required' }),
          });
        }
        expect(await accountWithSession(secret, REAL_WEB_ORIGIN)).toEqual({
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

    await test.step('signing out leads to sign-in, and a reload stays there', async () => {
      await press(page, link(page, t('member.home.account')));
      await expect(page.getByTestId('account-screen')).toBeVisible();
      await expect(page.getByTestId('account-email')).toHaveText(address);
      await press(page, button(page, t('member.account.signOut')));

      await expect(page.getByTestId('sign-in-screen')).toBeVisible();
      await expect(page.getByText(t('member.signIn.again'))).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId('sign-in-screen')).toBeVisible();

      // The browser has let go of the session, and the API refuses the one
      // it had, which it accepted a moment ago.
      expect(await sessionCookie(page)).toBeUndefined();
      expect(await accountWithSession(secret, REAL_WEB_ORIGIN)).toMatchObject({
        status: 401,
        body: { code: 'sign_in_required' },
      });
    });

    let codeScreenForMember = '';
    /** What the code screen says, with the address it names taken out. */
    const codeScreenText = async (email: string) =>
      (await page.getByTestId('code-screen').innerText()).replaceAll(email, '(the address)');

    await test.step('signing in again takes a new code', async () => {
      await field(page, t('member.email.label')).fill(address);
      await press(page, button(page, t('member.signIn.submit')));
      await expect(page.getByTestId('code-screen')).toBeVisible();
      codeScreenForMember = await codeScreenText(address);
      expect(codeScreenForMember).toContain('(the address)');

      const email = await emailNumber(service, address, 2);
      expect(email.subject).toBe(t('email.signIn.subject'));
      await enterCode(page, codeIn(email), t('member.code.submit'));

      await expect(page.getByTestId('home-screen')).toBeVisible();
      await expect(signedInAs).toBeVisible();
      // A new session, not the one that was ended.
      expect((await sessionCookie(page))?.value).not.toBe(secret);
    });

    await test.step('deleting the account takes its own code, and a wrong one deletes nothing', async () => {
      await press(page, link(page, t('member.home.account')));
      await press(page, link(page, t('member.account.delete')));
      await expect(page.getByTestId('delete-account-screen')).toBeVisible();
      await press(page, button(page, t('member.deleteAccount.sendCode')));
      await expect(page.getByTestId('delete-account-code-screen')).toBeVisible();

      // The email for deleting is not the one for signing in.
      const email = await emailNumber(service, address, 3);
      expect(email.subject).toBe(t('email.deleteAccount.subject'));
      expect(email.subject).not.toBe(t('email.signIn.subject'));
      const code = codeIn(email);

      await enterCode(page, codeOtherThan(code), t('member.deleteAccount.code.submit'));
      await expect(page.getByTestId('code-field-error')).toHaveText(t('member.code.notAccepted'));
      await expect(page.getByTestId('delete-account-code-screen')).toBeVisible();

      // The wrong code deleted nothing: the session it would have ended is live.
      const lastSecret = (await sessionCookie(page))?.value ?? '';
      expect(await accountWithSession(lastSecret, REAL_WEB_ORIGIN)).toMatchObject({ status: 200 });

      await enterCode(page, code, t('member.deleteAccount.code.submit'));
      await expect(page.getByTestId('account-deleted-screen')).toBeVisible();
      await press(page, button(page, t('member.deleteAccount.done.action')));
      await expect(page.getByTestId('sign-in-screen')).toBeVisible();
      await expect(page.getByText(t('member.signIn.again'))).toHaveCount(0);

      // Deleting ended the session everywhere.
      expect(await sessionCookie(page)).toBeUndefined();
      expect(await accountWithSession(lastSecret, REAL_WEB_ORIGIN)).toMatchObject({
        status: 401,
        body: { code: 'sign_in_required' },
      });
    });

    await test.step('the account is gone: the address is treated as any other, and is sent nothing', async () => {
      // The invitation stays used, though the account it made is deleted.
      await page.goto(invitation.link);
      await expect(page.getByTestId('invitation-not-valid-screen')).toBeVisible();

      /** Asks for a sign-in code for an address and returns what the next screen says. */
      const askForCode = async (email: string) => {
        await page.goto('/');
        await field(page, t('member.email.label')).fill(email);
        await press(page, button(page, t('member.signIn.submit')));
        await expect(page.getByTestId('code-screen')).toBeVisible();
        return codeScreenText(email);
      };
      // The screen is the one the address got while it had an account, and
      // the one an address the service has never seen gets.
      const stranger = randomAddress();
      expect(await askForCode(address)).toBe(codeScreenForMember);
      expect(await askForCode(stranger)).toBe(codeScreenForMember);

      // Stopping the service lets it finish whatever it was still doing, so
      // an email on its way would have been printed by now. Neither address
      // was sent one: three emails in all went to the deleted address, for
      // signing up, signing in and deleting.
      await service.stop();
      api = undefined;
      const codeRequests = loggedRequests(service).filter(
        ({ route }) => route === '/v1/sign-in/codes',
      );
      expect(codeRequests.map(({ status }) => status)).toEqual([202, 202, 202, 202]);
      expect(service.emailsTo(address)).toHaveLength(3);
      expect(service.emailsTo(stranger)).toHaveLength(0);
    });
  });
});
