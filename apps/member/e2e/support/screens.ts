import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

import type { StubApi, StubApiOptions } from './api';
import {
  answers,
  correctCode,
  invitationCode,
  memberAccount,
  otherProfiles,
  ownProfileId,
  stubApi,
  wrongCode,
} from './api';
import { responsibleName, t } from './wording';

/**
 * One state of the web app: a screen as it first appears, or as it looks
 * after something happened on it (a message beside a field, a notice). The
 * tests that must hold for every screen run over the lists below, so a new
 * screen is covered by adding it here.
 */
export interface ScreenState {
  readonly name: string;
  readonly testId: string;
  /** Whether the person has a session when the page opens. */
  readonly signedIn: boolean;
  /** What else the stand-in for the API starts with: profiles on, profiles held. */
  readonly stub?: Omit<StubApiOptions, 'signedIn'>;
  /** Changes what the API answers, before the page opens. */
  readonly arrange?: (api: StubApi) => void;
  /** The address the page is opened at. */
  readonly path: string;
  /** What the person does after the page has opened, to bring this state up. */
  readonly steps?: (page: Page, api: StubApi) => Promise<void>;
  /** Everything the screen says, in the order it appears. */
  readonly text: readonly string[];
  /** What the screen reader was last told when the screen is in this state. */
  readonly announcement: string;
}

const email = memberAccount.email;
const joined = 'December 1, 2026';

export const field = (page: Page, label: string): Locator =>
  page.getByRole('textbox', { name: label, exact: true });
export const button = (page: Page, label: string): Locator =>
  page.getByRole('button', { name: label, exact: true });
export const link = (page: Page, label: string): Locator =>
  page.getByRole('link', { name: label, exact: true });
export const box = (page: Page, key: 'age' | 'emailUse' | 'terms'): Locator =>
  page.getByRole('checkbox', { name: t(`member.signUp.${key}.label`), exact: true });

/** Presses a control the way the device would: a tap on a touch screen, a click otherwise. */
export async function press(page: Page, control: Locator): Promise<void> {
  const hasTouch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  if (hasTouch) await control.tap();
  else await control.click();
}

/** Signed out, on the sign-in screen: types the address and asks for a code. */
export async function askForCode(page: Page, address: string = email): Promise<void> {
  await field(page, t('member.email.label')).fill(address);
  await press(page, button(page, t('member.signIn.submit')));
  await expect(page.getByTestId('code-screen')).toBeVisible();
}

/** On the sign-up screen: types the address, ticks the three boxes and asks for a code. */
export async function completeSignUp(page: Page, address: string = email): Promise<void> {
  await field(page, t('member.email.label')).fill(address);
  for (const key of ['age', 'emailUse', 'terms'] as const) await press(page, box(page, key));
  await press(page, button(page, t('member.signUp.submit')));
  await expect(page.getByTestId('code-screen')).toBeVisible();
}

/** On a code screen: types the code and presses the main button. */
export async function enterCode(page: Page, code: string, submitLabel: string): Promise<void> {
  await field(page, t('member.code.label')).fill(code);
  await press(page, button(page, submitLabel));
}

const emailFieldText = [t('member.email.label'), t('member.email.advice')];
const contactText = [
  t('member.contact.address', { contactAddress: 'help@example.com' }),
  t('member.contact.replyTime.many', { days: 2 }),
];
/** The links to the two documents, on the sign-in and account screens. */
const documentLinksText = [t('member.documents.terms'), t('member.documents.privacyNotice')];
const signInText = (extra: { again?: boolean; emailError?: string; problem?: string } = {}) => [
  t('member.signIn.title'),
  ...(extra.again ? [t('member.signIn.again')] : []),
  t('member.signIn.intro'),
  ...emailFieldText,
  ...(extra.emailError ? [extra.emailError] : []),
  ...(extra.problem ? [extra.problem] : []),
  t('member.signIn.submit'),
  t('member.signIn.invitationNote'),
  t('member.signIn.invitation'),
  ...contactText,
  ...documentLinksText,
];
const codeText = (extra: { error?: string; notice?: string } = {}) => [
  t('member.code.title'),
  t('member.code.body', { email }),
  t('member.code.validity', { minutes: 10 }),
  t('member.code.label'),
  ...(extra.error ? [extra.error] : []),
  t('member.code.submit'),
  ...(extra.notice ? [extra.notice] : []),
  t('member.code.sendAgain'),
  t('member.code.noEmail'),
  t('member.code.changeEmail'),
];
const invitationText = (extra: { error?: string } = {}) => [
  t('member.invitation.title'),
  t('member.invitation.body'),
  t('member.invitation.codeLabel'),
  ...(extra.error ? [extra.error] : []),
  t('member.invitation.submit'),
  t('member.invitation.signIn'),
];
const signUpText = (withErrors: boolean) => [
  t('member.signUp.title'),
  t('member.signUp.intro'),
  ...emailFieldText,
  ...(withErrors ? [t('member.email.invalid')] : []),
  t('member.signUp.notice.title'),
  t('member.signUp.notice.who', { responsibleName }),
  t('member.signUp.notice.collected'),
  t('member.signUp.notice.use'),
  t('member.signUp.notice.delivery', { emailCountry: t('country.US'), emailDays: 30 }),
  t('member.signUp.notice.withdraw', { days: 180 }),
  t('member.signUp.notice.contact', { contactAddress: 'help@example.com' }),
  t('member.signUp.notice.complain'),
  t('member.documents.privacyNotice'),
  t('member.signUp.age.label'),
  ...(withErrors ? [t('member.signUp.age.missing')] : []),
  t('member.signUp.emailUse.label'),
  ...(withErrors ? [t('member.signUp.emailUse.missing')] : []),
  t('member.signUp.terms.label'),
  ...(withErrors ? [t('member.signUp.terms.missing')] : []),
  t('member.documents.terms'),
  t('member.documents.cannotOpen', { contactAddress: 'help@example.com' }),
  t('member.signUp.submit'),
  t('member.signUp.signIn'),
];
const deletionCodeText = (extra: { error?: string } = {}) => [
  t('member.deleteAccount.code.title'),
  t('member.deleteAccount.code.body', { email }),
  t('member.code.validity', { minutes: 10 }),
  t('member.code.label'),
  ...(extra.error ? [extra.error] : []),
  t('member.deleteAccount.code.submit'),
  t('member.code.sendAgain'),
  t('member.deleteAccount.cancel'),
];

const openDeletionCode = async (page: Page) => {
  await press(page, button(page, t('member.deleteAccount.sendCode')));
  await expect(page.getByTestId('delete-account-code-screen')).toBeVisible();
};

/** The states of the shell itself: what the app shows before, or instead of, any screen of its own. */
export const shellScreens: readonly ScreenState[] = [
  {
    name: 'home',
    testId: 'home-screen',
    signedIn: true,
    path: '/',
    text: [
      t('member.home.title'),
      t('member.home.signedInAs', { email }),
      t('member.home.body'),
      t('member.home.account'),
    ],
    announcement: t('member.home.title'),
  },
  {
    name: 'loading',
    testId: 'loading-screen',
    signedIn: true,
    arrange: (api) => api.neverRespond(),
    path: '/',
    text: [t('member.loading.label')],
    announcement: t('member.loading.label'),
  },
  {
    name: 'cannot-connect',
    testId: 'cannot-connect-screen',
    signedIn: true,
    arrange: (api) => api.failWithNoNetwork(),
    path: '/',
    text: [
      t('member.cannotConnect.title'),
      t('member.cannotConnect.body'),
      t('member.cannotConnect.retry'),
    ],
    announcement: t('member.cannotConnect.title'),
  },
];

/** The screens added with sign-in, each as it first appears. */
export const signInScreens: readonly ScreenState[] = [
  {
    name: 'sign-in',
    testId: 'sign-in-screen',
    signedIn: false,
    path: '/',
    text: signInText(),
    announcement: t('member.signIn.title'),
  },
  {
    name: 'code-entry',
    testId: 'code-screen',
    signedIn: false,
    path: '/',
    steps: (page) => askForCode(page),
    text: codeText(),
    announcement: t('member.code.title'),
  },
  {
    name: 'invitation',
    testId: 'invitation-screen',
    signedIn: false,
    path: '/invitation',
    text: invitationText(),
    announcement: t('member.invitation.title'),
  },
  {
    name: 'invitation-not-valid',
    testId: 'invitation-not-valid-screen',
    signedIn: false,
    arrange: (api) =>
      api.on('POST /v1/invitations/check', answers.error(400, 'invitation_not_valid')),
    path: `/invitation#${invitationCode}`,
    text: [
      t('member.invitation.notValid.title'),
      t('member.invitation.notValid.body'),
      t('member.invitation.signIn'),
    ],
    announcement: t('member.invitation.notValid.title'),
  },
  {
    name: 'sign-up',
    testId: 'sign-up-screen',
    signedIn: false,
    path: `/invitation#${invitationCode}`,
    text: signUpText(false),
    announcement: t('member.signUp.title'),
  },
  {
    name: 'sign-up-unavailable',
    testId: 'sign-up-unavailable-screen',
    signedIn: false,
    arrange: (api) =>
      api.respondWithConfig({
        minimumVersions: { android: '1.0.0', ios: '1.0.0' },
        featureFlags: {},
      }),
    path: `/invitation#${invitationCode}`,
    text: [t('member.signUp.title'), t('member.signUp.unavailable'), t('member.signUp.signIn')],
    announcement: t('member.signUp.unavailable'),
  },
  {
    name: 'account',
    testId: 'account-screen',
    signedIn: true,
    path: '/account',
    text: [
      t('member.account.title'),
      t('member.account.email'),
      email,
      t('member.account.joined', { date: joined }),
      t('member.account.agreements.title'),
      t('member.account.agreements.age18OrOver'),
      t('member.account.agreements.when', { date: joined, version: '2026-11-age' }),
      t('member.account.agreements.emailUse'),
      t('member.account.agreements.when', { date: joined, version: '2026-11-privacy' }),
      t('member.account.agreements.terms'),
      t('member.account.agreements.when', { date: joined, version: '2026-11-terms' }),
      ...documentLinksText,
      t('member.account.contact', { contactAddress: 'help@example.com' }),
      t('member.account.home'),
      t('member.account.signOut'),
      t('member.account.delete'),
    ],
    announcement: t('member.account.title'),
  },
  {
    // Every version the pilot holds today is a draft: the screen says so,
    // and does not present a draft as if it were in force.
    name: 'account, with draft versions',
    testId: 'account-screen',
    signedIn: true,
    arrange: (api) =>
      api.on(
        'GET /v1/account',
        answers.json(200, {
          ...memberAccount,
          agreements: {
            age18OrOver: {
              version: 'draft-1',
              acceptedAt: memberAccount.agreements.age18OrOver.acceptedAt,
            },
            emailUse: {
              version: 'draft-8',
              acceptedAt: memberAccount.agreements.emailUse.acceptedAt,
            },
            terms: { version: 'draft-3', acceptedAt: memberAccount.agreements.terms.acceptedAt },
          },
        }),
      ),
    path: '/account',
    text: [
      t('member.account.title'),
      t('member.account.email'),
      email,
      t('member.account.joined', { date: joined }),
      t('member.account.agreements.title'),
      t('member.account.agreements.age18OrOver'),
      t('member.account.agreements.whenDraft', { date: joined, version: 'draft-1' }),
      t('member.account.agreements.emailUse'),
      t('member.account.agreements.whenDraft', { date: joined, version: 'draft-8' }),
      t('member.account.agreements.terms'),
      t('member.account.agreements.whenDraft', { date: joined, version: 'draft-3' }),
      ...documentLinksText,
      t('member.account.contact', { contactAddress: 'help@example.com' }),
      t('member.account.home'),
      t('member.account.signOut'),
      t('member.account.delete'),
    ],
    announcement: t('member.account.title'),
  },
  {
    name: 'delete-account',
    testId: 'delete-account-screen',
    signedIn: true,
    path: '/delete-account',
    text: [
      t('member.deleteAccount.title'),
      t('member.deleteAccount.removed'),
      t('member.deleteAccount.kept', { days: 180 }),
      t('member.deleteAccount.why'),
      t('member.deleteAccount.copies', { emailDays: 30 }),
      t('member.deleteAccount.cannotUndo'),
      t('member.deleteAccount.confirmation', { email }),
      t('member.deleteAccount.sendCode'),
      t('member.deleteAccount.cancel'),
    ],
    announcement: t('member.deleteAccount.title'),
  },
  {
    name: 'delete-account-code',
    testId: 'delete-account-code-screen',
    signedIn: true,
    path: '/delete-account',
    steps: openDeletionCode,
    text: deletionCodeText(),
    announcement: t('member.deleteAccount.code.title'),
  },
  {
    name: 'account-deleted',
    testId: 'account-deleted-screen',
    signedIn: true,
    path: '/delete-account',
    steps: async (page) => {
      await openDeletionCode(page);
      await enterCode(page, correctCode, t('member.deleteAccount.code.submit'));
    },
    text: [
      t('member.deleteAccount.done.title'),
      t('member.deleteAccount.done.body', { days: 180 }),
      t('member.deleteAccount.done.action'),
    ],
    announcement: t('member.deleteAccount.done.title'),
  },
];

/** The same screens in the states that show something more: a message beside a field, a notice. */
export const signInScreenStates: readonly ScreenState[] = [
  {
    name: 'sign-in, after the session ended during use',
    testId: 'sign-in-screen',
    signedIn: true,
    path: '/delete-account',
    steps: async (page, api) => {
      await expect(page.getByTestId('delete-account-screen')).toBeVisible();
      api.endSession();
      await press(page, button(page, t('member.deleteAccount.sendCode')));
    },
    text: signInText({ again: true }),
    announcement: `${t('member.signIn.again')} ${t('member.signIn.title')}`,
  },
  {
    name: 'sign-in, with an address that is not one',
    testId: 'sign-in-screen',
    signedIn: false,
    path: '/',
    steps: async (page) => {
      await field(page, t('member.email.label')).fill('asha');
      await press(page, button(page, t('member.signIn.submit')));
    },
    text: signInText({ emailError: t('member.email.invalid') }),
    announcement: t('member.email.invalid'),
  },
  {
    name: 'sign-in, after too many requests',
    testId: 'sign-in-screen',
    signedIn: false,
    arrange: (api) =>
      api.on(
        'POST /v1/sign-in/codes',
        answers.error(429, 'too_many_requests', { retryAfterSeconds: 1500 }),
      ),
    path: '/',
    steps: async (page) => {
      await field(page, t('member.email.label')).fill(email);
      await press(page, button(page, t('member.signIn.submit')));
    },
    text: signInText({ problem: t('member.error.tooManyRequests.many', { minutes: 25 }) }),
    announcement: t('member.error.tooManyRequests.many', { minutes: 25 }),
  },
  {
    name: 'code-entry, with a code that was not accepted',
    testId: 'code-screen',
    signedIn: false,
    path: '/',
    steps: async (page) => {
      await askForCode(page);
      await enterCode(page, wrongCode, t('member.code.submit'));
    },
    text: codeText({ error: t('member.code.notAccepted') }),
    announcement: t('member.code.notAccepted'),
  },
  {
    name: 'code-entry, made to wait after wrong codes',
    testId: 'code-screen',
    signedIn: false,
    arrange: (api) =>
      api.on(
        'POST /v1/sign-in/sessions',
        answers.error(429, 'too_many_requests', { retryAfterSeconds: 3600 }),
      ),
    path: '/',
    steps: async (page) => {
      await askForCode(page);
      await enterCode(page, correctCode, t('member.code.submit'));
    },
    text: codeText({ error: t('member.error.tooManyRequests.many', { minutes: 60 }) }),
    announcement: t('member.error.tooManyRequests.many', { minutes: 60 }),
  },
  {
    name: 'code-entry, after a new code was sent',
    testId: 'code-screen',
    signedIn: false,
    path: '/',
    steps: async (page) => {
      await askForCode(page);
      await press(page, button(page, t('member.code.sendAgain')));
    },
    text: codeText({ notice: t('member.code.sentAgain') }),
    announcement: t('member.code.sentAgain'),
  },
  {
    name: 'invitation, with no code entered',
    testId: 'invitation-screen',
    signedIn: false,
    path: '/invitation',
    steps: (page) => press(page, button(page, t('member.invitation.submit'))),
    text: invitationText({ error: t('member.invitation.codeMissing') }),
    announcement: t('member.invitation.codeMissing'),
  },
  {
    name: 'sign-up, with everything missing',
    testId: 'sign-up-screen',
    signedIn: false,
    path: `/invitation#${invitationCode}`,
    steps: (page) => press(page, button(page, t('member.signUp.submit'))),
    text: signUpText(true),
    announcement: [
      t('member.email.invalid'),
      t('member.signUp.age.missing'),
      t('member.signUp.emailUse.missing'),
      t('member.signUp.terms.missing'),
    ].join(' '),
  },
  {
    name: 'delete-account, with a wrong confirmation code',
    testId: 'delete-account-code-screen',
    signedIn: true,
    path: '/delete-account',
    steps: async (page) => {
      await openDeletionCode(page);
      await enterCode(page, wrongCode, t('member.deleteAccount.code.submit'));
    },
    text: deletionCodeText({ error: t('member.code.notAccepted') }),
    announcement: t('member.code.notAccepted'),
  },
  {
    name: 'delete-account, made to wait after wrong codes',
    testId: 'delete-account-code-screen',
    signedIn: true,
    arrange: (api) =>
      api.on(
        'DELETE /v1/account',
        answers.error(429, 'too_many_requests', { retryAfterSeconds: 60 }),
      ),
    path: '/delete-account',
    steps: async (page) => {
      await openDeletionCode(page);
      await enterCode(page, correctCode, t('member.deleteAccount.code.submit'));
    },
    text: deletionCodeText({ error: t('member.error.tooManyRequests.one') }),
    announcement: t('member.error.tooManyRequests.one'),
  },
];

// ── Profiles (add-member-profiles) ─────────────────────────────────────────

/** The own profile some states start with. Made up. */
export const ownProfile = { id: ownProfileId, displayName: 'Asha Rao', role: 'Engineer' };
const profilesOn = { profilesOn: true, others: otherProfiles } as const;

export const profileField = (
  page: Page,
  key: 'displayName' | 'formerEmployer' | 'role' | 'yearLeft',
) => field(page, t(`member.profile.${key}.label`));
export const agreementBox = (page: Page): Locator =>
  page.getByRole('checkbox', { name: t('member.profile.agreement.label'), exact: true });

const profileText = (
  extra: {
    nameError?: string;
    agreement?: boolean;
    agreementError?: string;
    notice?: string;
    stored?: boolean;
    confirming?: boolean;
  } = {},
) => [
  t('member.profile.title'),
  t('member.profile.whoSees'),
  t('member.profile.onlyName'),
  t('member.profile.notChecked'),
  t('member.profile.displayName.label'),
  t('member.profile.displayName.advice'),
  ...(extra.nameError ? [extra.nameError] : []),
  t('member.profile.formerEmployer.label'),
  t('member.profile.optional'),
  t('member.profile.role.label'),
  t('member.profile.optional'),
  t('member.profile.yearLeft.label'),
  t('member.profile.yearLeft.advice'),
  ...(extra.agreement
    ? [
        t('member.profile.agreement.removedKept', { days: 180 }),
        t('member.profile.agreement.rulesLink'),
        t('member.profile.agreement.noticeLink'),
        t('member.profile.agreement.label'),
        ...(extra.agreementError ? [extra.agreementError] : []),
      ]
    : []),
  ...(extra.notice ? [extra.notice] : []),
  t('member.profile.save'),
  ...(extra.stored && !extra.confirming ? [t('member.profile.delete')] : []),
  ...(extra.confirming
    ? [
        t('member.profile.deleteConfirm.title'),
        t('member.profile.deleteConfirm.body'),
        t('member.profile.deleteConfirm.yes'),
        t('member.profile.deleteConfirm.no'),
      ]
    : []),
  t('member.profile.members'),
  t('member.profile.home'),
];

/** What the list shows of `otherProfiles`, entry by entry. */
const membersText = [
  t('member.members.title'),
  t('member.members.notChecked'),
  t('member.members.count.many', { count: 3 }),
  t('member.members.yourProfile'),
  t('member.members.home'),
  'Bina Shah',
  'Example Bank',
  t('member.members.entry.yearLeft', { year: 2019 }),
  t('member.members.entry.notChecked'),
  'Chetan Iyer',
  t('member.members.entry.notChecked'),
  'Deepa Nair',
  'Example Steel',
  t('member.members.entry.yearLeft', { year: 2021 }),
  t('member.members.entry.notChecked'),
];

/** The screens added with profiles, while profiles are on. */
export const profileScreens: readonly ScreenState[] = [
  {
    name: 'home, with profiles on',
    testId: 'home-screen',
    signedIn: true,
    stub: profilesOn,
    path: '/',
    text: [
      t('member.home.title'),
      t('member.home.signedInAs', { email }),
      t('member.home.body'),
      t('member.home.profile'),
      t('member.home.members'),
      t('member.home.account'),
    ],
    announcement: t('member.home.title'),
  },
  {
    name: 'account, with the agreement to show a profile',
    testId: 'account-screen',
    signedIn: true,
    stub: { ...profilesOn, ownProfile },
    path: '/account',
    text: [
      t('member.account.title'),
      t('member.account.email'),
      email,
      t('member.account.joined', { date: joined }),
      t('member.account.agreements.title'),
      t('member.account.agreements.age18OrOver'),
      t('member.account.agreements.when', { date: joined, version: '2026-11-age' }),
      t('member.account.agreements.emailUse'),
      t('member.account.agreements.when', { date: joined, version: '2026-11-privacy' }),
      t('member.account.agreements.terms'),
      t('member.account.agreements.when', { date: joined, version: '2026-11-terms' }),
      t('member.account.agreements.profileShownToMembers'),
      t('member.account.agreements.profileWhen', {
        date: 'December 2, 2026',
        terms: '2026-11-terms',
        privacyNotice: '2026-11-privacy',
      }),
      ...documentLinksText,
      t('member.account.contact', { contactAddress: 'help@example.com' }),
      t('member.account.profile'),
      t('member.account.home'),
      t('member.account.signOut'),
      t('member.account.delete'),
    ],
    announcement: t('member.account.title'),
  },
  {
    name: 'your profile, the first time',
    testId: 'profile-screen',
    signedIn: true,
    stub: profilesOn,
    path: '/profile',
    text: profileText({ agreement: true }),
    announcement: t('member.profile.title'),
  },
  {
    name: 'your profile, saved with nothing filled in',
    testId: 'profile-screen',
    signedIn: true,
    stub: profilesOn,
    path: '/profile',
    steps: async (page) => {
      await expect(page.getByTestId('profile-screen')).toBeVisible();
      await press(page, button(page, t('member.profile.save')));
    },
    text: profileText({
      nameError: t('member.profile.error.nameMissing'),
      agreement: true,
      agreementError: t('member.profile.agreement.missing'),
    }),
    announcement: `${t('member.profile.error.nameMissing')} ${t('member.profile.agreement.missing')}`,
  },
  {
    name: 'your profile, saved',
    testId: 'profile-screen',
    signedIn: true,
    stub: { ...profilesOn, ownProfile },
    path: '/profile',
    steps: async (page) => {
      await expect(profileField(page, 'displayName')).toHaveValue(ownProfile.displayName);
      await press(page, button(page, t('member.profile.save')));
    },
    text: profileText({ notice: t('member.profile.saved'), stored: true }),
    announcement: t('member.profile.saved'),
  },
  {
    name: 'your profile, asking before deleting',
    testId: 'profile-screen',
    signedIn: true,
    stub: { ...profilesOn, ownProfile },
    path: '/profile',
    steps: async (page) => {
      await press(page, button(page, t('member.profile.delete')));
    },
    text: profileText({ stored: true, confirming: true }),
    announcement: `${t('member.profile.deleteConfirm.title')} ${t('member.profile.deleteConfirm.body')}`,
  },
  {
    name: 'members',
    testId: 'members-screen',
    signedIn: true,
    stub: profilesOn,
    path: '/members',
    text: membersText,
    announcement: t('member.members.title'),
  },
  {
    name: 'members, none yet',
    testId: 'members-screen',
    signedIn: true,
    stub: { profilesOn: true },
    path: '/members',
    text: [
      t('member.members.title'),
      t('member.members.notChecked'),
      t('member.members.empty'),
      t('member.members.yourProfile'),
      t('member.members.home'),
    ],
    announcement: t('member.members.title'),
  },
  {
    name: 'one profile',
    testId: 'member-profile-screen',
    signedIn: true,
    stub: profilesOn,
    path: '/members',
    steps: async (page) => {
      await press(page, page.getByRole('link', { name: /^Deepa Nair/ }));
    },
    text: [
      'Deepa Nair',
      t('member.memberProfile.notChecked'),
      t('member.memberProfile.formerEmployer'),
      'Example Steel',
      t('member.memberProfile.role'),
      'Engineer',
      t('member.memberProfile.yearLeft'),
      '2021',
      t('member.memberProfile.reportAdvice'),
      t('member.memberProfile.report'),
      t('member.memberProfile.reportAddress', { contactAddress: 'help@example.com' }),
      t('member.memberProfile.list'),
    ],
    announcement: 'Deepa Nair',
  },
  {
    name: 'one profile, not available',
    testId: 'member-profile-not-available-screen',
    signedIn: true,
    stub: profilesOn,
    path: '/members',
    steps: async (page, api) => {
      await expect(page.getByTestId('members-count')).toBeVisible();
      api.removeProfile('p-1');
      await press(page, page.getByRole('link', { name: /^Bina Shah/ }));
    },
    text: [
      t('member.memberProfile.notAvailable.title'),
      t('member.memberProfile.notAvailable.body'),
      t('member.memberProfile.list'),
    ],
    announcement: t('member.memberProfile.notAvailable.title'),
  },
];

/** Every state of every screen of the web app. */
export const screens: readonly ScreenState[] = [
  ...shellScreens,
  ...signInScreens,
  ...signInScreenStates,
  ...profileScreens,
];

/** Waits until the screen is fully shown: its frame and every piece of its text. */
export async function expectScreenShown(page: Page, screen: ScreenState) {
  const shown = page.getByTestId(screen.testId);
  await expect(shown).toBeVisible();
  for (const text of new Set(screen.text)) {
    await expect(shown.getByText(text, { exact: true }).first()).toBeVisible();
  }
}

/**
 * Brings a screen up as a person would: stands in for the API, opens the
 * address, takes the steps, and waits for the screen to be fully shown.
 */
export async function openScreen(page: Page, screen: ScreenState): Promise<StubApi> {
  const api = await stubApi(page, { ...screen.stub, signedIn: screen.signedIn });
  screen.arrange?.(api);
  await page.goto(screen.path);
  await screen.steps?.(page, api);
  await expectScreenShown(page, screen);
  return api;
}

/**
 * Makes the window tall enough to show the whole screen at once, keeping its
 * width. A long screen scrolls, and the automated accessibility check only
 * judges the contrast of text that is in view, so this is how all of a long
 * screen gets checked. Returns the height of the content.
 */
export async function showWholeScreen(page: Page, screen: ScreenState): Promise<number> {
  const height = await page
    .getByTestId(screen.testId)
    .getByTestId('screen-scroll')
    .evaluate((scroller) => scroller.scrollHeight);
  const viewport = page.viewportSize()!;
  if (height > viewport.height) await page.setViewportSize({ width: viewport.width, height });
  return height;
}

/** Every control a person can press or type into on the screen that is showing. */
export function controlsOn(page: Page, screen: ScreenState): Locator {
  return page
    .getByTestId(screen.testId)
    .locator(
      'button, a[href], input, select, textarea, [role="button"], [role="link"], [role="checkbox"]',
    );
}
