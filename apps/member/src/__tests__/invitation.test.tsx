// Task 6.2: the invitation screen. Scenarios from specs/member-sign-in:
// "Sign-up with a valid invitation" (its first step) and "Invitation no
// longer valid". On Android and iOS the code is pasted; the web build reads it
// from the invitation link, which the browser tests cover with a real address.
import { errorCodes } from '@app/contract';
import { createTranslator } from '@app/i18n';
import { act, screen } from '@testing-library/react-native';

import { InvitationFlow } from '../flows/InvitationFlow';
import { invitationCodeFrom } from '../screens/InvitationScreen';
import { button, invitationCode, invitationField, openInvitation } from '../test-support/journeys';
import { renderApp, testPlatform } from '../test-support/renderApp';
import { announcements } from '../test-support/spies';
import type { StubApi } from '../test-support/stubApi';
import { answers, stubApi, supportedConfig } from '../test-support/stubApi';
import { user } from '../test-support/user';

const { t } = createTranslator('en');

const CHECK = 'POST /v1/invitations/check';
const continueButton = () => button(t('member.invitation.submit'));
const signedOutApi = () => stubApi({ signedIn: false });

async function expectNotValidScreen() {
  expect(await screen.findByTestId('invitation-not-valid-screen')).toBeOnTheScreen();
  expect(
    screen.getByRole('header', { name: 'This invitation is no longer valid' }),
  ).toBeOnTheScreen();
  expect(screen.getByText(t('member.invitation.notValid.body'))).toBeOnTheScreen();
  expect(screen.getByRole('link', { name: t('member.invitation.signIn') })).toBeOnTheScreen();
}

describe(`the invitation screen on ${testPlatform}`, () => {
  it('asks for the invitation code to be pasted, under a visible label', async () => {
    const api = signedOutApi();
    await openInvitation(api);

    expect(screen.getByRole('header', { name: t('member.invitation.title') })).toBeOnTheScreen();
    expect(screen.getByText(t('member.invitation.body'))).toBeOnTheScreen();
    expect(screen.getByText(t('member.invitation.codeLabel'))).toBeOnTheScreen();
    expect(invitationField()).toHaveDisplayValue('');
    expect(screen.getAllByRole('button')).toEqual([continueButton()]);
    // Nothing is checked until the person continues.
    expect(api.requestsTo(CHECK)).toHaveLength(0);
  });

  it('does not take a code from the address on this platform: there is no link handling yet', async () => {
    const api = signedOutApi();
    await renderApp(api, { path: `/invitation#${invitationCode}` });

    expect(await screen.findByTestId('invitation-screen')).toBeOnTheScreen();
    expect(invitationField()).toHaveDisplayValue('');
    expect(api.requestsTo(CHECK)).toHaveLength(0);
  });

  it('checks a pasted code with the API and goes on to sign-up when it is valid', async () => {
    const api = signedOutApi();
    await openInvitation(api);

    await user().paste(invitationField(), invitationCode);
    await user().press(continueButton());

    expect(await screen.findByRole('header', { name: t('member.signUp.title') })).toBeOnTheScreen();
    expect(api.requestsTo(CHECK).map(({ body }) => body)).toEqual([{ invitationCode }]);
  });

  it('takes the code out of a whole invitation link, if that is what was pasted', async () => {
    const api = signedOutApi();
    await openInvitation(api);

    await user().paste(
      invitationField(),
      ` https://app.example.com/invitation#${invitationCode}\n`,
    );
    await user().press(continueButton());

    await screen.findByTestId('sign-up-screen');
    expect(api.requestsTo(CHECK)[0]?.body).toEqual({ invitationCode });
    expect(invitationCodeFrom(`  ${invitationCode} `)).toBe(invitationCode);
  });

  it('says what to do beside the field when nothing was entered, and asks the API nothing', async () => {
    const api = signedOutApi();
    await openInvitation(api);

    await user().press(continueButton());

    expect(screen.getByTestId('invitation-code-field-error')).toHaveTextContent(
      'Enter the code from your invitation.',
    );
    expect(announcements().at(-1)).toBe(t('member.invitation.codeMissing'));
    expect(api.requestsTo(CHECK)).toHaveLength(0);
  });

  it('says it is checking, to the eye and to the screen reader, while the API has not answered', async () => {
    const api = signedOutApi();
    api.on(CHECK, answers.never());
    await openInvitation(api);
    await user().paste(invitationField(), invitationCode);

    await user().press(continueButton());

    expect(screen.getByText('Checking your invitation. Please wait.')).toBeOnTheScreen();
    expect(announcements().at(-1)).toBe(t('member.invitation.checking'));
    expect(continueButton()).toBeDisabled();
    await user().press(continueButton());
    expect(api.requestsTo(CHECK)).toHaveLength(1);
  });

  describe('for an invitation that cannot be used', () => {
    it('says it is no longer valid, with one message that does not say why, and offers sign-in', async () => {
      const api = signedOutApi();
      api.on(CHECK, answers.error(400, 'invitation_not_valid'));
      await openInvitation(api);

      await user().paste(invitationField(), invitationCode);
      await user().press(continueButton());

      await expectNotValidScreen();
      const shown = screen.getByTestId('invitation-not-valid-screen');
      for (const reason of ['expired', 'revoked', 'already been used', ...errorCodes, 'SELECT']) {
        expect(shown).not.toHaveTextContent(reason, { exact: false });
      }
      expect(announcements().at(-1)).toBe(t('member.invitation.notValid.title'));
    });

    it('leads to the sign-in screen from there', async () => {
      const api = signedOutApi();
      api.on(CHECK, answers.error(400, 'invitation_not_valid'));
      const app = await openInvitation(api);
      await user().paste(invitationField(), invitationCode);
      await user().press(continueButton());
      await expectNotValidScreen();

      await user().press(screen.getByRole('link', { name: t('member.invitation.signIn') }));

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
      expect(app.getPathname()).toBe('/');
    });

    it('shows the same screen for text the API would refuse as badly formed', async () => {
      const api = signedOutApi();
      api.on(CHECK, answers.error(400, 'invalid_request'));
      await openInvitation(api);

      await user().paste(invitationField(), 'x'.repeat(201));
      await user().press(continueButton());

      await expectNotValidScreen();
      // Longer than any code that was issued: not worth a request.
      expect(api.requestsTo(CHECK)).toHaveLength(0);
    });
  });

  describe('when the check does not succeed', () => {
    it.each<[string, (api: StubApi) => void, string]>([
      [
        'too many requests were made',
        (api) => api.on(CHECK, answers.error(429, 'too_many_requests', { retryAfterSeconds: 600 })),
        'You have tried too many times. Please wait 10 minutes and try again.',
      ],
      [
        'there is no network',
        (api) => api.on(CHECK, answers.noNetwork()),
        t('member.cannotConnect.body'),
      ],
      [
        'the service fails',
        (api) => api.on(CHECK, answers.error(500, 'internal_error')),
        t('member.error.unexpected'),
      ],
    ])('says so when %s, and keeps the code that was pasted', async (_name, arrange, message) => {
      const api = signedOutApi();
      arrange(api);
      await openInvitation(api);

      await user().paste(invitationField(), invitationCode);
      await user().press(continueButton());

      expect(await screen.findByTestId('invitation-problem')).toHaveTextContent(message);
      expect(announcements().at(-1)).toBe(message);
      expect(invitationField()).toHaveDisplayValue(invitationCode);
      expect(screen.queryByTestId('invitation-not-valid-screen')).not.toBeOnTheScreen();

      // And the same code can be tried again without pasting it again.
      api.reset(CHECK);
      await user().press(continueButton());
      expect(await screen.findByTestId('sign-up-screen')).toBeOnTheScreen();
    });
  });

  describe('when the code arrives with the invitation link, as it does on the web', () => {
    const fromLink = (api: StubApi) =>
      renderApp(api, {
        storedToken: null,
        children: <InvitationFlow codeFromLink={invitationCode} />,
      });

    it('checks it at once, saying so, without the person pressing anything', async () => {
      const api = signedOutApi();
      api.on(CHECK, answers.never());
      await fromLink(api);

      expect(await screen.findByTestId('invitation-checking-screen')).toBeOnTheScreen();
      expect(screen.getByText(t('member.invitation.checking'))).toBeOnTheScreen();
      expect(announcements()).toContain(t('member.invitation.checking'));
      expect(api.requestsTo(CHECK).map(({ body }) => body)).toEqual([{ invitationCode }]);
    });

    it('goes straight to sign-up when the invitation is valid', async () => {
      const api = signedOutApi();
      await fromLink(api);

      expect(await screen.findByTestId('sign-up-screen')).toBeOnTheScreen();
      expect(api.requestsTo(CHECK)).toHaveLength(1);
    });

    it('says the invitation is no longer valid when it is not', async () => {
      const api = signedOutApi();
      api.on(CHECK, answers.error(400, 'invitation_not_valid'));
      await fromLink(api);

      await expectNotValidScreen();
    });

    it('shows the code in the field with the reason when the check could not be made, ready to try again', async () => {
      const api = signedOutApi();
      api.on(CHECK, answers.never());
      await fromLink(api);
      await act(() => jest.advanceTimersByTimeAsync(10_000));

      expect(await screen.findByTestId('invitation-problem')).toHaveTextContent(
        t('member.cannotConnect.body'),
      );
      expect(invitationField()).toHaveDisplayValue(invitationCode);

      api.reset(CHECK);
      await user().press(continueButton());
      expect(await screen.findByTestId('sign-up-screen')).toBeOnTheScreen();
    });
  });

  describe('when the service has not said which terms and privacy notice are current', () => {
    it.each<[string, unknown]>([
      ['the configuration has no documents', { ...supportedConfig, documents: undefined }],
      [
        'a document address is not a web address',
        {
          ...supportedConfig,
          documents: {
            ...supportedConfig.documents,
            terms: { version: '1', url: 'javascript:alert(1)' },
          },
        },
      ],
    ])(
      'says that accounts cannot be created now, and checks nothing: %s',
      async (_name, config) => {
        const api = signedOutApi();
        api.respondWithConfig(config);
        await renderApp(api, { path: '/invitation' });

        expect(await screen.findByTestId('sign-up-unavailable-screen')).toBeOnTheScreen();
        expect(
          screen.getByText('We cannot create accounts at the moment. Please try again later.'),
        ).toBeOnTheScreen();
        expect(announcements().at(-1)).toBe(t('member.signUp.unavailable'));
        expect(screen.queryByLabelText(t('member.invitation.codeLabel'))).not.toBeOnTheScreen();
        expect(api.requestsTo(CHECK)).toHaveLength(0);
        // A person who already has an account can still sign in.
        expect(screen.getByRole('link', { name: t('member.signUp.signIn') })).toBeOnTheScreen();
      },
    );

    it('still lets a member sign in', async () => {
      const api = signedOutApi();
      api.respondWithConfig({ ...supportedConfig, documents: undefined });
      await renderApp(api);

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
    });
  });

  it('takes a person who is already signed in to the home screen', async () => {
    const app = await renderApp(stubApi(), { path: '/invitation' });

    expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
    expect(app.getPathname()).toBe('/');
  });
});
