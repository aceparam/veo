import { Link } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet } from 'react-native';

import { focusOutline, minimumTouchTarget, spacing } from '../theme/tokens';
import { AppText } from './AppText';
import { useScreenLayout } from './ScreenLayout';

export interface AppLinkProps {
  /** The visible words, and the name a screen reader speaks. Say where the link leads. */
  readonly label: string;
  /**
   * A path inside the app, such as `/account`, or the full address of a
   * document outside it. An outside address opens in the browser, on web in a
   * new tab, so a form that is half filled in stays as it is. A `mailto:`
   * address opens a message in the device's email app.
   */
  readonly href: string;
  readonly testID?: string;
}

const isOutside = (href: string) => /^https?:\/\//i.test(href);
const isMessage = (href: string) => /^mailto:/i.test(href);

/**
 * The app's link: underlined words that lead to another screen or to a
 * document. It is announced as a link, offers a target at least 48 high, and
 * shows an outline when it has keyboard focus. On web it is a real link, so
 * it can be followed with the keyboard and its address can be seen.
 */
export function AppLink({ label, href, testID }: AppLinkProps) {
  const [focused, setFocused] = useState(false);
  const layout = useScreenLayout();

  const shared = {
    accessibilityRole: 'link' as const,
    accessibilityLabel: label,
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
    // One flat style: the router's link refuses a list of styles on its child.
    style: StyleSheet.flatten([
      styles.link,
      layout === 'form' && styles.leading,
      focused && focusOutline,
    ]),
    testID,
  };
  const words = (
    <AppText variant="label" color="primary" underline>
      {label}
    </AppText>
  );

  if (isMessage(href)) {
    // A message to write: the device's email app opens it. On web it is a
    // plain link, without a new tab, which a mail link would leave empty.
    const webProps = Platform.OS === 'web' ? ({ href } as object) : {};
    const open = () => {
      if (Platform.OS !== 'web') Linking.openURL(href).catch(() => undefined);
    };
    return (
      <Pressable {...shared} {...webProps} onPress={open}>
        {words}
      </Pressable>
    );
  }

  if (isOutside(href)) {
    // On web the address goes on the element itself, which makes it a link the
    // browser opens. React Native's types do not know these two properties.
    const webProps =
      Platform.OS === 'web'
        ? ({ href, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } } as object)
        : {};
    const open = () => {
      // If the device has nothing that can open the address the screen simply
      // stays as it is.
      if (Platform.OS !== 'web') Linking.openURL(href).catch(() => undefined);
    };
    return (
      <Pressable {...shared} {...webProps} onPress={open}>
        {words}
      </Pressable>
    );
  }

  return (
    <Link href={href} asChild>
      <Pressable {...shared}>{words}</Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  link: {
    alignSelf: 'center',
    justifyContent: 'center',
    minWidth: minimumTouchTarget,
    minHeight: minimumTouchTarget,
    maxWidth: '100%',
    paddingVertical: spacing.small,
    borderRadius: spacing.small,
  },
  leading: { alignSelf: 'flex-start' },
});
