// Task 6.3: the code entry screen. Scenarios from specs/member-sign-in:
// "Correct code", "Code not accepted", "Code past its time", "Too many codes
// for one address" and "Email cannot be delivered" (the screen always offers
// to send a code again).
import { SIGN_IN_CODE_LIFETIME_MINUTES } from '@app/contract';
import { createTranslator } from '@app/i18n';
import { act, screen } from '@testing-library/react-native';

import {
  button,
  codeField,
  emailField,
  invitationCode,
  openCodeScreen,
  openSignUp,
  tickAllBoxes,
} from '../test-support/journeys';
import { testPlatform } from '../test-support/renderApp';
import { announcements } from '../test-support/spies';
import type { StubApi } from '../test-support/stubApi';
import { answers, correctCode, memberAccount, stubApi, wrongCode } from '../test-support/stubApi';
import { user } from '../test-support/user';

const { t } = createTranslator('en');

const CODES = 'POST /v1/sign-in/codes';
const SESSIONS = 'POST /v1/sign-in/sessions';
const MINUTE = 60_000;
const email = memberAccount.email;
const continueButton = () => button(t('member.code.submit'));
const sendAgainButton = () => button(t('member.code.sendAgain'));
const signedOutApi = () => stubApi({ signedIn: false });
const passTime = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

describe(`the code entry screen on ${testPlatform}`, () => {
  it('says where to look, how long the code works, and asks for eight digits under a visible label', async () => {
    await openCodeScreen(signedOutApi(), email);

    expect(screen.getByRole('header', { name: 'Enter your code' })).toBeOnTheScreen();
    expect(screen.getByText(t('member.code.body', { email }))).toBeOnTheScreen();
    expect(SIGN_IN_CODE_LIFETIME_MINUTES).toBe(10);
    expect(screen.getByText('The code works for 10 minutes.')).toBeOnTheScreen();
    expect(screen.getByText('Eight-digit code')).toBeOnTheScreen();
    expect(codeField()).toHaveDisplayValue('');
    // Help for a person whose email has not arrived, and a new code always on offer.
    expect(screen.getByText(t('member.code.noEmail'))).toBeOnTheScreen();
    expect(sendAgainButton()).toBeEnabled();
  });

  it('asks for the numeric keypad and lets the device offer the code from the email', async () => {
    await openCodeScreen(signedOutApi(), email);

    expect(codeField().props).toMatchObject({
      inputMode: 'numeric',
      keyboardType: 'number-pad',
      autoComplete: 'one-time-code',
      textContentType: 'oneTimeCode',
    });
  });

  describe('typing and pasting', () => {
    it('takes the eight digits as they are typed', async () => {
      await openCodeScreen(signedOutApi(), email);

      await user().type(codeField(), '12345678');

      expect(codeField()).toHaveDisplayValue('12345678');
    });

    it.each([
      ['12345678', '12345678'],
      ['1234 5678', '12345678'],
      ['1234-5678', '12345678'],
      [' 12345678\n', '12345678'],
      ['Your code is 12345678', '12345678'],
    ])('accepts a pasted code: %p', async (pasted, expected) => {
      await openCodeScreen(signedOutApi(), email);

      await user().paste(codeField(), pasted);

      expect(codeField()).toHaveDisplayValue(expected);
    });

    it('does not cut a pasted code short: the field has no length limit of its own', async () => {
      await openCodeScreen(signedOutApi(), email);

      // A limit of eight characters would turn "1234 5678" into "1234 567".
      expect(codeField().props.maxLength).toBeUndefined();
    });

    it('keeps only digits, and no more than eight', async () => {
      await openCodeScreen(signedOutApi(), email);

      await user().type(codeField(), '12a3 4567890');

      expect(codeField()).toHaveDisplayValue('12345678');
    });
  });

  describe('with the correct code', () => {
    it('signs the person in and shows the home screen', async () => {
      const api = signedOutApi();
      await openCodeScreen(api, email);

      await user().type(codeField(), correctCode);
      await user().press(continueButton());

      expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
      expect(screen.getByText(`You are signed in as ${email}.`)).toBeOnTheScreen();
      expect(api.requestsTo(SESSIONS).map(({ body }) => body)).toEqual([
        { email, code: correctCode },
      ]);
      // The account came with the answer: it is not asked for again.
      expect(api.requestsTo('GET /v1/account')).toHaveLength(1);
    });

    it('signs in when the keyboard\'s own "done" key is pressed', async () => {
      await openCodeScreen(signedOutApi(), email);

      await user().type(codeField(), correctCode, { submitEditing: true });

      expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
    });

    it('says it is being sent and cannot be sent twice', async () => {
      const api = signedOutApi();
      api.on(SESSIONS, answers.never());
      await openCodeScreen(api, email);
      await user().type(codeField(), correctCode);

      await user().press(continueButton());

      expect(screen.getByText(t('member.form.sending'))).toBeOnTheScreen();
      expect(announcements().at(-1)).toBe(t('member.form.sending'));
      expect(continueButton()).toBeDisabled();
      await user().press(continueButton());
      expect(api.requestsTo(SESSIONS)).toHaveLength(1);
    });
  });

  describe('with a code the API does not accept', () => {
    it('shows the single not-accepted message beside the field, announces it, and keeps what was typed', async () => {
      const api = signedOutApi();
      await openCodeScreen(api, email);

      await user().type(codeField(), wrongCode);
      await user().press(continueButton());

      const message = 'That code did not work. Check it and try again, or ask for a new code.';
      expect(await screen.findByTestId('code-field-error')).toHaveTextContent(message);
      expect(announcements().at(-1)).toBe(message);
      expect(codeField().props.accessibilityHint).toBe(message);
      expect(codeField()).toHaveDisplayValue(wrongCode);
      expect(screen.getByTestId('code-screen')).toBeOnTheScreen();
      // A new code is offered.
      expect(sendAgainButton()).toBeEnabled();
    });

    it('never says why: the message is the same whatever was wrong with the code', async () => {
      const api = signedOutApi();
      await openCodeScreen(api, email);
      await user().type(codeField(), wrongCode);
      await user().press(continueButton());

      const shown = await screen.findByTestId('code-field-error');
      for (const reason of ['wrong', 'used', 'too many', 'attempt', 'code_not_accepted', '400']) {
        expect(shown).not.toHaveTextContent(reason, { exact: false });
      }
    });

    it('lets the person correct the code and try again', async () => {
      const api = signedOutApi();
      await openCodeScreen(api, email);
      await user().type(codeField(), wrongCode);
      await user().press(continueButton());
      await screen.findByTestId('code-field-error');

      await user().clear(codeField());
      await user().type(codeField(), correctCode);
      await user().press(continueButton());

      expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
      expect(api.requestsTo(SESSIONS)).toHaveLength(2);
    });

    it('keeps the address when the person goes back to use a different one', async () => {
      const api = signedOutApi();
      await openCodeScreen(api, email);
      await user().type(codeField(), wrongCode);
      await user().press(continueButton());
      await screen.findByTestId('code-field-error');

      await user().press(button('Use a different email address'));

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
      expect(emailField()).toHaveDisplayValue(email);
    });
  });

  describe('with fewer than eight digits', () => {
    // Six digits too: the API still takes six in a request, for apps built
    // when codes had six, but every code sent now has eight.
    it.each(['', '1234567', '123456'])(
      'says what to enter and asks the API nothing: %p',
      async (typed) => {
        const api = signedOutApi();
        await openCodeScreen(api, email);

        if (typed !== '') await user().type(codeField(), typed);
        await user().press(continueButton());

        expect(screen.getByTestId('code-field-error')).toHaveTextContent(
          'Enter the eight digits from the email.',
        );
        expect(announcements().at(-1)).toBe(t('member.code.invalid'));
        expect(api.requestsTo(SESSIONS)).toHaveLength(0);
        expect(codeField()).toHaveDisplayValue(typed);
      },
    );
  });

  describe('when ten minutes have passed', () => {
    it('says by itself that the code has expired, and offers a new one', async () => {
      const api = signedOutApi();
      await openCodeScreen(api, email);
      await user().type(codeField(), '1234');

      await passTime(10 * MINUTE - 1000);
      expect(screen.queryByTestId('code-field-error')).not.toBeOnTheScreen();

      await passTime(1000);
      const message = 'This code has expired. Ask for a new code.';
      expect(screen.getByTestId('code-field-error')).toHaveTextContent(message);
      expect(announcements().at(-1)).toBe(message);
      expect(sendAgainButton()).toBeEnabled();
      // The app said so itself: nothing was asked of the API, and nothing typed went.
      expect(api.requestsTo(SESSIONS)).toHaveLength(0);
      expect(codeField()).toHaveDisplayValue('1234');
    });

    it('does not send an expired code to the API', async () => {
      const api = signedOutApi();
      await openCodeScreen(api, email);
      await user().type(codeField(), correctCode);
      await passTime(10 * MINUTE);

      await user().press(continueButton());

      expect(api.requestsTo(SESSIONS)).toHaveLength(0);
      expect(screen.getByTestId('code-field-error')).toHaveTextContent(t('member.code.expired'));
      expect(screen.getByTestId('code-screen')).toBeOnTheScreen();
    });

    it('starts the ten minutes again when a new code is sent', async () => {
      const api = signedOutApi();
      await openCodeScreen(api, email);
      await passTime(10 * MINUTE);
      expect(screen.getByTestId('code-field-error')).toBeOnTheScreen();

      await user().press(sendAgainButton());
      await screen.findByTestId('code-notice');
      expect(screen.queryByTestId('code-field-error')).not.toBeOnTheScreen();

      await passTime(10 * MINUTE - 5000);
      expect(screen.queryByTestId('code-field-error')).not.toBeOnTheScreen();
      await passTime(5000);
      expect(screen.getByTestId('code-field-error')).toHaveTextContent(t('member.code.expired'));
    });

    it('accepts the new code after an expiry', async () => {
      const api = signedOutApi();
      await openCodeScreen(api, email);
      await passTime(10 * MINUTE);

      await user().press(sendAgainButton());
      await screen.findByTestId('code-notice');
      await user().type(codeField(), correctCode);
      await user().press(continueButton());

      expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
    });
  });

  describe('sending a new code', () => {
    it('asks the API again for the same address and says a new code is on its way', async () => {
      const api = signedOutApi();
      await openCodeScreen(api, email);
      await user().type(codeField(), '654');

      await user().press(sendAgainButton());

      const message = t('member.code.sentAgain');
      expect(await screen.findByTestId('code-notice')).toHaveTextContent(message);
      expect(message).toMatch(/Any earlier code no longer works/);
      expect(announcements().at(-1)).toBe(message);
      expect(api.requestsTo(CODES).map(({ body }) => body)).toEqual([{ email }, { email }]);
      // What was typed of the earlier code is cleared, since it no longer works.
      expect(codeField()).toHaveDisplayValue('');
    });

    it('sends the invitation and the agreements again when the code is for a new account', async () => {
      const api = signedOutApi();
      await openSignUp(api);
      await user().type(emailField(), email);
      await tickAllBoxes();
      await user().press(button(t('member.signUp.submit')));
      await screen.findByTestId('code-screen');

      await user().press(sendAgainButton());
      await screen.findByTestId('code-notice');

      const [first, second] = api.requestsTo(CODES).map(({ body }) => body);
      expect(second).toEqual(first);
      expect(second).toMatchObject({ email, signUp: { invitationCode } });
    });

    it.each<[string, (api: StubApi) => void, string]>([
      [
        'too many codes were asked for',
        (api) =>
          api.on(CODES, answers.error(429, 'too_many_requests', { retryAfterSeconds: 2700 })),
        'You have tried too many times. Please wait 45 minutes and try again.',
      ],
      [
        'there is no network',
        (api) => api.on(CODES, answers.noNetwork()),
        t('member.cannotConnect.body'),
      ],
    ])('says so when %s, and keeps what was typed', async (_name, arrange, message) => {
      const api = signedOutApi();
      await openCodeScreen(api, email);
      await user().type(codeField(), '654');
      arrange(api);

      await user().press(sendAgainButton());

      expect(await screen.findByTestId('code-field-error')).toHaveTextContent(message);
      expect(announcements().at(-1)).toBe(message);
      expect(codeField()).toHaveDisplayValue('654');
      expect(screen.queryByTestId('code-notice')).not.toBeOnTheScreen();
    });
  });

  describe('when checking the code does not succeed', () => {
    it.each<[string, object, string]>([
      ['with the wait shown', { retryAfterSeconds: 900 }, 'Please wait 15 minutes and try again.'],
      ['of one minute', { retryAfterSeconds: 31 }, 'Please wait 1 minute and try again.'],
      ['with no wait given', {}, 'Please wait a while and try again.'],
    ])(
      'tells the person when they can try again after too many requests, %s',
      async (_n, extra, wait) => {
        const api = signedOutApi();
        api.on(SESSIONS, answers.error(429, 'too_many_requests', extra));
        await openCodeScreen(api, email);

        await user().type(codeField(), correctCode);
        await user().press(continueButton());

        const message = `You have tried too many times. ${wait}`;
        expect(await screen.findByTestId('code-field-error')).toHaveTextContent(message);
        expect(announcements().at(-1)).toBe(message);
        expect(codeField()).toHaveDisplayValue(correctCode);
      },
    );

    it.each<[string, (api: StubApi) => void, string]>([
      [
        'there is no network',
        (api) => api.on(SESSIONS, answers.noNetwork()),
        'member.cannotConnect.body',
      ],
      [
        'the service fails',
        (api) => api.on(SESSIONS, answers.error(500, 'internal_error')),
        'member.error.unexpected',
      ],
      [
        'the API refuses the shape of the code',
        (api) => api.on(SESSIONS, answers.error(400, 'invalid_request')),
        'member.code.invalid',
      ],
    ])('says so in plain words when %s, and keeps the code', async (_name, arrange, key) => {
      const api = signedOutApi();
      arrange(api);
      await openCodeScreen(api, email);

      await user().type(codeField(), correctCode);
      await user().press(continueButton());

      const message = t(key as Parameters<typeof t>[0]);
      expect(await screen.findByTestId('code-field-error')).toHaveTextContent(message);
      expect(codeField()).toHaveDisplayValue(correctCode);
      for (const detail of ['internal_error', 'invalid_request', '500', 'SELECT']) {
        expect(screen.getByTestId('code-screen')).not.toHaveTextContent(detail, { exact: false });
      }

      // The same code works once the trouble has passed.
      api.reset(SESSIONS);
      await user().press(continueButton());
      expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
    });

    it('says the invitation is no longer valid when it stopped being valid before the code was entered', async () => {
      const api = signedOutApi();
      await openSignUp(api);
      await user().type(emailField(), email);
      await tickAllBoxes();
      await user().press(button(t('member.signUp.submit')));
      await screen.findByTestId('code-screen');
      // Someone else used the invitation in the meantime.
      api.on(SESSIONS, answers.error(400, 'invitation_not_valid'));

      await user().type(codeField(), correctCode);
      await user().press(continueButton());

      expect(await screen.findByTestId('invitation-not-valid-screen')).toBeOnTheScreen();
      expect(screen.getByRole('link', { name: t('member.invitation.signIn') })).toBeOnTheScreen();
    });
  });

  it('creates the account and shows the home screen when the code for a new account is correct', async () => {
    const api = signedOutApi();
    const app = await openSignUp(api);
    await user().type(emailField(), email);
    await tickAllBoxes();
    await user().press(button(t('member.signUp.submit')));
    await screen.findByTestId('code-screen');

    await user().type(codeField(), correctCode);
    await user().press(continueButton());

    expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
    expect(screen.getByText(`You are signed in as ${email}.`)).toBeOnTheScreen();
    expect(app.getPathname()).toBe('/');
  });
});
