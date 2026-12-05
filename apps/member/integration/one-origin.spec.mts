import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { CLIENT_PLATFORM_HEADER, CLIENT_VERSION_HEADER, SIGN_IN_CODE_LENGTH } from '@app/contract';
import { en } from '@app/i18n';
import { documentPageMeta, documentVersions } from '@app/i18n/documents';
import { companies, deploymentFacts, emailSenderCompanies } from '@app/i18n/facts';
import type { BrowserContext, Page, Request } from '@playwright/test';
import { expect, test } from '@playwright/test';

import {
  apiLog,
  compose,
  createInvitation,
  deliveredEmails,
  directRequest,
  emailServiceBehaves,
  ONE_ORIGIN_CONTACT_EMAIL,
  ONE_ORIGIN_FROM_ADDRESS,
  runningArrangement,
} from '../scripts/lib/one-origin-stack.mts';
import { link, press } from '../e2e/support/screens.ts';
import { responsibleName } from '../e2e/support/wording.ts';
import { REAL_UNKNOWN_PORT, serveEmptyPage, stopServer } from '../scripts/lib/real-api-stack.mts';
import type { Stack } from './journey.mts';
import {
  addressIsTreatedAsAnyOther,
  codeNumbers,
  collectApiAnswers,
  createInvitationStep,
  deleteAccountStep,
  emailNumber,
  firstSignInStep,
  randomAddress,
  SESSION_COOKIE,
  sessionCookie,
  sessionIsHiddenStep,
  signInAgainStep,
  signOutStep,
  signUpStep,
  staysSignedInStep,
  t,
} from './journey.mts';

// The member web app in a browser against the production arrangement
// (tasks 4.1 to 4.3 of deploy-invite-only-pilot): the two container images
// as they are deployed, started by the server's own deploy script; the web
// server in front, serving the app and the API on ONE origin over HTTPS; a
// database; and the real email sender, whose requests to the delivery
// service's own name arrive, inside the containers' network only, at a
// stand-in that keeps them.
//
// The journey is the one real-api.spec.mts takes on two ports, built from the
// same steps (journey.mts). What only this arrangement can show is added
// around it: no preflight and no request to another origin, the account read
// with the cookie and no Origin header, every screen address opened directly,
// DELETE with a body through the web server, the web server's security
// headers in force without breaking the app, a session that outlives the API
// container, and an email that is still delivered when the API is stopped.
//
// And the name the product runs under, which is a setting of the build: the
// images under test are built under a made-up name, and a browser is shown
// that name, and never the message catalogue's, on the public site, on the
// member app's screens and in the emails.
//
// Specs: service-hosting "One address for the member app and the API", "Each
// screen has an address that can be opened directly", "Encrypted connections
// only", "Browser security headers" and "Deploying and going back";
// email-delivery "A real sender for the deployed service".
//
// `pnpm test:one-origin` runs it; see playwright.one-origin.config.mts for
// how each browser comes to trust the web server's certificate.

const running = runningArrangement();
const ORIGIN = running.memberOrigin;

/** The headers by which every client says what it is. */
const identification = { [CLIENT_PLATFORM_HEADER]: 'web', [CLIENT_VERSION_HEADER]: '0.1.0' };

/** What the journey's steps need from this arrangement. */
const stack: Stack = {
  webOrigin: ORIGIN,
  // One origin: the browser reaches the API where it got the app.
  apiBaseUrl: ORIGIN,
  contactEmail: ONE_ORIGIN_CONTACT_EMAIL,
  async emailsTo(address) {
    const emails = await deliveredEmails(running);
    // Handed over for this address alone: one recipient, never a list.
    return emails.filter((email) => email.to.length === 1 && email.to[0] === address);
  },
  // Through the server's operator wrapper, which runs the command in a
  // container that is removed afterwards.
  createInvitation: () => Promise.resolve(createInvitation()),
  stopApi: () => Promise.resolve(void compose('stop', 'api')),
  startApi: () => Promise.resolve(void compose('up', '--detach', '--wait', 'api')),
  async accountWith(secret, origin) {
    const answer = await directRequest(running, {
      path: '/v1/account',
      headers: {
        ...identification,
        ...(origin === undefined ? {} : { Origin: origin }),
        Cookie: `${SESSION_COOKIE}=${secret}`,
      },
    });
    return { status: answer.status, body: JSON.parse(answer.text) as unknown };
  },
};

/** One thing the browser refused because of the content security policy. */
interface Violation {
  /** The page load it happened in. */
  readonly load: string;
  readonly directive: string;
  readonly blocked: string;
}

/**
 * Collects, for every page of a context, each page load and each thing the
 * content security policy made the browser refuse during it.
 */
async function watchSecurityPolicy(context: BrowserContext) {
  const loads: string[] = [];
  const violations: Violation[] = [];
  await context.exposeBinding('__pageLoaded', (_source, load: string) => void loads.push(load));
  await context.exposeBinding(
    '__policyViolated',
    (_source, violation: Violation) => void violations.push(violation),
  );
  await context.addInitScript(() => {
    type Reporting = typeof globalThis & {
      __pageLoaded: (load: string) => void;
      __policyViolated: (violation: { load: string; directive: string; blocked: string }) => void;
    };
    const reporting = globalThis as Reporting;
    // Only the page itself, not a frame inside it.
    if (globalThis.top !== globalThis.self) return;
    const load = `${location.pathname} ${String(Math.random()).slice(2)}`;
    reporting.__pageLoaded(load);
    document.addEventListener('securitypolicyviolation', (event) => {
      reporting.__policyViolated({
        load,
        directive: event.effectiveDirective,
        blocked: event.blockedURI,
      });
    });
  });
  return { loads, violations };
}

/** Every request the pages of a context make, as the browser reports them. */
function watchRequests(context: BrowserContext): Request[] {
  const requests: Request[] = [];
  context.on('request', (request) => requests.push(request));
  return requests;
}

const pathOf = (request: Request) => new URL(request.url()).pathname;

/** The page is the size of a phone, and in Chromium's phone project has a touch screen. */
async function expectPhone(page: Page, project: string) {
  expect(page.viewportSize()?.width).toBeLessThanOrEqual(400);
  if (project === 'phone') {
    expect(page.viewportSize()).toEqual({ width: 360, height: 740 });
    expect(await page.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0);
  }
}

test.describe('the member web app on one origin, as it is deployed', () => {
  test('a person joins, stays signed in, signs out, signs in again and deletes the account, over HTTPS', async ({
    page,
    browserName,
  }, testInfo) => {
    test.setTimeout(240_000);
    const address = randomAddress();
    const answers = collectApiAnswers(page, stack);
    const requests = watchRequests(page.context());
    const policy = await watchSecurityPolicy(page.context());
    const loggedBefore = apiLog().length;

    await test.step('the invitation address opens directly, and again after a reload', async () => {
      // Without a code: the screen that asks for one. In a tab of its own,
      // as the link will be opened in a new one below.
      const tab = await page.context().newPage();
      await tab.goto('/invitation');
      await expect(tab.getByTestId('invitation-screen')).toBeVisible();
      await tab.reload();
      await expect(tab.getByTestId('invitation-screen')).toBeVisible();
      expect(tab.url()).toBe(`${ORIGIN}/invitation`);
      // A secure origin, at phone size.
      expect(await tab.evaluate(() => isSecureContext)).toBe(true);
      await expectPhone(tab, testInfo.project.name);
      await tab.close();
    });

    const invitation = await createInvitationStep(stack);
    await signUpStep(page, invitation, address);
    const started = await firstSignInStep(page, stack, address);

    await test.step('the session is a cookie for this host alone, which only HTTPS can set', async () => {
      // A `__Host-` cookie is kept by a browser only when it came over a
      // secure connection, with `Secure`, without `Domain`, for the path `/`.
      // (Read from the answer itself where the engine shows it; the cookie
      // the browser then holds is checked in every engine.)
      if (browserName === 'chromium') {
        expect(await started.headerValue('set-cookie')).toMatch(
          /^__Host-session=[A-Za-z0-9_-]{43,}; .*Path=\/; .*HttpOnly; .*Secure; .*SameSite=Strict/,
        );
      }
      expect(await sessionCookie(page, stack)).toMatchObject({
        name: '__Host-session',
        domain: 'app.localhost',
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'Strict',
      });
    });

    await staysSignedInStep(page, address);

    await test.step('the account is read with the cookie and no Origin header', async () => {
      // What the app itself sends when the page is loaded.
      const reading = page.waitForRequest(
        (request) => request.method() === 'GET' && pathOf(request) === '/v1/account',
      );
      await page.reload();
      const request = await reading;
      const headers = await request.allHeaders();
      expect(headers.origin).toBeUndefined();
      expect((await request.response())?.status()).toBe(200);
      // The engine that reports the cookie it sent shows it was sent. (The
      // answer of 200 shows it for every engine: without it the API says 401.)
      if (browserName === 'chromium') expect(headers.cookie).toContain(`${SESSION_COOKIE}=`);
      await expect(page.getByTestId('home-screen')).toBeVisible();
    });

    await test.step('the session survives the API container being replaced', async () => {
      const before = compose('ps', '--quiet', 'api').trim();
      compose('up', '--detach', '--wait', '--force-recreate', 'api');
      expect(compose('ps', '--quiet', 'api').trim()).not.toBe(before);
      await page.reload();
      await expect(page.getByTestId('home-screen')).toBeVisible();
      await expect(page.getByText(t('member.home.signedInAs', { email: address }))).toBeVisible();
    });

    const secret = await sessionIsHiddenStep(page, stack, address, answers);

    await test.step('the same read made directly, with the cookie and no Origin header, is answered', async () => {
      expect(await stack.accountWith(secret)).toMatchObject({
        status: 200,
        body: { email: address },
      });
      // And from the public site's origin, or any other, it is refused.
      for (const origin of ['https://localhost', 'https://elsewhere.example']) {
        expect(await stack.accountWith(secret, origin)).toMatchObject({
          status: 401,
          body: { code: 'sign_in_required' },
        });
      }
    });

    await test.step('the account and delete-account addresses open directly, and again after a reload', async () => {
      for (const [address_, screen] of [
        ['/account', 'account-screen'],
        ['/delete-account', 'delete-account-screen'],
      ] as const) {
        await page.goto(address_);
        await expect(page.getByTestId(screen)).toBeVisible();
        await page.reload();
        await expect(page.getByTestId(screen)).toBeVisible();
        expect(page.url()).toBe(`${ORIGIN}${address_}`);
      }
      // An address that is no screen is the app's own not-found page.
      const missing = await page.goto('/no-such-screen');
      expect(missing?.status()).toBe(404);
      expect(missing?.headers()['content-type']).toBe('text/html; charset=utf-8');
      await page.goto('/');
      await expect(page.getByTestId('home-screen')).toBeVisible();
    });

    await test.step("an address under /v1 that is no route gets the API's error, never a page", async () => {
      const answer = await page.evaluate(async (headers) => {
        const response = await fetch('/v1/no-such-route', { headers });
        return {
          status: response.status,
          type: response.headers.get('content-type'),
          body: (await response.json()) as { code?: string; requestId?: string },
        };
      }, identification);
      expect(answer).toMatchObject({
        status: 404,
        type: 'application/json',
        body: { code: 'not_found' },
      });
      expect(typeof answer.body.requestId).toBe('string');
      // Opened as an address, it is still the API that answers.
      const opened = await directRequest(running, { path: '/v1/x' });
      expect(opened.headers['content-type']).toBe('application/json');
      expect(opened.text).not.toContain('<html');
    });

    await signOutStep(page, stack, address, secret);
    const codeScreenForMember = await signInAgainStep(page, stack, address, secret);
    await deleteAccountStep(page, stack, address);

    await test.step('DELETE with a body went through the web server', async () => {
      const deletions = requests.filter(
        (request) => request.method() === 'DELETE' && pathOf(request) === '/v1/account',
      );
      // The wrong code, then the right one: each carried its code in a body.
      expect(deletions).toHaveLength(2);
      for (const request of deletions) {
        expect(request.postDataJSON()).toEqual({
          code: expect.stringMatching(new RegExp(`^[0-9]{${SIGN_IN_CODE_LENGTH}}$`)),
        });
      }
      const statuses = await Promise.all(
        deletions.map(async (request) => (await request.response())?.status()),
      );
      expect(statuses).toEqual([400, 200]);
      // So did signing out, which has none.
      expect(
        requests.some(
          (request) =>
            request.method() === 'DELETE' && pathOf(request) === '/v1/sign-in/sessions/current',
        ),
      ).toBe(true);
    });

    await test.step('the account is gone: the address is treated as any other, and is sent nothing', async () => {
      const stranger = await addressIsTreatedAsAnyOther(
        page,
        invitation,
        address,
        codeScreenForMember,
      );
      // Stopping the API lets it finish whatever it was still doing, so an
      // email on its way would have been handed over by now.
      await stack.stopApi();
      try {
        expect(await stack.emailsTo(address)).toHaveLength(3);
        expect(await stack.emailsTo(stranger)).toHaveLength(0);
      } finally {
        await stack.startApi();
      }
    });

    await test.step('the browser asked no permission and called nowhere but its own origin', () => {
      // Everything the browser requested, pages and files included.
      const elsewhere = requests
        .map((request) => request.url())
        .filter((url) => !url.startsWith(`${ORIGIN}/`) && !/^(data|blob):/.test(url));
      expect(elsewhere).toEqual([]);
      expect(requests.filter((request) => request.method() === 'OPTIONS')).toEqual([]);
      expect(requests.every((request) => request.url().startsWith('https://'))).toBe(true);

      // And everything the API received. A preflight would be an OPTIONS
      // request there, which the browser never shows a page.
      const received = apiLog()
        .slice(loggedBefore)
        .filter((line) => line.event === 'request');
      expect(received.length).toBeGreaterThan(15);
      expect(received.filter((line) => line.method === 'OPTIONS')).toEqual([]);
      expect(received).toContainEqual(
        expect.objectContaining({ method: 'POST', route: '/v1/sign-in/sessions', status: 200 }),
      );
      expect(received).toContainEqual(
        expect.objectContaining({ method: 'DELETE', route: '/v1/account', status: 200 }),
      );
    });

    await test.step('the content security policy let everything through but the one probe it is meant to stop', () => {
      expect(policy.loads.length).toBeGreaterThanOrEqual(12);
      // The validation library tries once, when it is loaded, whether it may
      // build functions from text. The policy says no, and the library does
      // without. Nothing else is refused, on any page.
      for (const violation of policy.violations) {
        expect(violation.directive).toBe('script-src');
        if (browserName === 'chromium') expect(violation.blocked).toBe('eval');
      }
      for (const load of policy.loads) {
        expect(
          policy.violations.filter((violation) => violation.load === load).length,
          `refusals during the load of ${load}`,
        ).toBeLessThanOrEqual(1);
      }
      // For whoever reads the run: what was seen, in this browser engine.
      const kinds = [
        ...new Set(policy.violations.map(({ directive, blocked }) => `${directive} ${blocked}`)),
      ];
      const seen = `${policy.loads.length} page loads, ${policy.violations.length} refusals by the content security policy: ${JSON.stringify(kinds)}`;
      testInfo.annotations.push({ type: 'content security policy', description: seen });
      console.log(`[${testInfo.project.name}] ${seen}`);
    });
  });

  test('an email asked for just before the API is stopped is still handed over, and nobody is signed out', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const address = randomAddress();
    const invitation = await createInvitationStep(stack);
    await signUpStep(page, invitation, address);
    await firstSignInStep(page, stack, address);

    try {
      await test.step('a code is asked for while the delivery service is slow, and the API is told to stop', async () => {
        // The delivery service takes six seconds over each email from now on.
        await emailServiceBehaves(running, { mode: 'slow', delayMs: 6000 });
        const asked = await page.evaluate(
          async ({ headers, email }) => {
            const response = await fetch('/v1/sign-in/codes', {
              method: 'POST',
              headers: { ...headers, 'Content-Type': 'application/json' },
              body: JSON.stringify({ email }),
            });
            return response.status;
          },
          { headers: identification, email: address },
        );
        // Answered at once; the email is on its way, and not there yet.
        expect(asked).toBe(202);
        expect(await stack.emailsTo(address)).toHaveLength(1);

        // What a deploy does: the container is told to stop, and given 30 seconds.
        const began = Date.now();
        await stack.stopApi();
        const took = Date.now() - began;

        // It took the time the email needed, not the whole 30 seconds, and
        // the email was handed over before the API ended.
        expect(took).toBeGreaterThan(4000);
        expect(took).toBeLessThan(25_000);
        const emails = await stack.emailsTo(address);
        expect(emails).toHaveLength(2);
        expect(emails[1]?.subject).toBe(t('email.signIn.subject'));
        // It ended by itself, in order: it was not killed.
        const state = JSON.parse(compose('ps', '--all', '--format', 'json', 'api')) as {
          State: string;
          ExitCode: number;
        };
        expect(state).toMatchObject({ State: 'exited', ExitCode: 0 });
      });
    } finally {
      await emailServiceBehaves(running, { mode: 'accept' });
      await stack.startApi();
    }

    await test.step('with the API back, the person is still signed in, and the code that was sent works', async () => {
      await page.reload();
      await expect(page.getByTestId('home-screen')).toBeVisible();
      await expect(page.getByText(t('member.home.signedInAs', { email: address }))).toBeVisible();
      expect((await emailNumber(stack, address, 2)).text).toMatch(codeNumbers());
    });
  });

  // Founder's decision of 2026-11-30: the name is a build setting. One build
  // of the web image decides it for the site, the member app and the API.
  test('the site, the screens and the emails say the name the images were built under, and never the name in the catalogue', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const name = running.productName;
    const catalogueName = en['product.name'];
    const theCatalogueName = new RegExp(`(?<![A-Za-z0-9])${catalogueName}(?![A-Za-z0-9])`, 'i');
    /** Everything a person can read on the page, with what assistive technology is told. */
    const shown = async () =>
      [
        await page.title(),
        await page.locator('body').innerText(),
        ...(await page
          .locator('[aria-label], [alt], [title], [placeholder]')
          .evaluateAll((elements) =>
            elements.flatMap((element) =>
              ['aria-label', 'alt', 'title', 'placeholder'].map(
                (attribute) => element.getAttribute(attribute) ?? '',
              ),
            ),
          )),
      ].join('\n');

    await test.step('the name is made up, and the wording of this test was created with it', () => {
      expect(name).toBe('Pilot Name');
      expect(name.toLowerCase()).not.toContain(catalogueName.toLowerCase());
      expect(t('product.name')).toBe(name);
    });

    await test.step('the public site says it', async () => {
      await page.goto('https://localhost/');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
      await expect(page).toHaveTitle(name);
      await expect(
        page.getByText(
          `${name} is being built as a community for people who took early retirement or a voluntary exit from an employer`,
        ),
      ).toBeVisible();
      expect(await shown()).not.toMatch(theCatalogueName);
      await page.goto('https://localhost/no-such-page');
      await expect(page.getByRole('link', { name: `Go to the ${name} home page` })).toBeVisible();
      expect(await shown()).not.toMatch(theCatalogueName);
    });

    await test.step('the sign-in screen and the invitation screen say it', async () => {
      await page.goto('/');
      await expect(page.getByTestId('sign-in-screen')).toBeVisible();
      await expect(
        page.getByRole('heading', { level: 1, name: `Sign in to ${name}` }),
      ).toBeVisible();
      await expect(page).toHaveTitle(name);
      expect(await shown()).not.toMatch(theCatalogueName);

      await page.goto('/invitation');
      await expect(page.getByTestId('invitation-screen')).toBeVisible();
      await expect(page.getByRole('heading', { level: 1, name: `Join ${name}` })).toBeVisible();
      expect(await shown()).not.toMatch(theCatalogueName);
    });

    const address = randomAddress();
    await test.step('the sign-up screen, the email and the home screen say it', async () => {
      const invitation = await createInvitationStep(stack);
      // From another page: the link differs from the invitation screen's
      // address only after the "#", which a browser does not load anew.
      await page.goto('about:blank');
      await page.goto(invitation.link);
      await expect(page.getByTestId('sign-up-screen')).toBeVisible();
      // The sentence a person agrees to names the product.
      await expect(
        page.getByText(`I agree that ${name} may use my email address`, { exact: false }),
      ).toBeVisible();
      expect(await shown()).not.toMatch(theCatalogueName);
      // And the notice above it opens with who runs the service: the name
      // the web image was built with, which is made up here as a deployment's
      // is real. A deployment's build refuses to go on without one, so no
      // placeholder in square brackets is ever on this screen.
      const person = running.responsibleName;
      expect(person).toBe('Asha Example Person');
      expect(responsibleName).toBe(person);
      const notice = page.getByTestId('sign-up-notice');
      await expect(notice.getByTestId('sign-up-notice-who')).toHaveText(
        `${name} is run by one person, ${person}.`,
      );
      const said = await notice.locator('[dir="auto"]').allTextContents();
      expect(said.slice(0, 2)).toEqual([
        t('member.signUp.notice.title'),
        t('member.signUp.notice.who', { responsibleName: person }),
      ]);
      expect(await page.getByTestId('sign-up-screen').innerText()).not.toMatch(/[[\]{}]/);
      // What the company that delivers the emails is given, said before anything is agreed to.
      await expect(
        notice.getByText(
          'A company in the United States delivers our emails. It receives your email address and keeps each email for up to 30 days.',
        ),
      ).toBeVisible();
      await page.goto('about:blank');

      await signUpStep(page, invitation, address);
      // The API sends after it has answered, so the email may arrive a
      // moment after the code screen: wait for it, as the other steps do.
      const toThisAddress = async () =>
        (await deliveredEmails(running)).filter(
          (email) => email.to.length === 1 && email.to[0] === address,
        );
      await expect
        .poll(async () => (await toThisAddress()).length, {
          message: 'the email that carries the code to sign up with',
          timeout: 10_000,
        })
        .toBe(1);
      const [email] = await toThisAddress();
      // The name the email comes from, and the name on the line with the code.
      expect(email?.from).toBe(`${name} <${ONE_ORIGIN_FROM_ADDRESS}>`);
      expect(email?.text).toContain(`Your code for signing in to ${name} is `);
      expect(JSON.stringify(email)).not.toMatch(theCatalogueName);

      await firstSignInStep(page, stack, address);
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
      await expect(
        page.getByText(`We are getting ${name} ready. Please check back soon.`),
      ).toBeVisible();
      expect(await shown()).not.toMatch(theCatalogueName);
    });

    await test.step('the account and delete-account screens say it where they name the product', async () => {
      await page.goto('/account');
      await expect(page.getByTestId('account-screen')).toBeVisible();
      await expect(
        page.getByText(`You agreed that ${name} may use your email address`, { exact: false }),
      ).toBeVisible();
      expect(await shown()).not.toMatch(theCatalogueName);

      await page.goto('/delete-account');
      await expect(page.getByTestId('delete-account-screen')).toBeVisible();
      await expect(
        page.getByText(`It cannot be seen in ${name} and cannot be used to sign in.`, {
          exact: false,
        }),
      ).toBeVisible();
      expect(await shown()).not.toMatch(theCatalogueName);
    });
  });

  // Task 6.1 of add-terms-and-privacy-notice: the web image's build hands the
  // API the versions of the text its pages were built from, which nobody
  // types. Here a person follows each link of the sign-up screen, as they
  // would before agreeing, and the page that opens is the text at the
  // version the API serves and records; the notice names the company the
  // API's emails go through. Spec: legal-documents, "Each document has one
  // version, shown and recorded alike".
  test('each document opened from the sign-up screen is the version the API serves, and the notice names the email company', async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    type Served = Record<'terms' | 'privacyNotice', { version: string; url: string }> & {
      ageDeclaration: { version: string };
    };
    let served: Served | undefined;

    await test.step('the API serves the versions held with the text in this checkout, at the site of this domain', async () => {
      const answer = await directRequest(running, { path: '/v1/config', headers: identification });
      expect(answer.status).toBe(200);
      served = (JSON.parse(answer.text) as { documents?: Served }).documents;
      // None of these was typed: CI builds the web image with no version.
      expect(served).toEqual({
        terms: { version: documentVersions().terms, url: 'https://localhost/terms' },
        privacyNotice: {
          version: documentVersions().privacyNotice,
          url: 'https://localhost/privacy',
        },
        ageDeclaration: { version: documentVersions().ageDeclaration },
      });
    });

    const invitation = await createInvitationStep(stack);
    const opened: Record<string, Page> = {};
    for (const [label, document] of [
      ['member.documents.terms', 'terms'],
      ['member.documents.privacyNotice', 'privacyNotice'],
    ] as const) {
      await test.step(`the ${document} link of the sign-up screen opens the page at the version the API serves`, async () => {
        const expected = served?.[document];
        if (expected === undefined) throw new Error('the API served no documents');
        await page.goto('about:blank');
        await page.goto(invitation.link);
        await expect(page.getByTestId('sign-up-screen')).toBeVisible();
        const [tab] = await Promise.all([
          context.waitForEvent('page'),
          press(page, link(page, t(label))),
        ]);
        await tab.waitForLoadState();
        expect(tab.url()).toBe(expected.url);
        await expect(tab.getByRole('heading', { level: 1 })).toBeVisible();
        const meta = (name: string) => tab.locator(`head meta[name="${name}"]`);
        await expect(meta(documentPageMeta.document)).toHaveCount(1);
        await expect(meta(documentPageMeta.document)).toHaveAttribute('content', document);
        await expect(meta(documentPageMeta.version)).toHaveCount(1);
        await expect(meta(documentPageMeta.version)).toHaveAttribute('content', expected.version);
        // A draft names no version where a person reads it; a published
        // document names this one under its title.
        if ((await tab.getByTestId('draft-statement').count()) === 0) {
          await expect(tab.getByTestId('document-version')).toContainText(expected.version);
        } else {
          await expect(tab.getByTestId('document-version')).toHaveCount(0);
        }
        opened[document] = tab;
      });
    }

    await test.step('the email sender the API runs with is the company the notice names', async () => {
      // As the API's container was given it, from the web image's settings.
      const sender = compose('exec', '-T', 'api', 'printenv', 'EMAIL_SENDER').trim();
      expect(sender).toBe('resend');
      const companyId = (emailSenderCompanies as Record<string, keyof typeof companies>)[sender];
      expect(companyId).toBeDefined();
      if (companyId === undefined) return;
      const company = deploymentFacts[companies[companyId].name].value;
      expect(company).toBe('Resend');
      const notice = opened.privacyNotice;
      if (notice === undefined) throw new Error('the privacy notice did not open');
      expect(await notice.locator('main').innerText()).toMatch(
        new RegExp(`(?<![A-Za-z0-9])${String(company)}(?![A-Za-z0-9])`),
      );
      // That the API's emails do go to that company's service, under its own
      // name, is shown by every journey here: the stand-in that receives them
      // answers as that service (deploy/compose.ci.yaml).
      for (const tab of Object.values(opened)) await tab.close();
    });

    await test.step("the tool that writes the API's settings in the web image build refuses a version that differs", () => {
      // The same tool, with this arrangement's settings, as the image's build
      // runs it: with no version it gives exactly what the API serves; with
      // one that differs it stops, prints nothing for the API, and so the
      // build stops before any image exists.
      const settings = {
        PATH: String((process.env as Record<string, string | undefined>).PATH ?? ''),
        DOMAIN: 'localhost',
        PRODUCT_NAME: running.productName,
        RESPONSIBLE_PERSON_NAME: running.responsibleName,
        RESPONSIBLE_PERSON_CITY: 'Example City',
        CONTACT_EMAIL: ONE_ORIGIN_CONTACT_EMAIL,
        CONTACT_REPLY_DAYS: '2',
      };
      const tool = path.join(
        import.meta.dirname,
        '..',
        '..',
        '..',
        'deploy',
        'tools',
        'settings.mjs',
      );
      const run = (extra: Record<string, string>) =>
        spawnSync(process.execPath, [tool, 'api-env'], {
          encoding: 'utf8',
          env: { ...settings, ...extra } as unknown as NodeJS.ProcessEnv,
        });
      const given = run({});
      expect(given.status).toBe(0);
      const lines = given.stdout.trim().split('\n');
      expect(lines).toContain(`DOCUMENT_TERMS_VERSION=${String(served?.terms.version)}`);
      expect(lines).toContain(`DOCUMENT_TERMS_URL=${String(served?.terms.url)}`);
      expect(lines).toContain(
        `DOCUMENT_PRIVACY_NOTICE_VERSION=${String(served?.privacyNotice.version)}`,
      );
      expect(lines).toContain(`DOCUMENT_PRIVACY_NOTICE_URL=${String(served?.privacyNotice.url)}`);
      expect(lines).toContain(
        `DOCUMENT_AGE_DECLARATION_VERSION=${String(served?.ageDeclaration.version)}`,
      );
      expect(lines).toContain('EMAIL_SENDER=resend');

      for (const name of [
        'DOCUMENT_TERMS_VERSION',
        'DOCUMENT_PRIVACY_NOTICE_VERSION',
        'DOCUMENT_AGE_DECLARATION_VERSION',
      ]) {
        const different = run({ [name]: 'deliberately-different-1' });
        expect(different.status, name).toBe(1);
        expect(different.stdout, name).toBe('');
        expect(different.stderr, name).toContain(`- ${name} is given, and is not the version of`);
      }
    });
  });

  test('a page on another origin that puts the app in a frame is shown nothing', async ({
    page,
    browserName,
  }) => {
    // The app answers with headers that forbid it (asserted by
    // deploy/test/arrangement.test.mjs). Here a browser is shown to obey.
    const elsewhere = await serveEmptyPage(REAL_UNKNOWN_PORT);
    try {
      for (const framing of [
        // Another site altogether, and the product's own public site.
        `http://127.0.0.1:${REAL_UNKNOWN_PORT}/`,
        'https://localhost/',
      ]) {
        await page.goto(framing);
        const loaded = page.waitForResponse((response) => response.url() === `${ORIGIN}/`);
        await page.evaluate((source) => {
          const frame = document.createElement('iframe');
          frame.id = 'framed-app';
          frame.src = source;
          frame.width = '360';
          frame.height = '600';
          document.body.append(frame);
        }, `${ORIGIN}/`);
        // The browser did fetch the app's page, and it was served: with both
        // of the headers that forbid showing it in a frame. (Checked without
        // stopping the test, so that a run in which a header is missing also
        // says, below, what the browser then showed.)
        const answer = await loaded;
        expect.soft(answer.status()).toBe(200);
        expect.soft(answer.headers()['x-frame-options']).toBe('DENY');
        expect
          .soft(answer.headers()['content-security-policy'])
          .toMatch(/(^|; )frame-ancestors 'none'($|;)/);
        // Long enough for the app to have started, had it been shown.
        await page.waitForTimeout(3000);

        // WHAT A PERSON SEES IN THE FRAME: nothing of the app. The frame is
        // looked into, whatever the browser put there in the app's place (an
        // error page of its own in Chromium, an empty document in WebKit).
        const inside = page.frameLocator('#framed-app');
        // It was looked into: there is a document in it, and one only.
        await expect(inside.locator('html')).toHaveCount(1);
        // Not the element every page of the app is drawn in, nor any of the
        // app's script or style files, nor either of its first screens, nor
        // its wording.
        await expect(inside.locator('#root')).toHaveCount(0);
        await expect(inside.locator('script[src*="/_expo/"]')).toHaveCount(0);
        await expect(inside.locator('link[href*="/_expo/"]')).toHaveCount(0);
        await expect(inside.getByTestId('sign-in-screen')).toHaveCount(0);
        await expect(inside.getByTestId('loading-screen')).toHaveCount(0);
        await expect(inside.getByText(t('member.signIn.title'))).toHaveCount(0);
        await expect(inside.getByRole('textbox')).toHaveCount(0);
        await expect(inside.getByRole('button', { name: t('member.signIn.submit') })).toHaveCount(
          0,
        );

        // Chromium also says so in the address it reports for the frame: no
        // frame of the page is at the app's origin. WebKit keeps reporting
        // the address that was asked for on a frame it refused to fill (CI
        // run 46313642221), so there the address proves nothing either way,
        // and what is in the frame, above, is the proof.
        if (browserName === 'chromium') {
          const shown = page.frames().filter((frame) => frame.url().startsWith(ORIGIN));
          expect(shown).toEqual([]);
        }
      }

      // Opened by itself, the same address is the app: the test above would
      // see it if it were shown.
      await page.goto(`${ORIGIN}/`);
      await expect(page.getByTestId('sign-in-screen')).toBeVisible();
    } finally {
      await stopServer(elsewhere);
    }
  });
});
