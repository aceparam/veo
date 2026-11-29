import { Redirect, useLocalSearchParams } from 'expo-router';
import { Platform } from 'react-native';

import { InvitationFlow } from '../flows/InvitationFlow';
import { useSession } from '../shell/ShellContext';

/**
 * Where an invitation link leads: `<member app address>/invitation#<code>`.
 *
 * The code is in the part of the address after `#`, which a browser never
 * sends to a server, so this page is the same static file for every
 * invitation. On Android and iOS there is no link handling yet: the screen
 * asks for the code to be pasted.
 */
export default function InvitationRoute() {
  const session = useSession();
  // The router gives the part after `#` under this name.
  const fragment = useLocalSearchParams()['#'];
  const codeFromLink =
    Platform.OS === 'web' && typeof fragment === 'string' && fragment !== '' ? fragment : undefined;

  // A signed-in person has an account already; and once sign-up succeeds,
  // this is what takes the new member to the home screen.
  if (session.status === 'signedIn') return <Redirect href="/" />;
  return <InvitationFlow codeFromLink={codeFromLink} />;
}
