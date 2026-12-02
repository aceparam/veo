import { useLocalSearchParams } from 'expo-router';

import { MemberProfileScreen } from '../../screens/MemberProfileScreen';

/**
 * One member's profile, by the id the list gave. The id is passed on as it
 * is: ids are opaque, and the service answers `not_found` for one it does
 * not know. A new id starts the screen afresh.
 */
export default function MemberRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const profileId = Array.isArray(id) ? id.join('/') : (id ?? '');
  return <MemberProfileScreen key={profileId} id={profileId} />;
}
