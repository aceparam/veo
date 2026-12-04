import type { Profile } from '@app/contract';
import { FEATURE_PROFILES, isPathParameterValue } from '@app/contract';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { AppButton } from '../components/AppButton';
import { AppLink } from '../components/AppLink';
import { AppText } from '../components/AppText';
import { Screen } from '../components/Screen';
import { problemMessage } from '../forms/problems';
import { t } from '../i18n';
import { useShell } from '../shell/ShellContext';
import { spacing } from '../theme/tokens';

type Shown =
  | { readonly status: 'loading' }
  | { readonly status: 'shown'; readonly profile: Profile }
  | { readonly status: 'notAvailable' }
  | { readonly status: 'failed'; readonly problem: string };

/**
 * The address of a profile, as the report carries it: on web the page's own
 * address, which is what a member sees and what the operator's commands
 * take; on Android and iOS the same path, there being no page.
 */
function profileAddress(id: string): string {
  const path = `/members/${encodeURIComponent(id)}`;
  const origin = Platform.OS === 'web' ? globalThis.location?.origin : undefined;
  return origin ? `${origin}${path}` : path;
}

/**
 * A message to the contact address holding the profile's address and
 * nothing else about it: no name, no field, no subject.
 */
function reportHref(contactAddress: string, id: string): string {
  return `mailto:${contactAddress}?body=${encodeURIComponent(profileAddress(id))}`;
}

/**
 * One member's profile (spec `member-profiles`, "Seeing other members").
 *
 * Each field is its own piece of text, shown exactly as saved, never as a
 * link; above them, that it is written by the member and not checked. Then
 * the way to report it. The id is the one the list gave, sent as it is: ids
 * are opaque, the client encodes it, and the service answers `not_found` for
 * one it does not know. An id that no path can carry (empty, `.` or `..`,
 * which would name another path however it is encoded) is answered as not
 * found without asking.
 *
 * A profile that cannot be shown, whatever the reason, gets one message and
 * the way back to the list. If the service says profiles are not available,
 * every profile control disappears and the person is taken home.
 */
export function MemberProfileScreen({ id }: { readonly id: string }) {
  const { api, contact, featureSwitchedOff } = useShell();
  const usable = isPathParameterValue(id);
  const [shown, setShown] = useState<Shown>(
    usable ? { status: 'loading' } : { status: 'notAvailable' },
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!usable) return;
    let stale = false;
    void api.getMember(id).then((result) => {
      if (stale) return;
      if (result.ok) {
        setShown({ status: 'shown', profile: result.data });
        return;
      }
      const { code } = result.error;
      // An ended session takes the person to the sign-in screen, which says so.
      if (code === 'sign_in_required') return;
      if (code === 'not_available') {
        featureSwitchedOff(FEATURE_PROFILES);
        return;
      }
      setShown(
        code === 'not_found'
          ? { status: 'notAvailable' }
          : { status: 'failed', problem: problemMessage(result.error) },
      );
    });
    return () => {
      stale = true;
    };
  }, [api, id, usable, attempt, featureSwitchedOff]);

  const backToList = (
    <AppLink label={t('member.memberProfile.list')} href="/members" testID="members-link" />
  );

  if (shown.status === 'loading' || shown.status === 'failed') {
    const message = shown.status === 'loading' ? t('member.memberProfile.loading') : shown.problem;
    return (
      <Screen announcement={message} testID="member-profile-loading-screen">
        <AppText variant="title">{message}</AppText>
        {shown.status === 'failed' ? (
          <AppButton
            label={t('member.memberProfile.retry')}
            onPress={() => {
              setShown({ status: 'loading' });
              setAttempt((count) => count + 1);
            }}
            testID="retry-button"
          />
        ) : null}
        {backToList}
      </Screen>
    );
  }

  if (shown.status === 'notAvailable') {
    const title = t('member.memberProfile.notAvailable.title');
    return (
      <Screen announcement={title} testID="member-profile-not-available-screen">
        <AppText variant="title">{title}</AppText>
        <AppText>{t('member.memberProfile.notAvailable.body')}</AppText>
        {backToList}
      </Screen>
    );
  }

  const { profile } = shown;
  const detail = (label: string, value: string, testID: string) => (
    <View style={styles.pair} testID={testID}>
      <AppText variant="label">{label}</AppText>
      <AppText>{value}</AppText>
    </View>
  );
  return (
    <Screen announcement={profile.displayName} layout="form" testID="member-profile-screen">
      <AppText variant="title">{profile.displayName}</AppText>
      <AppText testID="profile-not-checked">{t('member.memberProfile.notChecked')}</AppText>
      {profile.formerEmployer === undefined
        ? null
        : detail(
            t('member.memberProfile.formerEmployer'),
            profile.formerEmployer,
            'profile-employer',
          )}
      {profile.role === undefined
        ? null
        : detail(t('member.memberProfile.role'), profile.role, 'profile-role')}
      {profile.yearLeft === undefined
        ? null
        : detail(t('member.memberProfile.yearLeft'), String(profile.yearLeft), 'profile-year')}
      <AppText>{t('member.memberProfile.reportAdvice')}</AppText>
      <AppLink
        label={t('member.memberProfile.report')}
        href={reportHref(contact.email, profile.id)}
        testID="report-link"
      />
      {/* For a phone with no email app: the address as text, to copy. */}
      <AppText testID="report-address">
        {t('member.memberProfile.reportAddress', { contactAddress: contact.email })}
      </AppText>
      {backToList}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pair: { gap: spacing.small / 2 },
});
