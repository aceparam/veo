import { useState } from 'react';

import { t } from '../i18n';
import { CodeEntryScreen } from '../screens/CodeEntryScreen';
import { InvitationNotValidScreen } from '../screens/InvitationNotValidScreen';
import { InvitationScreen } from '../screens/InvitationScreen';
import type { Ticks } from '../screens/SignUpScreen';
import { agreementVersions, noTicks, SignUpScreen } from '../screens/SignUpScreen';
import { SignUpUnavailableScreen } from '../screens/SignUpUnavailableScreen';
import { useShell } from '../shell/ShellContext';

export interface InvitationFlowProps {
  /**
   * The code from the invitation link, on web. Absent on Android and iOS,
   * and on web when the address carries none: the person pastes it instead.
   */
  readonly codeFromLink?: string | undefined;
}

type Step =
  | { readonly name: 'invitation' }
  | { readonly name: 'notValid' }
  | { readonly name: 'signUp'; readonly invitationCode: string }
  | { readonly name: 'code'; readonly invitationCode: string };

/**
 * Joining with an invitation: the invitation code, then sign-up, then the
 * code sent to the email address.
 *
 * What the person typed and ticked is held here, so nothing is lost when
 * they go back from the code screen to correct their address.
 */
export function InvitationFlow({ codeFromLink }: InvitationFlowProps) {
  const { api, documents, startSession } = useShell();
  const [step, setStep] = useState<Step>({ name: 'invitation' });
  const [invitationText, setInvitationText] = useState(codeFromLink ?? '');
  const [email, setEmail] = useState('');
  const [ticks, setTicks] = useState<Ticks>(noTicks);

  // Nobody can agree to documents the app cannot show.
  if (!documents) return <SignUpUnavailableScreen />;

  if (step.name === 'notValid') return <InvitationNotValidScreen />;

  if (step.name === 'invitation') {
    return (
      <InvitationScreen
        code={invitationText}
        onChangeCode={setInvitationText}
        checkAtOnce={Boolean(codeFromLink)}
        onValid={(invitationCode) => setStep({ name: 'signUp', invitationCode })}
        onNotValid={() => setStep({ name: 'notValid' })}
      />
    );
  }

  const { invitationCode } = step;
  if (step.name === 'signUp') {
    return (
      <SignUpScreen
        invitationCode={invitationCode}
        documents={documents}
        email={email}
        onChangeEmail={setEmail}
        ticks={ticks}
        onChangeTicks={setTicks}
        onCodeRequested={() => setStep({ name: 'code', invitationCode })}
      />
    );
  }

  const address = email.trim();
  return (
    <CodeEntryScreen
      title={t('member.code.title')}
      body={t('member.code.body', { email: address })}
      submitLabel={t('member.code.submit')}
      sentAgainMessage={t('member.code.sentAgain')}
      help={t('member.code.noEmail')}
      secondary={{
        label: t('member.code.changeEmail'),
        onPress: () => setStep({ name: 'signUp', invitationCode }),
      }}
      onSubmit={async (code) => {
        const result = await api.verifySignInCode({ email: address, code });
        if (result.ok) {
          // The account exists and the person is signed in: the route shows home.
          startSession(result.data);
          return null;
        }
        // The invitation stopped being valid while the code was on its way.
        if (result.error.code === 'invitation_not_valid') {
          setStep({ name: 'notValid' });
          return null;
        }
        return result.error;
      }}
      onSendAgain={async () => {
        const result = await api.requestSignInCode({
          email: address,
          signUp: { invitationCode, agreements: agreementVersions(documents) },
        });
        return result.ok ? null : result.error;
      }}
      testID="code-screen"
    />
  );
}
