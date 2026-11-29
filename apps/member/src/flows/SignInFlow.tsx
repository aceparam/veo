import { useState } from 'react';

import { t } from '../i18n';
import { CodeEntryScreen } from '../screens/CodeEntryScreen';
import { SignInScreen } from '../screens/SignInScreen';
import { useShell } from '../shell/ShellContext';

/**
 * Signing in: the email address, then the code sent to it.
 *
 * The address is held here, so going back from the code screen to use a
 * different address shows what was typed, ready to be corrected.
 */
export function SignInFlow() {
  const { api, startSession } = useShell();
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');

  if (step === 'email') {
    return (
      <SignInScreen
        email={email}
        onChangeEmail={setEmail}
        onCodeRequested={() => setStep('code')}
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
      secondary={{ label: t('member.code.changeEmail'), onPress: () => setStep('email') }}
      onSubmit={async (code) => {
        const result = await api.verifySignInCode({ email: address, code });
        if (!result.ok) return result.error;
        // The person is signed in: the route shows the home screen.
        startSession(result.data);
        return null;
      }}
      onSendAgain={async () => {
        const result = await api.requestSignInCode({ email: address });
        return result.ok ? null : result.error;
      }}
      testID="code-screen"
    />
  );
}
