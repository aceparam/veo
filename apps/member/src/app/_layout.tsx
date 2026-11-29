import { Slot } from 'expo-router';

import { AppShell } from '../shell/AppShell';

export default function RootLayout() {
  return (
    <AppShell>
      <Slot />
    </AppShell>
  );
}
