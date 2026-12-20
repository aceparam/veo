import { useRouter } from 'expo-router';

import { AccountDeletedScreen } from '../src/screens/AccountDeletedScreen';
import { CodeEntryScreen } from '../src/screens/CodeEntryScreen';
import { agreementVersions } from '../src/screens/SignUpScreen';
import { UpdateRequiredScreen } from '../src/screens/UpdateRequiredScreen';
import { useShell } from '../src/shell/ShellContext';
import { DEMO_INVITATION_CODE, DEMO_SAMPLE_EMAIL } from './settings';
import type { DemoStep } from './states';
import { t } from './wording';

export interface DemoStepScreenProps {
  readonly step: DemoStep;
  /** Shows another step instead. */
  readonly onStep: (step: DemoStep) => void;
  /** Hands over to the app's own routes, at the address the page is at. */
  readonly onLeave: () => void;
}

/**
 * A screen the app reaches only by a step inside one of its flows, or never
 * on web, shown first when the demo is opened in a state of the start
 * page's index that needs it (`states.ts`). Each is the app's own screen,
 * wired to the API as its flow wires it (`src/flows/SignInFlow.tsx`,
 * `InvitationFlow.tsx`, `DeleteAccountFlow.tsx`, and `src/app/delete-account.tsx`),
 * with the sample address the demo's state started from. Going back or
 * finishing hands over to the app's own routes. The demo's browser test
 * taps through each.
 */
export function DemoStepScreen({ step, onStep, onLeave }: DemoStepScreenProps) {
  const { api, documents, startSession, sessionEnded } = useShell();
  const router = useRouter();
  const email = DEMO_SAMPLE_EMAIL;

  switch (step) {
    case 'codeAfterSignIn':
    case 'codeAfterSignUp':
      return (
        <CodeEntryScreen
          title={t('member.code.title')}
          body={t('member.code.body', { email })}
          submitLabel={t('member.code.submit')}
          sentAgainMessage={t('member.code.sentAgain')}
          help={t('member.code.noEmail')}
          secondary={{ label: t('member.code.changeEmail'), onPress: onLeave }}
          onSubmit={async (code) => {
            const result = await api.verifySignInCode({ email, code });
            if (!result.ok) return result.error;
            startSession(result.data);
            onLeave();
            return null;
          }}
          onSendAgain={async () => {
            const result = await api.requestSignInCode(
              step === 'codeAfterSignUp' && documents
                ? {
                    email,
                    signUp: {
                      invitationCode: DEMO_INVITATION_CODE,
                      agreements: agreementVersions(documents),
                    },
                  }
                : { email },
            );
            return result.ok ? null : result.error;
          }}
          testID="code-screen"
        />
      );
    case 'deleteAccountCode': {
      const keepAccount = () => {
        onLeave();
        router.replace('/account');
      };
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
              onStep('accountDeleted');
              sessionEnded();
              return null;
            }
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
    case 'accountDeleted':
      return (
        <AccountDeletedScreen
          onContinue={() => {
            onLeave();
            router.replace('/');
          }}
        />
      );
    case 'updateRequired':
      // Android's version of the screen. Web never shows it. With no store
      // address the button opens nothing, as the screen does when a device
      // cannot open the address.
      return <UpdateRequiredScreen platform="android" storeUrl="" />;
  }
}
