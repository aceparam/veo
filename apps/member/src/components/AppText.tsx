import type { ReactNode } from 'react';
import type { TextProps } from 'react-native';
import { StyleSheet, Text } from 'react-native';

import type { ColorToken, TextVariant } from '../theme/tokens';
import { colors, typography } from '../theme/tokens';

export interface AppTextProps {
  /**
   * `title` is the heading of a screen: it is exposed to screen readers as a
   * heading. `body` is running text. `button` is the label inside a button.
   */
  readonly variant?: TextVariant;
  /** Colour token for the text. Defaults to the text colour for the page background. */
  readonly color?: ColorToken;
  readonly children: ReactNode;
  readonly testID?: TextProps['testID'];
}

/**
 * All text in the app goes through this component.
 *
 * It follows the text size the person has chosen on their device or browser:
 * it has no way to switch font scaling off or to cap it, and it never
 * truncates, so text wraps onto as many lines as it needs.
 */
export function AppText({ variant = 'body', color = 'text', children, testID }: AppTextProps) {
  const isHeading = variant === 'title';
  return (
    <Text
      accessibilityRole={isHeading ? 'header' : undefined}
      aria-level={isHeading ? 1 : undefined}
      style={[styles.base, typography[variant], { color: colors[color] }]}
      testID={testID}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  base: { textAlign: 'center' },
});
