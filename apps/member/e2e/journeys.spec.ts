// Task 7.2: the whole of each journey a person makes, in a real browser with
// the API answered by the tests, at desktop size and at phone size, with the
// automated accessibility check on every screen on the way, and once more
// using only the keyboard.
import { AxeBuilder } from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import {
  answers,
  correctCode,
  currentDocuments,
  invitationCode,
  memberAccount,
  stubApi,
  wrongCode,
} from './support/api';
import { watchForProblems } from './support/problems';
import { box, button, completeSignUp, enterCode, field, link, press } from './support/screens';
import { t } from './support/wording';

const email = memberAccount.email;

/** The screen is showing, and the automated accessibility check finds nothing wrong with it. */
async function expectAccessibleScreen(page: Page, testId: string) {
  await expect(page.getByTestId(testId)).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // And it fits the width of the display.
  const scrollsSideways = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(scrollsSideways).toBe(false);
}

/**
 * Collects anything that goes wrong in the page itself during a journey. The
 * browser's own lines about refused requests are expected on the way: a 401
 * is how the app learns that a person is not signed in, and a 400 is the
 * answer to a wrong code.
 */
const watchJourney = (page: Page) => watchForProblems(page, { expectRefusals: true });

test.describe('signing up with an invitation', () => {
  test('from the invitation link to the home screen, and still signed in after a reload', async ({
    page,
  }) => {
    const problems = watchJourney(page);
    const api = await stubApi(page, { signedIn: false });

    // The link from the invitation: the code is after the #.
    await page.goto(`/invitation#${invitationCode}`);

    // The code is checked without the person doing anything.
    await expectAccessibleScreen(page, 'sign-up-screen');
    expect(api.requestsTo('POST /v1/invitations/check')[0]?.postDataJSON()).toEqual({
      invitationCode,
    });

    await field(page, t('member.email.label')).fill(email);
    for (const key of ['age', 'emailUse', 'terms'] as const) {
      await expect(box(page, key)).not.toBeChecked();
      await press(page, box(page, key));
      await expect(box(page, key)).toBeChecked();
    }
    await press(page, button(page, t('member.signUp.submit')));

    await expectAccessibleScreen(page, 'code-screen');
    await expect(page.getByText(t('member.code.body', { email }))).toBeVisible();
    expect(api.requestsTo('POST /v1/sign-in/codes')[0]?.postDataJSON()).toEqual({
      email,
      signUp: {
        invitationCode,
        agreements: {
          age18OrOver: currentDocuments.ageDeclaration.version,
          emailUse: currentDocuments.privacyNotice.version,
          terms: currentDocuments.terms.version,
        },
      },
    });

    await enterCode(page, correctCode, t('member.code.submit'));

    await expectAccessibleScreen(page, 'home-screen');
    await expect(page.getByText(t('member.home.signedInAs', { email }))).toBeVisible();
    await expect(page).toHaveURL('/');
    expect(api.requestsTo('POST /v1/sign-in/sessions')[0]?.postDataJSON()).toEqual({
      email,
      code: correctCode,
    });

    // Closing the page and coming back: still signed in.
    await page.reload();
    await expect(page.getByText(t('member.home.signedInAs', { email }))).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('never sends the invitation code to the server that serves the page', async ({ page }) => {
    const pageRequests: string[] = [];
    page.on('request', (request) => {
      if (!new URL(request.url()).pathname.startsWith('/v1/')) pageRequests.push(request.url());
    });
    const api = await stubApi(page, { signedIn: false });

    await page.goto(`/invitation#${invitationCode}`);
    await expect(page.getByTestId('sign-up-screen')).toBeVisible();

    // The page and its scripts were asked for, and none of those addresses
    // carries the code: a browser does not send what follows the #.
    expect(pageRequests.length).toBeGreaterThan(0);
    for (const address of pageRequests) expect(address).not.toContain(invitationCode);
    // It reaches the API in the body of the check, not in an address.
    for (const request of api.requests) expect(request.url()).not.toContain(invitationCode);
  });

  test('by pasting the code when the address carries none', async ({ page }) => {
    const api = await stubApi(page, { signedIn: false });
    await page.goto('/invitation');

    await expectAccessibleScreen(page, 'invitation-screen');
    expect(api.requestsTo('POST /v1/invitations/check')).toHaveLength(0);
    await field(page, t('member.invitation.codeLabel')).fill(invitationCode);
    await press(page, button(page, t('member.invitation.submit')));

    await expect(page.getByTestId('sign-up-screen')).toBeVisible();
    await completeSignUp(page);
    await enterCode(page, correctCode, t('member.code.submit'));
    await expect(page.getByTestId('home-screen')).toBeVisible();
  });

  test('is told when the invitation is no longer valid, and can go on to sign in', async ({
    page,
  }) => {
    const api = await stubApi(page, { signedIn: false });
    api.on('POST /v1/invitations/check', answers.error(400, 'invitation_not_valid'));

    await page.goto(`/invitation#${invitationCode}`);

    await expectAccessibleScreen(page, 'invitation-not-valid-screen');
    await expect(
      page.getByRole('heading', { name: t('member.invitation.notValid.title') }),
    ).toBeVisible();
    await press(page, link(page, t('member.invitation.signIn')));
    await expectAccessibleScreen(page, 'sign-in-screen');
    await expect(page).toHaveURL('/');
  });
});

test.describe('signing in and signing out', () => {
  test('from the sign-in screen to the account and out again, and still signed out after a reload', async ({
    page,
  }) => {
    const problems = watchJourney(page);
    const api = await stubApi(page, { signedIn: false });
    await page.goto('/');

    await expectAccessibleScreen(page, 'sign-in-screen');
    await expect(
      page.getByText(t('member.contact.address', { contactAddress: 'help@example.com' })),
    ).toBeVisible();
    await field(page, t('member.email.label')).fill(email);
    await press(page, button(page, t('member.signIn.submit')));

    await expectAccessibleScreen(page, 'code-screen');
    // A sign-in asks for a code with the address alone.
    expect(api.requestsTo('POST /v1/sign-in/codes')[0]?.postDataJSON()).toEqual({ email });
    await enterCode(page, correctCode, t('member.code.submit'));

    await expectAccessibleScreen(page, 'home-screen');
    await press(page, link(page, t('member.home.account')));

    await expectAccessibleScreen(page, 'account-screen');
    await expect(page).toHaveURL('/account');
    await expect(page.getByTestId('account-email')).toHaveText(email);
    await press(page, button(page, t('member.account.signOut')));

    await expectAccessibleScreen(page, 'sign-in-screen');
    await expect(page).toHaveURL('/');
    await expect(page.getByText(t('member.signIn.again'))).toHaveCount(0);
    expect(api.requestsTo('DELETE /v1/sign-in/sessions/current')).toHaveLength(1);
    expect(api.sessionIsLive).toBe(false);

    await page.reload();
    await expect(page.getByTestId('sign-in-screen')).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('the browser back button leads from the account to the home screen', async ({ page }) => {
    await stubApi(page);
    await page.goto('/');
    await press(page, link(page, t('member.home.account')));
    await expect(page.getByTestId('account-screen')).toBeVisible();

    await page.goBack();

    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page).toHaveURL('/');
  });

  test('sends the session with the calls that need it, and not with the others', async ({
    page,
  }) => {
    // Records how the page itself asked for each address.
    await page.addInitScript(() => {
      const asked: [string, string][] = [];
      (window as unknown as { asked: typeof asked }).asked = asked;
      const realFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        // The API client always passes the address as text.
        asked.push([input as string, init?.credentials ?? 'default']);
        return realFetch(input, init);
      };
    });
    await stubApi(page, { signedIn: false });
    await page.goto('/');
    await field(page, t('member.email.label')).fill(email);
    await press(page, button(page, t('member.signIn.submit')));
    await enterCode(page, correctCode, t('member.code.submit'));
    await expect(page.getByTestId('home-screen')).toBeVisible();

    const asked = await page.evaluate(
      () => (window as unknown as { asked: [string, string][] }).asked,
    );
    const credentialsFor = (path: string) =>
      asked.filter(([address]) => new URL(address).pathname === path).map(([, mode]) => mode);

    // The cookie travels only where it is needed.
    expect(credentialsFor('/v1/account')).toEqual(['include']);
    expect(credentialsFor('/v1/sign-in/sessions')).toEqual(['include']);
    expect(credentialsFor('/v1/config')).toEqual(['default']);
    expect(credentialsFor('/v1/sign-in/codes')).toEqual(['default']);
    // And the page holds nothing of the session that a script could read.
    const stored = await page.evaluate(() => ({
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
      cookie: document.cookie,
    }));
    expect(stored).toEqual({ local: [], session: [], cookie: '' });
  });
});

test.describe('deleting the account', () => {
  test('from the account, through the explanation and a wrong code, to the confirmation', async ({
    page,
  }) => {
    const problems = watchJourney(page);
    const api = await stubApi(page);
    await page.goto('/account');

    await expectAccessibleScreen(page, 'account-screen');
    await press(page, link(page, t('member.account.delete')));

    // The explanation comes first: nothing has been asked of the API yet.
    await expectAccessibleScreen(page, 'delete-account-screen');
    await expect(page).toHaveURL('/delete-account');
    await expect(page.getByText(t('member.deleteAccount.kept', { days: 180 }))).toBeVisible();
    // Why it is kept: what it is evidence of first, the rule that may apply second.
    await expect(
      page.getByText(
        'We keep it for two reasons. First, it lets us show what you agreed to if a question comes up later. Second, Indian rules for online services can require',
      ),
    ).toBeVisible();
    await expect(page.getByText(t('member.deleteAccount.copies', { emailDays: 30 }))).toBeVisible();
    await expect(page.getByText(t('member.deleteAccount.cannotUndo'))).toBeVisible();
    expect(api.requestsTo('POST /v1/account/deletion-codes')).toHaveLength(0);
    await press(page, button(page, t('member.deleteAccount.sendCode')));

    await expectAccessibleScreen(page, 'delete-account-code-screen');
    expect(api.requestsTo('POST /v1/account/deletion-codes')).toHaveLength(1);

    // A wrong code deletes nothing.
    await enterCode(page, wrongCode, t('member.deleteAccount.code.submit'));
    await expect(page.getByTestId('code-field-error')).toHaveText(t('member.code.notAccepted'));
    await expectAccessibleScreen(page, 'delete-account-code-screen');
    expect(api.sessionIsLive).toBe(true);

    await enterCode(page, correctCode, t('member.deleteAccount.code.submit'));

    await expectAccessibleScreen(page, 'account-deleted-screen');
    await expect(
      page.getByRole('heading', { name: t('member.deleteAccount.done.title') }),
    ).toBeVisible();
    const [, deletion] = api.requestsTo('DELETE /v1/account');
    expect(deletion?.postDataJSON()).toEqual({ code: correctCode });
    expect(deletion?.url()).not.toContain(correctCode);
    expect(api.sessionIsLive).toBe(false);

    await press(page, button(page, t('member.deleteAccount.done.action')));
    await expectAccessibleScreen(page, 'sign-in-screen');
    await expect(page.getByText(t('member.signIn.again'))).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId('sign-in-screen')).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('keeping the account leads back to it with nothing deleted', async ({ page }) => {
    const api = await stubApi(page);
    await page.goto('/account');
    await press(page, link(page, t('member.account.delete')));
    await expect(page.getByTestId('delete-account-screen')).toBeVisible();

    await press(page, button(page, t('member.deleteAccount.cancel')));

    await expect(page.getByTestId('account-screen')).toBeVisible();
    await expect(page).toHaveURL('/account');
    expect(api.requestsTo('POST /v1/account/deletion-codes')).toHaveLength(0);
    expect(api.sessionIsLive).toBe(true);
  });

  test('returns to sign-in, saying so, when the session ended in the meantime', async ({
    page,
  }) => {
    const api = await stubApi(page);
    await page.goto('/delete-account');
    await expect(page.getByTestId('delete-account-screen')).toBeVisible();

    api.endSession();
    await press(page, button(page, t('member.deleteAccount.sendCode')));

    await expectAccessibleScreen(page, 'sign-in-screen');
    await expect(page.getByTestId('sign-in-again')).toHaveText(t('member.signIn.again'));
    await expect(page).toHaveURL('/');
  });
});

test.describe('using only the keyboard', () => {
  /** Presses Tab until the control has focus, as a person looking for it would. */
  async function tabTo(page: Page, control: Locator) {
    for (let presses = 0; presses < 40; presses += 1) {
      if (await control.evaluate((element) => element === document.activeElement)) break;
      await page.keyboard.press('Tab');
    }
    await expect(control).toBeFocused();
    // The focused control is visibly marked, and in view.
    const outline = await control.evaluate((element) => {
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
    });
    expect(outline.style).toBe('solid');
    expect(outline.width).toBeGreaterThanOrEqual(2);
    await expect(control).toBeInViewport({ ratio: 1 });
  }

  test('a person can sign up, open their account, and sign out', async ({ page }) => {
    const api = await stubApi(page, { signedIn: false });
    await page.goto(`/invitation#${invitationCode}`);
    await expect(page.getByTestId('sign-up-screen')).toBeVisible();

    // Sign-up: type the address, tick the boxes with the space bar, send with Enter.
    await tabTo(page, field(page, t('member.email.label')));
    await page.keyboard.type(email);
    for (const key of ['age', 'emailUse', 'terms'] as const) {
      await tabTo(page, box(page, key));
      await page.keyboard.press('Space');
      await expect(box(page, key)).toBeChecked();
    }
    // The space bar unticks as well, and ticks again.
    await page.keyboard.press('Space');
    await expect(box(page, 'terms')).not.toBeChecked();
    await page.keyboard.press('Space');
    await expect(box(page, 'terms')).toBeChecked();
    await tabTo(page, button(page, t('member.signUp.submit')));
    await page.keyboard.press('Enter');

    // The code: typed, and sent with Enter from the field itself.
    await expect(page.getByTestId('code-screen')).toBeVisible();
    await tabTo(page, field(page, t('member.code.label')));
    await page.keyboard.type(correctCode);
    await page.keyboard.press('Enter');

    // Home, then the account by its link.
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await tabTo(page, link(page, t('member.home.account')));
    await page.keyboard.press('Enter');

    // Sign out with the space bar, as a button allows.
    await expect(page.getByTestId('account-screen')).toBeVisible();
    await tabTo(page, button(page, t('member.account.signOut')));
    await page.keyboard.press('Space');

    await expect(page.getByTestId('sign-in-screen')).toBeVisible();
    expect(api.sessionIsLive).toBe(false);
  });

  test('a person can sign in and delete their account', async ({ page }) => {
    const api = await stubApi(page, { signedIn: false });
    await page.goto('/');
    await expect(page.getByTestId('sign-in-screen')).toBeVisible();

    await tabTo(page, field(page, t('member.email.label')));
    await page.keyboard.type(email);
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('code-screen')).toBeVisible();
    await tabTo(page, field(page, t('member.code.label')));
    await page.keyboard.type(correctCode);
    await tabTo(page, button(page, t('member.code.submit')));
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('home-screen')).toBeVisible();
    await tabTo(page, link(page, t('member.home.account')));
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('account-screen')).toBeVisible();
    await tabTo(page, link(page, t('member.account.delete')));
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('delete-account-screen')).toBeVisible();
    await tabTo(page, button(page, t('member.deleteAccount.sendCode')));
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('delete-account-code-screen')).toBeVisible();
    await tabTo(page, field(page, t('member.code.label')));
    await page.keyboard.type(correctCode);
    await tabTo(page, button(page, t('member.deleteAccount.code.submit')));
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('account-deleted-screen')).toBeVisible();
    expect(api.sessionIsLive).toBe(false);
    await tabTo(page, button(page, t('member.deleteAccount.done.action')));
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('sign-in-screen')).toBeVisible();
  });

  test('every control of every sign-in screen takes focus with Tab, in the order it appears', async ({
    page,
  }) => {
    await stubApi(page, { signedIn: false });
    await page.goto(`/invitation#${invitationCode}`);
    await expect(page.getByTestId('sign-up-screen')).toBeVisible();

    const expected = [
      field(page, t('member.email.label')),
      link(page, t('member.documents.privacyNotice')),
      box(page, 'age'),
      box(page, 'emailUse'),
      box(page, 'terms'),
      link(page, t('member.documents.terms')),
      button(page, t('member.signUp.submit')),
      link(page, t('member.signUp.signIn')),
    ];
    for (const control of expected) {
      await page.keyboard.press('Tab');
      await expect(control).toBeFocused();
    }
  });
});
