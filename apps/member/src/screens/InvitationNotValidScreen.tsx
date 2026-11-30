import { AppLink } from '../components/AppLink';
import { AppText } from '../components/AppText';
import { Screen } from '../components/Screen';
import { t } from '../i18n';

/**
 * Shown for an invitation that cannot be used. The message is the same
 * whether it was used, has expired, was revoked or never existed: the API
 * does not say which. It offers the way to sign in.
 */
export function InvitationNotValidScreen() {
  const title = t('member.invitation.notValid.title');
  return (
    <Screen announcement={title} testID="invitation-not-valid-screen">
      <AppText variant="title">{title}</AppText>
      <AppText>{t('member.invitation.notValid.body')}</AppText>
      <AppLink label={t('member.invitation.signIn')} href="/" testID="sign-in-link" />
    </Screen>
  );
}
