import { FEATURE_PROFILES } from '@app/contract';

import { AppLink } from '../components/AppLink';
import { AppText } from '../components/AppText';
import { Screen } from '../components/Screen';
import { t } from '../i18n';
import { useFeatureFlag, useSession } from '../shell/ShellContext';

/**
 * The home screen of a signed-in person. It shows the product name, the
 * address they are signed in with, a note that the service is being
 * prepared, and the way to their account. While profiles are on it also
 * leads to their profile and the members list: plain links, with no prompt
 * to fill a profile in, and no request made to show them.
 */
export function HomeScreen() {
  const session = useSession();
  const profilesOn = useFeatureFlag(FEATURE_PROFILES);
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
      {profilesOn ? (
        <>
          <AppLink label={t('member.home.profile')} href="/profile" testID="profile-link" />
          <AppLink label={t('member.home.members')} href="/members" testID="members-link" />
        </>
      ) : null}
      <AppLink label={t('member.home.account')} href="/account" testID="account-link" />
    </Screen>
  );
}
