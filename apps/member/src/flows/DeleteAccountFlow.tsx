import { useRouter } from 'expo-router';
import { useState } from 'react';

import { t } from '../i18n';
import { CodeEntryScreen } from '../screens/CodeEntryScreen';
import { DeleteAccountScreen } from '../screens/DeleteAccountScreen';
import { useShell } from '../shell/ShellContext';

export interface DeleteAccountFlowProps {
  /** The address of the account being deleted, where the confirmation code goes. */
  readonly email: string;
  /** Called when the account has been deleted, before the session is forgotten. */
  readonly onDeleted: () => void;
}

/**
 * Deleting an account: the explanation, then the fresh code sent to the
 * email address. A wrong code deletes nothing and can be tried again.
 */
export function DeleteAccountFlow({ email, onDeleted }: DeleteAccountFlowProps) {
  const { api, sessionEnded } = useShell();
  const router = useRouter();
  const [step, setStep] = useState<'explain' | 'code'>('explain');

  const keepAccount = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/account');
  };

  if (step === 'explain') {
    return (
      <DeleteAccountScreen
        email={email}
        onCodeRequested={() => setStep('code')}
        onCancel={keepAccount}
      />
    );
  }

  return (
    <CodeEntryScreen
      title={t('member.deleteAccount.code.title')}
      body={t('member.deleteAccount.code.body', { email })}
      submitLabel={t('member.deleteAccount.code.submit')}
      sentAgainMessage={t('member.deleteAccount.code.sentAgain')}
      secondary={{ label: t('member.deleteAccount.cancel'), onPress: keepAccount }}
      onSubmit={async (code) => {
        const result = await api.deleteAccount({ code });
        if (result.ok) {
          // Every session has ended. The confirmation is shown first; the
          // person is not taken to the sign-in screen without being told.
          onDeleted();
          sessionEnded();
          return null;
        }
        // An ended session takes the person to the sign-in screen, which says so.
        return result.error.code === 'sign_in_required' ? null : result.error;
      }}
      onSendAgain={async () => {
        const result = await api.requestAccountDeletionCode();
        if (result.ok || result.error.code === 'sign_in_required') return null;
        return result.error;
      }}
      testID="delete-account-code-screen"
    />
  );
}
