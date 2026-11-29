import { AppLink } from '../components/AppLink';
import { AppText } from '../components/AppText';
import { Screen } from '../components/Screen';
import { t } from '../i18n';
import { useSession } from '../shell/ShellContext';

/**
 * The home screen of a signed-in person. Until member features exist it
 * shows the product name, the address they are signed in with, a note that
 * the service is being prepared, and the way to their account.
 */
export function HomeScreen() {
  const session = useSession();
  const title = t('member.home.title');
  // Only ever shown to a signed-in person: the route decides.
  if (session.status !== 'signedIn') return null;

  return (
    <Screen announcement={title} testID="home-screen">
      <AppText variant="title">{title}</AppText>
      <AppText testID="signed-in-as">
        {t('member.home.signedInAs', { email: session.account.email })}
      </AppText>
      <AppText>{t('member.home.body')}</AppText>
      <AppLink label={t('member.home.account')} href="/account" testID="account-link" />
    </Screen>
  );
}
