// Every screen of the app, and each state of a screen that shows something
// more (a message beside a field, a notice), with the steps that bring it up.
// The tests that must hold for every screen run over this list, so a new
// screen is covered by adding it here.
import { createTranslator } from '@app/i18n';
import { screen } from '@testing-library/react-native';

import { InvitationFlow } from '../flows/InvitationFlow';
import {
  button,
  codeField,
  emailField,
  invitationCode,
  invitationField,
  openCodeScreen,
  openInvitation,
  openSignIn,
  openSignUp,
} from './journeys';
import { renderApp } from './renderApp';
import type { StubApiOptions } from './stubApi';
import {
  answers,
  correctCode,
  memberAccount,
  otherProfiles,
  ownProfileId,
  stubApi,
  wrongCode,
} from './stubApi';
import { user } from './user';

const { t } = createTranslator('en');

export interface ScreenCase {
  readonly name: string;
  readonly testID: string;
  /** Brings the screen up, as a person would. */
  readonly open: () => Promise<unknown>;
  /** The messages about what is wrong that this state shows, which must have been announced. */
  readonly errors?: readonly string[];
  /** What the screen shows that is not wording: values the person typed or the account holds. */
  readonly values?: readonly string[];
}

const email = memberAccount.email;
const signedOut = () => stubApi({ signedIn: false });

async function openDeleteAccount() {
  const api = stubApi();
  await renderApp(api, { path: '/delete-account' });
  await screen.findByTestId('delete-account-screen');
  return api;
}

async function openDeletionCode() {
  const api = await openDeleteAccount();
  await user().press(button(t('member.deleteAccount.sendCode')));
  await screen.findByTestId('delete-account-code-screen');
  return api;
}

/** The screens added with sign-in, each as it first appears and in its states with messages. */
export const signInScreenCases: readonly ScreenCase[] = [
  {
    name: 'home',
    testID: 'home-screen',
    open: () => renderApp(stubApi()),
  },
  {
    name: 'sign-in',
    testID: 'sign-in-screen',
    open: () => openSignIn(signedOut()),
  },
  {
    name: 'sign-in, after the session ended during use',
    testID: 'sign-in-screen',
    open: async () => {
      const api = await openDeleteAccount();
      api.endSession();
      await user().press(button(t('member.deleteAccount.sendCode')));
      await screen.findByTestId('sign-in-again');
    },
  },
  {
    name: 'sign-in, with an address that is not one',
    testID: 'sign-in-screen',
    open: async () => {
      await openSignIn(signedOut());
      await user().type(emailField(), 'asha');
      await user().press(button(t('member.signIn.submit')));
    },
    errors: [t('member.email.invalid')],
  },
  {
    name: 'sign-in, after too many requests',
    testID: 'sign-in-screen',
    open: async () => {
      const api = signedOut();
      api.on('POST /v1/sign-in/codes', answers.error(429, 'too_many_requests'));
      await openSignIn(api);
      await user().type(emailField(), email);
      await user().press(button(t('member.signIn.submit')));
      await screen.findByTestId('sign-in-problem');
    },
    errors: [t('member.error.tooManyRequests.later')],
  },
  {
    name: 'code entry',
    testID: 'code-screen',
    open: () => openCodeScreen(signedOut(), email),
  },
  {
    name: 'code entry, with a code that was not accepted',
    testID: 'code-screen',
    open: async () => {
      await openCodeScreen(signedOut(), email);
      await user().type(codeField(), wrongCode);
      await user().press(button(t('member.code.submit')));
      await screen.findByTestId('code-field-error');
    },
    errors: [t('member.code.notAccepted')],
  },
  {
    name: 'code entry, after a new code was sent',
    testID: 'code-screen',
    open: async () => {
      await openCodeScreen(signedOut(), email);
      await user().press(button(t('member.code.sendAgain')));
      await screen.findByTestId('code-notice');
    },
  },
  {
    name: 'invitation',
    testID: 'invitation-screen',
    open: () => openInvitation(signedOut()),
  },
  {
    name: 'invitation, with no code entered',
    testID: 'invitation-screen',
    open: async () => {
      await openInvitation(signedOut());
      await user().press(button(t('member.invitation.submit')));
    },
    errors: [t('member.invitation.codeMissing')],
  },
  {
    name: 'invitation, while a code from the link is checked',
    testID: 'invitation-checking-screen',
    open: async () => {
      const api = signedOut();
      api.on('POST /v1/invitations/check', answers.never());
      await renderApp(api, {
        storedToken: null,
        children: <InvitationFlow codeFromLink={invitationCode} />,
      });
      await screen.findByTestId('invitation-checking-screen');
    },
  },
  {
    name: 'invitation no longer valid',
    testID: 'invitation-not-valid-screen',
    open: async () => {
      const api = signedOut();
      api.on('POST /v1/invitations/check', answers.error(400, 'invitation_not_valid'));
      await openInvitation(api);
      await user().paste(invitationField(), invitationCode);
      await user().press(button(t('member.invitation.submit')));
      await screen.findByTestId('invitation-not-valid-screen');
    },
  },
  {
    name: 'sign-up',
    testID: 'sign-up-screen',
    open: () => openSignUp(signedOut()),
  },
  {
    name: 'sign-up, with everything missing',
    testID: 'sign-up-screen',
    open: async () => {
      await openSignUp(signedOut());
      await user().press(button(t('member.signUp.submit')));
    },
    errors: [
      t('member.email.invalid'),
      t('member.signUp.age.missing'),
      t('member.signUp.emailUse.missing'),
      t('member.signUp.terms.missing'),
    ],
  },
  {
    name: 'sign-up unavailable',
    testID: 'sign-up-unavailable-screen',
    open: async () => {
      const api = signedOut();
      api.respondWithConfig({
        minimumVersions: { android: '1.0.0', ios: '1.0.0' },
        featureFlags: {},
      });
      await renderApp(api, { path: '/invitation' });
      await screen.findByTestId('sign-up-unavailable-screen');
    },
  },
  {
    name: 'account',
    testID: 'account-screen',
    open: async () => {
      await renderApp(stubApi(), { path: '/account' });
      await screen.findByTestId('account-screen');
    },
    values: [email],
  },
  {
    // Every version the pilot holds today is a draft, and the screen says so.
    name: 'account, with draft versions',
    testID: 'account-screen',
    open: async () => {
      const api = stubApi();
      const at = memberAccount.agreements.terms.acceptedAt;
      api.on(
        'GET /v1/account',
        answers.json(200, {
          ...memberAccount,
          agreements: {
            age18OrOver: { version: 'draft-1', acceptedAt: at },
            emailUse: { version: 'draft-8', acceptedAt: at },
            terms: { version: 'draft-3', acceptedAt: at },
          },
        }),
      );
      await renderApp(api, { path: '/account' });
      await screen.findByTestId('account-screen');
    },
    values: [email],
  },
  {
    name: 'delete account',
    testID: 'delete-account-screen',
    open: openDeleteAccount,
  },
  {
    name: 'delete account, code entry',
    testID: 'delete-account-code-screen',
    open: openDeletionCode,
  },
  {
    name: 'delete account, with a wrong confirmation code',
    testID: 'delete-account-code-screen',
    open: async () => {
      await openDeletionCode();
      await user().type(codeField(), wrongCode);
      await user().press(button(t('member.deleteAccount.code.submit')));
      await screen.findByTestId('code-field-error');
    },
    errors: [t('member.code.notAccepted')],
  },
  {
    name: 'account deleted',
    testID: 'account-deleted-screen',
    open: async () => {
      await openDeletionCode();
      await user().type(codeField(), correctCode);
      await user().press(button(t('member.deleteAccount.code.submit')));
      await screen.findByTestId('account-deleted-screen');
    },
  },
];

const others = otherProfiles;
const ownProfile = { id: ownProfileId, displayName: 'Asha Rao', role: 'Engineer' };
const profileValues = [
  ...others.flatMap((profile) => [
    profile.displayName,
    profile.formerEmployer ?? '',
    profile.role ?? '',
    String(profile.yearLeft ?? ''),
  ]),
  ownProfile.displayName,
  ownProfile.role,
].filter((value) => value !== '');

async function openProfileScreen(options: StubApiOptions = {}) {
  const api = stubApi({ profilesOn: true, ...options });
  await renderApp(api, { path: '/profile' });
  await screen.findByTestId('profile-screen');
  return api;
}

async function openMembers(options: StubApiOptions = {}) {
  const api = stubApi({ profilesOn: true, others, ...options });
  await renderApp(api, { path: '/members' });
  return api;
}

/** The screens added with profiles (add-member-profiles), while profiles are on. */
export const profileScreenCases: readonly ScreenCase[] = [
  {
    name: 'home, with profiles on',
    testID: 'home-screen',
    open: async () => {
      await renderApp(stubApi({ profilesOn: true }));
      await screen.findByTestId('home-screen');
    },
  },
  {
    name: 'account, with the agreement to show a profile',
    testID: 'account-screen',
    open: async () => {
      await renderApp(stubApi({ profilesOn: true, ownProfile }), { path: '/account' });
      await screen.findByTestId('agreement-profileShownToMembers');
    },
    values: [email],
  },
  {
    name: 'your profile, the first time',
    testID: 'profile-screen',
    open: () => openProfileScreen(),
  },
  {
    name: 'your profile, saved with nothing filled in',
    testID: 'profile-screen',
    open: async () => {
      await openProfileScreen();
      await user().press(button(t('member.profile.save')));
      await screen.findByTestId('profile-displayName-field-error');
    },
    errors: [t('member.profile.error.nameMissing'), t('member.profile.agreement.missing')],
  },
  {
    name: 'your profile, saved',
    testID: 'profile-screen',
    open: async () => {
      await openProfileScreen({ ownProfile });
      await user().press(button(t('member.profile.save')));
      await screen.findByTestId('profile-notice');
    },
    values: profileValues,
  },
  {
    name: 'your profile, asking before deleting',
    testID: 'profile-screen',
    open: async () => {
      await openProfileScreen({ ownProfile });
      await user().press(button(t('member.profile.delete')));
      await screen.findByTestId('delete-profile-confirmation');
    },
    values: profileValues,
  },
  {
    name: 'your profile, when it cannot be read',
    testID: 'profile-loading-screen',
    open: async () => {
      const api = stubApi({ profilesOn: true });
      api.on('GET /v1/profile', answers.noNetwork());
      await renderApp(api, { path: '/profile' });
      await screen.findByText(t('member.profile.retry'));
    },
  },
  {
    name: 'members',
    testID: 'members-screen',
    open: async () => {
      await openMembers();
      await screen.findByTestId('members-count');
    },
    values: profileValues,
  },
  {
    name: 'members, none yet',
    testID: 'members-screen',
    open: async () => {
      await openMembers({ others: [] });
      await screen.findByTestId('members-empty');
    },
  },
  {
    name: 'members, when the list cannot be read',
    testID: 'members-screen',
    open: async () => {
      const api = stubApi({ profilesOn: true });
      api.on('GET /v1/members', answers.noNetwork());
      await renderApp(api, { path: '/members' });
      await screen.findByTestId('members-problem');
    },
  },
  {
    name: 'one profile',
    testID: 'member-profile-screen',
    open: async () => {
      await renderApp(stubApi({ profilesOn: true, others }), { path: '/members/p-3' });
      await screen.findByTestId('member-profile-screen');
    },
    values: profileValues,
  },
  {
    name: 'one profile, not available',
    testID: 'member-profile-not-available-screen',
    open: async () => {
      await renderApp(stubApi({ profilesOn: true, others }), { path: '/members/p-404' });
      await screen.findByTestId('member-profile-not-available-screen');
    },
  },
];
