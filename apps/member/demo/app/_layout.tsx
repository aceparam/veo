import { Slot, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppShell } from '../../src/shell/AppShell';
import { DemoBanner } from '../DemoBanner';
import { demoApi } from '../demoApi';
import { DemoStepScreen } from '../DemoStepScreen';
import type { DemoStep } from '../states';

/**
 * The demo's frame: the app's own shell and routes, with every call answered
 * in the browser (`../fakeApi.ts`) and the demo's band above every screen.
 *
 * When the demo was opened in a state of the start page's index
 * (`../states.ts`) whose screen the app's routes cannot show by address
 * alone, that screen comes first (`../DemoStepScreen.tsx`) and the routes
 * take over from it; when the state names an address the static host has no
 * page for, the app goes on to it once started, as a tap would.
 *
 * This directory is the router's root only in a demo build (`app.config.ts`);
 * the app's normal build never reaches it.
 */
export default function DemoLayout() {
  const [api] = useState(demoApi);
  const [step, setStep] = useState<DemoStep | null>(api.startStep);
  return (
    <View style={styles.frame}>
      <DemoBanner api={api} />
      <AppShell fetch={api.fetch}>
        {step === null ? (
          <>
            <Slot />
            <GoOnTo href={api.startOpen()} />
          </>
        ) : (
          <DemoStepScreen step={step} onStep={setStep} onLeave={() => setStep(null)} />
        )}
      </AppShell>
    </View>
  );
}

/** Once the app has started, goes on to `href` once, as following a link in the app would. */
function GoOnTo({ href }: { readonly href: string | null }) {
  const router = useRouter();
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (href === null || gone) return;
    setGone(true);
    router.push(href);
  }, [href, gone, router]);
  return null;
}

const styles = StyleSheet.create({ frame: { flex: 1 } });
