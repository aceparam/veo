import { Slot } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppShell } from '../../src/shell/AppShell';
import { DemoBanner } from '../DemoBanner';
import { demoApi } from '../demoApi';

/**
 * The demo's frame: the app's own shell and routes, with every call answered
 * in the browser (`../fakeApi.ts`) and the demo's band above every screen.
 * This directory is the router's root only in a demo build (`app.config.ts`);
 * the app's normal build never reaches it.
 */
export default function DemoLayout() {
  const [api] = useState(demoApi);
  return (
    <View style={styles.frame}>
      <DemoBanner api={api} />
      <AppShell fetch={api.fetch}>
        <Slot />
      </AppShell>
    </View>
  );
}

const styles = StyleSheet.create({ frame: { flex: 1 } });
