import type { Profile } from '@app/contract';
import { FEATURE_PROFILES, REMOVED_PROFILE_RETENTION_DAYS } from '@app/contract';
import type { ComponentRef, RefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '../components/AppButton';
import { AppLink } from '../components/AppLink';
import { AppText } from '../components/AppText';
import type { CheckboxControl } from '../components/Checkbox';
import { Checkbox } from '../components/Checkbox';
import { FormMessage } from '../components/FormMessage';
import { Screen } from '../components/Screen';
import { useAnnounce } from '../components/ScreenAnnouncer';
import type { TextFieldInput } from '../components/TextField';
import { TextField } from '../components/TextField';
import { bringIntoView, focusAndBringIntoView } from '../forms/bringIntoView';
import { problemMessage } from '../forms/problems';
import { useSubmission } from '../forms/useSubmission';
import { t } from '../i18n';
import type { FieldErrors, ProfileField, ProfileValues } from '../profiles/profileForm';
import {
  checkProfile,
  emptyValues,
  profileFields,
  refusedFields,
  valuesOf,
} from '../profiles/profileForm';
import { useShell } from '../shell/ShellContext';
import { colors, spacing } from '../theme/tokens';

type Loaded =
  | { readonly status: 'loading' }
  | { readonly status: 'failed'; readonly problem: string }
  | { readonly status: 'ready' };

const fieldSettings = {
  displayName: {
    label: 'member.profile.displayName.label',
    advice: 'member.profile.displayName.advice',
    kind: 'name',
  },
  formerEmployer: {
    label: 'member.profile.formerEmployer.label',
    advice: 'member.profile.optional',
    kind: 'freeText',
  },
  role: { label: 'member.profile.role.label', advice: 'member.profile.optional', kind: 'freeText' },
  yearLeft: {
    label: 'member.profile.yearLeft.label',
    advice: 'member.profile.yearLeft.advice',
    kind: 'year',
  },
} as const satisfies Record<ProfileField, object>;

/**
 * The member's own profile (spec `member-profiles`).
 *
 * Before anything is typed it says who can see a profile, that only a name
 * is needed and that nobody checks what is written. Every optional field
 * starts empty and is marked "Optional". Before the first save, and again
 * when the service asks for it, a box that starts unticked asks the member
 * to agree to the rules for profiles in the terms and to the profile being
 * stored and shown to every signed-in member; before it, the screen says
 * that a removed profile is kept 180 days for the operator alone and links
 * to the terms and the privacy notice. It is sent with the versions of the
 * terms and the privacy notice in force.
 *
 * A field at fault is said beside it, focus moves to the first one, and
 * nothing typed is lost. "Saved" and "Deleted" are said on the screen and
 * to screen readers. Deleting asks first. Nothing is kept on the device.
 *
 * If the service says profiles are not available, every profile control
 * disappears and the person is taken home.
 */
export function ProfileScreen() {
  const { api, documents, featureSwitchedOff, refreshAccount, refreshDocuments } = useShell();
  const announce = useAnnounce();
  const { sending, sendingMessage, run } = useSubmission();
  const title = t('member.profile.title');

  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [stored, setStored] = useState<Profile | null>(null);
  const [values, setValues] = useState<ProfileValues>(emptyValues);
  const [agreed, setAgreed] = useState(false);
  // The service asked for the agreement again for a profile that exists.
  const [agreementAsked, setAgreementAsked] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [agreementError, setAgreementError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const needsAgreement = stored === null || agreementAsked;

  // Profiles were switched off while the app was open.
  const notAvailable = useCallback(
    () => featureSwitchedOff(FEATURE_PROFILES),
    [featureSwitchedOff],
  );

  useEffect(() => {
    let stale = false;
    void api.getProfile().then((result) => {
      if (stale) return;
      if (result.ok) {
        setStored(result.data.profile);
        setValues(valuesOf(result.data.profile));
        setLoaded({ status: 'ready' });
        return;
      }
      // An ended session takes the person to the sign-in screen, which says so.
      if (result.error.code === 'sign_in_required') return;
      if (result.error.code === 'not_available') {
        notAvailable();
        return;
      }
      setLoaded({ status: 'failed', problem: problemMessage(result.error) });
    });
    return () => {
      stale = true;
    };
  }, [api, attempt, notAvailable]);

  // When a save is refused, the first field at fault takes focus with the
  // whole of it in view; when only the box is missing, the box is brought
  // into view. See `forms/bringIntoView.ts`.
  const inputs: Record<ProfileField, RefObject<TextFieldInput | null>> = {
    displayName: useRef<TextFieldInput>(null),
    formerEmployer: useRef<TextFieldInput>(null),
    role: useRef<TextFieldInput>(null),
    yearLeft: useRef<TextFieldInput>(null),
  };
  const agreementBox = useRef<CheckboxControl | null>(null);
  const deleteConfirmation = useRef<ComponentRef<typeof View> | null>(null);
  const [refusals, setRefusals] = useState(0);
  useEffect(() => {
    if (refusals === 0) return undefined;
    const first = profileFields.find((field) => errors[field] !== undefined);
    if (first !== undefined) return focusAndBringIntoView(inputs[first].current);
    return agreementError === null ? undefined : bringIntoView(agreementBox.current, 'center');
    // Only when a new refusal has been shown, not whenever a message changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refusals]);
  useEffect(() => {
    if (confirmingDelete) return bringIntoView(deleteConfirmation.current, 'center');
    return undefined;
  }, [confirmingDelete]);

  const change = (field: ProfileField, text: string) => {
    setValues((current) => ({ ...current, [field]: text }));
    setNotice(null);
  };

  const refuse = (fieldErrors: FieldErrors, agreementMessage: string | null) => {
    setErrors(fieldErrors);
    setAgreementError(agreementMessage);
    setRefusals((count) => count + 1);
    announce(
      [...profileFields.map((field) => fieldErrors[field]), agreementMessage]
        .filter(Boolean)
        .join(' '),
    );
  };

  const fail = (message: string) => {
    setProblem(message);
    announce(message);
  };

  const save = () =>
    run(async () => {
      setProblem(null);
      setNotice(null);
      const checked = checkProfile(values);
      const agreementMessage =
        needsAgreement && !agreed
          ? t(
              agreementAsked
                ? 'member.profile.agreement.again'
                : 'member.profile.agreement.missing',
            )
          : null;
      if (!checked.ok || agreementMessage !== null) {
        refuse(checked.ok ? {} : checked.errors, agreementMessage);
        return;
      }
      setErrors({});
      setAgreementError(null);
      if (needsAgreement && !documents) {
        // No agreement can be given to documents the service has not named.
        fail(t('member.profile.cannotSave'));
        return;
      }

      const agreement =
        needsAgreement && documents
          ? {
              terms: documents.terms.version,
              privacyNotice: documents.privacyNotice.version,
            }
          : undefined;
      const result = await api.saveProfile({
        ...checked.input,
        ...(agreement ? { agreement } : {}),
      });
      if (result.ok) {
        setStored(result.data);
        setValues(valuesOf(result.data));
        setAgreed(false);
        setAgreementAsked(false);
        setNotice(t('member.profile.saved'));
        announce(t('member.profile.saved'));
        // The account lists the agreement to show the profile.
        if (agreement) void refreshAccount();
        return;
      }
      const { error } = result;
      if (error.code === 'sign_in_required') return;
      if (error.code === 'not_available') {
        notAvailable();
        return;
      }
      if (error.code !== 'invalid_request' || error.source !== 'server') {
        fail(problemMessage(error));
        return;
      }
      const refused = refusedFields(error.fields ?? []);
      if (refused.agreement) {
        // A new version needs fresh agreement, or the versions shown have
        // changed: read them again and ask once more.
        await refreshDocuments();
        setAgreed(false);
        if (stored !== null) setAgreementAsked(true);
      }
      if (!refused.agreement && Object.keys(refused.errors).length === 0) {
        fail(t('member.error.unexpected'));
        return;
      }
      refuse(
        refused.errors,
        refused.agreement
          ? t(
              stored === null
                ? 'member.profile.agreement.missing'
                : 'member.profile.agreement.again',
            )
          : null,
      );
    });

  const deleteProfile = () =>
    run(async () => {
      setProblem(null);
      setNotice(null);
      const result = await api.deleteProfile();
      if (!result.ok) {
        if (result.error.code === 'sign_in_required') return;
        fail(problemMessage(result.error));
        return;
      }
      setStored(null);
      setValues(emptyValues);
      setErrors({});
      setAgreed(false);
      setAgreementAsked(false);
      setAgreementError(null);
      setConfirmingDelete(false);
      setNotice(t('member.profile.deleted'));
      announce(t('member.profile.deleted'));
      void refreshAccount();
    });

  if (loaded.status !== 'ready') {
    const message = loaded.status === 'loading' ? t('member.profile.loading') : loaded.problem;
    return (
      <Screen announcement={message} testID="profile-loading-screen">
        <AppText variant="title">{title}</AppText>
        <AppText color={loaded.status === 'failed' ? 'error' : 'text'}>{message}</AppText>
        {loaded.status === 'failed' ? (
          <AppButton
            label={t('member.profile.retry')}
            onPress={() => {
              setLoaded({ status: 'loading' });
              setAttempt((count) => count + 1);
            }}
            testID="retry-button"
          />
        ) : null}
        <AppLink label={t('member.profile.home')} href="/" testID="home-link" />
      </Screen>
    );
  }

  return (
    <Screen announcement={title} layout="form" testID="profile-screen">
      <AppText variant="title">{title}</AppText>
      <View style={styles.notice} testID="profile-who-sees">
        <AppText>{t('member.profile.whoSees')}</AppText>
        <AppText>{t('member.profile.onlyName')}</AppText>
        <AppText>{t('member.profile.notChecked')}</AppText>
      </View>

      {profileFields.map((field) => (
        <TextField
          key={field}
          label={t(fieldSettings[field].label)}
          advice={t(fieldSettings[field].advice)}
          kind={fieldSettings[field].kind}
          value={values[field]}
          onChangeText={(text) => change(field, text)}
          error={errors[field] ?? null}
          inputRef={inputs[field]}
          testID={`profile-${field}-field`}
        />
      ))}

      {needsAgreement ? (
        <View style={styles.agreement}>
          {/* What the box agrees to, before it: the copy kept of a removed
              profile, and the two documents. The links open the pages; the
              sections on profiles are published with the versions that
              describe them, so no link names a section that may not be there. */}
          <AppText testID="profile-removed-kept">
            {t('member.profile.agreement.removedKept', { days: REMOVED_PROFILE_RETENTION_DAYS })}
          </AppText>
          {documents ? (
            <View testID="profile-document-links">
              <AppLink
                label={t('member.profile.agreement.rulesLink')}
                href={documents.terms.url}
                testID="profile-rules-link"
              />
              <AppLink
                label={t('member.profile.agreement.noticeLink')}
                href={documents.privacyNotice.url}
                testID="profile-notice-link"
              />
            </View>
          ) : null}
          <Checkbox
            label={t('member.profile.agreement.label')}
            checked={agreed}
            onChange={(checked) => {
              setAgreed(checked);
              if (checked) setAgreementError(null);
            }}
            error={agreementError}
            controlRef={agreementBox}
            testID="profile-agreement-box"
          />
        </View>
      ) : null}

      <FormMessage
        problem={problem}
        notice={notice}
        sending={sending ? sendingMessage : null}
        testID="profile"
      />
      <AppButton
        label={t('member.profile.save')}
        onPress={() => void save()}
        busy={sending}
        testID="save-profile-button"
      />

      {stored !== null && !confirmingDelete ? (
        <AppButton
          label={t('member.profile.delete')}
          onPress={() => {
            setConfirmingDelete(true);
            announce(
              `${t('member.profile.deleteConfirm.title')} ${t('member.profile.deleteConfirm.body')}`,
            );
          }}
          variant="secondary"
          testID="delete-profile-button"
        />
      ) : null}
      {stored !== null && confirmingDelete ? (
        <View ref={deleteConfirmation} style={styles.notice} testID="delete-profile-confirmation">
          <AppText variant="heading">{t('member.profile.deleteConfirm.title')}</AppText>
          <AppText>{t('member.profile.deleteConfirm.body')}</AppText>
          <AppButton
            label={t('member.profile.deleteConfirm.yes')}
            onPress={() => void deleteProfile()}
            variant="secondary"
            busy={sending}
            testID="confirm-delete-profile-button"
          />
          <AppButton
            label={t('member.profile.deleteConfirm.no')}
            onPress={() => setConfirmingDelete(false)}
            variant="secondary"
            testID="keep-profile-button"
          />
        </View>
      ) : null}

      <AppLink label={t('member.profile.members')} href="/members" testID="members-link" />
      <AppLink label={t('member.profile.home')} href="/" testID="home-link" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  notice: {
    gap: spacing.small,
    padding: spacing.medium,
    borderWidth: 1,
    borderRadius: spacing.small,
    borderColor: colors.border,
  },
  agreement: { gap: spacing.small / 2 },
});
