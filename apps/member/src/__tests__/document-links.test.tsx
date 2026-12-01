// Task 4.5 of add-terms-and-privacy-notice. Scenarios from
// specs/legal-documents, "The documents can be reached at any time": links
// to both documents on the sign-up, sign-in and account screens, opening the
// address the API served, and none when the service serves no documents.
// Run once as the Android app and once as the iOS app, where a link opens in
// the device's browser. Nobody has tried this on a device: that is part of
// the hands-on checks still owed.
import { createTranslator } from '@app/i18n';
import { screen, within } from '@testing-library/react-native';

import { openSignIn, openSignUp } from '../test-support/journeys';
import { renderApp, testPlatform } from '../test-support/renderApp';
import { openUrlSpy } from '../test-support/spies';
import type { StubApi } from '../test-support/stubApi';
import { currentDocuments, stubApi, supportedConfig } from '../test-support/stubApi';
import { user } from '../test-support/user';

const { t } = createTranslator('en');

/** Addresses that differ from the defaults, so that a link is seen to use what the API served. */
const servedDocuments = {
  terms: { version: '2027-01-terms', url: 'https://documents.example.org/terms?v=2027-01' },
  privacyNotice: {
    version: '2027-01-privacy',
    url: 'https://documents.example.org/privacy?v=2027-01',
  },
  ageDeclaration: currentDocuments.ageDeclaration,
};

const serving = (api: StubApi, documents: unknown) => {
  api.respondWithConfig({ ...supportedConfig, documents });
  return api;
};
const withoutDocuments = (api: StubApi) => {
  const { documents: _none, ...config } = supportedConfig;
  api.respondWithConfig(config);
  return api;
};

const termsLink = () => screen.getByRole('link', { name: t('member.documents.terms') });
const noticeLink = () => screen.getByRole('link', { name: t('member.documents.privacyNotice') });

async function openAccount(api: StubApi) {
  await renderApp(api, { path: '/account' });
  await screen.findByTestId('account-screen');
}

describe(`links to the terms and the privacy notice on ${testPlatform}`, () => {
  it.each([
    [
      'sign-up',
      async (documents: unknown) => {
        await openSignUp(serving(stubApi({ signedIn: false }), documents));
      },
    ],
    [
      'sign-in',
      async (documents: unknown) => {
        await openSignIn(serving(stubApi({ signedIn: false }), documents));
      },
    ],
    [
      'account',
      async (documents: unknown) => {
        await openAccount(serving(stubApi(), documents));
      },
    ],
  ] as const)(
    'on the %s screen, each opens in the device’s browser the address the API served',
    async (_name, open) => {
      await open(servedDocuments);

      await user().press(termsLink());
      await user().press(noticeLink());

      expect(openUrlSpy().mock.calls).toEqual([
        [servedDocuments.terms.url],
        [servedDocuments.privacyNotice.url],
      ]);
    },
  );

  it.each([
    [
      'sign-in',
      'sign-in-screen',
      async () => {
        await openSignIn(withoutDocuments(stubApi({ signedIn: false })));
      },
    ],
    [
      'account',
      'account-screen',
      async () => {
        await openAccount(withoutDocuments(stubApi()));
      },
    ],
  ] as const)(
    'on the %s screen, are not shown when the service serves no documents',
    async (_name, testId, open) => {
      await open();

      expect(screen.getByTestId(testId)).toBeOnTheScreen();
      expect(screen.queryByRole('link', { name: t('member.documents.terms') })).toBeNull();
      expect(screen.queryByRole('link', { name: t('member.documents.privacyNotice') })).toBeNull();
      expect(screen.queryByTestId('document-links')).toBeNull();
    },
  );

  it('are not shown either when an address the service gives is not a web address', async () => {
    await openSignIn(
      serving(stubApi({ signedIn: false }), {
        ...servedDocuments,
        terms: { version: '1', url: 'javascript:alert(1)' },
      }),
    );

    expect(screen.queryByTestId('document-links')).toBeNull();
    expect(openUrlSpy()).not.toHaveBeenCalled();
  });

  it('on the sign-in screen, come after how to reach us, as links a screen reader names', async () => {
    await openSignIn(serving(stubApi({ signedIn: false }), servedDocuments));

    const links = within(screen.getByTestId('document-links'));
    expect(
      links.getAllByRole('link').map((link) => link.props.accessibilityLabel as string),
    ).toEqual([t('member.documents.terms'), t('member.documents.privacyNotice')]);
    const order = screen
      .getByTestId('sign-in-screen')
      .queryAll((element) =>
        ['contact-reply-time', 'document-links'].includes(element.props.testID as string),
      )
      .map((element) => element.props.testID as string);
    expect(order).toEqual(['contact-reply-time', 'document-links']);
  });

  it('on the sign-up screen, are joined by what to do if a document does not open', async () => {
    await openSignUp(serving(stubApi({ signedIn: false }), servedDocuments));

    expect(screen.getByTestId('documents-cannot-open')).toHaveTextContent(
      'If a document does not open, wait until you can read it before you create your account. To ask for a copy, write to help@example.com.',
    );
  });

  it('leave the screen as it was when the device cannot open the address', async () => {
    openUrlSpy().mockRejectedValue(new Error('No Activity found to handle Intent'));
    await openAccount(serving(stubApi(), servedDocuments));

    await user().press(noticeLink());

    expect(screen.getByTestId('account-screen')).toBeOnTheScreen();
    expect(screen.getByTestId('account-screen')).not.toHaveTextContent('Intent', { exact: false });
  });
});
