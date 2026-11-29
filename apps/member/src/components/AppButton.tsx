import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { colors, focusOutline, minimumTouchTarget, spacing } from '../theme/tokens';
import { AppText } from './AppText';
import { useScreenLayout } from './ScreenLayout';

export interface AppButtonProps {
  /** The visible text. It is also the name a screen reader speaks, so say what the button does. */
  readonly label: string;
  readonly onPress: () => void;
  /**
   * `primary` is the one main action of a screen. `secondary` is anything
   * else the screen offers, drawn as an outline so the main action stands out.
   */
  readonly variant?: 'primary' | 'secondary';
  /** True while what the button started is still going on. It cannot be pressed again until then. */
  readonly busy?: boolean;
  readonly testID?: string;
}

/**
 * The app's button.
 *
 * It is announced as a button with its label as the name, is at least 48 by
 * 48 density-independent pixels, grows with its text instead of clipping it,
 * and shows an outline when it has keyboard focus. On a form it is as wide as
 * the column, so it is easy to hit with a thumb.
 */
export function AppButton({
  label,
  onPress,
  variant = 'primary',
  busy = false,
  testID,
}: AppButtonProps) {
  const [focused, setFocused] = useState(false);
  const layout = useScreenLayout();
  const secondary = variant === 'secondary';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-busy={busy}
      aria-disabled={busy}
      // A busy button is announced as busy and ignores presses, but it is not
      // switched off. On web a switched-off button drops out of keyboard
      // order and is not told when focus leaves it, which left its focus
      // outline showing after focus had moved to a field.
      onPress={busy ? undefined : onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.button,
        layout === 'form' && styles.wide,
        secondary ? styles.secondary : styles.primary,
        pressed && !secondary && styles.primaryPressed,
        busy && styles.busy,
        focused && focusOutline,
      ]}
      testID={testID}
    >
      <AppText variant="button" color={secondary ? 'primary' : 'onPrimary'}>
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
    borderWidth: 2,
  },
  wide: { alignSelf: 'stretch' },
  primary: { backgroundColor: colors.primary, borderColor: colors.primary },
  primaryPressed: { backgroundColor: colors.primaryPressed, borderColor: colors.primaryPressed },
  secondary: { backgroundColor: colors.background, borderColor: colors.primary },
  busy: { opacity: 0.6 },
});
