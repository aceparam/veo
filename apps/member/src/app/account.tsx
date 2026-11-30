import { Redirect } from 'expo-router';

import { AccountScreen } from '../screens/AccountScreen';
import { useSession } from '../shell/ShellContext';

/** The person's account. Anyone who is not signed in is taken to sign-in instead. */
export default function AccountRoute() {
  const session = useSession();
  if (session.status !== 'signedIn') return <Redirect href="/" />;
  return <AccountScreen account={session.account} />;
}
