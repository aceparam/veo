import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, maximumContentWidth, spacing } from '../theme/tokens';
import { useScreenAnnouncement } from './ScreenAnnouncer';

export interface ScreenProps {
  /**
   * Spoken by the screen reader when the screen appears, so a person who
   * cannot see the change knows what is in front of them. Usually the
   * screen's heading.
   */
  readonly announcement: string;
  readonly children: ReactNode;
  readonly testID?: string;
}

/**
 * The frame every screen sits in.
 *
 * Content is kept clear of notches and system bars, centred in a column of
 * readable width, and placed in a scrolling area: when large text makes the
 * content taller than the display, it scrolls instead of being cut off. No
 * height is fixed anywhere inside.
 */
export function Screen({ announcement, children, testID }: ScreenProps) {
  useScreenAnnouncement(announcement);

  return (
    <SafeAreaView style={styles.safeArea} testID={testID}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        testID="screen-scroll"
      >
        <View role="main" style={styles.content}>
          {children}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  scroll: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.large,
  },
  content: {
    width: '100%',
    maxWidth: maximumContentWidth,
    gap: spacing.medium,
  },
});
