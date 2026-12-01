// The requirement "Forms that help people get it right", in a real browser:
// a visible label on every field, what is wrong said beside the field and
// announced, and nothing typed lost. Also what only the web build does with
// its links and with the invitation address.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { answers, currentDocuments, invitationCode, memberAccount, stubApi } from './support/api';
import { askForCode, box, button, field, link, press } from './support/screens';
import { responsibleName, t } from './support/wording';

const email = memberAccount.email;

/** The message sits directly under what it is about: below it, close to it, and no wider. */
async function expectDirectlyUnder(message: Locator, control: Locator) {
  await expect(message).toBeVisible();
  const [above, below] = [(await control.boundingBox())!, (await message.boundingBox())!];
  expect(below.y).toBeGreaterThanOrEqual(above.y + above.height - 1);
  expect(below.y - (above.y + above.height)).toBeLessThanOrEqual(24);
  expect(below.x).toBeGreaterThanOrEqual(above.x - 1);
}

/** The field points at its message, so a screen reader reads the two together. */
async function expectDescribedBy(control: Locator, message: Locator) {
  await expect(control).toHaveAttribute('aria-invalid', 'true');
  const describedBy = (await control.getAttribute('aria-describedby')) ?? '';
  expect(describedBy.split(' ')).toContain(await message.getAttribute('id'));
  await expect(control).toHaveAccessibleDescription(
    new RegExp((await message.textContent())!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  );
}

const emailField = (page: Page) => field(page, t('member.email.label'));

test.describe('the sign-in form on web', () => {
  test('has a visible label and the advice, both read with the field', async ({ page }) => {
    await stubApi(page, { signedIn: false });
    await page.goto('/');

    await expect(page.getByText(t('member.email.label'), { exact: true })).toBeVisible();
    await expect(page.getByText(t('member.email.advice'))).toBeVisible();
    await expect(emailField(page)).toHaveAccessibleDescription(t('member.email.advice'));
    await expect(emailField(page)).toHaveAttribute('type', 'email');
    await expect(emailField(page)).toHaveAttribute('autocomplete', 'email');
    await expect(emailField(page)).toHaveAttribute('autocapitalize', 'none');
  });

  test('says beside the field that the text is not an email address, announces it, and keeps what was typed', async ({
    page,
  }) => {
    const api = await stubApi(page, { signedIn: false });
    await page.goto('/');

    await emailField(page).fill('asha at example');
    await press(page, button(page, t('member.signIn.submit')));

    const message = page.getByTestId('email-field-error');
    await expect(message).toHaveText(t('member.email.invalid'));
    await expectDirectlyUnder(message, emailField(page));
    await expectDescribedBy(emailField(page), message);
    await expect(page.getByRole('status')).toHaveText(t('member.email.invalid'));
    await expect(emailField(page)).toHaveValue('asha at example');
    // The person is put back in the field, ready to correct it, with the
    // whole of the field and its message in view.
    await expect(emailField(page)).toBeFocused();
    await expect(emailField(page)).toBeInViewport({ ratio: 1 });
    await expect(message).toBeInViewport({ ratio: 1 });
    expect(api.requestsTo('POST /v1/sign-in/codes')).toHaveLength(0);
  });

  test('says when to try again after too many requests, and keeps the address', async ({
    page,
  }) => {
    const api = await stubApi(page, { signedIn: false });
    api.on(
      'POST /v1/sign-in/codes',
      answers.error(429, 'too_many_requests', { retryAfterSeconds: 3600 }),
    );
    await page.goto('/');

    await emailField(page).fill(email);
    await press(page, button(page, t('member.signIn.submit')));

    const wait = t('member.error.tooManyRequests.many', { minutes: 60 });
    await expect(page.getByTestId('sign-in-problem')).toHaveText(wait);
    await expect(page.getByRole('status')).toHaveText(wait);
    await expect(emailField(page)).toHaveValue(email);
    await expect(page.getByTestId('sign-in-screen')).not.toContainText('too_many_requests');
  });

  test('says it cannot connect when the network is gone, and works on a second try with nothing typed again', async ({
    page,
  }) => {
    const api = await stubApi(page, { signedIn: false });
    await page.goto('/');
    await emailField(page).fill(email);
    api.on('POST /v1/sign-in/codes', answers.noNetwork());

    await press(page, button(page, t('member.signIn.submit')));

    await expect(page.getByTestId('sign-in-problem')).toHaveText(t('member.cannotConnect.body'));
    await expect(emailField(page)).toHaveValue(email);

    api.reset('POST /v1/sign-in/codes');
    await press(page, button(page, t('member.signIn.submit')));
    await expect(page.getByTestId('code-screen')).toBeVisible();
  });

  test('shows that the request is on its way, and does not send it twice', async ({ page }) => {
    const api = await stubApi(page, { signedIn: false });
    api.on('POST /v1/sign-in/codes', answers.never());
    await page.goto('/');
    await emailField(page).fill(email);

    await press(page, button(page, t('member.signIn.submit')));

    await expect(page.getByTestId('sign-in-sending')).toHaveText(t('member.form.sending'));
    await expect(page.getByRole('status')).toHaveText(t('member.form.sending'));
    const send = button(page, t('member.signIn.submit'));
    await expect(send).toHaveAttribute('aria-busy', 'true');
    // Pressing again while it is busy does nothing.
    await press(page, send);
    await press(page, send);
    await expect(send).toHaveAttribute('aria-busy', 'true');
    expect(api.requestsTo('POST /v1/sign-in/codes')).toHaveLength(1);
  });

  test('keeps the address when the person comes back from the code screen', async ({ page }) => {
    await stubApi(page, { signedIn: false });
    await page.goto('/');
    await askForCode(page, 'asha@exmaple.com');

    await press(page, button(page, t('member.code.changeEmail')));

    await expect(emailField(page)).toHaveValue('asha@exmaple.com');
  });
});

test.describe('the sign-up form on web', () => {
  test.beforeEach(async ({ page }) => {
    await stubApi(page, { signedIn: false });
    await page.goto(`/invitation#${invitationCode}`);
    await expect(page.getByTestId('sign-up-screen')).toBeVisible();
  });

  test('names everything that is missing, each beside its own control, and brings the first into view', async ({
    page,
  }) => {
    await emailField(page).fill('asha');
    await press(page, button(page, t('member.signUp.submit')));

    await expectDirectlyUnder(page.getByTestId('email-field-error'), emailField(page));
    await expectDescribedBy(emailField(page), page.getByTestId('email-field-error'));
    for (const [key, id] of [
      ['age', 'age18OrOver'],
      ['emailUse', 'emailUse'],
      ['terms', 'terms'],
    ] as const) {
      const message = page.getByTestId(`${id}-box-error`);
      await expect(message).toHaveText(t(`member.signUp.${key}.missing`));
      await expectDirectlyUnder(message, box(page, key));
      await expectDescribedBy(box(page, key), message);
    }
    // The button is at the end of a long form. The first thing to put right
    // is at its start: it takes focus and is scrolled into view, the whole
    // of it, with its label above it and the message under it.
    await expect(emailField(page)).toBeFocused();
    await expect(emailField(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByText(t('member.email.label'), { exact: true })).toBeInViewport({
      ratio: 1,
    });
    await expect(page.getByTestId('email-field-error')).toBeInViewport({ ratio: 1 });
    await expect(emailField(page)).toHaveValue('asha');
    // And it stays there: nothing moves the page again afterwards.
    const settled = await emailField(page).boundingBox();
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    expect(await emailField(page).boundingBox()).toEqual(settled);
    await expect(emailField(page)).toBeInViewport({ ratio: 1 });
    // One focus outline, on the field: the button that was pressed gave its up.
    const outlined = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('[data-testid]')]
        .filter((element) => getComputedStyle(element).outlineStyle === 'solid')
        .map((element) => element.dataset.testid),
    );
    expect(outlined).toEqual(['email-field']);
  });

  test('brings the first missing box into view when the address is fine, and keeps the address and the other ticks', async ({
    page,
  }) => {
    await emailField(page).fill(email);
    await press(page, box(page, 'age'));
    await press(page, box(page, 'terms'));

    await press(page, button(page, t('member.signUp.submit')));

    const message = page.getByTestId('emailUse-box-error');
    await expect(message).toHaveText(t('member.signUp.emailUse.missing'));
    await expect(box(page, 'emailUse')).toBeInViewport({ ratio: 1 });
    await expect(message).toBeInViewport({ ratio: 1 });
    // Focus did not move to the box: only the page was scrolled.
    await expect(box(page, 'emailUse')).not.toBeFocused();
    await expect(page.getByRole('status')).toHaveText(t('member.signUp.emailUse.missing'));
    await expect(page.getByTestId('age18OrOver-box-error')).toHaveCount(0);
    await expect(emailField(page)).toHaveValue(email);
    await expect(box(page, 'age')).toBeChecked();
    await expect(box(page, 'terms')).toBeChecked();
    await expect(box(page, 'emailUse')).not.toBeChecked();
  });

  test('shows the short notice on the page itself, before the boxes', async ({ page }) => {
    const notice = page.getByTestId('sign-up-notice');

    await expect(
      notice.getByRole('heading', { name: t('member.signUp.notice.title') }),
    ).toBeVisible();
    // Who runs the service is the first thing the notice says. This export
    // was given no name, so it shows the placeholder, whole and on the page.
    const who = notice.getByTestId('sign-up-notice-who');
    await expect(who).toHaveText(`${t('product.name')} is run by one person, [full name].`);
    expect(responsibleName).toBe('[full name]');
    const texts = await notice.locator('[dir="auto"]').allTextContents();
    expect(texts.slice(0, 2)).toEqual([
      t('member.signUp.notice.title'),
      t('member.signUp.notice.who', { responsibleName }),
    ]);
    // It fits the width of the display, a phone's included.
    const fits = await who.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return (
        box.left >= 0 &&
        box.right <= window.innerWidth &&
        element.scrollWidth <= element.clientWidth + 1
      );
    });
    expect(fits).toBe(true);
    await expect(
      notice.getByText(t('member.signUp.notice.contact', { contactAddress: 'help@example.com' })),
    ).toBeVisible();
    // Which country the company that delivers the emails is in, what it
    // receives and for how long it keeps each one, with the country and the
    // number filled in.
    await expect(
      notice.getByText(
        'A company in the United States delivers our emails. It receives your email address and keeps each email for up to 30 days.',
      ),
    ).toBeVisible();
    const noticeBottom = await notice.evaluate((element) => element.getBoundingClientRect().bottom);
    const firstBoxTop = await box(page, 'age').evaluate(
      (element) => element.getBoundingClientRect().top,
    );
    expect(firstBoxTop).toBeGreaterThanOrEqual(noticeBottom);
  });

  test('links to the terms and the privacy notice in a new tab, so the form is not lost', async ({
    page,
  }) => {
    for (const [label, document] of [
      [t('member.documents.terms'), currentDocuments.terms],
      [t('member.documents.privacyNotice'), currentDocuments.privacyNotice],
    ] as const) {
      await expect(link(page, label)).toHaveAttribute('href', document.url);
      await expect(link(page, label)).toHaveAttribute('target', '_blank');
      // The page that opens is given no way back into this one.
      await expect(link(page, label)).toHaveAttribute('rel', /noopener/);
    }
  });

  test('asks for nothing to be typed but the email address', async ({ page }) => {
    await expect(page.getByTestId('sign-up-screen').locator('input, textarea, select')).toHaveCount(
      1,
    );
    await expect(page.getByRole('checkbox')).toHaveCount(3);
  });
});

test.describe('the invitation address on web', () => {
  test('checks the code after the # at once, saying so while it waits', async ({ page }) => {
    const api = await stubApi(page, { signedIn: false });
    api.on('POST /v1/invitations/check', answers.never());

    await page.goto(`/invitation#${invitationCode}`);

    await expect(page.getByTestId('invitation-checking-screen')).toBeVisible();
    await expect(page.getByText(t('member.invitation.checking')).first()).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(t('member.invitation.checking'));
    await expect.poll(() => api.requestsTo('POST /v1/invitations/check').length).toBe(1);
    expect(api.requestsTo('POST /v1/invitations/check')[0]?.postDataJSON()).toEqual({
      invitationCode,
    });
  });

  test('shows the code in the field with the reason when it could not be checked, ready to try again', async ({
    page,
  }) => {
    const api = await stubApi(page, { signedIn: false });
    api.on('POST /v1/invitations/check', answers.noNetwork());

    await page.goto(`/invitation#${invitationCode}`);

    await expect(page.getByTestId('invitation-problem')).toHaveText(t('member.cannotConnect.body'));
    await expect(field(page, t('member.invitation.codeLabel'))).toHaveValue(invitationCode);

    api.reset('POST /v1/invitations/check');
    await press(page, button(page, t('member.invitation.submit')));
    await expect(page.getByTestId('sign-up-screen')).toBeVisible();
  });

  test('says what to do beside the field when nothing was entered', async ({ page }) => {
    const api = await stubApi(page, { signedIn: false });
    await page.goto('/invitation');

    await press(page, button(page, t('member.invitation.submit')));

    const message = page.getByTestId('invitation-code-field-error');
    await expect(message).toHaveText(t('member.invitation.codeMissing'));
    await expectDirectlyUnder(message, field(page, t('member.invitation.codeLabel')));
    await expectDescribedBy(field(page, t('member.invitation.codeLabel')), message);
    expect(api.requestsTo('POST /v1/invitations/check')).toHaveLength(0);
  });

  test('takes a signed-in person to the home screen', async ({ page }) => {
    await stubApi(page);

    await page.goto(`/invitation#${invitationCode}`);

    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page).toHaveURL('/');
  });
});

test.describe('the web build', () => {
  test('carries nothing of the device storage that only the Android and iOS apps use', async ({
    page,
  }) => {
    const scripts: string[] = [];
    page.on('response', async (response) => {
      if (response.url().endsWith('.js')) scripts.push(await response.text());
    });
    await stubApi(page);
    await page.goto('/');
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await page.waitForLoadState('networkidle');

    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) {
      expect(script).not.toContain('ExpoSecureStore');
      expect(script).not.toContain('getValueWithKeyAsync');
    }
  });
});
