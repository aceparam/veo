import { invitationCodeSchema } from '@app/contract';
import { useEffect, useRef, useState } from 'react';

import { AppButton } from '../components/AppButton';
import { AppLink } from '../components/AppLink';
import { AppText } from '../components/AppText';
import { FormMessage } from '../components/FormMessage';
import { Screen } from '../components/Screen';
import { useAnnounce } from '../components/ScreenAnnouncer';
import { TextField } from '../components/TextField';
import { problemMessage } from '../forms/problems';
import { useSubmission } from '../forms/useSubmission';
import { t } from '../i18n';
import { useApi } from '../shell/ShellContext';

export interface InvitationScreenProps {
  /** The invitation code as typed or pasted so far, or as it arrived in the link. */
  readonly code: string;
  readonly onChangeCode: (code: string) => void;
  /**
   * True when the code came from the invitation link (web). It is then
   * checked straight away, without the person pressing anything.
   */
  readonly checkAtOnce: boolean;
  /** Called when the API says the invitation can be used. */
  readonly onValid: (invitationCode: string) => void;
  /** Called when the API says it cannot: used, expired, revoked or unknown. */
  readonly onNotValid: () => void;
}

/**
 * The code out of whatever was pasted. A person may paste the whole
 * invitation link instead of the code, so everything up to the `#` is
 * dropped.
 */
export function invitationCodeFrom(text: string): string {
  const trimmed = text.trim();
  return trimmed.slice(trimmed.lastIndexOf('#') + 1).trim();
}

/**
 * Where joining starts: the invitation code. On web it comes from the
 * invitation link and is checked at once. On Android and iOS, and on web
 * when the address has no code, the person pastes it into the field.
 */
export function InvitationScreen({
  code,
  onChangeCode,
  checkAtOnce,
  onValid,
  onNotValid,
}: InvitationScreenProps) {
  const api = useApi();
  const announce = useAnnounce();
  const { sending, sendingMessage, run } = useSubmission(t('member.invitation.checking'));
  const [codeError, setCodeError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Until the check of a code from the link has answered, the form is not shown.
  const [checkingLink, setCheckingLink] = useState(checkAtOnce);
  const title = t('member.invitation.title');

  const check = () =>
    run(async () => {
      setProblem(null);
      const invitationCode = invitationCodeFrom(code);
      if (invitationCode === '') {
        const message = t('member.invitation.codeMissing');
        setCodeError(message);
        announce(message);
        return;
      }
      setCodeError(null);
      // Too long to be a code we issued. The API would refuse it as badly
      // formed; to the person it is simply an invitation that cannot be used.
      if (!invitationCodeSchema.safeParse(invitationCode).success) {
        onNotValid();
        return;
      }

      const result = await api.checkInvitation({ invitationCode });
      if (result.ok) {
        onValid(invitationCode);
      } else if (
        result.error.code === 'invitation_not_valid' ||
        result.error.code === 'invalid_request'
      ) {
        onNotValid();
      } else {
        const message = problemMessage(result.error);
        setProblem(message);
        announce(message);
      }
    });

  // A code that came with the link is checked once, when the screen opens.
  const checkedAtOnce = useRef(false);
  useEffect(() => {
    if (!checkAtOnce || checkedAtOnce.current) return;
    checkedAtOnce.current = true;
    void check().finally(() => setCheckingLink(false));
    // Only when the screen opens: `check` is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkAtOnce]);

  if (checkingLink) {
    return (
      <Screen announcement={t('member.invitation.checking')} testID="invitation-checking-screen">
        <AppText variant="title">{title}</AppText>
        <AppText>{t('member.invitation.checking')}</AppText>
      </Screen>
    );
  }

  return (
    <Screen announcement={title} layout="form" testID="invitation-screen">
      <AppText variant="title">{title}</AppText>
      <AppText>{t('member.invitation.body')}</AppText>
      <TextField
        label={t('member.invitation.codeLabel')}
        kind="text"
        value={code}
        onChangeText={onChangeCode}
        error={codeError}
        onSubmit={() => void check()}
        testID="invitation-code-field"
      />
      <FormMessage
        problem={problem}
        sending={sending ? sendingMessage : null}
        testID="invitation"
      />
      <AppButton
        label={t('member.invitation.submit')}
        onPress={() => void check()}
        busy={sending}
        testID="invitation-submit-button"
      />
      <AppLink label={t('member.invitation.signIn')} href="/" testID="sign-in-link" />
    </Screen>
  );
}
