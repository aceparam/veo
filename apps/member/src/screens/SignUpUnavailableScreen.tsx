import { AppLink } from '../components/AppLink';
import { AppText } from '../components/AppText';
import { Screen } from '../components/Screen';
import { t } from '../i18n';

/**
 * Shown instead of sign-up when the service has not said which terms and
 * privacy notice are current. Nobody can agree to documents the app cannot
 * show, so no account can be created until it does.
 */
export function SignUpUnavailableScreen() {
  const title = t('member.signUp.title');
  return (
    <Screen announcement={t('member.signUp.unavailable')} testID="sign-up-unavailable-screen">
      <AppText variant="title">{title}</AppText>
      <AppText>{t('member.signUp.unavailable')}</AppText>
      <AppLink label={t('member.signUp.signIn')} href="/" testID="sign-in-link" />
    </Screen>
  );
}
