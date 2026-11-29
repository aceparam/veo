// examples/values.ts
// Messages that need a value from the screen or the email take it by name.
import { createTranslator } from '@app/i18n';

const { t } = createTranslator('en');

/** "The code works for 10 minutes." */
export const validity = t('member.code.validity', { minutes: 10 });

/**
 * A message with a number has one entry for 1 and one for any other number,
 * so the sentence reads properly either way.
 */
export function waitMessage(minutes: number | undefined): string {
  if (minutes === undefined) return t('member.error.tooManyRequests.later');
  return minutes === 1
    ? t('member.error.tooManyRequests.one')
    : t('member.error.tooManyRequests.many', { minutes });
}

/**
 * The email carrying a sign-in code: a neutral subject, and one entry per
 * paragraph of the body. Three neutral paragraphs come before the code, so
 * that a locked phone, which shows how a message starts, shows neither the
 * code nor the product name.
 */
export function signInEmail(code: string, contactAddress: string, replyDays: number) {
  return {
    subject: t('email.signIn.subject'),
    text: [
      t('email.signIn.opening'),
      t('email.signIn.validity', { minutes: 10 }),
      t('email.signIn.neverShare'),
      t('email.signIn.code', { code }),
      t('email.signIn.notRequested'),
      t('email.contact.address', { contactAddress }),
      replyDays === 1
        ? t('email.contact.replyTime.one')
        : t('email.contact.replyTime.many', { days: replyDays }),
    ].join('\n\n'),
  };
}
