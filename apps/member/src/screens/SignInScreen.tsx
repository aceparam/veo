import { emailAddressSchema } from '@app/contract';
import { useRef, useState } from 'react';

import { AppButton } from '../components/AppButton';
import { AppLink } from '../components/AppLink';
import { AppText } from '../components/AppText';
import { DocumentLinks } from '../components/DocumentLinks';
import { FormMessage } from '../components/FormMessage';
import { Screen } from '../components/Screen';
import { useAnnounce } from '../components/ScreenAnnouncer';
import type { TextFieldInput } from '../components/TextField';
import { TextField } from '../components/TextField';
import { focusAndBringIntoView } from '../forms/bringIntoView';
import { problemMessage } from '../forms/problems';
import { useSubmission } from '../forms/useSubmission';
import { t } from '../i18n';
import { useShell } from '../shell/ShellContext';

export interface SignInScreenProps {
  /** The address as typed so far. Held by the caller, so it survives a visit to the code screen and back. */
  readonly email: string;
  readonly onChangeEmail: (email: string) => void;
  /** Called once the API has taken the request for a code. */
  readonly onCodeRequested: () => void;
}

/**
 * Shown to anyone who is not signed in. One field, the email address, and
 * one action, asking for a code.
 *
 * The answer is the same whether or not the address has an account, so this
 * screen never says whether it does. It also shows how to reach us, for a
 * person who cannot sign in, the way in for someone with an invitation, and
 * links to the terms and the privacy notice.
 */
export function SignInScreen({ email, onChangeEmail, onCodeRequested }: SignInScreenProps) {
  const { api, contact, documents, session } = useShell();
  const announce = useAnnounce();
  const { sending, sendingMessage, run } = useSubmission();
  const [emailError, setEmailError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const emailInput = useRef<TextFieldInput>(null);
  const title = t('member.signIn.title');

  /** Says what is wrong with the address, beside the field, and puts the person back in it. */
  const refuseEmail = () => {
    const message = t('member.email.invalid');
    setEmailError(message);
    announce(message);
    // The message is not on the page yet; the field is brought into view
    // again once it is.
    focusAndBringIntoView(emailInput.current);
  };
  const signedOutDuringUse = session.status === 'signedOut' && session.endedDuringUse;

  const submit = () =>
    run(async () => {
      setProblem(null);
      // Only the shape is checked here, to answer faster. The API decides.
      if (!emailAddressSchema.safeParse(email).success) {
        refuseEmail();
        return;
      }
      setEmailError(null);

      const result = await api.requestSignInCode({ email: email.trim() });
      if (result.ok) {
        onCodeRequested();
      } else if (result.error.code === 'invalid_request') {
        refuseEmail();
      } else {
        const message = problemMessage(result.error);
        setProblem(message);
        announce(message);
      }
    });

  return (
    <Screen
      announcement={signedOutDuringUse ? `${t('member.signIn.again')} ${title}` : title}
      layout="form"
      testID="sign-in-screen"
    >
      <AppText variant="title">{title}</AppText>
      {signedOutDuringUse ? (
        <AppText testID="sign-in-again">{t('member.signIn.again')}</AppText>
      ) : null}
      <AppText>{t('member.signIn.intro')}</AppText>
      <TextField
        label={t('member.email.label')}
        advice={t('member.email.advice')}
        kind="email"
        value={email}
        onChangeText={onChangeEmail}
        error={emailError}
        onSubmit={() => void submit()}
        inputRef={emailInput}
        testID="email-field"
      />
      <FormMessage problem={problem} sending={sending ? sendingMessage : null} testID="sign-in" />
      <AppButton
        label={t('member.signIn.submit')}
        onPress={() => void submit()}
        busy={sending}
        testID="send-code-button"
      />
      <AppText>{t('member.signIn.invitationNote')}</AppText>
      <AppLink label={t('member.signIn.invitation')} href="/invitation" testID="invitation-link" />
      <AppText testID="contact-address">
        {t('member.contact.address', { contactAddress: contact.email })}
      </AppText>
      <AppText testID="contact-reply-time">
        {contact.replyDays === 1
          ? t('member.contact.replyTime.one')
          : t('member.contact.replyTime.many', { days: contact.replyDays })}
      </AppText>
      {/* Anyone can read the documents from here, a suspended member
          included, who sees nothing else. Not shown when the service has
          none to serve. */}
      {documents ? <DocumentLinks documents={documents} /> : null}
    </Screen>
  );
}
