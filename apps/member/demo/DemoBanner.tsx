import { useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '../src/components/AppText';
import { colors, spacing } from '../src/theme/tokens';
import type { DemoApi, DemoNotice } from './fakeApi';
import { t } from './wording';

const nothingYet = (): DemoNotice | null => null;
const noPreviewYet = () => false;

/**
 * The band above every screen of the demo: that it is a demo with sample
 * data, that nothing is sent or kept and no email is sent; while the
 * profiles preview is on, that profiles are switched off in the pilot; and,
 * once a code has been asked for, the code the real service would have
 * emailed. Screen readers are told when the code appears.
 *
 * The pages are rendered ahead of time without a notice, and the browser
 * shows the first one only after it has taken over the page, so the two
 * never disagree.
 */
export function DemoBanner({ api }: { readonly api: DemoApi }) {
  const notice = useSyncExternalStore(api.subscribe, api.notice, nothingYet);
  const preview = useSyncExternalStore(api.subscribe, api.profilesPreview, noPreviewYet);
  return (
    <View role="banner" style={styles.banner} testID="demo-banner">
      <AppText variant="label" color="onPrimary">
        {t('demo.banner')}
      </AppText>
      {preview ? (
        <AppText variant="label" color="onPrimary" testID="demo-preview">
          {t('demo.preview')}
        </AppText>
      ) : null}
      <View aria-live="polite">
        {notice?.kind === 'code' ? (
          <AppText variant="label" color="onPrimary" testID="demo-code">
            {t('demo.code', { code: notice.code })}
          </AppText>
        ) : null}
        {notice?.kind === 'noCode' ? (
          <AppText color="onPrimary" testID="demo-no-code">
            {t('demo.noCode')}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.medium,
    paddingVertical: spacing.small,
    gap: spacing.small,
  },
});
