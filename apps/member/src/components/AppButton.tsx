import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { colors, minimumTouchTarget, spacing } from '../theme/tokens';
import { AppText } from './AppText';

export interface AppButtonProps {
  /** The visible text. It is also the name a screen reader speaks, so say what the button does. */
  readonly label: string;
  readonly onPress: () => void;
  readonly testID?: string;
}

/**
 * The app's button.
 *
 * It is announced as a button with its label as the name, is at least 48 by
 * 48 density-independent pixels, grows with its text instead of clipping it,
 * and shows an outline when it has keyboard focus.
 */
export function AppButton({ label, onPress, testID }: AppButtonProps) {
  const [focused, setFocused] = useState(false);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [styles.button, pressed && styles.pressed, focused && styles.focused]}
      testID={testID}
    >
      <AppText variant="button" color="onPrimary">
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: minimumTouchTarget,
    minHeight: minimumTouchTarget,
    maxWidth: '100%',
    paddingHorizontal: spacing.large,
    paddingVertical: spacing.small + spacing.small / 2,
    borderRadius: spacing.small,
    backgroundColor: colors.primary,
  },
  pressed: { backgroundColor: colors.primaryPressed },
  focused: {
    outlineStyle: 'solid',
    outlineWidth: 3,
    outlineOffset: 3,
    outlineColor: colors.focusRing,
  },
});
