import { useCallback, useRef, useState } from 'react';

import { useAnnounce } from '../components/ScreenAnnouncer';
import { t } from '../i18n';

/**
 * Runs what a form does when it is sent, one run at a time.
 *
 * While a run is going on `sending` is true, a second press does nothing, and
 * a screen reader is told that something is being sent. `sendingMessage`
 * replaces the usual words, for a form that is checking instead of sending.
 */
export function useSubmission(sendingMessage: string = t('member.form.sending')) {
  const announce = useAnnounce();
  const [sending, setSending] = useState(false);
  const running = useRef(false);

  const run = useCallback(
    async (work: () => Promise<void>): Promise<void> => {
      if (running.current) return;
      running.current = true;
      setSending(true);
      announce(sendingMessage);
      try {
        await work();
      } finally {
        running.current = false;
        setSending(false);
      }
    },
    [announce, sendingMessage],
  );

  return { sending, sendingMessage, run };
}
