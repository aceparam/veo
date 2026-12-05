// Task 6.4: deleting the account. Scenarios from specs/member-account:
// "Deletion explained first", "Deletion confirmed" and "Wrong confirmation
// code"; and from specs/member-sign-in: "Sign-in limit does not block
// deletion" (the app asks for a deletion code on its own route).
import { CLOSED_ACCOUNT_RETENTION_DAYS, EMAIL_SERVICE_RETENTION_DAYS } from '@app/contract';
import { createTranslator } from '@app/i18n';
import { act, screen } from '@testing-library/react-native';

import { button, codeField } from '../test-support/journeys';
import { everythingSaidIn } from '../test-support/layout';
import { renderApp, testPlatform } from '../test-support/renderApp';
import { announcements } from '../test-support/spies';
import type { StubApi } from '../test-support/stubApi';
import { answers, correctCode, memberAccount, stubApi, wrongCode } from '../test-support/stubApi';
import { user } from '../test-support/user';

const { t } = createTranslator('en');

const DELETION_CODES = 'POST /v1/account/deletion-codes';
const DELETE = 'DELETE /v1/account';
const email = memberAccount.email;
const sendCodeButton = () => button(t('member.deleteAccount.sendCode'));
const deleteButton = () => button(t('member.deleteAccount.code.submit'));
const keepButton = () => button(t('member.deleteAccount.cancel'));

async function openDeleteAccount(api: StubApi) {
  const app = await renderApp(api, { path: '/delete-account' });
  await screen.findByTestId('delete-account-screen');
  return app;
}

async function openDeletionCodeScreen(api: StubApi) {
  const app = await openDeleteAccount(api);
  await user().press(sendCodeButton());
  await screen.findByTestId('delete-account-code-screen');
  return app;
}

describe(`deleting the account on ${testPlatform}`, () => {
  describe('the explanation, before any code is asked for', () => {
    it('says what is removed at once, what is kept, for how long and why, and that it cannot be undone', async () => {
      const api = stubApi();
      await openDeleteAccount(api);

      expect(screen.getByRole('header', { name: 'Delete your account' })).toBeOnTheScreen();
      const said = everythingSaidIn(screen.getByTestId('delete-account-screen')).join('\n');
      // Removed at once.
      expect(said).toContain('we remove it straight away');
      expect(said).toContain('You are signed out on every phone and computer');
      // What is kept, and for how long.
      expect(CLOSED_ACCOUNT_RETENTION_DAYS).toBe(180);
      expect(said).toContain('We keep one record for 180 days and then delete it too.');
      expect(said).toContain(
        'your email address, the date you joined, the date you deleted your account, and what you agreed to',
      );
      // Why: both reasons. What the record is evidence of comes first, the
      // rule that may apply second, and that it is not yet certain it applies.
      expect(said).toContain(
        'We keep it for two reasons. First, it lets us show what you agreed to if a question comes up later. Second, Indian rules for online services can require registration details to be kept for this long after an account is closed. We are not yet sure that rule applies to us, so we keep the record to be safe.',
      );
      // What deletion cannot remove at once, after the reasons.
      expect(EMAIL_SERVICE_RETENTION_DAYS).toBe(30);
      expect(said).toContain(
        'Backup copies of our database are overwritten within about a week, and the company that delivers our emails keeps its record of emails sent to you for up to 30 days.',
      );
      // Cannot be undone, and what coming back would mean.
      expect(said).toContain('This cannot be undone.');
      expect(said).toContain('you would start again with a new account');
      // Where the code will go.
      expect(said).toContain(`To confirm, we will send a code to ${email}.`);

      // All of it before anything was asked of the API.
      expect(api.requestsTo(DELETION_CODES)).toHaveLength(0);
      expect(api.requestsTo(DELETE)).toHaveLength(0);
    });

    it('says what is kept, then why, and only then that backup copies and the email service’s records outlast deletion for a time', async () => {
      await openDeleteAccount(stubApi());

      const copies = t('member.deleteAccount.copies', {
        emailDays: EMAIL_SERVICE_RETENTION_DAYS,
      });
      expect(screen.getByText(copies)).toBeOnTheScreen();
      // The number shown is the contract's, with no placeholder left in the sentence.
      expect(copies).toContain(`for up to ${EMAIL_SERVICE_RETENTION_DAYS} days.`);
      expect(copies).not.toMatch(/[{}]/);

      const said = everythingSaidIn(screen.getByTestId('delete-account-screen'));
      const position = (text: string) => said.indexOf(text);
      const kept = t('member.deleteAccount.kept', { days: CLOSED_ACCOUNT_RETENTION_DAYS });
      const why = t('member.deleteAccount.why');
      expect(position(kept)).toBeGreaterThan(-1);
      // "We keep it for two reasons" comes straight after the record it is
      // about, so it cannot be read as being about the backups.
      expect(position(why)).toBe(position(kept) + 1);
      expect(position(copies)).toBe(position(why) + 1);
      expect(position(t('member.deleteAccount.cannotUndo'))).toBe(position(copies) + 1);
      // Said before anything can be sent.
      expect(position(copies)).toBeLessThan(position(t('member.deleteAccount.sendCode')));
    });

    it('offers one main action, sending the code, and a way to keep the account', async () => {
      await openDeleteAccount(stubApi());

      expect(screen.getAllByRole('button')).toEqual([sendCodeButton(), keepButton()]);
    });

    it('goes back to the account, deleting nothing, when the person keeps it', async () => {
      const api = stubApi();
      const app = await renderApp(api, { path: '/account' });
      await user().press(await screen.findByRole('link', { name: t('member.account.delete') }));
      await screen.findByTestId('delete-account-screen');

      await user().press(keepButton());

      expect(await screen.findByTestId('account-screen')).toBeOnTheScreen();
      expect(app.getPathname()).toBe('/account');
      expect(api.requestsTo(DELETION_CODES)).toHaveLength(0);
      expect(api.sessionIsLive).toBe(true);
    });

    it('goes to the account from an address opened directly, too', async () => {
      const app = await openDeleteAccount(stubApi());

      await user().press(keepButton());

      expect(await screen.findByTestId('account-screen')).toBeOnTheScreen();
      expect(app.getPathname()).toBe('/account');
    });

    it('asks the API for a deletion code, not a sign-in code, and then asks for it', async () => {
      const api = stubApi();
      await openDeleteAccount(api);

      await user().press(sendCodeButton());

      expect(
        await screen.findByRole('header', { name: 'Confirm deleting your account' }),
      ).toBeOnTheScreen();
      expect(screen.getByText(t('member.deleteAccount.code.body', { email }))).toBeOnTheScreen();
      expect(screen.getByText('The code works for 10 minutes.')).toBeOnTheScreen();
      expect(api.requestsTo(DELETION_CODES)).toHaveLength(1);
      expect(api.requestsTo('POST /v1/sign-in/codes')).toHaveLength(0);
      expect(api.requestsTo(DELETE)).toHaveLength(0);
    });

    it.each<[string, (api: StubApi) => void, string]>([
      [
        'too many codes were asked for',
        (api) =>
          api.on(
            DELETION_CODES,
            answers.error(429, 'too_many_requests', { retryAfterSeconds: 300 }),
          ),
        'You have tried too many times. Please wait 5 minutes and try again.',
      ],
      [
        'there is no network',
        (api) => api.on(DELETION_CODES, answers.noNetwork()),
        t('member.cannotConnect.body'),
      ],
      [
        'the service fails',
        (api) => api.on(DELETION_CODES, answers.error(500, 'internal_error')),
        t('member.error.unexpected'),
      ],
    ])('says so when %s, and stays on the explanation', async (_name, arrange, message) => {
      const api = stubApi();
      arrange(api);
      await openDeleteAccount(api);

      await user().press(sendCodeButton());

      expect(await screen.findByTestId('delete-account-problem')).toHaveTextContent(message);
      expect(announcements().at(-1)).toBe(message);
      expect(screen.getByTestId('delete-account-screen')).toBeOnTheScreen();
      expect(api.sessionIsLive).toBe(true);
    });
  });

  describe('confirming with the code', () => {
    it('deletes the account with the fresh code and confirms the deletion', async () => {
      const api = stubApi();
      await openDeletionCodeScreen(api);

      await user().type(codeField(), correctCode);
      await user().press(deleteButton());

      expect(
        await screen.findByRole('header', { name: 'Your account has been deleted' }),
      ).toBeOnTheScreen();
      expect(
        screen.getByText(
          'You have been signed out everywhere. The one record we keep will be deleted after 180 days.',
        ),
      ).toBeOnTheScreen();
      expect(announcements().at(-1)).toBe(t('member.deleteAccount.done.title'));
      // The code travels in the body, never in the address.
      const [request] = api.requestsTo(DELETE);
      expect(request?.body).toEqual({ code: correctCode });
      expect(request?.url).toBe('https://api.example.test/v1/account');
      expect(api.sessionIsLive).toBe(false);
    });

    it('leads from the confirmation to the sign-in screen, with no message about signing in again', async () => {
      const api = stubApi();
      const app = await openDeletionCodeScreen(api);
      await user().type(codeField(), correctCode);
      await user().press(deleteButton());

      await user().press(await screen.findByRole('button', { name: 'Go to the sign-in page' }));

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
      expect(app.getPathname()).toBe('/');
      expect(screen.queryByText(t('member.signIn.again'))).not.toBeOnTheScreen();
    });

    it('is signed out when the app is opened again afterwards', async () => {
      const api = stubApi();
      const app = await openDeletionCodeScreen(api);
      await user().type(codeField(), correctCode);
      await user().press(deleteButton());
      await screen.findByTestId('account-deleted-screen');
      await app.unmount();

      await renderApp(api);

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
    });

    it('deletes nothing for a wrong code, says so beside the field, and lets the person try again', async () => {
      const api = stubApi();
      await openDeletionCodeScreen(api);

      await user().type(codeField(), wrongCode);
      await user().press(deleteButton());

      const message = t('member.code.notAccepted');
      expect(await screen.findByTestId('code-field-error')).toHaveTextContent(message);
      expect(announcements().at(-1)).toBe(message);
      expect(screen.getByTestId('delete-account-code-screen')).toBeOnTheScreen();
      expect(screen.queryByTestId('account-deleted-screen')).not.toBeOnTheScreen();
      expect(codeField()).toHaveDisplayValue(wrongCode);
      // Nothing was deleted: the person is still signed in.
      expect(api.sessionIsLive).toBe(true);

      await user().clear(codeField());
      await user().type(codeField(), correctCode);
      await user().press(deleteButton());

      expect(await screen.findByTestId('account-deleted-screen')).toBeOnTheScreen();
      expect(api.requestsTo(DELETE).map(({ body }) => body)).toEqual([
        { code: wrongCode },
        { code: correctCode },
      ]);
    });

    it('is still signed in, on the account screen, after a wrong code and a change of mind', async () => {
      const api = stubApi();
      const app = await openDeletionCodeScreen(api);
      await user().type(codeField(), wrongCode);
      await user().press(deleteButton());
      await screen.findByTestId('code-field-error');

      await user().press(keepButton());

      expect(await screen.findByTestId('account-screen')).toBeOnTheScreen();
      expect(app.getPathname()).toBe('/account');
      expect(screen.getByTestId('account-email')).toHaveTextContent(email);
    });

    it('asks for eight digits before asking the API anything', async () => {
      const api = stubApi();
      await openDeletionCodeScreen(api);

      await user().type(codeField(), '123');
      await user().press(deleteButton());

      expect(screen.getByTestId('code-field-error')).toHaveTextContent(t('member.code.invalid'));
      expect(api.requestsTo(DELETE)).toHaveLength(0);
    });

    it('sends a new deletion code on request, in its own words', async () => {
      const api = stubApi();
      await openDeletionCodeScreen(api);

      await user().press(button(t('member.code.sendAgain')));

      expect(await screen.findByTestId('code-notice')).toHaveTextContent(
        'A new code is on its way. Any earlier code no longer works.',
      );
      expect(announcements().at(-1)).toBe(t('member.deleteAccount.code.sentAgain'));
      expect(api.requestsTo(DELETION_CODES)).toHaveLength(2);
      expect(api.requestsTo('POST /v1/sign-in/codes')).toHaveLength(0);
    });

    it('says by itself when the code has expired, and does not send it', async () => {
      const api = stubApi();
      await openDeletionCodeScreen(api);
      await user().type(codeField(), correctCode);

      await act(() => jest.advanceTimersByTimeAsync(10 * 60_000));
      await user().press(deleteButton());

      expect(screen.getByTestId('code-field-error')).toHaveTextContent(t('member.code.expired'));
      expect(api.requestsTo(DELETE)).toHaveLength(0);
      expect(api.sessionIsLive).toBe(true);
    });

    it.each<[string, (api: StubApi) => void, string]>([
      [
        'there is no network',
        (api) => api.on(DELETE, answers.noNetwork()),
        t('member.cannotConnect.body'),
      ],
      [
        'the service fails',
        (api) => api.on(DELETE, answers.error(500, 'internal_error')),
        t('member.error.unexpected'),
      ],
      [
        'the person must wait after wrong codes',
        (api) =>
          api.on(DELETE, answers.error(429, 'too_many_requests', { retryAfterSeconds: 120 })),
        'You have tried too many times. Please wait 2 minutes and try again.',
      ],
    ])('says so when %s, deletes nothing, and keeps the code', async (_name, arrange, message) => {
      const api = stubApi();
      await openDeletionCodeScreen(api);
      arrange(api);

      await user().type(codeField(), correctCode);
      await user().press(deleteButton());

      expect(await screen.findByTestId('code-field-error')).toHaveTextContent(message);
      expect(codeField()).toHaveDisplayValue(correctCode);
      expect(screen.queryByTestId('account-deleted-screen')).not.toBeOnTheScreen();
    });

    it('returns to sign-in, saying so, when the session ended before the code was entered', async () => {
      const api = stubApi();
      await openDeletionCodeScreen(api);
      api.endSession();

      await user().type(codeField(), correctCode);
      await user().press(deleteButton());

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
      expect(screen.getByText(t('member.signIn.again'))).toBeOnTheScreen();
      expect(screen.queryByTestId('account-deleted-screen')).not.toBeOnTheScreen();
    });
  });
});
