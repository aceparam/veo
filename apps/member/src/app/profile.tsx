import { FEATURE_PROFILES } from '@app/contract';
import { Redirect } from 'expo-router';

import { ProfileScreen } from '../screens/ProfileScreen';
import { useFeatureFlag, useSession } from '../shell/ShellContext';

/**
 * The member's own profile. Anyone who is not signed in, and everyone while
 * profiles are off (or once the service has said they are), is taken home.
 */
export default function ProfileRoute() {
  const session = useSession();
  const profilesOn = useFeatureFlag(FEATURE_PROFILES);
  if (session.status !== 'signedIn' || !profilesOn) return <Redirect href="/" />;
  return <ProfileScreen />;
}
