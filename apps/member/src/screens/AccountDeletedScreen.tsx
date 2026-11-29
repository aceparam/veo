import { CLOSED_ACCOUNT_RETENTION_DAYS } from '@app/contract';

import { AppButton } from '../components/AppButton';
import { AppText } from '../components/AppText';
import { Screen } from '../components/Screen';
import { t } from '../i18n';

export interface AccountDeletedScreenProps {
  /** Takes the person to the sign-in screen. */
  readonly onContinue: () => void;
}

/** Confirms that the account has been deleted, and says when the one record that is kept will go too. */
export function AccountDeletedScreen({ onContinue }: AccountDeletedScreenProps) {
  const title = t('member.deleteAccount.done.title');
  return (
    <Screen announcement={title} testID="account-deleted-screen">
      <AppText variant="title">{title}</AppText>
      <AppText>
        {t('member.deleteAccount.done.body', { days: CLOSED_ACCOUNT_RETENTION_DAYS })}
      </AppText>
      <AppButton
        label={t('member.deleteAccount.done.action')}
        onPress={onContinue}
        testID="to-sign-in-button"
      />
    </Screen>
  );
}
