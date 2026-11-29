import { CLOSED_ACCOUNT_RETENTION_DAYS, EMAIL_SERVICE_RETENTION_DAYS } from '@app/contract';
import { useState } from 'react';

import { AppButton } from '../components/AppButton';
import { AppText } from '../components/AppText';
import { FormMessage } from '../components/FormMessage';
import { Screen } from '../components/Screen';
import { useAnnounce } from '../components/ScreenAnnouncer';
import { problemMessage } from '../forms/problems';
import { useSubmission } from '../forms/useSubmission';
import { t } from '../i18n';
import { useApi } from '../shell/ShellContext';

export interface DeleteAccountScreenProps {
  /** The address the confirmation code will be sent to. */
  readonly email: string;
  /** Called once the API has taken the request for a code. */
  readonly onCodeRequested: () => void;
  /** The person decided to keep the account. */
  readonly onCancel: () => void;
}

/**
 * The first step of deleting an account. Before any code is asked for it
 * says what is removed at once, what is kept, for how long and why, then
 * what outlasts deletion in backup copies and at the email service, and that
 * deletion cannot be undone. Nothing happens until the person asks for the
 * code, and nothing is deleted until they enter it on the next screen.
 */
export function DeleteAccountScreen({
  email,
  onCodeRequested,
  onCancel,
}: DeleteAccountScreenProps) {
  const api = useApi();
  const announce = useAnnounce();
  const { sending, sendingMessage, run } = useSubmission();
  const [problem, setProblem] = useState<string | null>(null);
  const title = t('member.deleteAccount.title');

  const sendCode = () =>
    run(async () => {
      setProblem(null);
      const result = await api.requestAccountDeletionCode();
      if (result.ok) {
        onCodeRequested();
        return;
      }
      // An ended session takes the person to the sign-in screen, which says so.
      if (result.error.code === 'sign_in_required') return;
      const message = problemMessage(result.error);
      setProblem(message);
      announce(message);
    });

  return (
    <Screen announcement={title} layout="form" testID="delete-account-screen">
      <AppText variant="title">{title}</AppText>
      <AppText>{t('member.deleteAccount.removed')}</AppText>
      <AppText>{t('member.deleteAccount.kept', { days: CLOSED_ACCOUNT_RETENTION_DAYS })}</AppText>
      {/* The reasons follow what they are about. The copies come after them,
          so that "We keep it" cannot be read as being about backups. */}
      <AppText>{t('member.deleteAccount.why')}</AppText>
      <AppText>
        {t('member.deleteAccount.copies', { emailDays: EMAIL_SERVICE_RETENTION_DAYS })}
      </AppText>
      <AppText>{t('member.deleteAccount.cannotUndo')}</AppText>
      <AppText>{t('member.deleteAccount.confirmation', { email })}</AppText>
      <FormMessage
        problem={problem}
        sending={sending ? sendingMessage : null}
        testID="delete-account"
      />
      <AppButton
        label={t('member.deleteAccount.sendCode')}
        onPress={() => void sendCode()}
        busy={sending}
        testID="send-code-button"
      />
      <AppButton
        label={t('member.deleteAccount.cancel')}
        onPress={onCancel}
        variant="secondary"
        testID="keep-account-button"
      />
    </Screen>
  );
}
