import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';

import { DeleteAccountFlow } from '../flows/DeleteAccountFlow';
import { AccountDeletedScreen } from '../screens/AccountDeletedScreen';
import { useSession } from '../shell/ShellContext';

/**
 * Deleting the account. Anyone who is not signed in is taken to sign-in,
 * except the person who has just deleted their account here: they are shown
 * the confirmation first.
 */
export default function DeleteAccountRoute() {
  const session = useSession();
  const router = useRouter();
  const [deleted, setDeleted] = useState(false);

  if (deleted) return <AccountDeletedScreen onContinue={() => router.replace('/')} />;
  if (session.status !== 'signedIn') return <Redirect href="/" />;
  return <DeleteAccountFlow email={session.account.email} onDeleted={() => setDeleted(true)} />;
}
