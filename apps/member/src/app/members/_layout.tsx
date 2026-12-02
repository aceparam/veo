import { FEATURE_PROFILES } from '@app/contract';
import { Redirect, Slot } from 'expo-router';

import { MembersProvider } from '../../profiles/MembersContext';
import { useFeatureFlag, useSession } from '../../shell/ShellContext';

/**
 * Everything under `/members`: the list and one profile. The list is held
 * here, in memory, so that going back to it from a profile does not load it
 * again. Anyone who is not signed in, and everyone while profiles are off
 * (or once the service has said they are), is taken home.
 */
export default function MembersLayout() {
  const session = useSession();
  const profilesOn = useFeatureFlag(FEATURE_PROFILES);
  if (session.status !== 'signedIn' || !profilesOn) return <Redirect href="/" />;
  return (
    <MembersProvider>
      <Slot />
    </MembersProvider>
  );
}
