// Task 6.2: the sign-in screen. Scenarios from specs/member-sign-in: "Member
// requests a code", "Address typed in a different case", "Not an email
// address", "Advice shown", "Unknown address", "Too many codes for one
// address" and "Contact shown when signed out".
import { errorCodes } from '@app/contract';
import { createTranslator } from '@app/i18n';
import { act, screen } from '@testing-library/react-native';

import { button, emailField, openSignIn } from '../test-support/journeys';
import { everythingSaidIn } from '../test-support/layout';
import { testPlatform } from '../test-support/renderApp';
import { announcements } from '../test-support/spies';
import type { StubApi } from '../test-support/stubApi';
import { answers, stubApi } from '../test-support/stubApi';
import { user } from '../test-support/user';

const { t } = createTranslator('en');

const CODES = 'POST /v1/sign-in/codes';
const sendMeACode = () => button(t('member.signIn.submit'));
const signedOutApi = () => stubApi({ signedIn: false });

describe(`the sign-in screen on ${testPlatform}`, () => {
  it('asks for an email address under a visible label, with one main action', async () => {
    await openSignIn(signedOutApi());

    expect(screen.getByRole('header', { name: t('member.signIn.title') })).toBeOnTheScreen();
    expect(screen.getByText(t('member.signIn.intro'))).toBeOnTheScreen();
    expect(screen.getByText(t('member.email.label'))).toBeOnTheScreen();
    expect(emailField()).toHaveDisplayValue('');
    expect(screen.getAllByRole('button')).toEqual([sendMeACode()]);
  });

  it('advises a personal address beside the field, and says why', async () => {
    await openSignIn(signedOutApi());

    const advice = screen.getByText(t('member.email.advice'));
    expect(advice).toBeOnTheScreen();
    expect(advice).toHaveTextContent(/personal email address/);
    expect(advice).toHaveTextContent(/employer can read a work mailbox and may close it/);
    // A screen reader reads it with the field.
    expect(emailField().props.accessibilityHint).toBe(t('member.email.advice'));
  });

  it('shows the contact address and how soon a reply can be expected', async () => {
    await openSignIn(signedOutApi());

    expect(screen.getByText('Need help? Write to us at help@example.com.')).toBeOnTheScreen();
    expect(screen.getByText('We reply within 2 working days.')).toBeOnTheScreen();
  });

  it('says "1 working day" when that is the reply time', async () => {
    await openSignIn(signedOutApi(), {
      environment: { contact: { email: 'support@example.com', replyDays: 1 } },
    });

    expect(screen.getByText('Need help? Write to us at support@example.com.')).toBeOnTheScreen();
    expect(screen.getByText('We reply within 1 working day.')).toBeOnTheScreen();
  });

  it('tells a newcomer that an invitation is needed, and leads to it', async () => {
    const app = await openSignIn(signedOutApi());
    expect(screen.getByText(t('member.signIn.invitationNote'))).toBeOnTheScreen();

    await user().press(screen.getByRole('link', { name: t('member.signIn.invitation') }));

    expect(await screen.findByTestId('invitation-screen')).toBeOnTheScreen();
    expect(app.getPathname()).toBe('/invitation');
  });

  describe('when a person enters their email address', () => {
    it('asks the API for a code for that address and then asks for the code', async () => {
      const api = signedOutApi();
      await openSignIn(api);

      await user().type(emailField(), 'asha@example.com');
      await user().press(sendMeACode());

      expect(await screen.findByRole('header', { name: t('member.code.title') })).toBeOnTheScreen();
      expect(api.requestsTo(CODES)).toHaveLength(1);
      // An address alone asks for a sign-in code: nothing about sign-up is sent.
      expect(api.requestsTo(CODES)[0]?.body).toEqual({ email: 'asha@example.com' });
      expect(
        screen.getByText(t('member.code.body', { email: 'asha@example.com' })),
      ).toBeOnTheScreen();
    });

    it('asks for a code when the keyboard\'s own "done" key is pressed', async () => {
      const api = signedOutApi();
      await openSignIn(api);

      await user().type(emailField(), 'asha@example.com', { submitEditing: true });

      expect(await screen.findByTestId('code-screen')).toBeOnTheScreen();
      expect(api.requestsTo(CODES)).toHaveLength(1);
    });

    it('accepts an address typed with capitals and surrounding spaces, which the API treats as the same address', async () => {
      const api = signedOutApi();
      await openSignIn(api);

      await user().type(emailField(), '  Asha@Example.COM ');
      await user().press(sendMeACode());

      expect(await screen.findByTestId('code-screen')).toBeOnTheScreen();
      expect(api.requestsTo(CODES)[0]?.body).toEqual({ email: 'Asha@Example.COM' });
    });

    it('shows the same screen for any address, and never says that an email was sent', async () => {
      const said: string[][] = [];
      for (const email of ['asha@example.com', 'stranger@example.com']) {
        const api = signedOutApi();
        const app = await openSignIn(api);
        await user().type(emailField(), email);
        await user().press(sendMeACode());
        const shown = await screen.findByTestId('code-screen');
        said.push(everythingSaidIn(shown).map((words) => words.replace(email, '<address>')));
        await app.unmount();
      }

      expect(said[0]).toEqual(said[1]);
      expect(said[0]?.join(' ')).toMatch(/If <address> can sign in/);
      expect(said[0]?.join(' ')).not.toMatch(/we have sent you|has been sent to you/i);
    });
  });

  describe('when what was typed is not an email address', () => {
    it.each([
      '',
      'asha',
      'asha@',
      'asha@example',
      'asha example@example.com',
      '@example.com',
      // Characters the service does not accept in an address.
      'a<b>,c;d@x.test',
      'victim@x.com,foo.bar',
      'ashá@example.com',
      'आशा@example.com',
    ])('says so beside the field and makes no request for a code: %p', async (typed) => {
      const api = signedOutApi();
      await openSignIn(api);

      if (typed !== '') await user().type(emailField(), typed);
      await user().press(sendMeACode());

      expect(screen.getByTestId('email-field-error')).toHaveTextContent(
        'Enter an email address, for example name@example.com.',
      );
      expect(api.requestsTo(CODES)).toHaveLength(0);
      expect(screen.getByTestId('sign-in-screen')).toBeOnTheScreen();
      // Nothing typed is lost.
      expect(emailField()).toHaveDisplayValue(typed);
    });

    it('announces the message to the screen reader, and gives it to the field', async () => {
      await openSignIn(signedOutApi());

      await user().type(emailField(), 'asha');
      await user().press(sendMeACode());

      expect(announcements().at(-1)).toBe(t('member.email.invalid'));
      expect(emailField().props.accessibilityHint).toContain(t('member.email.invalid'));
    });

    it('clears the message once a proper address is sent', async () => {
      const api = signedOutApi();
      api.on(CODES, answers.error(429, 'too_many_requests'));
      await openSignIn(api);
      await user().type(emailField(), 'asha');
      await user().press(sendMeACode());
      expect(screen.getByTestId('email-field-error')).toBeOnTheScreen();

      await user().type(emailField(), '@example.com');
      await user().press(sendMeACode());

      await screen.findByTestId('sign-in-problem');
      expect(screen.queryByTestId('email-field-error')).not.toBeOnTheScreen();
    });

    it('says the same when the API itself refuses the address', async () => {
      const api = signedOutApi();
      api.on(
        CODES,
        answers.error(400, 'invalid_request', {
          fields: [{ field: 'email', message: 'Invalid string: must match pattern' }],
        }),
      );
      await openSignIn(api);

      await user().type(emailField(), 'asha@example.com');
      await user().press(sendMeACode());

      expect(await screen.findByTestId('email-field-error')).toHaveTextContent(
        t('member.email.invalid'),
      );
      expect(screen.getByTestId('sign-in-screen')).not.toHaveTextContent('must match pattern', {
        exact: false,
      });
    });
  });

  describe('when the request for a code does not succeed', () => {
    it.each<[string, object, string]>([
      ['2 minutes', { retryAfterSeconds: 120 }, 'Please wait 2 minutes and try again.'],
      ['rounded up', { retryAfterSeconds: 121 }, 'Please wait 3 minutes and try again.'],
      ['1 minute', { retryAfterSeconds: 60 }, 'Please wait 1 minute and try again.'],
      ['under a minute', { retryAfterSeconds: 5 }, 'Please wait 1 minute and try again.'],
      ['no wait given', {}, 'Please wait a while and try again.'],
    ])(
      'tells the person when they can try again after too many requests: %s',
      async (_name, extra, expected) => {
        const api = signedOutApi();
        api.on(CODES, answers.error(429, 'too_many_requests', extra));
        await openSignIn(api);

        await user().type(emailField(), 'asha@example.com');
        await user().press(sendMeACode());

        const problem = await screen.findByTestId('sign-in-problem');
        expect(problem).toHaveTextContent(`You have tried too many times. ${expected}`);
        expect(announcements().at(-1)).toBe(`You have tried too many times. ${expected}`);
        // Still on the sign-in screen, with the address as typed.
        expect(emailField()).toHaveDisplayValue('asha@example.com');
      },
    );

    it.each<[string, (api: StubApi) => void, string]>([
      [
        'there is no network',
        (api) => api.on(CODES, answers.noNetwork()),
        'member.cannotConnect.body',
      ],
      [
        'the request times out',
        (api) => api.on(CODES, answers.never()),
        'member.cannotConnect.body',
      ],
      [
        'the service fails',
        (api) => api.on(CODES, answers.error(500, 'internal_error')),
        'member.error.unexpected',
      ],
      [
        'something else answers',
        (api) => api.on(CODES, answers.garbage(502)),
        'member.error.unexpected',
      ],
    ])('says so in plain words when %s, and keeps what was typed', async (_name, arrange, key) => {
      const api = signedOutApi();
      arrange(api);
      await openSignIn(api);

      await user().type(emailField(), 'asha@example.com');
      await user().press(sendMeACode());
      // Long enough for a request that is never answered to be given up on.
      await act(() => jest.advanceTimersByTimeAsync(10_000));

      const message = t(key as Parameters<typeof t>[0]);
      expect(await screen.findByTestId('sign-in-problem')).toHaveTextContent(message);
      expect(announcements().at(-1)).toBe(message);
      expect(emailField()).toHaveDisplayValue('asha@example.com');

      // Nothing technical reaches the person.
      const shown = screen.getByTestId('sign-in-screen');
      for (const detail of [...errorCodes, 'network_error', '500', '502', 'SELECT', 'pool.ts']) {
        expect(shown).not.toHaveTextContent(detail, { exact: false });
      }
    });

    it('lets the person try again without typing anything again', async () => {
      const api = signedOutApi();
      api.on(CODES, answers.noNetwork());
      await openSignIn(api);
      await user().type(emailField(), 'asha@example.com');
      await user().press(sendMeACode());
      await screen.findByTestId('sign-in-problem');

      api.reset(CODES);
      await user().press(sendMeACode());

      expect(await screen.findByTestId('code-screen')).toBeOnTheScreen();
      expect(api.requestsTo(CODES).map(({ body }) => body)).toEqual([
        { email: 'asha@example.com' },
        { email: 'asha@example.com' },
      ]);
    });
  });

  describe('while the request is on its way', () => {
    it('says so, to the eye and to the screen reader, and cannot be sent twice', async () => {
      const api = signedOutApi();
      api.on(CODES, answers.never());
      await openSignIn(api);
      await user().type(emailField(), 'asha@example.com');

      await user().press(sendMeACode());

      expect(screen.getByText(t('member.form.sending'))).toBeOnTheScreen();
      expect(announcements().at(-1)).toBe(t('member.form.sending'));
      expect(sendMeACode()).toBeDisabled();
      expect(sendMeACode()).toBeBusy();

      await user().press(sendMeACode());
      expect(api.requestsTo(CODES)).toHaveLength(1);
    });
  });
});
