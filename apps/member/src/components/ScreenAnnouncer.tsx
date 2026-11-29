import type { ReactNode } from 'react';
import { createContext, useContext, useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';

type Announce = (message: string) => void;

/**
 * On Android and iOS the system speaks the message through TalkBack or
 * VoiceOver, with or without a `ScreenAnnouncer` above. On web there is no
 * such call: the message has to be written into a live region, which is what
 * `ScreenAnnouncer` provides.
 */
const announceWithSystem: Announce = (message) => {
  if (Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility(message);
};

const AnnounceContext = createContext<Announce>(announceWithSystem);

/**
 * Speaks `message` to screen reader users when the calling component appears
 * and whenever the message changes. `Screen` uses it so that a change of
 * screen is announced.
 */
export function useScreenAnnouncement(message: string): void {
  const announce = useContext(AnnounceContext);
  useEffect(() => {
    announce(message);
  }, [announce, message]);
}

/**
 * Wraps the app once, at the top.
 *
 * On web it keeps one live region in the page for the whole session and puts
 * each announcement into it. The region has to exist before its text changes
 * for a screen reader to speak the change, which is why it lives here and not
 * inside the screens that come and go. It takes no space and is not visible.
 */
export function ScreenAnnouncer({ children }: { readonly children: ReactNode }) {
  const [message, setMessage] = useState('');

  if (Platform.OS !== 'web') return children;

  return (
    <AnnounceContext.Provider value={setMessage}>
      {children}
      <View role="status" aria-live="polite" style={styles.liveRegion} testID="screen-announcer">
        <Text>{message}</Text>
      </View>
    </AnnounceContext.Provider>
  );
}

const styles = StyleSheet.create({
  liveRegion: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 1,
    height: 1,
    overflow: 'hidden',
    opacity: 0,
    pointerEvents: 'none',
  },
});
