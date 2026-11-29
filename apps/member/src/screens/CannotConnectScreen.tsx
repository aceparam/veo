import { AppButton } from '../components/AppButton';
import { AppText } from '../components/AppText';
import { Screen } from '../components/Screen';
import { t } from '../i18n';

export interface CannotConnectScreenProps {
  /** Asks for the configuration again. */
  readonly onRetry: () => void;
}

/**
 * Shown when the service cannot be reached. The message is the same whether
 * there is no network, the request timed out or the server failed, and never
 * shows an error code or a technical message.
 */
export function CannotConnectScreen({ onRetry }: CannotConnectScreenProps) {
  const title = t('member.cannotConnect.title');
  return (
    <Screen announcement={title} testID="cannot-connect-screen">
      <AppText variant="title">{title}</AppText>
      <AppText>{t('member.cannotConnect.body')}</AppText>
      <AppButton label={t('member.cannotConnect.retry')} onPress={onRetry} testID="retry-button" />
    </Screen>
  );
}
