import type { Documents } from '@app/contract';
import {
  CLOSED_ACCOUNT_RETENTION_DAYS,
  EMAIL_SERVICE_COUNTRY,
  EMAIL_SERVICE_RETENTION_DAYS,
  emailAddressSchema,
} from '@app/contract';
import { useEffect, useRef, useState } from 'react';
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
import { responsibleName, t } from '../i18n';
import { useShell } from '../shell/ShellContext';
import { colors, spacing } from '../theme/tokens';

/** The three boxes of the sign-up screen, by the name each agreement has in the account. */
export const agreementBoxes = ['age18OrOver', 'emailUse', 'terms'] as const;
export type AgreementBox = (typeof agreementBoxes)[number];
export type Ticks = Readonly<Record<AgreementBox, boolean>>;

/** No box is ticked in advance. */
export const noTicks: Ticks = { age18OrOver: false, emailUse: false, terms: false };

const boxWording = {
  age18OrOver: { label: 'member.signUp.age.label', missing: 'member.signUp.age.missing' },
  emailUse: { label: 'member.signUp.emailUse.label', missing: 'member.signUp.emailUse.missing' },
  terms: { label: 'member.signUp.terms.label', missing: 'member.signUp.terms.missing' },
} as const;

/**
 * What a sign-up sends as the three agreements: the version of what the
 * person was shown when they ticked each box.
 */
export function agreementVersions(documents: Documents) {
  return {
    age18OrOver: documents.ageDeclaration.version,
    // Consent to the use of the address is recorded against the privacy
    // notice, which is the notice that describes that use.
    emailUse: documents.privacyNotice.version,
    terms: documents.terms.version,
  };
}

export interface SignUpScreenProps {
  /** The invitation the API has said can be used. */
  readonly invitationCode: string;
  /** The documents being shown, at the versions that will be sent back. */
  readonly documents: Documents;
  /** Held by the caller, so the address and the ticks survive a visit to the code screen and back. */
  readonly email: string;
  readonly onChangeEmail: (email: string) => void;
  readonly ticks: Ticks;
  readonly onChangeTicks: (ticks: Ticks) => void;
  /** Called once the API has taken the request for a code. */
  readonly onCodeRequested: () => void;
}

/**
 * Creating an account, reached with a valid invitation.
 *
 * The only thing typed is the email address. The short notice is on the
 * screen itself, above the boxes: it is information for the person, and they
 * are not asked to accept it. Three separate boxes follow, none ticked in
 * advance. A missing box or an address that is not one is said beside it,
 * and nothing typed or ticked is lost.
 */
export function SignUpScreen({
  invitationCode,
  documents,
  email,
  onChangeEmail,
  ticks,
  onChangeTicks,
  onCodeRequested,
}: SignUpScreenProps) {
  const { api, contact, refreshDocuments } = useShell();
  const announce = useAnnounce();
  const { sending, sendingMessage, run } = useSubmission();
  const [emailError, setEmailError] = useState<string | null>(null);
  const [missing, setMissing] = useState<readonly AgreementBox[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const emailInput = useRef<TextFieldInput>(null);
  const title = t('member.signUp.title');

  // The form is long, and the button is at its end. When something is
  // refused, the first thing that needs attention is brought into view: the
  // address field takes focus, ready to be corrected; otherwise, on web, the
  // page scrolls to the first box that is missing. On Android and iOS the
  // boxes sit directly above the button that was just pressed.
  //
  // This runs after the messages have been put on the page, so the page has
  // its new height by the time anything is scrolled. The field and the box
  // are the ones this screen holds, not ones looked up on the page. How the
  // scrolling is done, and why the browser is not left to do it, is in
  // `forms/bringIntoView.ts`.
  const boxControls = useRef<Record<AgreementBox, CheckboxControl | null>>({
    age18OrOver: null,
    emailUse: null,
    terms: null,
  });
  const [refusals, setRefusals] = useState(0);
  useEffect(() => {
    if (refusals === 0) return undefined;
    if (emailError !== null) return focusAndBringIntoView(emailInput.current);
    const firstMissing = missing[0];
    return firstMissing === undefined
      ? undefined
      : bringIntoView(boxControls.current[firstMissing], 'center');
    // Only when a new refusal has been shown, not whenever the message changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refusals]);

  const tick = (box: AgreementBox, checked: boolean) => {
    onChangeTicks({ ...ticks, [box]: checked });
    if (checked) setMissing((current) => current.filter((name) => name !== box));
  };

  const submit = () =>
    run(async () => {
      setProblem(null);
      // The shape of the address and the three boxes are checked here only to
      // answer faster. The API enforces both.
      const invalidEmail = emailAddressSchema.safeParse(email).success
        ? null
        : t('member.email.invalid');
      const unticked = agreementBoxes.filter((box) => !ticks[box]);
      setEmailError(invalidEmail);
      setMissing(unticked);
      if (invalidEmail !== null || unticked.length > 0) {
        setRefusals((count) => count + 1);
        announce(
          [invalidEmail, ...unticked.map((box) => t(boxWording[box].missing))]
            .filter(Boolean)
            .join(' '),
        );
        return;
      }

      const result = await api.requestSignInCode({
        email: email.trim(),
        signUp: { invitationCode, agreements: agreementVersions(documents) },
      });
      if (result.ok) {
        onCodeRequested();
        return;
      }
      if (result.error.code !== 'invalid_request') {
        const message = problemMessage(result.error);
        setProblem(message);
        announce(message);
        return;
      }
      // The API refused the request itself. If it names the address, that is
      // what is wrong.
      const fields = result.error.source === 'server' ? (result.error.fields ?? []) : [];
      if (fields.some(({ field }) => field === 'email')) {
        const message = t('member.email.invalid');
        setEmailError(message);
        setRefusals((count) => count + 1);
        announce(message);
        return;
      }
      // Otherwise the versions sent are no longer the current ones: the terms
      // or the notice changed while the screen was open. The new ones are
      // fetched, and the boxes are cleared because what they were ticked for
      // has changed. The address stays.
      await refreshDocuments();
      onChangeTicks(noTicks);
      const message = t('member.signUp.outOfDate');
      setProblem(message);
      announce(message);
    });

  return (
    <Screen announcement={title} layout="form" testID="sign-up-screen">
      <AppText variant="title">{title}</AppText>
      <AppText>{t('member.signUp.intro')}</AppText>
      <TextField
        label={t('member.email.label')}
        advice={t('member.email.advice')}
        kind="email"
        value={email}
        onChangeText={onChangeEmail}
        error={emailError}
        inputRef={emailInput}
        testID="email-field"
      />

      <View style={styles.notice} testID="sign-up-notice">
        <AppText variant="heading">{t('member.signUp.notice.title')}</AppText>
        {/* Who runs the service, first: the sentence a person agrees to
            below names only a product. The name is a setting of the build. */}
        <AppText testID="sign-up-notice-who">
          {t('member.signUp.notice.who', { responsibleName })}
        </AppText>
        <AppText>{t('member.signUp.notice.collected')}</AppText>
        <AppText>{t('member.signUp.notice.use')}</AppText>
        {/* Which country the company that delivers the emails is in, what it
            receives and for how long it keeps each one: the country and the
            number from the contract, where they change together with the
            delivery service. */}
        <AppText>
          {t('member.signUp.notice.delivery', {
            emailCountry: t(`country.${EMAIL_SERVICE_COUNTRY}`),
            emailDays: EMAIL_SERVICE_RETENTION_DAYS,
          })}
        </AppText>
        <AppText>
          {t('member.signUp.notice.withdraw', { days: CLOSED_ACCOUNT_RETENTION_DAYS })}
        </AppText>
        <AppText>{t('member.signUp.notice.contact', { contactAddress: contact.email })}</AppText>
        <AppText>{t('member.signUp.notice.complain')}</AppText>
        <AppLink
          label={t('member.documents.privacyNotice')}
          href={documents.privacyNotice.url}
          testID="privacy-notice-link"
        />
      </View>

      {agreementBoxes.map((box) => (
        <View key={box} style={styles.box}>
          <Checkbox
            label={t(boxWording[box].label)}
            checked={ticks[box]}
            onChange={(checked) => tick(box, checked)}
            error={missing.includes(box) ? t(boxWording[box].missing) : null}
            controlRef={(control) => {
              boxControls.current[box] = control;
            }}
            testID={`${box}-box`}
          />
          {box === 'terms' ? (
            <AppLink
              label={t('member.documents.terms')}
              href={documents.terms.url}
              testID="terms-link"
            />
          ) : null}
        </View>
      ))}

      {/* Nobody should agree to a document they could not read. */}
      <AppText testID="documents-cannot-open">
        {t('member.documents.cannotOpen', { contactAddress: contact.email })}
      </AppText>

      <FormMessage problem={problem} sending={sending ? sendingMessage : null} testID="sign-up" />
      <AppButton
        label={t('member.signUp.submit')}
        onPress={() => void submit()}
        busy={sending}
        testID="send-code-button"
      />
      <AppLink label={t('member.signUp.signIn')} href="/" testID="sign-in-link" />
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
  box: { gap: spacing.small / 2 },
});
