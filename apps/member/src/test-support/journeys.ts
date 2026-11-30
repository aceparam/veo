// The steps a person takes to reach a screen, shared by the component tests.
import { createTranslator } from '@app/i18n';
import { screen } from '@testing-library/react-native';

import type { RenderAppOptions } from './renderApp';
import { renderApp } from './renderApp';
import type { StubApi } from './stubApi';
import { user } from './user';

const { t } = createTranslator('en');

/** An invitation code as the operator's command prints it. Not a real one. */
export const invitationCode = 'kV3q-example-invitation-code_0001';

export const emailField = () => screen.getByLabelText(t('member.email.label'));
export const codeField = () => screen.getByLabelText(t('member.code.label'));
export const invitationField = () => screen.getByLabelText(t('member.invitation.codeLabel'));
export const button = (name: string) => screen.getByRole('button', { name });
export const box = (key: 'age' | 'emailUse' | 'terms') =>
  screen.getByRole('checkbox', { name: t(`member.signUp.${key}.label`) });

/** Opens the app signed out and waits for the sign-in screen. */
export async function openSignIn(api: StubApi, options: RenderAppOptions = {}) {
  const app = await renderApp(api, options);
  await screen.findByTestId('sign-in-screen');
  return app;
}

/** Signed out: types the address and asks for a code, ending on the code screen. */
export async function openCodeScreen(api: StubApi, email: string) {
  const app = await openSignIn(api);
  await user().type(emailField(), email);
  await user().press(button(t('member.signIn.submit')));
  await screen.findByTestId('code-screen');
  return app;
}

/** Opens the invitation screen, as a person does before pasting their code. */
export async function openInvitation(api: StubApi, options: RenderAppOptions = {}) {
  const app = await renderApp(api, { path: '/invitation', ...options });
  await screen.findByTestId('invitation-screen');
  return app;
}

/** Pastes a valid invitation code and continues, ending on the sign-up screen. */
export async function openSignUp(api: StubApi, options: RenderAppOptions = {}) {
  const app = await openInvitation(api, options);
  await user().paste(invitationField(), invitationCode);
  await user().press(button(t('member.invitation.submit')));
  await screen.findByTestId('sign-up-screen');
  return app;
}

/** On the sign-up screen: ticks all three boxes. */
export async function tickAllBoxes() {
  for (const key of ['age', 'emailUse', 'terms'] as const) await user().press(box(key));
}
