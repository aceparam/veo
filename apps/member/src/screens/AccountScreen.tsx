import type { AccountResponse } from '@app/contract';
import { agreementKinds, FEATURE_PROFILES } from '@app/contract';
import { isDraftVersion } from '@app/i18n';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '../components/AppButton';
import { AppLink } from '../components/AppLink';
import { AppText } from '../components/AppText';
import { DocumentLinks } from '../components/DocumentLinks';
import { FormMessage } from '../components/FormMessage';
import { Screen } from '../components/Screen';
import { useAnnounce } from '../components/ScreenAnnouncer';
import { problemMessage } from '../forms/problems';
import { useSubmission } from '../forms/useSubmission';
import { formatDate, t } from '../i18n';
import { useFeatureFlag, useShell } from '../shell/ShellContext';
import { spacing } from '../theme/tokens';

const agreementWording = {
  age18OrOver: 'member.account.agreements.age18OrOver',
  emailUse: 'member.account.agreements.emailUse',
  terms: 'member.account.agreements.terms',
} as const;

export interface AccountScreenProps {
  readonly account: AccountResponse;
}

/**
 * Everything the service holds for the person to see: the email address they
 * signed up with, the date they joined, and what they agreed to and when
 * (the agreement to show a profile included, while they have one),
 * with links to read the terms and the privacy notice again and the address
 * to write to for a copy of it or with a question. From here they can sign
 * out or go on to delete the account.
 */
export function AccountScreen({ account }: AccountScreenProps) {
  const { contact, documents, signOut } = useShell();
  const profilesOn = useFeatureFlag(FEATURE_PROFILES);
  const profileAgreement = account.agreements.profileShownToMembers;
  const announce = useAnnounce();
  const { sending, sendingMessage, run } = useSubmission();
  const [problem, setProblem] = useState<string | null>(null);
  const title = t('member.account.title');

  const pressSignOut = () =>
    run(async () => {
      setProblem(null);
      const failure = await signOut();
      if (failure === null) return;
      // Web only: the browser still holds the session, so say it did not work.
      const message = problemMessage(failure);
      setProblem(message);
      announce(message);
    });

  return (
    <Screen announcement={title} layout="form" testID="account-screen">
      <AppText variant="title">{title}</AppText>
      <View style={styles.pair}>
        <AppText variant="label">{t('member.account.email')}</AppText>
        <AppText testID="account-email">{account.email}</AppText>
      </View>
      <AppText testID="account-joined">
        {t('member.account.joined', { date: formatDate(account.joinedAt) })}
      </AppText>

      <AppText variant="heading">{t('member.account.agreements.title')}</AppText>
      {agreementKinds.map((kind) => (
        <View key={kind} style={styles.pair} testID={`agreement-${kind}`}>
          <AppText>{t(agreementWording[kind])}</AppText>
          <AppText>
            {/* A draft was never in force, so it is not shown as if it were. */}
            {t(
              isDraftVersion(account.agreements[kind].version)
                ? 'member.account.agreements.whenDraft'
                : 'member.account.agreements.when',
              {
                date: formatDate(account.agreements[kind].acceptedAt),
                version: account.agreements[kind].version,
              },
            )}
          </AppText>
        </View>
      ))}
      {/* The agreement to show a profile, while the member holds one. */}
      {profileAgreement ? (
        <View style={styles.pair} testID="agreement-profileShownToMembers">
          <AppText>{t('member.account.agreements.profileShownToMembers')}</AppText>
          <AppText>
            {t('member.account.agreements.profileWhen', {
              date: formatDate(profileAgreement.acceptedAt),
              terms: profileAgreement.terms,
              privacyNotice: profileAgreement.privacyNotice,
            })}
          </AppText>
        </View>
      ) : null}

      {/* What was agreed to can be read again at any time. Not shown when
          the service has no documents to serve. */}
      {documents ? <DocumentLinks documents={documents} /> : null}

      <AppText testID="account-contact">
        {t('member.account.contact', { contactAddress: contact.email })}
      </AppText>

      {profilesOn ? (
        <AppLink label={t('member.account.profile')} href="/profile" testID="profile-link" />
      ) : null}
      <AppLink label={t('member.account.home')} href="/" testID="home-link" />
      <FormMessage problem={problem} sending={sending ? sendingMessage : null} testID="account" />
      <AppButton
        label={t('member.account.signOut')}
        onPress={() => void pressSignOut()}
        variant="secondary"
        busy={sending}
        testID="sign-out-button"
      />
      <AppLink
        label={t('member.account.delete')}
        href="/delete-account"
        testID="delete-account-link"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  pair: { gap: spacing.small / 2 },
});
