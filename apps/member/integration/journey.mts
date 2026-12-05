import { randomUUID } from 'node:crypto';

import { SIGN_IN_CODE_LENGTH } from '@app/contract';
import { createTranslator } from '@app/i18n';
import type { Page, Response } from '@playwright/test';
import { expect, test } from '@playwright/test';

import {
  agreementBox,
  box,
  button,
  enterCode,
  field,
  link,
  press,
  profileField,
} from '../e2e/support/screens.ts';

// The steps a person takes through the member web app against the real API:
// joining with an invitation, staying signed in, signing out, signing in
// again and deleting the account. Two tests are built from them:
//
// - real-api.spec.mts: the export and the API on two ports of this machine,
//   with the API as a process that prints its emails;
// - one-origin.spec.mts: the production arrangement, where the web server
//   serves both on one origin over HTTPS and the emails go to a stand-in for
//   the delivery service.
//
// A step knows nothing about either. What differs between them is behind the
// small `Stack` below, and each test adds, around the steps, what only it can
// show.

/**
 * The English wording, which is what a browser set to English is shown,
 * under the name the app under test was built with. Only the one-origin run
 * says a name (scripts/one-origin.mts): its web image is built under a
 * made-up one. `e2e/support/wording.ts`, which the screens' helpers use,
 * reads the same variable.
 */
export const { t } = createTranslator('en', undefined, {
  productName: (process.env as Record<string, string | undefined>).TEST_PRODUCT_NAME,
});

/** An email as the person receives it, however the stack carried it. */
export interface JourneyEmail {
  readonly subject: string;
  readonly text: string;
}

export interface Invitation {
  /** The link the operator sends: the member web app's invitation page, with the code after `#`. */
  readonly link: string;
  readonly code: string;
}

/** What the API answered to a request for the account, made without a browser. */
export interface DirectAnswer {
  readonly status: number;
  readonly body: unknown;
}

/** What a journey needs from wherever the app and the API run. */
export interface Stack {
  /** The origin of the member web app. */
  readonly webOrigin: string;
  /** Where the browser reaches the API. On one origin this is the web origin. */
  readonly apiBaseUrl: string;
  /** The contact address the export and the API were both given. */
  readonly contactEmail: string;
  /** The emails sent to one address so far, oldest first. */
  emailsTo(address: string): Promise<JourneyEmail[]>;
  /** Creates one invitation the way the operator does. */
  createInvitation(): Promise<Invitation>;
  /** Stops the API, letting it finish what it had started. */
  stopApi(): Promise<void>;
  /** Starts the API again and waits until it serves. */
  startApi(): Promise<void>;
  /**
   * Asks the API for the account directly, the way a browser page on
   * `origin` holding this session would; with no origin, the way a browser
   * reads from its own origin.
   */
  accountWith(secret: string, origin?: string): Promise<DirectAnswer>;
}

/** The cookie the API gives a browser its session in (`apps/api`, the `sessions` module). */
export const SESSION_COOKIE = '__Host-session';

/** A new address for each run, under a domain reserved for examples: nobody's mailbox. */
export function randomAddress(): string {
  return `integration-${randomUUID()}@example.com`;
}

/**
 * The email with this number, counting from one, among those sent to an
 * address. The API sends after it has answered, so this waits.
 */
export async function emailNumber(
  stack: Stack,
  address: string,
  number: number,
): Promise<JourneyEmail> {
  await expect
    .poll(async () => (await stack.emailsTo(address)).length, {
      message: `email number ${number} to the address of this run`,
      timeout: 10_000,
    })
    .toBe(number);
  const email = (await stack.emailsTo(address))[number - 1];
  if (email === undefined) throw new Error('The email disappeared.');
  return email;
}

/** Every run of exactly `SIGN_IN_CODE_LENGTH` digits that is not part of a longer number. */
export function codeNumbers(): RegExp {
  return new RegExp(`(?<![0-9])[0-9]{${SIGN_IN_CODE_LENGTH}}(?![0-9])`, 'g');
}

/** The code in an email: the only number of `SIGN_IN_CODE_LENGTH` digits in its text. */
export function codeIn(email: JourneyEmail): string {
  const numbers = email.text.match(codeNumbers()) ?? [];
  expect(numbers).toHaveLength(1);
  const code = numbers[0];
  if (code === undefined) throw new Error('The email holds no code.');
  return code;
}

/** A code of the same length that is certainly not the given one. */
export function codeOtherThan(code: string): string {
  expect(code).toHaveLength(SIGN_IN_CODE_LENGTH);
  return String((Number(code) + 1) % 10 ** SIGN_IN_CODE_LENGTH).padStart(SIGN_IN_CODE_LENGTH, '0');
}

/** The session cookie the browser holds for the API, or nothing. */
export async function sessionCookie(page: Page, stack: Stack) {
  const cookies = await page.context().cookies(stack.apiBaseUrl);
  return cookies.find((cookie) => cookie.name === SESSION_COOKIE);
}

/** Collects the body of everything the API sends a page, to search afterwards. */
export function collectApiAnswers(page: Page, stack: Stack): Promise<string>[] {
  const answers: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.url().startsWith(`${stack.apiBaseUrl}/v1/`)) {
      answers.push(response.text().catch(() => ''));
    }
  });
  return answers;
}

const signedInAs = (page: Page, address: string) =>
  page.getByText(t('member.home.signedInAs', { email: address }));

/** What the code screen says, with the address it names taken out. */
export async function codeScreenText(page: Page, address: string): Promise<string> {
  return (await page.getByTestId('code-screen').innerText()).replaceAll(address, '(the address)');
}

export async function createInvitationStep(stack: Stack): Promise<Invitation> {
  return test.step('the operator creates an invitation with the command', async () => {
    const created = await stack.createInvitation();
    // The link leads to the member web app, with the code after the #.
    expect(created.link).toBe(`${stack.webOrigin}/invitation#${created.code}`);
    return created;
  });
}

export async function signUpStep(page: Page, invitation: Invitation, address: string) {
  await test.step('the invitation link leads to sign-up, and a code arrives by email', async () => {
    await page.goto(invitation.link);
    await expect(page.getByTestId('sign-up-screen')).toBeVisible();

    await field(page, t('member.email.label')).fill(address);
    for (const key of ['age', 'emailUse', 'terms'] as const) await press(page, box(page, key));
    await press(page, button(page, t('member.signUp.submit')));
    await expect(page.getByTestId('code-screen')).toBeVisible();
  });
}

/** Returns the API's answer to the request that started the session. */
export async function firstSignInStep(page: Page, stack: Stack, address: string) {
  return test.step('the code from the email signs the person in', async (): Promise<Response> => {
    const email = await emailNumber(stack, address, 1);
    expect(email.subject).toBe(t('email.signIn.subject'));
    // The email names the same contact address as the sign-in screen.
    expect(email.text).toContain(
      t('email.contact.address', { contactAddress: stack.contactEmail }),
    );
    const verification = page.waitForResponse(
      (response) =>
        response.url() === `${stack.apiBaseUrl}/v1/sign-in/sessions` &&
        response.request().method() === 'POST',
    );
    await enterCode(page, codeIn(email), t('member.code.submit'));

    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(signedInAs(page, address)).toBeVisible();
    await expect(page).toHaveURL('/');
    // The answer that started the session holds the account and no token,
    // and may not be stored.
    const verified = await verification;
    expect(Object.keys((await verified.json()) as object)).toEqual(['account']);
    expect(verified.headers()['cache-control']).toBe('no-store');
    return verified;
  });
}

export async function staysSignedInStep(page: Page, address: string) {
  await test.step('a reload, and a new tab, find the person still signed in', async () => {
    await page.reload();
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(signedInAs(page, address)).toBeVisible();

    const tab = await page.context().newPage();
    await tab.goto('/');
    await expect(tab.getByText(t('member.home.signedInAs', { email: address }))).toBeVisible();
    await tab.close();
  });
}

/** Returns the session's secret, which only the test, looking from outside the page, can read. */
export async function sessionIsHiddenStep(
  page: Page,
  stack: Stack,
  address: string,
  answers: Promise<string>[],
) {
  return test.step('scripts in the page cannot read the session', async () => {
    // The browser holds the session as the API set it: for this host name
    // alone, hidden from scripts, and kept off requests from other sites.
    const cookie = await sessionCookie(page, stack);
    expect(cookie).toMatchObject({
      domain: new URL(stack.apiBaseUrl).hostname,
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
      // Not every browser engine has this way of reading cookies.
      cookieStore:
        'cookieStore' in globalThis ? (await cookieStore.getAll()).map(({ name }) => name) : [],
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
}

export async function signOutStep(page: Page, stack: Stack, address: string, secret: string) {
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
    expect(await sessionCookie(page, stack)).toBeUndefined();
    expect(await stack.accountWith(secret, stack.webOrigin)).toMatchObject({
      status: 401,
      body: { code: 'sign_in_required' },
    });
  });
}

/** Returns what the code screen said to the member, for comparing with what a stranger is told. */
export async function signInAgainStep(page: Page, stack: Stack, address: string, secret: string) {
  return test.step('signing in again takes a new code', async () => {
    await field(page, t('member.email.label')).fill(address);
    await press(page, button(page, t('member.signIn.submit')));
    await expect(page.getByTestId('code-screen')).toBeVisible();
    const codeScreenForMember = await codeScreenText(page, address);
    expect(codeScreenForMember).toContain('(the address)');

    const email = await emailNumber(stack, address, 2);
    expect(email.subject).toBe(t('email.signIn.subject'));
    await enterCode(page, codeIn(email), t('member.code.submit'));

    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(signedInAs(page, address)).toBeVisible();
    // A new session, not the one that was ended.
    expect((await sessionCookie(page, stack))?.value).not.toBe(secret);
    return codeScreenForMember;
  });
}

/**
 * Profiles (add-member-profiles, task 3.7), for an API that has them on:
 * agreeing and creating a profile, finding it in the list, editing it,
 * deleting it with its agreement, and creating it again, which asks for the
 * agreement again. It is left in place, for deleting the account to take
 * with it. Ends on the home screen.
 */
export async function profileStep(page: Page) {
  await test.step('creates, finds, edits and deletes a profile, then creates it again', async () => {
    const name = `Integration ${randomUUID().slice(0, 8)}`;
    const entry = () => page.getByRole('link', { name: new RegExp(`^${name}`) });

    await expect(page.getByTestId('home-screen')).toBeVisible();
    await press(page, link(page, t('member.home.profile')));
    await expect(page.getByTestId('profile-screen')).toBeVisible();
    await expect(agreementBox(page)).not.toBeChecked();
    await profileField(page, 'displayName').fill(name);
    await profileField(page, 'role').fill('Engineer');

    // Without agreeing, nothing is saved, and what was typed stays.
    await press(page, button(page, t('member.profile.save')));
    await expect(page.getByTestId('profile-agreement-box-error')).toHaveText(
      t('member.profile.agreement.missing'),
    );
    await expect(profileField(page, 'displayName')).toHaveValue(name);
    await press(page, agreementBox(page));
    await press(page, button(page, t('member.profile.save')));
    await expect(page.getByTestId('profile-notice')).toHaveText(t('member.profile.saved'));

    // In the list, and whole on its own page.
    await press(page, link(page, t('member.profile.members')));
    await expect(entry()).toBeVisible();
    await press(page, entry());
    const profile = page.getByTestId('member-profile-screen');
    await expect(profile.getByRole('heading', { name })).toBeVisible();
    await expect(profile.getByText('Engineer', { exact: true })).toBeVisible();
    await expect(link(page, t('member.memberProfile.report'))).toHaveAttribute(
      'href',
      /^mailto:[^?]+\?body=[^&]+$/,
    );

    // Edited: the list and the profile show the new role on the next load.
    await page.goBack();
    await press(page, link(page, t('member.members.yourProfile')));
    await expect(profileField(page, 'role')).toHaveValue('Engineer');
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await profileField(page, 'role').fill('Branch manager');
    await press(page, button(page, t('member.profile.save')));
    await expect(page.getByTestId('profile-notice')).toHaveText(t('member.profile.saved'));
    await press(page, link(page, t('member.profile.members')));
    await press(page, entry());
    await expect(profile.getByText('Branch manager', { exact: true })).toBeVisible();

    // The account lists the agreement.
    await press(page, link(page, t('member.memberProfile.list')));
    await press(page, link(page, t('member.members.home')));
    await press(page, link(page, t('member.home.account')));
    await expect(page.getByTestId('agreement-profileShownToMembers')).toBeVisible();

    // Deleted, with its agreement: gone from the list, and the account stays.
    await press(page, link(page, t('member.account.profile')));
    await press(page, button(page, t('member.profile.delete')));
    await press(page, button(page, t('member.profile.deleteConfirm.yes')));
    await expect(page.getByTestId('profile-notice')).toHaveText(t('member.profile.deleted'));
    await expect(profileField(page, 'displayName')).toHaveValue('');
    await expect(agreementBox(page)).not.toBeChecked();
    await press(page, link(page, t('member.profile.members')));
    await expect(page.getByTestId('members-screen')).toBeVisible();
    await expect(page.getByText(t('member.members.loading'))).toHaveCount(0);
    await expect(entry()).toHaveCount(0);
    await press(page, link(page, t('member.members.home')));
    await press(page, link(page, t('member.home.account')));
    await expect(page.getByTestId('account-screen')).toBeVisible();
    await expect(page.getByTestId('agreement-profileShownToMembers')).toHaveCount(0);

    // Created again, which needs the agreement again; deleting the account
    // takes it with it.
    await press(page, link(page, t('member.account.profile')));
    await profileField(page, 'displayName').fill(name);
    await press(page, agreementBox(page));
    await press(page, button(page, t('member.profile.save')));
    await expect(page.getByTestId('profile-notice')).toHaveText(t('member.profile.saved'));
    await press(page, link(page, t('member.profile.home')));
    await expect(page.getByTestId('home-screen')).toBeVisible();
  });
}

export async function deleteAccountStep(page: Page, stack: Stack, address: string) {
  await test.step('deleting the account takes its own code, and a wrong one deletes nothing', async () => {
    await press(page, link(page, t('member.home.account')));
    await press(page, link(page, t('member.account.delete')));
    await expect(page.getByTestId('delete-account-screen')).toBeVisible();
    await press(page, button(page, t('member.deleteAccount.sendCode')));
    await expect(page.getByTestId('delete-account-code-screen')).toBeVisible();

    // The email for deleting is not the one for signing in.
    const email = await emailNumber(stack, address, 3);
    expect(email.subject).toBe(t('email.deleteAccount.subject'));
    expect(email.subject).not.toBe(t('email.signIn.subject'));
    const code = codeIn(email);

    await enterCode(page, codeOtherThan(code), t('member.deleteAccount.code.submit'));
    await expect(page.getByTestId('code-field-error')).toHaveText(t('member.code.notAccepted'));
    await expect(page.getByTestId('delete-account-code-screen')).toBeVisible();

    // The wrong code deleted nothing: the session it would have ended is live.
    const lastSecret = (await sessionCookie(page, stack))?.value ?? '';
    expect(await stack.accountWith(lastSecret, stack.webOrigin)).toMatchObject({ status: 200 });

    await enterCode(page, code, t('member.deleteAccount.code.submit'));
    await expect(page.getByTestId('account-deleted-screen')).toBeVisible();
    await press(page, button(page, t('member.deleteAccount.done.action')));
    await expect(page.getByTestId('sign-in-screen')).toBeVisible();
    await expect(page.getByText(t('member.signIn.again'))).toHaveCount(0);

    // Deleting ended the session everywhere.
    expect(await sessionCookie(page, stack)).toBeUndefined();
    expect(await stack.accountWith(lastSecret, stack.webOrigin)).toMatchObject({
      status: 401,
      body: { code: 'sign_in_required' },
    });
  });
}

/**
 * After the account is deleted: the invitation stays used, and the address is
 * told exactly what it was told as a member, and what an address the service
 * has never seen is told. Returns that stranger's address, so the test can
 * show that neither was sent anything.
 */
export async function addressIsTreatedAsAnyOther(
  page: Page,
  invitation: Invitation,
  address: string,
  codeScreenForMember: string,
): Promise<string> {
  // The invitation stays used, though the account it made is deleted.
  await page.goto(invitation.link);
  await expect(page.getByTestId('invitation-not-valid-screen')).toBeVisible();

  /** Asks for a sign-in code for an address and returns what the next screen says. */
  const askForCode = async (email: string) => {
    await page.goto('/');
    await field(page, t('member.email.label')).fill(email);
    await press(page, button(page, t('member.signIn.submit')));
    await expect(page.getByTestId('code-screen')).toBeVisible();
    return codeScreenText(page, email);
  };
  // The screen is the one the address got while it had an account, and
  // the one an address the service has never seen gets.
  const stranger = randomAddress();
  expect(await askForCode(address)).toBe(codeScreenForMember);
  expect(await askForCode(stranger)).toBe(codeScreenForMember);
  return stranger;
}
