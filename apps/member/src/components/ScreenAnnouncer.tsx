import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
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
 * Gives a function that speaks a message to screen reader users. Forms use it
 * to say what is wrong with a field, that something is being sent, or that a
 * new code is on its way: things a person who cannot see the screen would
 * otherwise miss.
 */
export function useAnnounce(): Announce {
  return useContext(AnnounceContext);
}

/**
 * Speaks `message` to screen reader users when the calling component appears
 * and whenever the message changes. `Screen` uses it so that a change of
 * screen is announced.
 */
export function useScreenAnnouncement(message: string): void {
  const announce = useAnnounce();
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
 *
 * Each announcement is a new element in the region, so the same message said
 * twice, such as the same error after a second attempt, is spoken twice.
 */
export function ScreenAnnouncer({ children }: { readonly children: ReactNode }) {
  const [announcement, setAnnouncement] = useState({ message: '', count: 0 });
  const announce = useCallback<Announce>(
    (message) => setAnnouncement(({ count }) => ({ message, count: count + 1 })),
    [],
  );

  if (Platform.OS !== 'web') return children;

  return (
    <AnnounceContext.Provider value={announce}>
      {children}
      <View role="status" aria-live="polite" style={styles.liveRegion} testID="screen-announcer">
        <Text key={announcement.count}>{announcement.message}</Text>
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
