import type { VersionedPlatform } from '@app/contract';
import { Linking } from 'react-native';

import { AppButton } from '../components/AppButton';
import { AppText } from '../components/AppText';
import { Screen } from '../components/Screen';
import { t } from '../i18n';

export interface UpdateRequiredScreenProps {
  /** Decides which store the button names. Web never shows this screen. */
  readonly platform: VersionedPlatform;
  /** The address the button opens. */
  readonly storeUrl: string;
}

/**
 * Android and iOS only. Shown instead of everything else when the installed
 * version is no longer supported: it says why and offers the way to the
 * platform's app store.
 */
export function UpdateRequiredScreen({ platform, storeUrl }: UpdateRequiredScreenProps) {
  const title = t('member.updateRequired.title');

  const openStore = () => {
    // If the device has nothing that can open the address there is no better
    // place to send the person, so the screen simply stays as it is.
    Linking.openURL(storeUrl).catch(() => undefined);
  };

  return (
    <Screen announcement={title} testID="update-required-screen">
      <AppText variant="title">{title}</AppText>
      <AppText>{t('member.updateRequired.body')}</AppText>
      <AppButton
        label={t(`member.updateRequired.action.${platform}`)}
        onPress={openStore}
        testID="update-button"
      />
    </Screen>
  );
}
