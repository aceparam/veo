import { AppText } from '../components/AppText';
import { Screen } from '../components/Screen';
import { t } from '../i18n';

/** Shown until member features exist: the product name and a note that the service is being prepared. */
export function HomeScreen() {
  const title = t('member.home.title');
  return (
    <Screen announcement={title} testID="home-screen">
      <AppText variant="title">{title}</AppText>
      <AppText>{t('member.home.body')}</AppText>
    </Screen>
  );
}
