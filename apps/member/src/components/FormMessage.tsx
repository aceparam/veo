import { AppText } from './AppText';

export interface FormMessageProps {
  /** What went wrong that is not about one field: a limit, no connection, a failure. */
  readonly problem?: string | null;
  /** Shown while the form is being sent, so a person on a slow connection sees that something is happening. */
  readonly sending?: string | null;
  /** Good news, such as a new code being on its way. */
  readonly notice?: string | null;
  /** Names the messages for tests: `<testID>-problem`, `<testID>-sending`, `<testID>-notice`. */
  readonly testID: string;
}

/**
 * The messages a form shows next to its button. The screen that owns the
 * form also announces each one to screen readers as it appears.
 */
export function FormMessage({ problem, sending, notice, testID }: FormMessageProps) {
  return (
    <>
      {problem ? (
        <AppText color="error" testID={`${testID}-problem`}>
          {problem}
        </AppText>
      ) : null}
      {notice ? <AppText testID={`${testID}-notice`}>{notice}</AppText> : null}
      {sending ? <AppText testID={`${testID}-sending`}>{sending}</AppText> : null}
    </>
  );
}
