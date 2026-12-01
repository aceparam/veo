import type { Documents } from '@app/contract';
import { View } from 'react-native';

import { t } from '../i18n';
import { AppLink } from './AppLink';

export interface DocumentLinksProps {
  /** The documents the API serves, with their addresses. */
  readonly documents: Pick<Documents, 'terms' | 'privacyNotice'>;
}

/**
 * Links to the terms and the privacy notice, at the addresses the API
 * served. On web each opens in a new tab, so nothing on the screen is lost;
 * on Android and iOS, in the device's browser. The app never carries the
 * documents' text: both are pages of the public site.
 *
 * The sign-up screen places its two links beside what each is about; the
 * sign-in and account screens show both together with this.
 */
export function DocumentLinks({ documents }: DocumentLinksProps) {
  return (
    <View testID="document-links">
      <AppLink label={t('member.documents.terms')} href={documents.terms.url} testID="terms-link" />
      <AppLink
        label={t('member.documents.privacyNotice')}
        href={documents.privacyNotice.url}
        testID="privacy-notice-link"
      />
    </View>
  );
}
