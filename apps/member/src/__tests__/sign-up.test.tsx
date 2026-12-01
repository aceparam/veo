// Task 6.2: the sign-up screen. Scenarios from specs/member-account: "Notice
// on the screen", "One is missing", "Sign-up form"; from specs/member-sign-in:
// "Advice shown", "Not an email address"; and from specs/member-app-shell:
// "Error beside the field".
import {
  CLOSED_ACCOUNT_RETENTION_DAYS,
  EMAIL_SERVICE_COUNTRY,
  EMAIL_SERVICE_RETENTION_DAYS,
} from '@app/contract';
import { createTranslator } from '@app/i18n';
import { screen, within } from '@testing-library/react-native';

import {
  box,
  button,
  emailField,
  invitationCode,
  openSignUp,
  tickAllBoxes,
} from '../test-support/journeys';
import { wordsOf } from '../test-support/layout';
import { testPlatform } from '../test-support/renderApp';
import { announcements, openUrlSpy } from '../test-support/spies';
import type { StubApi } from '../test-support/stubApi';
import { answers, currentDocuments, stubApi, supportedConfig } from '../test-support/stubApi';
import { user } from '../test-support/user';

const { t } = createTranslator('en');

const CODES = 'POST /v1/sign-in/codes';
const sendMeACode = () => button(t('member.signUp.submit'));
const signedOutApi = () => stubApi({ signedIn: false });
const boxes = ['age', 'emailUse', 'terms'] as const;

/** What a complete sign-up sends: the address, the invitation, and the versions that were shown. */
const completeRequest = {
  email: 'asha@example.com',
  signUp: {
    invitationCode,
    agreements: {
      age18OrOver: currentDocuments.ageDeclaration.version,
      emailUse: currentDocuments.privacyNotice.version,
      terms: currentDocuments.terms.version,
    },
  },
};

describe(`the sign-up screen on ${testPlatform}`, () => {
  it('asks for an email address and nothing else to be typed', async () => {
    await openSignUp(signedOutApi());

    expect(screen.getByRole('header', { name: t('member.signUp.title') })).toBeOnTheScreen();
    expect(screen.getByText(t('member.signUp.intro'))).toBeOnTheScreen();
    expect(screen.getByText(t('member.email.label'))).toBeOnTheScreen();
    // One field: no name, phone number or date of birth is asked for.
    const fields = screen
      .getByTestId('sign-up-screen')
      .queryAll((element) => element.type === 'TextInput');
    expect(fields).toEqual([emailField()]);
    expect(screen.getAllByRole('button')).toEqual([sendMeACode()]);
  });

  it('advises a personal address beside the field', async () => {
    await openSignUp(signedOutApi());

    expect(screen.getByText(t('member.email.advice'))).toBeOnTheScreen();
    expect(emailField().props.accessibilityHint).toBe(t('member.email.advice'));
  });

  it('shows the short notice on the screen itself, above the boxes, with the contact address', async () => {
    await openSignUp(signedOutApi());

    const notice = within(screen.getByTestId('sign-up-notice'));
    expect(notice.getByRole('header', { name: 'What we do with your details' })).toBeOnTheScreen();
    // Who runs the service comes first. This build was given no name, so it
    // shows the placeholder the terms and the privacy notice show.
    expect(notice.getByTestId('sign-up-notice-who')).toHaveTextContent(
      `${t('product.name')} is run by one person, [full name].`,
    );
    // What is collected, what it is used for, how to withdraw, the contact
    // address and how to complain: all there, without following a link.
    expect(notice.getByText(t('member.signUp.notice.collected'))).toBeOnTheScreen();
    expect(notice.getByText(t('member.signUp.notice.use'))).toBeOnTheScreen();
    // Who delivers the emails, where, what it receives and for how long it
    // keeps each one: the country and the number come from the contract,
    // not from the wording.
    expect(EMAIL_SERVICE_COUNTRY).toBe('US');
    expect(EMAIL_SERVICE_RETENTION_DAYS).toBe(30);
    expect(
      notice.getByText(
        'A company in the United States delivers our emails. It receives your email address and keeps each email for up to 30 days.',
      ),
    ).toBeOnTheScreen();
    // How long a record stays after deletion comes from the contract: 180 days.
    expect(
      notice.getByText(t('member.signUp.notice.withdraw', { days: CLOSED_ACCOUNT_RETENTION_DAYS })),
    ).toBeOnTheScreen();
    expect(
      notice.getByText(/we keep a small record for up to 180 days and then delete it/),
    ).toBeOnTheScreen();
    expect(notice.queryByText(/\{|\}/)).toBeNull();
    expect(notice.getByText('Our address for questions is help@example.com.')).toBeOnTheScreen();
    expect(notice.getByText(t('member.signUp.notice.complain'))).toBeOnTheScreen();

    // Before anything is agreed to: the notice comes ahead of the first box.
    const order = screen
      .getByTestId('sign-up-screen')
      .queryAll((element) =>
        ['sign-up-notice', 'age18OrOver-box'].includes(element.props.testID as string),
      )
      .map((element) => element.props.testID as string);
    expect(order).toEqual(['sign-up-notice', 'age18OrOver-box']);
    // And the person is not asked to accept it: no box belongs to the notice.
    expect(notice.queryAllByRole('checkbox')).toEqual([]);
  });

  it('links to the full privacy notice and to the terms, at the addresses the API gave', async () => {
    await openSignUp(signedOutApi());

    await user().press(screen.getByRole('link', { name: 'Read the full privacy notice' }));
    await user().press(screen.getByRole('link', { name: 'Read the terms' }));

    expect(openUrlSpy().mock.calls).toEqual([
      [currentDocuments.privacyNotice.url],
      [currentDocuments.terms.url],
    ]);
    // Reading a document does not disturb the form.
    expect(screen.getByTestId('sign-up-screen')).toBeOnTheScreen();
  });

  it('stays on the screen, showing nothing technical, when a document cannot be opened', async () => {
    openUrlSpy().mockRejectedValue(new Error('No Activity found to handle Intent'));
    await openSignUp(signedOutApi());

    await user().press(screen.getByRole('link', { name: t('member.documents.terms') }));

    expect(screen.getByTestId('sign-up-screen')).not.toHaveTextContent('Intent', { exact: false });
  });

  it('shows three separate boxes, none ticked in advance', async () => {
    await openSignUp(signedOutApi());

    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    expect(box('age')).toHaveAccessibleName('I am 18 years old or older.');
    expect(box('emailUse')).toHaveAccessibleName(t('member.signUp.emailUse.label'));
    expect(box('terms')).toHaveAccessibleName('I accept the terms.');
    for (const key of boxes) expect(box(key)).not.toBeChecked();
  });

  it('ticks and unticks a box when it is pressed', async () => {
    await openSignUp(signedOutApi());

    await user().press(box('terms'));
    expect(box('terms')).toBeChecked();
    expect(box('age')).not.toBeChecked();

    await user().press(box('terms'));
    expect(box('terms')).not.toBeChecked();
  });

  describe('when a box is missing', () => {
    it.each(boxes)('names the %s box beside it and asks the API for nothing', async (missing) => {
      const api = signedOutApi();
      await openSignUp(api);
      await user().type(emailField(), 'asha@example.com');
      for (const key of boxes) if (key !== missing) await user().press(box(key));

      await user().press(sendMeACode());

      const message = t(`member.signUp.${missing}.missing`);
      const name = missing === 'age' ? 'age18OrOver' : missing;
      expect(screen.getByTestId(`${name}-box-error`)).toHaveTextContent(message);
      expect(announcements().at(-1)).toBe(message);
      expect(box(missing).props.accessibilityHint).toBe(message);
      // Only the missing one is named.
      expect(screen.queryAllByText(/^Tick this box/).map(wordsOf)).toEqual([message]);
      expect(api.requestsTo(CODES)).toHaveLength(0);
      expect(screen.getByTestId('sign-up-screen')).toBeOnTheScreen();

      // Nothing typed or ticked is lost.
      expect(emailField()).toHaveDisplayValue('asha@example.com');
      for (const key of boxes) {
        if (key === missing) expect(box(key)).not.toBeChecked();
        else expect(box(key)).toBeChecked();
      }
    });

    it('removes the message as soon as the box is ticked', async () => {
      await openSignUp(signedOutApi());
      await user().press(sendMeACode());
      expect(screen.getByTestId('terms-box-error')).toBeOnTheScreen();

      await user().press(box('terms'));

      expect(screen.queryByTestId('terms-box-error')).not.toBeOnTheScreen();
      expect(screen.getByTestId('age18OrOver-box-error')).toBeOnTheScreen();
    });
  });

  it('says everything that is wrong at once, each beside its own field', async () => {
    const api = signedOutApi();
    await openSignUp(api);
    await user().type(emailField(), 'asha');

    await user().press(sendMeACode());

    expect(screen.getByTestId('email-field-error')).toHaveTextContent(t('member.email.invalid'));
    expect(screen.getByTestId('age18OrOver-box-error')).toHaveTextContent(
      'Tick this box to confirm that you are 18 or older.',
    );
    expect(screen.getByTestId('emailUse-box-error')).toHaveTextContent(
      t('member.signUp.emailUse.missing'),
    );
    expect(screen.getByTestId('terms-box-error')).toHaveTextContent(
      'Tick this box to accept the terms.',
    );
    expect(announcements().at(-1)).toBe(
      [
        t('member.email.invalid'),
        t('member.signUp.age.missing'),
        t('member.signUp.emailUse.missing'),
        t('member.signUp.terms.missing'),
      ].join(' '),
    );
    expect(api.requestsTo(CODES)).toHaveLength(0);
    expect(emailField()).toHaveDisplayValue('asha');
  });

  it('refuses text that is not an email address beside the field, keeping the ticks', async () => {
    const api = signedOutApi();
    await openSignUp(api);
    await user().type(emailField(), 'asha at example.com');
    await tickAllBoxes();

    await user().press(sendMeACode());

    expect(screen.getByTestId('email-field-error')).toHaveTextContent(
      'Enter an email address, for example name@example.com.',
    );
    expect(announcements().at(-1)).toBe(t('member.email.invalid'));
    expect(api.requestsTo(CODES)).toHaveLength(0);
    expect(emailField()).toHaveDisplayValue('asha at example.com');
    for (const key of boxes) expect(box(key)).toBeChecked();
  });

  it.each(['a<b>,c;d@x.test', 'victim@x.com,foo.bar', 'ashá@example.com'])(
    'refuses an address with characters the service does not accept, beside the field: %p',
    async (typed) => {
      const api = signedOutApi();
      await openSignUp(api);
      await user().type(emailField(), typed);
      await tickAllBoxes();

      await user().press(sendMeACode());

      expect(screen.getByTestId('email-field-error')).toHaveTextContent(t('member.email.invalid'));
      expect(api.requestsTo(CODES)).toHaveLength(0);
      expect(emailField()).toHaveDisplayValue(typed);
    },
  );

  it('sends the address, the invitation and the versions that were shown, then asks for the code', async () => {
    const api = signedOutApi();
    await openSignUp(api);
    await user().type(emailField(), 'asha@example.com');
    await tickAllBoxes();

    await user().press(sendMeACode());

    expect(await screen.findByRole('header', { name: t('member.code.title') })).toBeOnTheScreen();
    expect(api.requestsTo(CODES).map(({ body }) => body)).toEqual([completeRequest]);
    // Consent to email use is recorded at the privacy notice's version.
    expect(completeRequest.signUp.agreements).toEqual({
      age18OrOver: '2026-11-age',
      emailUse: '2026-11-privacy',
      terms: '2026-11-terms',
    });
  });

  describe('when the request does not succeed', () => {
    it.each<[string, (api: StubApi) => void, string]>([
      [
        'too many requests were made',
        (api) =>
          api.on(CODES, answers.error(429, 'too_many_requests', { retryAfterSeconds: 1800 })),
        'You have tried too many times. Please wait 30 minutes and try again.',
      ],
      [
        'there is no network',
        (api) => api.on(CODES, answers.noNetwork()),
        t('member.cannotConnect.body'),
      ],
      [
        'the service fails',
        (api) => api.on(CODES, answers.error(500, 'internal_error')),
        t('member.error.unexpected'),
      ],
    ])('says so when %s, and loses nothing typed or ticked', async (_name, arrange, message) => {
      const api = signedOutApi();
      arrange(api);
      await openSignUp(api);
      await user().type(emailField(), 'asha@example.com');
      await tickAllBoxes();

      await user().press(sendMeACode());

      expect(await screen.findByTestId('sign-up-problem')).toHaveTextContent(message);
      expect(announcements().at(-1)).toBe(message);
      expect(emailField()).toHaveDisplayValue('asha@example.com');
      for (const key of boxes) expect(box(key)).toBeChecked();

      // Trying again needs nothing typed or ticked again.
      api.reset(CODES);
      await user().press(sendMeACode());
      expect(await screen.findByTestId('code-screen')).toBeOnTheScreen();
    });

    it('says the address is not one when the API names it as refused', async () => {
      const api = signedOutApi();
      api.on(
        CODES,
        answers.error(400, 'invalid_request', { fields: [{ field: 'email', message: 'Invalid' }] }),
      );
      await openSignUp(api);
      await user().type(emailField(), 'asha@example.com');
      await tickAllBoxes();

      await user().press(sendMeACode());

      expect(await screen.findByTestId('email-field-error')).toHaveTextContent(
        t('member.email.invalid'),
      );
      for (const key of boxes) expect(box(key)).toBeChecked();
    });

    it('asks the person to read and tick again when the documents changed while the screen was open, and then sends the new versions', async () => {
      const api = signedOutApi();
      api.on(
        CODES,
        answers.error(400, 'invalid_request', {
          fields: [{ field: 'signUp.agreements.terms', message: 'Not the current version' }],
        }),
      );
      await openSignUp(api);
      await user().type(emailField(), 'asha@example.com');
      await tickAllBoxes();

      // The terms are replaced while the person is filling in the form.
      const newTerms = { version: '2026-12-terms', url: 'https://documents.example.com/terms-2' };
      api.respondWithConfig({
        ...supportedConfig,
        documents: { ...currentDocuments, terms: newTerms },
      });
      await user().press(sendMeACode());

      const message = t('member.signUp.outOfDate');
      expect(await screen.findByTestId('sign-up-problem')).toHaveTextContent(message);
      expect(message).toMatch(/have changed since you opened this page/);
      expect(announcements().at(-1)).toBe(message);
      // The address stays. The boxes are cleared: what they were ticked for has changed.
      expect(emailField()).toHaveDisplayValue('asha@example.com');
      for (const key of boxes) expect(box(key)).not.toBeChecked();

      // The link now leads to the new terms, and ticking again sends its version.
      await user().press(screen.getByRole('link', { name: t('member.documents.terms') }));
      expect(openUrlSpy().mock.calls.at(-1)).toEqual([newTerms.url]);
      api.reset(CODES);
      await tickAllBoxes();
      await user().press(sendMeACode());

      await screen.findByTestId('code-screen');
      expect(api.requestsTo(CODES).at(-1)?.body).toEqual({
        ...completeRequest,
        signUp: {
          invitationCode,
          agreements: { ...completeRequest.signUp.agreements, terms: '2026-12-terms' },
        },
      });
    });
  });

  it('keeps the address and the ticks when the person comes back from the code screen to change the address', async () => {
    const api = signedOutApi();
    await openSignUp(api);
    await user().type(emailField(), 'asha@exmaple.com');
    await tickAllBoxes();
    await user().press(sendMeACode());
    await screen.findByTestId('code-screen');

    await user().press(button(t('member.code.changeEmail')));

    expect(await screen.findByTestId('sign-up-screen')).toBeOnTheScreen();
    expect(emailField()).toHaveDisplayValue('asha@exmaple.com');
    for (const key of boxes) expect(box(key)).toBeChecked();
  });

  it('leads a person who already has an account to sign-in', async () => {
    const app = await openSignUp(signedOutApi());

    await user().press(screen.getByRole('link', { name: 'I already have an account' }));

    expect(await screen.findByTestId('sign-in-screen')).toBeOnTheScreen();
    expect(app.getPathname()).toBe('/');
  });
});
