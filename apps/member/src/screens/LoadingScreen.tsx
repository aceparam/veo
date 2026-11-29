import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '../components/AppText';
import { Screen } from '../components/Screen';
import { t } from '../i18n';
import { colors } from '../theme/tokens';

/**
 * Shown while the app reads its configuration.
 *
 * The wording is the screen's heading and is announced to screen readers when
 * the screen appears. The spinner is decoration and is hidden from them; the
 * text says the same thing.
 */
export function LoadingScreen() {
  const label = t('member.loading.label');
  return (
    <Screen announcement={label} testID="loading-screen">
      <View
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.spinner}
      >
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
      <AppText variant="title">{label}</AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  spinner: { alignItems: 'center' },
});
