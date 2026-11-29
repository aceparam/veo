import { SignInFlow } from '../flows/SignInFlow';
import { HomeScreen } from '../screens/HomeScreen';
import { useSession } from '../shell/ShellContext';

/** The app's front door: the home screen for a signed-in person, sign-in for anyone else. */
export default function IndexRoute() {
  const session = useSession();
  return session.status === 'signedIn' ? <HomeScreen /> : <SignInFlow />;
}
