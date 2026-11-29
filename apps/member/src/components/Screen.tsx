import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, maximumContentWidth, spacing } from '../theme/tokens';
import { useScreenAnnouncement } from './ScreenAnnouncer';
import type { ScreenLayout } from './ScreenLayout';
import { ScreenLayoutContext } from './ScreenLayout';

export interface ScreenProps {
  /**
   * Spoken by the screen reader when the screen appears, so a person who
   * cannot see the change knows what is in front of them. Usually the
   * screen's heading.
   */
  readonly announcement: string;
  /** `centred` for a short message, `form` for anything read at length or typed into. */
  readonly layout?: ScreenLayout;
  readonly children: ReactNode;
  readonly testID?: string;
}

/**
 * The frame every screen sits in.
 *
 * Content is kept clear of notches and system bars, in a column of readable
 * width, and placed in a scrolling area: when large text or a long form makes
 * the content taller than the display, it scrolls instead of being cut off.
 * No height is fixed anywhere inside.
 *
 * A press on a button while the keyboard is open goes to the button, instead
 * of only closing the keyboard, and on iOS the scrolling area makes room for
 * the keyboard so the field being typed in stays in view.
 */
export function Screen({ announcement, layout = 'centred', children, testID }: ScreenProps) {
  useScreenAnnouncement(announcement);

  return (
    <SafeAreaView style={styles.safeArea} testID={testID}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, layout === 'centred' && styles.centred]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        testID="screen-scroll"
      >
        <View role="main" style={styles.content}>
          <ScreenLayoutContext.Provider value={layout}>{children}</ScreenLayoutContext.Provider>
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
    padding: spacing.large,
  },
  centred: { justifyContent: 'center' },
  content: {
    width: '100%',
    maxWidth: maximumContentWidth,
    gap: spacing.medium,
  },
});
