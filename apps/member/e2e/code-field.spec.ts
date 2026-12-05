// Task 7.3, and the scenario "Typing a code on a phone": the code field asks
// for a numeric keypad, and the field and the continue control stay visible
// when the field has focus and the on-screen keyboard is open.
//
// No browser test can open a real on-screen keyboard. What a keyboard does to
// a page in Chrome on Android, with the page asking for it in its viewport
// setting, is make the window shorter; the tests do that. How Safari on an
// iPhone treats the keyboard has to be seen on a phone (task 9.1).
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { answers, correctCode, stubApi, wrongCode } from './support/api';
import { askForCode, button, field, press } from './support/screens';
import { t } from './support/wording';

/** Roughly what an on-screen number keypad with its suggestion bar takes, in CSS pixels. */
const KEYBOARD_HEIGHT = 340;

const phones = [
  { name: 'a phone of 360 by 740', width: 360, height: 740 },
  { name: 'a small phone of 360 by 640', width: 360, height: 640 },
  { name: 'the smallest phone in common use, 320 by 568', width: 320, height: 568 },
];

const codeField = (page: Page) => field(page, t('member.code.label'));

async function openCodeScreen(page: Page) {
  const api = await stubApi(page, { signedIn: false });
  await page.goto('/');
  await askForCode(page);
  return api;
}

async function openDeletionCodeScreen(page: Page) {
  const api = await stubApi(page);
  await page.goto('/delete-account');
  await press(page, button(page, t('member.deleteAccount.sendCode')));
  await expect(page.getByTestId('delete-account-code-screen')).toBeVisible();
  return api;
}

test.describe('the code field on web', () => {
  test('asks for a numeric keypad, and lets the browser offer the code from the message', async ({
    page,
  }) => {
    await openCodeScreen(page);

    await expect(codeField(page)).toHaveAttribute('inputmode', 'numeric');
    await expect(codeField(page)).toHaveAttribute('autocomplete', 'one-time-code');
    // A text field, not a number field: a code may start with 0, and a number
    // field would drop it and add stepper arrows.
    await expect(codeField(page)).toHaveAttribute('type', 'text');
    // Large enough that a phone browser does not zoom in when it takes focus.
    const fontSize = await codeField(page).evaluate((element) =>
      parseFloat(getComputedStyle(element).fontSize),
    );
    expect(fontSize).toBeGreaterThanOrEqual(16);
  });

  test('asks for the same keypad when confirming the deletion of an account', async ({ page }) => {
    await openDeletionCodeScreen(page);

    await expect(codeField(page)).toHaveAttribute('inputmode', 'numeric');
    await expect(codeField(page)).toHaveAttribute('autocomplete', 'one-time-code');
  });

  test('keeps a code that starts with 0, and takes a pasted code with a space in it', async ({
    page,
  }) => {
    await openCodeScreen(page);

    await codeField(page).fill('01234567');
    await expect(codeField(page)).toHaveValue('01234567');

    // Pasted text arrives in the field all at once, space and all.
    await codeField(page).fill('');
    await codeField(page).focus();
    await page.keyboard.insertText('9876 5432');
    await expect(codeField(page)).toHaveValue('98765432');
  });

  for (const phone of phones) {
    test.describe(`on ${phone.name}`, () => {
      test.use({ viewport: { width: phone.width, height: phone.height } });

      for (const [name, open, submitLabel] of [
        ['signing in', openCodeScreen, t('member.code.submit')],
        ['deleting the account', openDeletionCodeScreen, t('member.deleteAccount.code.submit')],
      ] as const) {
        test(`the field and the main button stay visible above the keyboard when ${name}`, async ({
          page,
        }) => {
          await open(page);
          const main = button(page, submitLabel);

          // The person taps the field, and the keyboard opens over the lower
          // part of the window.
          await press(page, codeField(page));
          await expect(codeField(page)).toBeFocused();
          await page.setViewportSize({
            width: phone.width,
            height: phone.height - KEYBOARD_HEIGHT,
          });

          await expect(codeField(page)).toBeInViewport({ ratio: 1 });
          await expect(main).toBeInViewport({ ratio: 1 });
          // The label says what the field is for while it is being typed in.
          await expect(page.getByText(t('member.code.label'), { exact: true })).toBeInViewport({
            ratio: 1,
          });

          // And typing, then pressing the button, works with the keyboard still open.
          await codeField(page).pressSequentially(wrongCode);
          await expect(codeField(page)).toHaveValue(wrongCode);
          await press(page, main);
          await expect(page.getByTestId('code-field-error')).toHaveText(
            t('member.code.notAccepted'),
          );
          // The message appears beside the field, in view, without scrolling.
          await expect(page.getByTestId('code-field-error')).toBeInViewport();
        });
      }
    });
  }

  test('says by itself that the code has expired when ten minutes have passed', async ({
    page,
  }) => {
    await page.clock.install();
    const api = await stubApi(page, { signedIn: false });
    await page.goto('/');
    await askForCode(page);
    await codeField(page).fill('1234');

    await page.clock.fastForward('09:59');
    await expect(page.getByTestId('code-field-error')).toHaveCount(0);

    await page.clock.fastForward('00:01');
    await expect(page.getByTestId('code-field-error')).toHaveText(t('member.code.expired'));
    await expect(page.getByRole('status')).toHaveText(t('member.code.expired'));
    await expect(button(page, t('member.code.sendAgain'))).toBeEnabled();
    // The app said so itself, and what was typed is still there.
    expect(api.requestsTo('POST /v1/sign-in/sessions')).toHaveLength(0);
    await expect(codeField(page)).toHaveValue('1234');
  });

  test('refuses six digits without asking the API: codes sent now have eight', async ({ page }) => {
    const api = await openCodeScreen(page);

    await codeField(page).fill('123456');
    await press(page, button(page, t('member.code.submit')));

    await expect(page.getByTestId('code-field-error')).toHaveText(t('member.code.invalid'));
    expect(api.requestsTo('POST /v1/sign-in/sessions')).toHaveLength(0);
    await expect(codeField(page)).toHaveValue('123456');
  });

  for (const [name, open, route, submitLabel] of [
    ['signing in', openCodeScreen, 'POST /v1/sign-in/sessions', t('member.code.submit')],
    [
      'deleting the account',
      openDeletionCodeScreen,
      'DELETE /v1/account',
      t('member.deleteAccount.code.submit'),
    ],
  ] as const) {
    test(`says when to try again after wrong codes, and keeps the code, when ${name}`, async ({
      page,
    }) => {
      const api = await open(page);
      api.on(route, answers.error(429, 'too_many_requests', { retryAfterSeconds: 240 }));

      await codeField(page).fill(correctCode);
      await press(page, button(page, submitLabel));

      await expect(page.getByTestId('code-field-error')).toHaveText(
        t('member.error.tooManyRequests.many', { minutes: 4 }),
      );
      await expect(codeField(page)).toHaveValue(correctCode);
    });
  }
});
