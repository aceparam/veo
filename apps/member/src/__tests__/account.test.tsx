// Task 6.4: the account screen and signing out. Scenarios from
// specs/member-account ("Account screen") and specs/member-sign-in ("Sign out").
import { createTranslator } from '@app/i18n';
import { screen, within } from '@testing-library/react-native';

import { button } from '../test-support/journeys';
import { everythingSaidIn } from '../test-support/layout';
import type { RenderAppOptions } from '../test-support/renderApp';
import { renderApp, testPlatform } from '../test-support/renderApp';
import { announcements } from '../test-support/spies';
import type { StubApi } from '../test-support/stubApi';
import { answers, memberAccount, stubApi } from '../test-support/stubApi';
import { user } from '../test-support/user';

const { t } = createTranslator('en');

const SIGN_OUT = 'DELETE /v1/sign-in/sessions/current';
const signOutButton = () => button(t('member.account.signOut'));

async function openAccount(api: StubApi, options: RenderAppOptions = {}) {
  const app = await renderApp(api, { path: '/account', ...options });
  await screen.findByTestId('account-screen');
  return app;
}

describe(`the account screen on ${testPlatform}`, () => {
  it('shows the email address the person signed up with and the date they joined', async () => {
    await openAccount(stubApi());

    expect(screen.getByRole('header', { name: 'Your account' })).toBeOnTheScreen();
    expect(screen.getByText('Email address')).toBeOnTheScreen();
    expect(screen.getByTestId('account-email')).toHaveTextContent(memberAccount.email);
    // Written out in full, not as the API's timestamp.
    expect(screen.getByTestId('account-joined')).toHaveTextContent('Joined on December 1, 2026');
  });

  it('shows the three things they agreed to, each with its date and version', async () => {
    await openAccount(stubApi());

    expect(screen.getByRole('header', { name: 'What you agreed to' })).toBeOnTheScreen();
    const expected = {
      age18OrOver: ['You declared that you are 18 years old or older.', '2026-11-age'],
      emailUse: [t('member.account.agreements.emailUse'), '2026-11-privacy'],
      terms: ['You accepted the terms.', '2026-11-terms'],
    } as const;
    for (const [kind, [statement, version]] of Object.entries(expected)) {
      const agreement = screen.getByTestId(`agreement-${kind}`);
      expect(everythingSaidIn(agreement)).toEqual([
        statement,
        `On December 1, 2026. Version ${version}.`,
      ]);
    }
  });

  it('shows each agreement at its own date and version', async () => {
    const api = stubApi();
    api.on(
      'GET /v1/account',
      answers.json(200, {
        ...memberAccount,
        joinedAt: '2026-12-14T12:00:00.000Z',
        agreements: {
          age18OrOver: { version: 'age-1', acceptedAt: '2026-12-14T12:00:00.000Z' },
          emailUse: { version: 'privacy-3', acceptedAt: '2027-01-02T12:00:00.000Z' },
          terms: { version: 'terms-2', acceptedAt: '2027-02-03T12:00:00.000Z' },
        },
      }),
    );
    await openAccount(api);

    expect(screen.getByTestId('account-joined')).toHaveTextContent('Joined on December 14, 2026');
    const when = (kind: string) =>
      within(screen.getByTestId(`agreement-${kind}`)).getByText(/^On /);
    expect(when('age18OrOver')).toHaveTextContent('On December 14, 2026. Version age-1.');
    expect(when('emailUse')).toHaveTextContent('On January 2, 2027. Version privacy-3.');
    expect(when('terms')).toHaveTextContent('On February 3, 2027. Version terms-2.');
  });

  it('says of a draft version that it is a draft that has not been published, and of the others what it always did', async () => {
    const api = stubApi();
    api.on(
      'GET /v1/account',
      answers.json(200, {
        ...memberAccount,
        agreements: {
          age18OrOver: { version: 'age-1', acceptedAt: '2026-12-01T09:30:00.000Z' },
          emailUse: { version: 'draft-8', acceptedAt: '2026-12-01T09:30:00.000Z' },
          terms: { version: 'draft-3', acceptedAt: '2026-12-01T09:30:00.000Z' },
        },
      }),
    );
    await openAccount(api);

    const when = (kind: string) =>
      within(screen.getByTestId(`agreement-${kind}`)).getByText(/^On /);
    expect(when('terms')).toHaveTextContent(
      'On December 1, 2026. Version draft-3, a draft that has not been published.',
    );
    expect(when('emailUse')).toHaveTextContent(
      t('member.account.agreements.whenDraft', {
        date: 'December 1, 2026',
        version: 'draft-8',
      }),
    );
    // A published version is worded as before, with nothing about drafts.
    expect(when('age18OrOver')).toHaveTextContent('On December 1, 2026. Version age-1.');
    expect(when('age18OrOver')).not.toHaveTextContent(/draft/);
  });

  it('says how to reach us, and how to ask for a copy of what we hold, with the contact address', async () => {
    await openAccount(stubApi());

    expect(screen.getByTestId('account-contact')).toHaveTextContent(
      'To get a copy of what we hold about you, or to ask a question, write to us at help@example.com.',
    );
    expect(screen.getByTestId('account-contact')).toHaveTextContent(
      t('member.account.contact', { contactAddress: 'help@example.com' }),
    );
  });

  it('shows the contact address the app was built with, the one setting the sign-in screen shows too', async () => {
    await openAccount(stubApi(), {
      environment: { contact: { email: 'support@example.com', replyDays: 2 } },
    });

    expect(screen.getByTestId('account-contact')).toHaveTextContent(
      'To get a copy of what we hold about you, or to ask a question, write to us at support@example.com.',
    );
  });

  it('offers signing out, deleting the account, and the way back to home', async () => {
    await openAccount(stubApi());

    expect(screen.getAllByRole('button')).toEqual([signOutButton()]);
    expect(screen.getByRole('link', { name: 'Delete your account' })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: 'Back to home' })).toBeOnTheScreen();
  });

  it('goes back to the home screen', async () => {
    const app = await openAccount(stubApi());

    await user().press(screen.getByRole('link', { name: t('member.account.home') }));

    expect(await screen.findByTestId('home-screen')).toBeOnTheScreen();
    expect(app.getPathname()).toBe('/');
  });

  it('leads to the delete-account screen, where nothing is deleted yet', async () => {
    const api = stubApi();
    const app = await openAccount(api);

    await user().press(screen.getByRole('link', { name: t('member.account.delete') }));

    expect(await screen.findByTestId('delete-account-screen')).toBeOnTheScreen();
    expect(app.getPathname()).toBe('/delete-account');
    expect(api.requestsTo('DELETE /v1/account')).toHaveLength(0);
    expect(api.sessionIsLive).toBe(true);
  });

  it('announces the screen to the screen reader', async () => {
    await openAccount(stubApi());

    expect(announcements().at(-1)).toBe(t('member.account.title'));
  });

  describe('signing out', () => {
    it('ends the session on the server and shows the sign-in screen, with no message about signing in again', async () => {
      const api = stubApi();
      const app = await openAccount(api);

      await user().press(signOutButton());

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
      expect(app.getPathname()).toBe('/');
      expect(api.requestsTo(SIGN_OUT)).toHaveLength(1);
      expect(api.sessionIsLive).toBe(false);
      expect(screen.queryByText(t('member.signIn.again'))).not.toBeOnTheScreen();
      expect(announcements()).not.toContain(
        `${t('member.signIn.again')} ${t('member.signIn.title')}`,
      );
    });

    it('says it is being sent, and cannot be sent twice', async () => {
      const api = stubApi();
      api.on(SIGN_OUT, answers.never());
      await openAccount(api);

      await user().press(signOutButton());

      expect(screen.getByText(t('member.form.sending'))).toBeOnTheScreen();
      expect(signOutButton()).toBeDisabled();
      await user().press(signOutButton());
      expect(api.requestsTo(SIGN_OUT)).toHaveLength(1);
    });

    it('shows the sign-in screen, still with no message, when the session had already ended', async () => {
      const api = stubApi();
      await openAccount(api);
      api.endSession();

      await user().press(signOutButton());

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
      // The person asked to be signed out, so being signed out is not news.
      expect(screen.queryByText(t('member.signIn.again'))).not.toBeOnTheScreen();
    });

    it('signs the device out even when the service cannot be reached', async () => {
      const api = stubApi();
      await openAccount(api);
      api.on(SIGN_OUT, answers.noNetwork());

      await user().press(signOutButton());

      // On Android and iOS the token is removed whatever the answer.
      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
      expect(screen.queryByText(t('member.signIn.again'))).not.toBeOnTheScreen();
    });

    it('on web, says it could not sign out when the service cannot be reached, because the browser still holds the session', async () => {
      const api = stubApi();
      await openAccount(api, { environment: { platform: 'web' } });
      api.on(SIGN_OUT, answers.noNetwork());

      await user().press(signOutButton());

      expect(await screen.findByTestId('account-problem')).toHaveTextContent(
        t('member.cannotConnect.body'),
      );
      expect(announcements().at(-1)).toBe(t('member.cannotConnect.body'));
      expect(screen.getByTestId('account-screen')).toBeOnTheScreen();

      // Trying again once the connection is back signs out.
      api.reset(SIGN_OUT);
      await user().press(signOutButton());
      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
      expect(api.sessionIsLive).toBe(false);
    });

    it('stays signed out when the app is opened again', async () => {
      const api = stubApi();
      const app = await openAccount(api);
      await user().press(signOutButton());
      await screen.findByTestId('sign-in-screen');
      await app.unmount();

      // Opened again, with whatever the app left in the device's storage.
      await renderApp(api);

      expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
    });
  });
});
