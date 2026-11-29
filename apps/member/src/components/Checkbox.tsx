import type { ComponentRef, Ref } from 'react';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { colors, focusOutline, minimumTouchTarget, spacing } from '../theme/tokens';
import { AppText } from './AppText';

export interface CheckboxProps {
  /** The sentence the person agrees to by ticking. It is also the name a screen reader speaks. */
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  /** Shown directly under the box when it has to be ticked and is not. */
  readonly error?: string | null;
  /** Lets the screen hold the box itself, to bring it into view when it has to be ticked and is not. */
  readonly controlRef?: Ref<CheckboxControl>;
  /** Names the box for tests. The error gets an id built from it. */
  readonly testID: string;
}

/** The box itself, the row that is pressed, as a screen holds it. */
export type CheckboxControl = ComponentRef<typeof Pressable>;

/**
 * A tick box with its sentence beside it.
 *
 * The whole row is the target, at least 48 high, so it does not take a
 * precise tap. It is announced as a tick box, with its sentence as the name
 * and whether it is ticked. On web it takes keyboard focus and is ticked with
 * the space bar, as tick boxes are.
 */
export function Checkbox({ label, checked, onChange, error, controlRef, testID }: CheckboxProps) {
  const [focused, setFocused] = useState(false);
  const errorId = `${testID}-error`;

  // Web only. The space bar is what ticks a box; the press handling of
  // React Native for Web answers it only for buttons.
  const webProps =
    Platform.OS === 'web'
      ? ({
          'aria-describedby': error ? errorId : undefined,
          'aria-invalid': error ? true : undefined,
          onKeyDown: (event: { key: string; preventDefault: () => void }) => {
            if (event.key !== ' ') return;
            event.preventDefault();
            onChange(!checked);
          },
        } as object)
      : {};

  return (
    <View style={styles.group}>
      <Pressable
        {...webProps}
        ref={controlRef}
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        aria-checked={checked}
        accessibilityHint={error ?? undefined}
        onPress={() => onChange(!checked)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.row, focused && focusOutline]}
        testID={testID}
      >
        <View style={[styles.box, checked && styles.boxTicked, error ? styles.boxWithError : null]}>
          {checked ? <View style={styles.tick} /> : null}
        </View>
        <View style={styles.label}>
          <AppText>{label}</AppText>
        </View>
      </Pressable>
      {error ? (
        <AppText color="error" id={errorId} testID={errorId}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const BOX_SIZE = 28;

const styles = StyleSheet.create({
  group: { gap: spacing.small },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.medium,
    minHeight: minimumTouchTarget,
    minWidth: minimumTouchTarget,
    paddingVertical: spacing.small,
    borderRadius: spacing.small,
  },
  box: {
    width: BOX_SIZE,
    height: BOX_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderRadius: spacing.small / 2,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  boxTicked: { borderColor: colors.primary, backgroundColor: colors.primary },
  boxWithError: { borderColor: colors.error },
  // The tick is drawn, not written, so it is not text a screen reader would read.
  tick: {
    width: 9,
    height: 16,
    marginBottom: 3,
    borderRightWidth: 3,
    borderBottomWidth: 3,
    borderColor: colors.onPrimary,
    transform: [{ rotate: '45deg' }],
  },
  label: { flex: 1 },
});
