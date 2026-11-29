import type { ReactNode } from 'react';
import type { TextProps } from 'react-native';
import { StyleSheet, Text } from 'react-native';

import type { ColorToken } from '../theme/tokens';
import { colors, typography } from '../theme/tokens';
import { useScreenLayout } from './ScreenLayout';

/** The text styles a screen can ask for. */
export type AppTextVariant = 'title' | 'heading' | 'body' | 'label' | 'button';

export interface AppTextProps {
  /**
   * `title` is the heading of a screen and `heading` the heading of a part of
   * it: both are exposed to screen readers as headings. `body` is running
   * text. `label` names a field or a value. `button` is the text inside a
   * button.
   */
  readonly variant?: AppTextVariant;
  /** Colour token for the text. Defaults to the text colour for the page background. */
  readonly color?: ColorToken;
  /**
   * Lets a field point at this text as its description, so a screen reader
   * reads it with the field. Must be unique on the screen.
   */
  readonly id?: string;
  /** Underlines the text, as the words of a link are. */
  readonly underline?: boolean;
  readonly children: ReactNode;
  readonly testID?: TextProps['testID'];
}

const headingLevels: Partial<Record<AppTextVariant, number>> = { title: 1, heading: 2 };

/**
 * All text in the app goes through this component.
 *
 * It follows the text size the person has chosen on their device or browser:
 * it has no way to switch font scaling off or to cap it, and it never
 * truncates, so text wraps onto as many lines as it needs. Text is centred on
 * a screen that shows a short message and starts at the leading edge on a
 * screen that is read at length.
 */
export function AppText({
  variant = 'body',
  color = 'text',
  id,
  underline = false,
  children,
  testID,
}: AppTextProps) {
  const layout = useScreenLayout();
  const level = headingLevels[variant];
  return (
    <Text
      accessibilityRole={level ? 'header' : undefined}
      aria-level={level}
      id={id}
      style={[
        // The words of a button stay centred in it, whatever the screen.
        layout === 'form' && variant !== 'button' ? styles.leading : styles.centred,
        typography[variant],
        { color: colors[color] },
        underline && styles.underlined,
      ]}
      testID={testID}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  centred: { textAlign: 'center' },
  leading: { textAlign: 'left' },
  underlined: { textDecorationLine: 'underline' },
});
