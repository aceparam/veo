import { FEATURE_PROFILES } from '@app/contract';
import { Redirect, Slot, useSegments } from 'expo-router';

import { MembersProvider } from '../../profiles/MembersContext';
import { MembersListScreen } from '../../screens/MembersListScreen';
import { useFeatureFlag, useSession } from '../../shell/ShellContext';

/**
 * Everything under `/members`: the list and one profile. The list is held
 * here, in memory, and stays drawn but hidden while a profile is open, so
 * that going back shows it where it was left, without loading it again. It
 * is loaded only once it is shown, so opening a profile at its own address
 * does not load it. Anyone who is not signed in, and everyone while profiles are off
 * (or once the service has said they are), is taken home.
 */
export default function MembersLayout() {
  const session = useSession();
  const profilesOn = useFeatureFlag(FEATURE_PROFILES);
  // The list stays drawn, hidden, while a profile opened from it is shown.
  const segments: readonly string[] = useSegments();
  const profileOpen = segments.at(-1) === '[id]';
  if (session.status !== 'signedIn' || !profilesOn) return <Redirect href="/" />;
  return (
    <MembersProvider>
      <MembersListScreen hidden={profileOpen} />
      <Slot />
    </MembersProvider>
  );
}
