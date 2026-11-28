import { createTranslator } from '@app/i18n';
import { StyleSheet, Text, View } from 'react-native';

// Placeholder that proves the app builds inside the workspace and reads its
// wording from the shared catalogue. The real shell replaces this screen.
const { t } = createTranslator('en');

export default function HomeScreen() {
  return (
    <View style={styles.screen}>
      <Text accessibilityRole="header" style={styles.title}>
        {t('member.home.title')}
      </Text>
      <Text style={styles.body}>{t('member.home.body')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 28, fontWeight: '600', textAlign: 'center' },
  body: { fontSize: 18, textAlign: 'center' },
});
