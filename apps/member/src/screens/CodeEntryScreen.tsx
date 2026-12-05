import type { ApiError } from '@app/api-client';
import { SIGN_IN_CODE_LENGTH, SIGN_IN_CODE_LIFETIME_MINUTES } from '@app/contract';
import type { ComponentRef } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { AppButton } from '../components/AppButton';
import { AppText } from '../components/AppText';
import { FormMessage } from '../components/FormMessage';
import { Screen } from '../components/Screen';
import { useAnnounce } from '../components/ScreenAnnouncer';
import { TextField } from '../components/TextField';
import { bringIntoView } from '../forms/bringIntoView';
import { problemMessage } from '../forms/problems';
import { useSubmission } from '../forms/useSubmission';
import { t } from '../i18n';
import { spacing } from '../theme/tokens';

/** How long a code can be used. The API enforces it; the screen counts it down to say so itself. */
const CODE_LIFETIME_MS = SIGN_IN_CODE_LIFETIME_MINUTES * 60 * 1000;

export interface CodeEntryScreenProps {
  readonly title: string;
  /** Says where the code went. */
  readonly body: string;
  /** The label of the main button. */
  readonly submitLabel: string;
  /** Said after another code was asked for. */
  readonly sentAgainMessage: string;
  /** Advice for a person whose email has not arrived. Left out where it does not apply. */
  readonly help?: string;
  /** The other way out of the screen, such as using a different address. */
  readonly secondary: { readonly label: string; readonly onPress: () => void };
  /**
   * Sends the eight digits to the API. Resolves to `null` when the code was
   * accepted, or when the caller has dealt with the answer itself, and to the
   * failure otherwise.
   */
  readonly onSubmit: (code: string) => Promise<ApiError | null>;
  /** Asks the API for another code. Resolves to `null` when the request was taken. */
  readonly onSendAgain: () => Promise<ApiError | null>;
  readonly testID: string;
}

/** The digits in whatever was typed or pasted, so "1234 5678" and "1234-5678" both work. */
function digitsOf(text: string): string {
  return text.replace(/\D/g, '').slice(0, SIGN_IN_CODE_LENGTH);
}

/**
 * Whether what was typed is a whole code: exactly `SIGN_IN_CODE_LENGTH`
 * digits. Not the wire schema, which also takes six digits, for apps built
 * when codes had six, and spaces and hyphens: every code sent has eight.
 */
function isWholeCode(text: string): boolean {
  return text.length === SIGN_IN_CODE_LENGTH && /^[0-9]+$/.test(text);
}

/**
 * Where a person types the eight-digit code from an email, to sign in, to
 * finish creating an account, or to confirm deleting one.
 *
 * - The field asks for the number keypad, accepts a pasted code, and lets the
 *   device offer the code from the message it arrived in.
 * - The API refuses every code that does not work with the same answer, so
 *   the screen has one message for it, which does not say why.
 * - When the API makes the person wait, after wrong codes or a reached
 *   limit, the screen says when to try again and keeps what was typed.
 * - The screen keeps its own time. When the code's ten minutes have passed it
 *   says the code has expired, without asking the API.
 * - Another code can always be asked for.
 */
export function CodeEntryScreen({
  title,
  body,
  submitLabel,
  sentAgainMessage,
  help,
  secondary,
  onSubmit,
  onSendAgain,
  testID,
}: CodeEntryScreenProps) {
  const announce = useAnnounce();
  const { sending, sendingMessage, run } = useSubmission();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState(() => Date.now());

  const say = (message: string) => {
    setNotice(null);
    setError(message);
    announce(message);
  };
  const hasExpired = () => Date.now() - sentAt >= CODE_LIFETIME_MS;

  // The screen's own clock for the code's lifetime.
  useEffect(() => {
    const timer = setTimeout(
      () => {
        const message = t('member.code.expired');
        setNotice(null);
        setError(message);
        announce(message);
      },
      Math.max(0, sentAt + CODE_LIFETIME_MS - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [sentAt, announce]);

  const submit = () =>
    run(async () => {
      if (!isWholeCode(code)) {
        say(t('member.code.invalid'));
        return;
      }
      // A phone can pause the timer above while the browser is in the
      // background, so the time is looked at again here.
      if (hasExpired()) {
        say(t('member.code.expired'));
        return;
      }
      setError(null);
      setNotice(null);
      const failure = await onSubmit(code);
      if (failure === null) return;
      if (failure.code === 'code_not_accepted') say(t('member.code.notAccepted'));
      else if (failure.code === 'invalid_request') say(t('member.code.invalid'));
      else say(problemMessage(failure));
    });

  const sendAgain = () =>
    run(async () => {
      const failure = await onSendAgain();
      if (failure !== null) {
        say(problemMessage(failure));
        return;
      }
      // The earlier code no longer works, so what was typed of it goes too.
      setCode('');
      setError(null);
      setSentAt(Date.now());
      setNotice(sentAgainMessage);
      announce(sentAgainMessage);
    });

  // Web: keep the field and the main button together in view while the
  // on-screen keyboard is open, which makes the visible part of the page
  // shorter after the field has taken focus.
  const fieldAndButton = useRef<ComponentRef<typeof View>>(null);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web' || !focused) return undefined;
    // The field and the button together, moved only as far as it takes to
    // show both: now that the field has focus, and again whenever the
    // visible part of the page changes size. Each time it is done at once
    // and again on the next frame, after whatever the browser itself did on
    // taking focus or opening its keyboard: see `forms/bringIntoView.ts`.
    let undoLast: () => void = () => undefined;
    const keepInView = () => {
      undoLast();
      undoLast = bringIntoView(fieldAndButton.current, 'nearest');
    };
    keepInView();
    window.addEventListener('resize', keepInView);
    window.visualViewport?.addEventListener('resize', keepInView);
    return () => {
      undoLast();
      window.removeEventListener('resize', keepInView);
      window.visualViewport?.removeEventListener('resize', keepInView);
    };
  }, [focused]);

  return (
    <Screen announcement={title} layout="form" testID={testID}>
      <AppText variant="title">{title}</AppText>
      <AppText>{body}</AppText>
      <AppText>{t('member.code.validity', { minutes: SIGN_IN_CODE_LIFETIME_MINUTES })}</AppText>
      <View ref={fieldAndButton} style={styles.fieldAndButton}>
        <TextField
          label={t('member.code.label')}
          kind="code"
          value={code}
          onChangeText={(text) => setCode(digitsOf(text))}
          error={error}
          onSubmit={() => void submit()}
          onFocusChange={setFocused}
          testID="code-field"
        />
        <AppButton
          label={submitLabel}
          onPress={() => void submit()}
          busy={sending}
          testID="code-submit-button"
        />
      </View>
      <FormMessage notice={notice} sending={sending ? sendingMessage : null} testID="code" />
      <AppButton
        label={t('member.code.sendAgain')}
        onPress={() => void sendAgain()}
        variant="secondary"
        busy={sending}
        testID="send-again-button"
      />
      {help ? <AppText>{help}</AppText> : null}
      <AppButton
        label={secondary.label}
        onPress={secondary.onPress}
        variant="secondary"
        testID="code-secondary-button"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  fieldAndButton: { gap: spacing.medium },
});
