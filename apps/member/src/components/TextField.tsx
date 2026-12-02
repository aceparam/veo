import type { ComponentRef, RefObject } from 'react';
import { useState } from 'react';
import type { TextInputProps } from 'react-native';
import { Platform, StyleSheet, TextInput, View } from 'react-native';

import { colors, focusOutline, minimumTouchTarget, spacing, typography } from '../theme/tokens';
import { AppText } from './AppText';

/** What is typed into the field, which decides the keyboard and what the device offers to fill in. */
export type TextFieldKind = 'email' | 'code' | 'text' | 'name' | 'freeText' | 'year';

export interface TextFieldProps {
  /** Shown above the field, and the name a screen reader speaks for it. */
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  readonly kind: TextFieldKind;
  /** Advice shown between the label and the field, read out with the field. */
  readonly advice?: string;
  /** What is wrong with what was typed, shown directly under the field. Nothing when it is fine. */
  readonly error?: string | null;
  /** Called when the person presses the keyboard's own "done" key. */
  readonly onSubmit?: () => void;
  /** Called when the field gains or loses focus. */
  readonly onFocusChange?: (focused: boolean) => void;
  /** Names the field for tests. The label, advice and error get ids built from it. */
  readonly testID: string;
  /** Lets the screen move focus to the field, to bring it into view when what was typed is refused. */
  readonly inputRef?: RefObject<TextFieldInput | null>;
}

/** The field itself, as a screen holds it to move focus there. */
export type TextFieldInput = ComponentRef<typeof TextInput>;

/**
 * What each kind of field asks of the keyboard and the device.
 *
 * - `email`: the email keyboard, no capital first letter and no correction,
 *   and the device may offer the person's own address.
 * - `code`: digits only, and the device may offer the code from the message
 *   it arrived in.
 * - `name`: the name the person goes by, which the device may offer to fill
 *   in (the input purpose "name").
 * - `freeText`: a few words about the person that no input purpose describes,
 *   such as a former employer: nothing is offered, since what a device knows
 *   is the current one.
 * - `year`: four digits.
 */
const inputProps: Record<TextFieldKind, TextInputProps> = {
  email: {
    inputMode: 'email',
    keyboardType: 'email-address',
    autoCapitalize: 'none',
    autoCorrect: false,
    spellCheck: false,
    autoComplete: 'email',
    textContentType: 'emailAddress',
  },
  code: {
    inputMode: 'numeric',
    keyboardType: 'number-pad',
    autoCorrect: false,
    spellCheck: false,
    autoComplete: 'one-time-code',
    textContentType: 'oneTimeCode',
  },
  text: {
    autoCapitalize: 'none',
    autoCorrect: false,
    spellCheck: false,
    autoComplete: 'off',
  },
  name: {
    autoCapitalize: 'words',
    autoCorrect: false,
    spellCheck: false,
    autoComplete: 'name',
    textContentType: 'name',
  },
  freeText: {
    autoCapitalize: 'words',
    autoCorrect: false,
    spellCheck: false,
    autoComplete: 'off',
  },
  year: {
    inputMode: 'numeric',
    keyboardType: 'number-pad',
    autoCorrect: false,
    spellCheck: false,
    autoComplete: 'off',
  },
};

/**
 * A labelled text field.
 *
 * The label is always visible. Advice sits above the field so it is read
 * before typing; a message about what is wrong sits directly under it. Both
 * are tied to the field, so a screen reader reads them when the field is
 * reached. The field keeps whatever was typed when a message appears. It is
 * at least 48 high, grows with the text size, and shows an outline when it
 * has focus.
 */
export function TextField({
  label,
  value,
  onChangeText,
  kind,
  advice,
  error,
  onSubmit,
  onFocusChange,
  testID,
  inputRef,
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const changeFocus = (now: boolean) => {
    setFocused(now);
    onFocusChange?.(now);
  };
  const adviceId = `${testID}-advice`;
  const errorId = `${testID}-error`;
  const described = [advice ? adviceId : null, error ? errorId : null].filter(Boolean).join(' ');

  // Web only: React Native has no way to tie a description to a field, so on
  // Android and iOS the same words are given as the field's hint instead.
  const webDescription =
    Platform.OS === 'web'
      ? ({
          'aria-describedby': described || undefined,
          'aria-invalid': error ? true : undefined,
        } as object)
      : {};

  return (
    <View style={styles.field}>
      <AppText variant="label">{label}</AppText>
      {advice ? <AppText id={adviceId}>{advice}</AppText> : null}
      <TextInput
        {...inputProps[kind]}
        {...webDescription}
        ref={inputRef}
        accessibilityLabel={label}
        accessibilityHint={[error, advice].filter(Boolean).join(' ') || undefined}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        enterKeyHint={onSubmit ? 'done' : undefined}
        onFocus={() => changeFocus(true)}
        onBlur={() => changeFocus(false)}
        style={[
          styles.input,
          kind === 'code' ? typography.code : typography.body,
          error ? styles.inputWithError : null,
          focused && focusOutline,
        ]}
        testID={testID}
      />
      {error ? (
        <AppText color="error" id={errorId} testID={errorId}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.small },
  input: {
    minWidth: minimumTouchTarget,
    minHeight: minimumTouchTarget,
    paddingHorizontal: spacing.medium,
    paddingVertical: spacing.small,
    borderWidth: 2,
    borderRadius: spacing.small,
    borderColor: colors.border,
    backgroundColor: colors.background,
    color: colors.text,
  },
  inputWithError: { borderColor: colors.error },
});
