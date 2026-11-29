import { randomUUID } from 'node:crypto';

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
  REAL_WEB_ORIGIN,
  startRealApi,
} from '../scripts/lib/real-api-stack.mts';

// The web export in a browser against the real API process and the real
// Postgres. Nothing is stubbed, so this is the only test in which a browser
// sends the API its real cross-origin preflight for the client identification
// headers, and the only one in which a browser holds the real session cookie.
//
// Specs: member-app-shell "Start-up" and "Service unreachable"; api-platform
// "Browser access limited to known origins".

/** The English wording, which is what a browser set to English is shown. */
const { t } = createTranslator('en');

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
    const ready = await request.get(`${REAL_API_BASE_URL}/v1/health/ready`);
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

    if (testInfo.project.name === 'phone') {
      expect(page.viewportSize()).toEqual({ width: 360, height: 740 });
      expect(await page.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0);
    }

    const invitation = await test.step('the operator creates an invitation with the command', async () => {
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
      await enterCode(page, codeIn(email), t('member.code.submit'));

      await expect(page.getByTestId('home-screen')).toBeVisible();
      await expect(signedInAs).toBeVisible();
      await expect(page).toHaveURL('/');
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

    await test.step('signing out leads to sign-in, and a reload stays there', async () => {
      await press(page, link(page, t('member.home.account')));
      await expect(page.getByTestId('account-screen')).toBeVisible();
      await expect(page.getByTestId('account-email')).toHaveText(address);
      await press(page, button(page, t('member.account.signOut')));

      await expect(page.getByTestId('sign-in-screen')).toBeVisible();
      await expect(page.getByText(t('member.signIn.again'))).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId('sign-in-screen')).toBeVisible();
    });

    await test.step('signing in again takes a new code', async () => {
      await field(page, t('member.email.label')).fill(address);
      await press(page, button(page, t('member.signIn.submit')));
      await expect(page.getByTestId('code-screen')).toBeVisible();

      const email = await emailNumber(service, address, 2);
      expect(email.subject).toBe(t('email.signIn.subject'));
      await enterCode(page, codeIn(email), t('member.code.submit'));

      await expect(page.getByTestId('home-screen')).toBeVisible();
      await expect(signedInAs).toBeVisible();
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

      await enterCode(page, code, t('member.deleteAccount.code.submit'));
      await expect(page.getByTestId('account-deleted-screen')).toBeVisible();
      await press(page, button(page, t('member.deleteAccount.done.action')));
      await expect(page.getByTestId('sign-in-screen')).toBeVisible();
      await expect(page.getByText(t('member.signIn.again'))).toHaveCount(0);
    });
  });
});
